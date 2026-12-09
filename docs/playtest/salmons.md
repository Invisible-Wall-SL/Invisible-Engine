# Playtest — Salmons (`salmons`)

The arcade reference project, rebuilt on the shared runtime as data
([game-families](../design/game-families.md) P10.16,
[realtime-multiplayer](../design/realtime-multiplayer.md)). Up to 100 players in one room on the
game server (`services/game-server`): salmon swim up a river from the sea to the source, bears and
fishermen hunt them from the banks, and bots keep each room full: 60 % salmon, 25 % fishermen and
15 % bears of its size when no person is in it (since 2026-11-21; to 20 as bears and fishermen
before). Status:
[status/salmons](../status/salmons.md); the engine pieces are in
[status/game-families](../status/game-families.md) (P10.16).

What it is made of, all generated from one seed (`SALMONS_SEED`):

- **The river and the config** — `engine-mechanics` `src/salmons.js`: `salmonsRiver(seed)` (15
  bands from the sea at the bottom to the source at the top, each with banks, a current running
  down — some are rapids — a few whirlpools, and since P11.3 rocks, sandbanks and waterfalls) and
  `salmonsConfig(river)`: a 1800 × 7200 field;
  three characters (`salmon` 240 px/s, `bear` 190 px/s, `fisherman` 140 px/s; each class's
  places are its bots' share of the room; bears and fishermen start on the banks); the currents, whirlpools and banks as zone forces
  on salmon; rocks solid, waterfalls solid to a salmon coming from below, and the water, sea and
  source solid to bears and fishermen; the bear's swipe (110 px, out 3 s, +1) a `catch` and the
  fisherman's cast (280 px, out 4 s once landed, +2) a `hook`, both on J; the source as the goal
  (+10), 300 s rounds and 15 s between them; bots by shares (salmon 60, fisherman 25, bear 15,
  with the `salmonBot` / `fishermanBot` / `bearBot` brains) keep the room full, and a bot salmon at the source wins the game as a person does
  (owner, 2026-11-21); each device is sent only the players within
  3300 × 3300 of its own (`check:room-bots` holds the box to what the camera shows); mouse and touch on as the original (`arcade.online.pointer`: the cursor
  or a held finger steers, stopping within 72 px; a tap or click jumps a salmon and swipes or casts
  with a bear or a fisherman).
- **On the original's levels** (`salmonsMapRiver`, what the export ships; since 2026-11-18; the
  band river plays as before): the original's speeds (`salmon` 288, `bear` 216, `fisherman` 240 px/s); a bank is a wall that stops
  a salmon's centre at the middle of the edge cells (no push); the whirlpool pulls
  `d·14·(1 − d/4)` cells/s; a salmon is grounded each time it comes down on sand, and passes a
  topped waterfall only while it is as high (it taps on at the top); bears walk in the water, stopped 1.5 cells from a waterfall either
  way, 12 cells past the water's edge and 5 columns from the source and the sea (fishermen too);
  fishermen keep out of the water but walk across a bridge, put on its deck's row and as high as
  it (`z`), ramped up its 2-cell slopes; salmon start at one of 39 places across column 390
  (±0.4 of its half width) and bears and fishermen at the original's catcher places, each picked
  by the room from its seed at every spawn (`randomSpawn`).
- **Its rules module** (P11.3) — `engine-mechanics` `src/salmonsRules.js`, `rules.module:
'salmons'`, on the server only: tap Space at the foot of a waterfall to climb it; a sandbank
  grounds a salmon until it taps Space; the fisherman's line hooks the nearest salmon, reels it in
  and lands it (5 taps of Space shake the hook); one salmon per round is golden and worth 3×.
- **The layout** — `engine-layout` `referenceLayouts/salmons.ts`: the loading and background
  screens, and the river as the play field's world (banks, water, rapids, whirlpools, the sea, the
  source), with a camera that follows the device's own player and the players' spawn layer.
- **The looks** — `SALMONS_CHARACTER_COMPONENTS`: three placeholder shapes (salmon pink, bear
  brown disc, fisherman yellow), each standing on its place (its bottom there). The three
  characters carry `characterClips`: each plays its
  S0 Invisible Flipbook clips (`salmon_pink_*`, `bear_*`, `fisherman_*`) once they are in the
  project, drawn over the hidden placeholder (the bear's and the fisherman's in eight facings,
  the salmon's in four); none is made yet
  ([guides/salmons-character-sprites](../guides/salmons-character-sprites.md)). The
  runtime draws the golden salmon (the room's `mark`) gold over a glow, and a fisherman's line to
  the salmon he has hooked, from the room's state: no component carries them.
- **The original art** (built in, `engine-layout/salmons-art`, loaded lazily only for a config
  naming the `salmonsRiver` generator): the river drawn in the old game's images (grass and sand
  autotiles, the riverbed under a moving water tint, trees by biome, rocks, whirlpools, waterfalls
  with their lips and splashes) and each character as a code look animated as the old client
  did: the salmon a rope through its pink or golden texture, the bear's sprite turning to its
  heading with a claw streak on its swipe, the fisherman the old tan circle, the line 0xddddaa
  from his hand, wiggling after the cast. A published clip still wins over a code look.
- **The screens** (2026-11-18, the original's; no HUD) — drawn in code by the same art in place
  of an empty node on each screen the flow shows: the death screen on the own player's catch
  ("You have been caught / by NAME", Salmon / Fisherman / Bear, Respawn), the win animation at a
  game won (`gameWon`: the big fish, "You Won!" or "NAME won!!!", eggs on the winner's device, a
  button that leaves for a new room, the winner with its pass), the lobby's note while a new room
  waits (the room's river with the people in it, "You are NAME, a CLASS"; no form since
  2026-11-20; since 2026-11-25 a row of Salmon / Fisherman / Bear under it, which changes the
  class in place) and the loading phrases; over the own catcher, "you catch NAME!". The start menu
  (name, Salmon / Catcher, Fisherman / Bear, Join River, the river list once the server lists
  rooms) comes first of all, before the join (2026-11-19), for a launch that carries no
  character: drawn in the page, and the device is in no room until Join River. It is the only
  place that asks a name. With `arcade.online.keys: 'screen'` (Salmons' config), on the
  isometric screen the keys are the screen's (Up straight up,
  diagonals no faster; up the river is Up + Right until the world is mirrored); Space swipes a bear
  and does nothing for a fisherman; J casts four cells ahead into the water.

The slide (`arcade.online.slide`, on the original's levels) has its own run:
`scripts/playtest/salmons-slide-play.mjs` holds real keys against banks, a rock, the bank limit
and the water's edge with the slide off and on, and checks that nobody is stuck, passes a
waterfall or is corrected by the room.

It is not a published project: the playtest builds its own snapshot and config and starts its own
game server in-process. `scripts/salmons/export.mjs` writes the same documents for the `salmons`
project (owner steps in [status/salmons](../status/salmons.md)). Since 2026-11-24 the export ships
`SALMONS_LEVELS` as the config's `arcade.online.levels`: a winding river and six waterfalls of 5 to
10 cells ([salmons-levels §5](../design/salmons-levels.md)).

**What it looks like (2026-11-18):** the original's orientation, the source top-left and the sea
bottom-right, waterfalls running up-right; a cell 64 × 32 CSS px (32 × 16 on a phone). On the
original's levels a narrow band of grass, then a dense forest wall on both banks that follows the
river (a character inside it is hidden behind the trees in front of it), dark forest floor beyond;
sandy beaches near the sea; wooden placeholder bridges with pillars and reflections. The band
river (`salmons-play.mjs`) keeps its grass world.

## Launch

```
PUBLIC_IE_FAMILIES=arcade pnpm --filter lines build
node --experimental-strip-types --no-warnings --import ./scripts/ts-loader.mjs \
  scripts/playtest/salmons-play.mjs --runtime apps/lines/build --out .cache/salmons-play
```

`--sheet` plays one room whose salmon class names a character sheet of frame clips (7
verdicts), and `--rig` one whose salmon's sheet names a rig and whose bear's is still images, then
a bear the rig draws, wading (19 verdicts; character pipeline C2a, C6a, C6b). Both boot sheets made
with Invisible Characters' own edits: [`--sheet`](#a-character-sheet-made-in-the-tool---sheet),
[`--rig`](#a-rig-and-still-images-chosen-in-the-tool---rig). `--hold` plays one whose salmon's catch holds its last
frame ([below](#a-held-catch---hold)).
`--turn` plays a sheet that turns smoothly, as clips and as a rig
([below](#a-smooth-turn---turn)). `--trees` plays one page whose trees are drawn with zone art
([below](#zone-arts-trees---trees)).

A runtime built without the arcade family boots no arcade game ("this runtime does not play arcade
games"). `salmons-play.mjs` plays P10.16's band river (`salmonsRiver`), whose recorded spots its
pages start at. **The original game's levels** (`salmonsMap`, what the project plays since
2026-11-17) have their own run, `scripts/playtest/salmons-levels-play.mjs` (same arguments): one
page in a random-level room makes the room's seed's level as the server does, draws it in the
original art, swims upstream with no page error, and a config pinning one seed plays it. A
page booted from a snapshot whose editor art ships the project sheet `salmons_terrain` (every
ground tile magenta) draws its banks from that sheet (`project-art.png`, over 5 % magenta), while
page A, with no such sheet, draws the built-in tiles (no magenta): the project-art path and its
fallback. A pinned level with a waterfall of height 8 added by an overlay four cells above where
salmon start (`salmons-cliff`): one `cliff` per waterfall in the art's regions, ArrowUp held with
Space tapped climbs it in place (the salmon never above the line before `climbed`) and, let go at
the top and tapped on there (since 2026-11-18), it swims over, drawn nose up in the climb's pose while held
(`online.art.looks[me].climbing`); past the line it is drawn raised by the step, 24 + 24 × 8 px
(the probe's `drawn[].ground`); `cliff.png` at the foot and `over-the-cliff.png` after. It prints
how long the art took, the JS heap and the fps (2026-11-17, container, software rendering: art in
about 4 s, 133 MB, 24 fps).

**The lobby has no form** (2026-11-20, the same run): a page joins `salmons-lobby` (no bots, a
lobby that needs two people) and waits on the lobby screen; under the layout's
title its note reads "1 players in … River" and "You are Lia, a Salmon", and there is no form:
no menu drawn in the canvas (the probe's `online.screens` has a `lobby` note and no `menu`), no
text field on the page and no start menu over it (`lobby-waiting.png`). A second page starts the
countdown; both notes then count 2 people in the one river (`lobby-countdown.png`). When it ends
round 1 starts and both pages drop the lobby and its note. On a runtime that still draws the form
in the lobby the note's two verdicts fail.

**The whole lobby clock** (2026-11-26, the same pages; 4 verdicts, the first the old "no countdown yet" rewritten). Alone, the first page shows
the countdown screen at once with the seconds to round 1 at the latest (the lobby's 120 s wait +
20 s countdown, so at most 140), the number its room's `endsAt` gives (within 1 s), white
(`online.screens.clock.tint` 0xffffff) and still (its scale 1 on every third of 60 frames:
`lobby-waiting.png`); 2.5 s later it is lower. When the second page joins, both clocks drop to the
countdown (20 or less, white while above 10). Once 8 or fewer are left the clock is red (0xff3333)
and pulses (over 60 frames its scale goes above 1.15 and eases back between two seconds: `lobby-clock-red.png`).
Look at both shots: the number sits where "STARTING IN"'s seconds always sat, under the class row.

**A class picked in the lobby** (2026-11-25, the same run and the same pages; 13 verdicts).
Under the note the first page has "Play as" and a row of Salmon, Fisherman and Bear inside its
1280 × 720 window, Salmon lit (the probe's `online.screens.lobby` gains `choice`, `refused` and
`buttons`, each button's centre on the canvas). A click beside the row is a tap for the game (the
probe's `online.buttons`, the last input's, shows a press within 16 frames) and a click on Salmon,
the class it plays, is not, and changes nothing. It clicks Fisherman: the note reads "You are
Lia, a Fisherman" with Fisherman lit, the room has it as a fisherman, drawn as one
(`lobby-picked.png`), and the instance the page spawned for it is the fisherman's component
where it joined as the salmon's (the probe's `online.spawned`: `salmonsSalmon`, then
`salmonsFisherman`); in the same room, still waiting, with one `respawned`, no leave or join of
its own, and nothing more asked (the probe's `online.ask` is `null`). The second page clicks Bear
during the countdown and is a bear, the countdown going on (`lobby-countdown-picked.png`). Round
1 starts with the two as a fisherman and a bear, drawn as such, each spawned as its class's
component with no salmon's left on either stage. Then two more pages join `salmons-lobby-full`
(no bots, one bear's place, no start before three people): a bear, and a 390 × 844 phone as a
salmon. On the phone the row fits the window (`lobby-phone.png`). It taps Bear: "No place left
for that one: pick another" shows under the row and it stays a salmon
(`lobby-phone-refused.png`; `online.ask.refused`, one `respawnRefused`); it taps Bear again and
the room says so again; it taps Fisherman, is a fisherman spawned as one, and the line goes
(`lobby-phone-picked.png`). No page error. A runtime without the despawn on a class change fails
the three verdicts that read `online.spawned` (played: the control build of the review).

**The start menu before the join** (2026-11-19, the same run): those two pages have started
`salmons-lobby` and its lobby is over. A page then opens the game as the published link does, with no
`rooms_character`: the menu is up (`start-menu.png`: name `Guest`, Salmon chosen, no class row,
its river list reading "2 players in … River"), and after four seconds the server still lists that
one room with its two people. Catcher (Fisherman is chosen, Bear offered), the name typed, Join
River: the page is in that running room as a fisherman by that name, drawn as one, walks on its
keys and shows no lobby (`joined-as-fisherman.png`). Another page picks Bear and plays a bear
(`joined-as-bear.png`). The fisherman's page loaded again shows the menu again with its name kept,
and the room gains nobody meanwhile. A page that finds its join kept (`ie:rooms:next-join` with a
name and `bear`, as after a "Join New Game" that did not get in) plays at once with no menu. Last,
a page comes through the menu (Bear) into `salmons-lobby-new`, a room nobody is in: it waits on the lobby screen, whose note says what
was picked ("You are NAME, a Bear", Bear lit in its row) and which draws no second form
(`menu-then-lobby.png`). On a
runtime without the menu the first two verdicts fail and a third says its choices could not be
played.

**The device's view** (2026-11-20, the same run; `docs/design/realtime-multiplayer.md` §5): two
rooms on the shipped level pinned, each with one page (a bear stood in a rock-free lane of the
water) and still bear bots the script stands at known offsets, once the page's camera rests and
the room sends the page by that view alone (a camera easing to a new place sweeps a larger view,
which the room holds a second or two, and a player once sent is kept 25 % past the edge). A
1920 × 1080 page says what the engine's own `shownOf` makes of the exported layout's camera there
(the sizes: [status/salmons.md](../status/salmons.md), Current state), the room holding the same,
and is sent and draws only the bear 30 cells up-river, at its edge, not the one at 36
(`view-1920.png`). Resized to 2560 × 1440 with no reload it says the larger view and is sent the
bears at 36 and 40 cells and towards its four corners; one stood 43 cells up-river after the
resize, just past the edge, is not sent (`view-2560.png`). A 390 × 844 phone (a phone's user
agent and touch) says its own view and is sent what the box sends: the bears on its screen (12
cells up-river, 26 down the screen, 5 across) and the one 25 cells up-river, off its screen and
inside the box, as before the view; not the one 36 cells up-river, past the box
(`view-phone.png`). On a runtime from before the fields the pages say nothing and the first of
these fail.

**A bot salmon wins** (2026-11-21, owner: "of course a salmon bot can win"; the same run, last):
a bear's page (`rooms_character=bear`) joins a test room of 10 (`room_size=10`) of the export as
it ships (`rooms_game=salmons-bots`: the run's own `salmons` has still bears only), so no person's
salmon is in it. It steps until it hears `gameWon` (about 100 s; at most
300 s): the winner is a bot (`bot:N`) called by a salmon's name from Salmons' list
(`SALMONS_BOT_NAMES`, no "bot" in it), not the page; its win screen comes up (`salmonsWon` in
the flow) titled "NAME won!!!", with no eggs and no "You Won!" (`bot-won.png`);
no page error. The measure prints how long it took (`botWinSeconds`). On a server from before (a
bot at the source sent home), the first verdict times out. 54 verdicts in all.

Add `--netcode colyseus` to this run too (2026-11-20): its pages then play the Colyseus SDK's own
prediction, and the view's pages must report it.

Add `--netcode colyseus` to play it with the Colyseus SDK's own prediction
(`arcade.online.netcode`, default `engine`): the only playtest of that netcode in a nearby room with
the world camera. Each page must report the mode it ran. Run both.

The scripts' `ArrowUp` / `ArrowDown` mean up and down the river: they press Up + Left / Down +
Right, since the keys are the screen's on the mirrored isometric river (the source top-left).

Bear bots catch any live player (WS-B): page B, a human bear, may be caught; it comes back as a
bear through its death screen before each of its checks. Page A comes in with a winner's pass, so
its salmon is golden. The river list route (`GET /rooms?game=salmons`) is read from page A's
origin and lists its room with two people.

Each page boots `?runtime=1&ie_determinism=7&rooms_url=ws://127.0.0.1:<port>&project=salmons`,
page A with `rooms_character=salmon`, page B with `rooms_character=bear`. The page's frames are
stepped by the determinism probe while real time passes, so the room's patches arrive between steps.
Every page is on this machine's one address, so the playtest's game server takes 32 sockets an
address (`perAddress`): the open pages and the seats held for closed ones come to the default 16,
and the next page's socket is refused (page D's verdict's `heldBefore` says how many were held).
Pages X, Y and V (check 20b) run last, after page D, whose room count must not meet another
room's disposal.

Every page of both scripts carries `rooms_character`, which joins at once; only the start menu's
own pages (above) take it away.

**By hand:** the same snapshot boots in any runtime build; arrows / WASD swim or walk (Up is
straight up the screen, Up + Right up the river), Space leaps (in open water), climbs, jumps off a sandbank or shakes a hook
for a salmon and swipes for a bear; J swipes or casts; a click casts at the water. Open a second
tab with `rooms_character=bear` (or `fisherman`) to hunt. Caught, the death screen comes up with
the catcher's name. Opened with no `rooms_character` (as the published link is), the start menu
comes first whatever the room is doing: a name, Salmon or Catcher (Fisherman or Bear), Join River;
a reload asks again. In a new room the lobby then shows the river, the people in it and who you
are while the room waits, with Salmon / Fisherman / Bear under it: press one and you are that,
there and then, until round 1 starts (2026-11-25).

## A room of another size (`room_size`)

Add `&room_size=10` (or 30, 100) to the game's address. The page joins a test room of that many
players, a room type of its own (`arcade-test`): never a public room, never in the start menu's
river list. The bots scale: 6 / 3 / 1 salmon, fisherman and bear places at 10, 18 / 8 / 4 at 30,
60 / 25 / 15 at 100, you in one of them. A size under 3 or over the published room size is
refused, and the game server holds only 4 test rooms at once (`GAME_SERVER_TEST_ROOMS`). No
republish is needed for a test size. `salmons-levels-play.mjs` plays one in a browser (a room of 10 a bot salmon wins,
above); `pnpm check:room-size` plays them on a real server with SDK clients.

## Measuring a room (`scripts/salmons/measure-room.mjs`)

Headless, on the game server's own room, deterministic. One game a room, played until the first
salmon (bot or person) reaches the source, with a person's salmon (straight, weaving, or steering
as a bot salmon does) that presses Respawn 3 s after a catch: who wins and how long the game
lasts; and how the bots fare until a bot wins. One room a seed:

```
node --experimental-strip-types --no-warnings --import ./scripts/ts-loader.mjs \
  scripts/salmons/measure-room.mjs --size 10
```

`--size <n>` is a test room of that size filled by the room itself; without it, the config's
100. `--bots bear=10,fisherman=9` gives exactly those bots by count instead (the room before the
shares). `--rooms`, `--seconds`, `--span` and `--salmon` are in its header. Results:
[status/salmons](../status/salmons.md), Recent changes 2026-11-21.

## The lab run (`scripts/playtest/salmons-lab.mjs`)

The before / after harness for the Salmons performance tracks
([design/salmons-performance](../design/salmons-performance.md) T2). One command boots Salmons as a
player does — the built runtime on the **real frame clock** with `?perf=1` and no determinism flag —
against a local game server, joins a room of bots, plays a scripted minute and prints the probe's
counters. Unlike the verdict scripts above it checks nothing: it measures.

```
pnpm --filter lines build        # once; any build that plays arcade
node --experimental-strip-types --no-warnings --import ./scripts/ts-loader.mjs \
  scripts/playtest/salmons-lab.mjs --runs 3 \
  --compare scripts/playtest/fixtures/salmons-lab-baseline.json
```

What a run does (`lab-sequence.mjs` `playArcadeLabSequence`):

1. Serves the export's own config (`salmonsMapRiver` + `salmonsConfig`: the original game's level,
   bots by shares) with the level **pinned** (`online.levels.seeds`, `--seed`, default 31337), so
   every run draws the same river. The page joins a **test room** of `--bots + 1` places
   (`room_size=21`, default 20 bots) as a salmon (`--character`).
2. Waits for the room to be `running` with the own player in it (Flow variables `phase`, `status`).
   The river is not drawn until a tap passes the start screen, so Space is pressed until a frame
   creates the level (≥ 5000 objects) and two quiet seconds follow.
3. Takes the **mount reading** (boot to the mount: the 39 448-sprite frame), presses Reset (probe and
   socket counts), plays `SALMONS_INPUT_LOOP` for `--seconds` (default 60: up-river, taps of Space,
   side steps — a function of time alone), and takes the **play reading**.
4. The socket is counted in the page (`LAB_WS_HOOK`: messages and bytes by direction and Colyseus
   protocol code, Reset with the probe), since the probe has no socket counts yet.

Output, in `--out` (default `.cache/salmons-lab`): `salmons-lab.<n>.report.json` (the play reading),
`salmons-lab.<n>.mount.report.json`, and `salmons-lab.json` — every run's counters, the room
statuses it sampled, the socket by code, and with `--runs` > 1 the **spread** (min, mean, max, range %)
of each counter. `--compare` prints each counter beside the baseline's mean and range and marks it
`within`, `below` or `ABOVE`. Compare runs of the same `--seconds`, `--bots` and `--seed` (the script
warns when they differ), and read a counter as changed only when it leaves the baseline's range.

**The baseline** is `scripts/playtest/fixtures/salmons-lab-baseline.json`: five runs on `main` at
`665b407`, this container's headless Chromium (SwiftShader, 1280 × 720, DPR 1). Re-record it, with
the commit it was measured on, only when a track changes what the lab measures on purpose.

**Noise floor** (five 60 s runs; per-frame means of the `play` phase):

| counter | min – max | mean | range |
|---|---|---|---|
| draws | 14 – 14.6 | 14.4 | 4.2 % |
| vertices | 25365.2 – 26843.7 | 26263.8 | 5.6 % |
| passes | 5.1 – 5.6 | 5.3 | 9.5 % |
| targetSwitches | 7.2 – 7.6 | 7.3 | 5.4 % |
| filterPasses | 1.6 – 1.8 | 1.6 | 12.2 % |
| invalidations | 1 – 1 | 1 | 0 % |
| created | 0.3 – 0.6 | 0.5 | 57.7 % |
| destroyed | 1 – 1.2 | 1.1 | 18.5 % |
| calls | 108.5 – 113.6 | 110.3 | 4.6 % |
| jsMs | 19.4 – 22.5 | 21 | 14.8 % |
| renderMs | 14.4 – 17 | 15.7 | 16.5 % |
| tickMs | 18.5 – 21.6 | 20.1 | 15.4 % |
| simDroppedMs | 245.5 – 307.7 | 272.3 | 22.8 % |
| netMs | 0.2 – 0.4 | 0.2 | 83.3 % |
| inMessagesPerSec | 20.8 – 21.4 | 21.1 | 2.8 % |
| inBytesPerSec | 706 – 836.5 | 775.1 | 16.8 % |
| outMessagesPerSec | 7.8 – 9 | 8.4 | 14.3 % |
| outBytesPerSec | 61.8 – 72.5 | 67.4 | 15.9 % |

The level mount (the one frame that builds the river, from the mount reading):

| counter | min – max | mean | range |
|---|---|---|---|
| mount.created | 39660 – 39712 | 39680.8 | 0.1 % |
| mount.createdSprites | 39448 – 39448 | 39448 | 0 % |
| mount.createdGraphics | 150 – 150 | 150 | 0 % |
| mount.createdMeshes | 52 – 52 | 52 | 0 % |
| mount.uploadBytes | 13676076 – 15673448 | 14075550.4 | 14.2 % |
| mount.textureUploads | 10 – 11 | 10.2 | 9.8 % |
| mount.jsMs | 289.9 – 484 | 381.3 | 50.9 % |
| mount.renderMs | 118.5 – 143.7 | 130.9 | 19.3 % |
| mount.textureMb | 38.1 – 111.3 | 60.4 | 121.3 % |

Reading it: **counts the scene decides are stable** — draws, vertices, GL calls, target switches
(±5 %), `invalidations` is exactly 1 a frame, the socket messages a second ±3 %, and the mount's
object counts (sprites, graphics, meshes) are identical run to run. **Mixed**: passes and filter
passes move with what is on screen (how many salmon and bears the camera holds, 10–12 %), bytes a
second with the same (±17 %). **Noisy**: `created` / `netMs` are fractions of one, `mount.jsMs`
(±51 %) and `mount.textureMb` (38–111, it depends on when the textures upload) — do not compare them.
**Headless timings are slow and carry no verdict**: this container renders in SwiftShader at about
3 fps (frame p50 ≈ 330 ms; `jsMs` ≈ 21 ms of it), so `simDroppedMs` is the frame stall and
`frames` ≈ 168 over the minute. A change in `jsMs` / `renderMs` under about 20 % is noise; use the
counters, and a real device for time.

Where it runs on CI: **Profiler lab run** (`.github/workflows/profiler-lab.yml`), dispatched with
`salmons` ticked: builds the runtime, runs three times, compares with the baseline, uploads `lab/`.
It posts nothing (no secret). The published-game lab (`lab-run.mjs`) does not play Salmons' room: its
sequence idles an arcade game at boot (its `play` counts stay empty), and a lab against the live
game server would put a bot-less test client among real players.

## Checks (`result.json` verdicts)

1. One room on the server; both pages are in it and see themselves.
2. The bots fill the room: page A (a salmon at the sea) is sent the bots near the sea.
3. Nearby-only: the bear on its bank far upstream is not sent to the salmon at the sea, nor the
   salmon to the bear.
4. Page A's salmon starts at the sea, and page A's camera frames it.
5. ArrowUp held on page A swims its salmon upstream (against the current), and the camera follows
   (no dead zone since 2026-11-18: centred on it within 24 px, its easing and the netcode's lag).
6. Resting in the water, page A's salmon drifts downstream with the current, and page A draws
   it within 20 px of the room's place (its prediction of the drift, a little ahead). The river
   screen is isometric (P11.4) and mirrored as the original (2026-11-18): in
   `03-salmon-upstream.png` the salmon's colour is at its projected place (y − x, (x + y) / 2
   from the camera's centre) and not at its flat one.
7. Page A shows the river with no HUD, no win screen and no death screen, its flow reading the
   room's `status` (`free`, a variable the room owns).
8. Page B's Space swipes the bear on the press (its claw streak), before the room tells of it; the
   room then tells, the swipe is not raised twice, and the claw is gone after 300 ms.
9. A river per room (P11.2 e): pages A and B (one room) report the room's seed and make the same
   river from it, the very zones `generatedOnlineGame` makes from that seed in Node, and draw it
   (`online.fieldDrawn`: the loaded doc held the `river` node it replaced); page A's salmon started at that river's sea, where the server put it;
   it is not the authored river; page C (another room) plays another river, its own room's.
10. Page C joins `salmons-short` (the same game with 5 s rounds, no bots): the round ends on its
    clock (`roundEnd`), no game is won (no `gameWon`, no win screen), and round 2 starts.
11. Page D boots the same game with a layout that lost its `river` node: it stops on the failure
    screen before the game mounts, saying to keep a node with id `river` or remove
    `arcade.online.generator`, and leaves the room (the server's room count is back where it was).
12. Page E joins `salmons-falls` (the authored river, no generator, no bots, its salmon starting
    just below the river's first waterfall): ArrowUp held, the salmon stops at the waterfall's
    foot; tapping Space climbs it (the room's `climbed` event: the band river's waterfalls have no
    height, so they are the original's lowest and one tap tops them) and, let go at the top, it
    swims on over the waterfall (no lift over it since 2026-11-17). The band river keeps the pass
    over a topped waterfall until the salmon is back on the water; the original's levels pass it
    only while the salmon is as high (2026-11-18), which `salmons-levels-play.mjs` plays.
13. Mouse and touch ([design](../design/arcade-pointer-controller.md)): page P joins
    `salmons-falls` with touch emulation on. A finger held on the screen upstream of its salmon
    swims it to the waterfall's foot; dragged, then lifted, it stops steering (the current carries
    it down, and the lift is no tap); with ArrowUp held, taps on the screen are the salmon's jump and
    climb the waterfall (`climbed`; `08b-touch-over-the-waterfall.png`); with touch off, a mouse
    moved upstream of it, no button pressed, swims it there (the original's hover-to-move). Before
    the hover, a quick tap four cells across the river from the salmon (no key, the finger lifted
    at once) leaps it towards the tap: it carries the leap across, more than 120 px, where without
    the carry it would only drift down (2026-11-18).
14. Page F joins `salmons-sand` (its salmon starting just below the first sandbank): swimming up,
    it is grounded on the sand (`grounded`) and stays put with ArrowUp held; Space jumps it off
    (`jumped`) and it swims on upstream.
15. The rules' events are Flow events: page E's flow heard its `climbed`, page F's its `grounded`
    and `jumped` (each with `me`).

> **Since WS-B (2026-11-18)** the rooms play the original's catchers and one game a room (see
> [status/salmons](../status/salmons.md)): steps 16–19 below describe the old auto-hook, escape taps
> and random golden salmon and are re-recorded with WS-D's device changes. What to check instead:
> a fisherman's tap on the water (not J alone) casts the line there and the bobber (`lineX/lineY`)
> travels home, hooking the first salmon it passes and dragging it in (no escape); a caught player
> stays out until it presses Respawn and comes back as the class it picked; a bear's swipe catches
> a fisherman or a bear too; a salmon reaching the source ends the game for everyone (`gameWon`
> with the winner's name), the room takes no one new, and the winner rejoining a new room with its
> pass is golden there (cosmetic only).

16. Pages H (a fisherman) and G (a salmon) join `salmons-line` (the authored river, no bots; the
    salmon starts on a sandbank, held there, and the fisherman on the far bank, so the reel home is
    long enough to see and to break). G comes in
    with a winner's pass (`issuePass('salmons-line')`, seeded as its next join in session
    storage), so its salmon is golden: both pages list it as marked and draw it gold (read off
    `10-golden-salmon.png` and `11-golden-seen-by-fisherman.png` at its look's middle); G's flow
    heard `golden`.
17. H, who has not moved, presses J: the key-only cast aims at the nearest salmon and hooks it.
    Both pages draw the line (H's `12-the-line.png` has the line's 0xddddaa along the way from his
    hand to the salmon's middle, projected; H and G are stepped in turn, as the reel lands it in
    under a second), G's flow heard `hooked` (`me`, not `mine`); reeled in and landed (`caught`),
    the line is gone on both pages. H's fisherman shows "you catch Gil!" over him.
18. G's death screen: the flow shows `salmonsCaught`, the art's screen says "by Hal"; G clicks
    Salmon and Respawn (the probe's `screens.caught.buttons`), is back (`respawned`) and the screen
    goes. Page G2 (no pass) joins and draws its own salmon pink and G's golden. A click on G hooks
    it again, H leaves at once: the line breaks (`escaped`, heard on G) and is gone.
19. G leaves: G2's salmon stays pink (golden is the last game's winner, never passed on; no
    banner).
19b. Page W joins `salmons-win` (its salmon just below the source) and swims into it: `gameWon`
    for W (`winnerName` "Wyn"), the flow shows `salmonsWon`, the screen says "You Won!" and lays
    eggs (`14b-you-won.png`), and the room sends W a `winnerPass`. W swam the round, so "Next game
    in N" counts from 10 over the button (2026-11-26). Its "Join New Game" leaves for
    a new room (another seed) on the same page: a mark set on its window before the click is
    still there, the win screen is gone, no loading screen shows, and W's salmon is golden
    (`14c-joined-new-game.png`). No page error across the two rooms.
19c. Bloodstains (`GuiltyForever/Salmon-` PR #8): pages K (a bear on the bank) and Q (a salmon
    in open water just upstream, carried past him by the current) join `salmons-blood` (the
    authored river). K steps towards the water (its swipe lands a tile ahead of its last move) and taps J until it catches Q's salmon: both pages are sent one stain (the probe's `online.stains`) within 1 px of
    where the salmon was held out, and draw it (`online.art.blood.stains` 1; `14b-bloodstain.png`:
    at its place on the mirrored screen, under rocks, lips and bridges, since 2026-11-18).
    The red salmon and its trail are pinned by `check:salmons-art`, not here: these pages draw a
    river of the room's seed while the room plays the authored one.
19d. The bear wades (2026-11-25; `engine-layout` `salmonsArt/wade.ts`): pages WB (a bear) and WF
    (a fisherman) join `salmons-wade`, the original's level pinned to one seed (the band river's
    water stops a bear; this one's lets it in), from a snapshot whose config names it, so the
    room plays and the pages draw the river made in Node. The probe's `online.art.wading` (room
    id → `{ depth, tint, line, drawnUnder, pass }`: whether it is drawn half under, by its own
    programs (the code look, since T5), and whether through a pass, which the game puts on no
    body since 2026-11-27, so `pass` is always false) says how each wading character is drawn.
    The room stands
    WB's bear on a bank a cell and a half from the water: depth 0, not drawn under, and its fur at two heights up its middle
    (`14c-bear-on-the-bank.png`). WB's Left key walks it in (the screen's Left is across the
    river and up it): the depth, read every two frames, rises one way through at least three
    values to 1 in six to eleven readings (about 250 ms). Stood three cells into calm water:
    depth 1, drawn under by its own programs (no pass), under one of the water's tints, its waterline's ends over the
    look's middle and its lowest point under it; in `14d-bear-wades.png` the fur is fur above
    the line, and below it not fur as seen but fur once the tint is taken back out
    (`(seen − 0.75 · T) / 0.25`), and darker in every channel than the same water was in the
    bank's picture, before the bear stood in it (the riverbed's sand un-mixes to a brown too, so
    the colour alone would not tell the bear's lower half from a hole in it).
    The room stands WF's fisherman on the middle of a bridge's
    deck, over open water: his own page draws him by his code look and has no wading for him
    (`14e-fisherman-on-a-bridge.png`). Back on the bank the bear's depth falls the same way to 0
    and its look is not drawn under. No page error on either. On a runtime from before the wading
    the probe has no `wading` and the first verdict fails.
20. S0 clips: pages S (a salmon) and T (a bear) join `salmons-clips` (as `salmons-sand`) from a
    snapshot that registers three stub clips (S's with the room's own config, no generator, so it
    predicts the river the room plays; S swims down only to above the whirlpool below the sand) (`salmon_pink_swim_se`, `salmon_pink_swim_ne`,
    `salmon_pink_hop_se`, green 32 × 64 frames with their box, on a sheet in `editorArt`). The probe's
    `online.clips` (room id → `{ clipId, flipX }`) and `online.clipLog` (each change) say what is
    played (the mirrored screen, 2026-11-18): swimming downstream (screen south-east) is `swim_se`
    as drawn; swimming upstream (screen north-west) is `swim_ne` mirrored; grounded on the sand, `15-salmon-clip.png` has the clip standing on its feet, gold
    (the room's only salmon is golden) from the feet to 180 px up and not above (90 wide, the
    body's width); Space jumps it off: `hop_se` (the vertical twin, no `hop_ne`) once, then
    `swim_ne`. T's bear has no clips: no clip in its probe, and its code look (the bear sprite,
    brown fur at its middle) in `16-bear-code-look.png`.
20b. Eight facings and a clip-drawn catcher (2026-11-19; game-families §9 #28): pages X (a
    fisherman) and Y (a salmon on the sandbank across the water) join `salmons-catcher` (as
    `salmons-line`). Both boot a snapshot with two stub clips, `fisherman_walk_e` and
    `fisherman_walk_se`, and components as a project never re-uploaded may hold them: the
    fisherman's `characterClips` as exported before facings (it names none), the bear's taken out.
    Standing, the fisherman is drawn by one of his clips and not by his code look (the probe's
    `online.clips`). X walks straight right on the screen and page Y draws him by
    `fisherman_walk_e` as made, not the south-east clip (his block names no facings, so he takes
    the game's eight), straight left by the same clip mirrored; the way from the water is walked
    first, then part of the way back, so he never reaches the bank. The facing is read on Y, which
    draws him from the room's states: X predicts its own player on a river of the room's seed, not
    the authored one the room plays. X clicks on the salmon: the line's start is the hand on his
    clip's box (the probe's `online.art.hands[me]`: 14 px across, mirrored with the clip, and
    67.2 px up, the default hand on a 32 × 64 box drawn 56 wide), X has no code look, and
    `17-line-from-a-clip.png` has the line's 0xddddaa from that hand to the salmon. Landed, "you
    catch Yan!" rises over him (the probe's `online.art.floats[me]`;
    `18-catch-text-over-a-clip.png`). Page V (a bear, the same snapshot): its component names no
    clips, so the game's own names do (`bear_idle_se` in the probe's `clipLog`); that clip's frames
    no sheet packs, so its first frame never loads and the bear keeps its code look (the sprite;
    `19-bear-clip-not-loaded.png`), no clip counting as played.
21. No page sends the RGS anything; no page error.
22. The original art (the probe's `online.art`): page A draws its room's river in the old images
    (grass `> 100` centre tiles and edge tiles, `> 50` trees, one rock sprite per rock of the river
    its seed makes in Node, four whirlpool frames per pool, two face layers per waterfall, sand on
    the sandbanks), and its salmon (golden) as a rope through `salmon_golden`; page B its bear as
    the `bear` sprite, its claw streak showing on the press; page H its fisherman as the circle
    with a hand, and the line's colour 0xddddaa; page G2 its own salmon `salmon_pink` and G's
    `salmon_golden`. Last, the server shuts down: page A's river art is torn down (the probe's
    `fieldArt`: none drawn, and every container it made destroyed).
23. The leap (the original's, checked on page A right after its art): Space in open water lifts
    its salmon off the river and it curls (the probe's `online.art.looks[me]`: `lift` above 30 px,
    `curl` above 0.3; the top of a leap is 72 px), then it lands again (`lift` 0). The heights and
    the pose are pinned against the old game's numbers by `pnpm check:salmons-jump`.

The bots are bears with a brain that stands still, listed by count so the room is kept at 20
(not the config's own mix by shares): each room places them on its own river's
banks, so the hunt (`check:room-bots`') stays out of this test. Page A is its room's only salmon,
so it is golden and check 6 takes its colour as pink or gold. A salmon swimming in open water is
drawn under the water's tint (2026-11-18): check 6 reads its colour back through each of the
river's tints, and the golden checks (16, 19) take a swimming salmon's look as the golden texture
(the probe's `underwater`), since only a quarter of its gold shows. 101 verdicts.

Every page boots the snapshot's config, which names the generator, so every page draws the art,
and the pages of the authored-river rooms (E, F, G, H, K, P, Q, S, T, V, X, Y) draw a river of the
room's seed while the server plays the authored one: their verdicts read the room's state, not the
drawn river.

Screens: `01-salmon-at-the-sea.png`, `02-bear-on-its-bank.png`, `03-salmon-upstream.png`,
`04-bear-swipes.png`, `05-another-river.png`, `06-round-over.png`, `07-at-the-waterfall.png`,
`08-over-the-waterfall.png`, `08b-touch-over-the-waterfall.png`, `09-grounded.png`, `10-golden-salmon.png`,
`11-golden-seen-by-fisherman.png`, `12-the-line.png`, `13-landed.png`, `14-golden-passes-on.png`,
`14b-bloodstain.png`, `14c-bear-on-the-bank.png`, `14d-bear-wades.png`,
`14e-fisherman-on-a-bridge.png`, `15-salmon-clip.png`, `16-bear-code-look.png`,
`17-line-from-a-clip.png`, `18-catch-text-over-a-clip.png`, `19-bear-clip-not-loaded.png`.

## A character sheet made in the tool (`--sheet`)

```
node --experimental-strip-types --no-warnings --import ./scripts/ts-loader.mjs \
  scripts/playtest/salmons-play.mjs --runtime apps/lines/build --out .cache/salmons-sheet --sheet \
  [--netcode colyseus]
```

One room (page Z), instead of all the above, on the same runtime build. Its `salmon` class names a
character sheet, and the sheet is not written here: it is
`scripts/playtest/fixtures/salmons-tool-sheet.json`, the entry Invisible Characters' own edits
make of a Salmons config and the launcher's save stores (*Make this a sheet* on the class, the
prefix `salmon_sheet`, an added action `flop` on the room's `grounded`, its north-east clip named
in its cell as `sandbank_flop`). `pnpm --filter launcher-api check:art-scope` §14 makes that entry
with the tool, fails when the file differs (`-- --record-tool-sheet` re-records it), and publishes,
bakes and pulls the same project. The page boots the config with the sheet; the server is given
it normalized, which has none.

Seven verdicts: only the sheet's clips draw the salmon (`salmon_sheet_swim_*`; the game's own
`salmon_pink_*` are registered too); swimming upstream it plays `swim_ne` mirrored; grounded on
the sandbank heading upstream it plays `sandbank_flop`, the clip the cell names; Space hops it off
(`hop` once, then `swim`); swimming back down onto the sandbank it plays `salmon_sheet_flop_se`,
the clip found by name; nothing to the RGS; no page error. The stub art is one flat colour, so
which clip shows rests on the probe's clip log (`arcade.online.clipLog`), not on the screenshot
(`sheet-salmon-flop.png`).

## A rig and still images chosen in the tool (`--rig`)

```
node --experimental-strip-types --no-warnings --import ./scripts/ts-loader.mjs \
  scripts/playtest/salmons-play.mjs --runtime apps/lines/build --out .cache/salmons-rig --rig \
  [--netcode colyseus]
```

One room, on the same runtime build. Its two sheets are not written here: they are
`scripts/playtest/fixtures/salmons-tool-rig.json`, what Invisible Characters' own edits make of
a Salmons config (character pipeline C6b). The salmon's block is made a sheet and its source
changed to a rig, with the skin its `marked` variant names and the bone its hand follows. The
bear's bot is drawn as one image, with a walk that stands in from it and a swipe that has an
image of its own. `pnpm --filter launcher-api check:characters-tool` §16 makes both with the
tool and fails when the file differs (`-- --record-tool-rig` re-records it).

Nineteen verdicts, read from the probe (`arcade.online.rigs`, and `rig:<rig>/<animation>` lines
in `clipLog`): the salmon's rig mounted at the sheet's size, its swim mirrored swimming
north-west, its hop once on a jump, the golden salmon in its `marked` skin, and the bear as
still images (one frame on its place, another for a second on its swipe).

The last four are the wading on a rig (2026-11-25): page W's bear is of a class whose sheet
names the same rig (the owner's live bear is a rig), in `salmons-rig-wade`, the original's level
pinned as in check 19d. The room stands it on the bank (the rig mounted, no clip, depth 0, no
filter, the rig's colour at 40 and 130 px up its 180: `rig-bear-on-the-bank.png`), then in the
water (the depth rises as in 19d to 1, its line kept, but drawn as on land: no pass per body
since 2026-11-27, the owner's choice for the river's GPU cost, so `drawnUnder` and `pass` are
false and the rig's colour is at both heights: `rig-bear-wades.png`), then on the bank again. A
runtime that put the wading pass back on a rig fails the second of the four on its `pass` and
its pixels.

## A held catch (`--hold`)

```
node --experimental-strip-types --no-warnings --import ./scripts/ts-loader.mjs \
  scripts/playtest/salmons-play.mjs --runtime apps/lines/build --out .cache/salmons-hold --hold \
  [--netcode colyseus]
```

One room of two pages, instead of all the above, on the same runtime build: the bloodstain's room
(page K's bear spawns beside page Q's salmon), with `rejoinSeconds: 0` so a page that closes
leaves at once (a dropped player otherwise keeps its seat, and its hold, for up to 60 s). The salmon class names a sheet that is Salmons' own
block made a sheet (`sheetOfCharacterClips`) with its `caught` set to `play: 'hold'` (the plan's
§12.5). The catch clips (`salmon_pink_caught_se`/`_ne`, and the golden salmon's own, so it is drawn
as made) end on the one magenta frame of the run.

Five verdicts: K's bear catches Q's salmon (screen left and down at once, raw, so its swipe faces
the water, then J tapped); for 4.5 s after, with Q put out, K draws Q on the catch clip, magenta on
screen at 1.5, 3 and 4.5 s, and the clip log has no clip after the catch (`hold-caught.png`); once
Q's page closes, Q leaves the room and K draws it no more, with no magenta left (`hold-gone.png`);
no page error on K or Q. This room has no generator, so no art and no death screen: the respawn
ending (the room brings the player back) is held by `check:character-sheet` §9, not here. With
no hold (every other run here) a caught salmon that has a catch clip is hidden when the clip ends.

## A smooth turn (`--turn`)

```
node --experimental-strip-types --no-warnings --import ./scripts/ts-loader.mjs \
  scripts/playtest/salmons-play.mjs --runtime apps/lines/build --out .cache/salmons-turn --turn
```

Two rooms of the authored river, on the same runtime build, a salmon in open water (the lowest
band but one). Each sheet is put on its class's own character entry (a component is one
character). No Salmons reference config has the option: only these two rooms' configs. Both
sheets are saved `turn: {}`, as the owner's bear is: no fade, an isometric tilt of 8° about the
middle (design [character-pipeline §13](../design/character-pipeline.md)).

- **The clips' room** (pages T, U, G). The salmon's sheet is frame clips in eight facings,
  `view: { kind: 'isometric', facings: 8, turn: {} }`. Five clips of a stub sheet of their own
  (north round to south, each a body of its own colour with a white head and a black nose on its
  right, four frames of the one picture at 8 fps, in a Bounds box wider than the frame), the
  three western facings their twins mirrored. The bear beside it has the tool's still images and
  no `turn`.
- **The rig's room** (page V). The salmon's sheet is the tool's rig (a one-colour box, one
  animation for every facing, the western ones mirrored), the same `turn: {}`.

Pages T and V swim a reversal (down the screen, then up) and a circle clockwise on the screen,
one frame a step; V then swims back and forth over north and over south (its mirror flips).
Every frame is read from the probe (`arcade.online.clips[id].lean`, the look in
`arcade.online.turned[id]`, a rig's `arcade.online.rigs[id]`) and off the stage itself: the
sprites and rig views within 120 px of the player, their opacity, filters, the clip's cycle
frame and the rig's phase. Every frame of the reversal's way back is shot, one by one, and the
shots are READ: the body's colour of a clip; the middle, the size and the angle of the rig's box.

Twenty-seven verdicts:

- **Page T, the clips** (12). Its own mounted look at the sheet's box (90 × 135), upright and
  one picture standing; the bear a published clip with no `lean` and no such look. **No fade**:
  no `blend` on any frame, one sprite on the stage, alpha 1, no filter. Every frame leans,
  within ±8°. **At every change of picture the tilt swaps sides**: the frame before leans toward
  the turn, the change frame the other way, each within a frame's turn (and the 2° band) of 8°
  (5.2° to 8°): the picture changes where the drawn heading crosses the halfway point, with no
  wait there. The reversal passes through the facings in between, no faster than 6° a frame
  (360°/s); the circle shows all eight (back one facing at most twice, where the swim wavers on
  an edge by more than the band); within a picture the lean goes the way it turns, mirrored too,
  never back more than a frame's turn.
  The shots show one clip's colour, never a mix. **The cycle is kept**: the clip taken is on the
  frame the one left was on, and **keeps its time**: no frame is held past its 125 ms, a frame a
  change falls in too. The look's rotation and mirror are the frame's.
- **Page U** (1): the same salmon as another device draws it: one picture, within ±8°, the tilt
  swapping sides at each change, the cycle kept.
- **Page G, the golden salmon** (1): gold by its look's tint over the layer's glow, one sprite,
  within ±8°, gold in the shots.
- **Page V, the rig** (9). Mounted, upright and one view standing, no clip look made. No fade
  (one view, alpha 1, no filter, through four or more mirror flips). The same four lean and
  sweep verdicts as page T. **Its pivot is the middle**: in the shots the box's middle stays
  where it stands upright (within 2.5 px at 2×), the box is as large, and it stands at the lean
  the probe reads (within 1.5°). **Its phase moves on by one frame of the clock on every frame**,
  a change of picture and a mirror flip included: the swim never starts again.
- No page error on T, U, G and V (4).

The stubs cannot show whether a turn looks right on real art: that is judged on the strips
`scripts/playtest/character-turn-strip.mjs` draws (its `sweep` cases against the owner's sample).

The shots: `turn-clip-NN-…`, `turn-clip-NN-seq-<facing>-lean<degrees>.png` (the reversal frame by
frame), `turn-gold-…` the same for page G, `turn-rig-NN-seq-…` and `turn-rig-flip-NN-…`. The
readings are in `result.json` under `turn`.

## Zone art's trees (`--trees`)

```
node --experimental-strip-types --no-warnings --import ./scripts/ts-loader.mjs \
  scripts/playtest/salmons-play.mjs --runtime apps/lines/build --out .cache/salmons-trees --trees
```

One page (T) in a room of the game's own config, on the same runtime build. Its snapshot's
config holds `arcade.zoneArt['@trees']` as a publish stores it: a magenta 32 × 64 frame of a stub
sheet exported as a publish exports one, named in `characterArt`
([design/zone-art](../design/zone-art.md) "Scenery keys"). 4 verdicts:

- every tree of T's river is drawn with the trees' art (`regions()['zoneArt:@trees']` over 50)
  and none with a built-in `tree_N`;
- the rest of the river is drawn in the original images as without it (grass, one `rock_` per
  rock, four `whirlpool_` frames per pool, two faces per waterfall);
- the frame is on screen (`trees.png`, over 500 magenta pixels);
- no page error.

## The bridge as a prop component (`--bridge-component`)

```
node --experimental-strip-types --no-warnings --import ./scripts/ts-loader.mjs \
  scripts/playtest/salmons-play.mjs --runtime apps/lines/build --out .cache/salmons-bridge \
  --bridge-component
```

Pages BF (a fisherman) and BB (a bear) in a room of the original's level (the wading's, no bots).
Its bridges are drawn by the seed `bridgeProp`, since the code-drawn bridge is gone
([design/arcade-prop-components](../design/arcade-prop-components.md) §7 P5). The room stands the
bear under the first deck: the water row behind it, which a fisherman cannot stand in. It then
stands the fisherman on the near ramp, on the deck's middle and back on the bank. Each place is
screenshot (`bridge-under.png`, `bridge-ramp.png`, `bridge-deck.png`, `bridge-bank.png`), and the
probe's `online.bridges` (each zone's `occupied`, and the `stepOn` / `stepOff` fired, scoped to the
zone) is written to `bridge-triggers.json`. 8 verdicts:

- the pieces are published;
- the bear under the deck is on the ground and nothing is occupied or fired;
- on the ramp he is aloft, `bridge0` is occupied and its `stepOn` has fired once;
- on the deck nothing more fires;
- back on the bank `stepOff` fires;
- page BB, another device (sent his place packed, T7), reads him the same: occupied on the ramp
  and the deck, then `stepOn` and `stepOff`;
- the deck's planks are on screen round him on it;
- no page error.

## A painted bridge (`--bridge-art`)

```
node --experimental-strip-types --no-warnings --import ./scripts/ts-loader.mjs \
  scripts/playtest/salmons-play.mjs --runtime apps/lines/build --out .cache/salmons-bridge-art \
  --bridge-art
```

Page BA is a fisherman in the wading's level. Its bridges are drawn by a project copy of the seed
bridge, `myBridge`:
- Zone art's `component` source names the copy, and its collider is compiled into
  `arcade.online.props`, as a save does.
- Its deck cells are `myDeck`, a cyan frame of a stub sheet exported as a publish exports one.
- Its near ramp is 3 cells.

The room stands him 2½ cells off the deck's near end, then on the deck's middle. Each place is
screenshot (`bridge-art-near-ramp.png`, `bridge-art-deck.png`). 5 verdicts:

- the copy's pieces are published;
- 2½ cells off the near end he is on its ramp, aloft, with `bridge0` occupied. With a 2-cell ramp
  he would be on the ground;
- the deck is the copy's sprite: cyan round him on it;
- the slopes in view follow the ramps: the near one (3 cells) is 4 : 3 as wide as the far one
  (2), since a slope is as wide as its run plus a cell across it;
- no page error.

## Riverside trees as props (`--tree-prop`)

```
node --experimental-strip-types --no-warnings --import ./scripts/ts-loader.mjs \
  scripts/playtest/salmons-play.mjs --runtime apps/lines/build --out .cache/salmons-tree-prop \
  --tree-prop
```

Page TP is a fisherman in the wading's level. The game server's config draws `tree#` with the seed
`treeProp`: its trunk footprint is compiled into `arcade.online.props`. The page boots the wading's
own config, which has no trees. It plays and draws the room's trees, as a device whose config
differs does.

The room picks a trunk two or three cells from the water, with no other solid on his way past it
and no other tree within two cells. He is stood two cells in front of it and walks up the river
into it (ArrowUp). Then he is stood two cells behind it and walks down into it (ArrowDown). After
each walk he is stood with his foot against the trunk, on his side of it, along the depth's
diagonal, and the
page is screenshot (`tree-prop-front.png`, `tree-prop-behind.png`). 4 verdicts:

- the room grows its trees, each trunk solid to fishermen;
- walking into the trunk from the front and from behind, the room never has his foot in it (half
  a cell square at where he stands: a trunk stops the feet, not the 56×88 body). The slide carries
  him round it;
- in front of the trunk he is drawn over the tree, and behind it under it. This is read off the
  spawn layer's own order on the page's stage: his zIndex and child index against the tree's, both
  by their place raised with the ground (the level is upstream of a waterfall there);
- no page error.

## P8: a project bridge, live (owner + headless check)

The live check of [design/arcade-prop-components](../design/arcade-prop-components.md) §7 P8.
`salmons-play.mjs` runs its own room, so this one is played on the published link.

**Before it (in order):**

1. PR #1929 merged into `main`. Railway then redeploys the launcher, and the game server too
   (`/packages/engine-mechanics/**` and `/packages/game-config/**` are on its watch list,
   [INFRA](../INFRA.md)). No manual redeploy is needed. Check the game server's deploy finished
   before step 4: until it does, rooms play the old rule and send no `props`.
2. The runtime release from the merge is live, so the published link boots the new arcade runtime.

**The owner, on the live launcher:**

3. `/editor?view=components`: open **Bridge (prop)**, ⧉ **Duplicate** it into the Salmons project
   and save. Set the near ramp to **3** in the Prop card and change one piece of art (a plank
   colour is enough to see). Save again.
4. `/config` → Zone art → `bridge#`: **Drawn with: Component**, pick the copy. Save. The
   **Collider** row shows `ramp: { near: 3, far: 2 }` and the pinned version.
5. Publish Salmons.

**What to look for (owner's look and the headless check):**

- the published link boots; a room opens (`GET /rooms?game=salmons` lists it);
- the bridges draw the changed art, all three, with the near slope 3 cells long on the ground —
  note: until the seed's slope pieces follow the collider (design §7 P7, Known limitations), the
  *drawn* near slope stays 2 cells: the room plays 3, the art shows 2. Report it, don't fix it here;
- a Fisherman walks onto the near ramp a cell further out than before and rises to the deck,
  drawn on the planks, over them, not on the reflections;
- the deck dips on the step on and off (the seed's `stepOn` / `stepOff`);
- a Bear or a Salmon passes under, covered by the deck;
- a second device joins the same room without a "different versions" notice (the room's `props`
  adopted, P3);
- no page error.

**Rolling back:** set `bridge#` back to **Default** in `/config` and publish. The room then plays
today's bridge and its fingerprint is the pre-P2 one (`check:room-levels`).

## Zone art's rigs (`--zone-rig`)

```
node --experimental-strip-types --no-warnings --import ./scripts/ts-loader.mjs \
  scripts/playtest/salmons-play.mjs --runtime apps/lines/build --out .cache/salmons-zone-rig --zone-rig
```

One page (ZR) in a room of the game's own config, on the same runtime build. Its snapshot's config
holds `arcade.zoneArt['rock#']` and `['whirlpool#']` drawn by a stub rig
(`fixtures/zoneRigStubs.mjs`: one slot whose `blink` shows cyan, then yellow, every second),
exported as a publish exports a rig (`editorArt.spines`) and named in `characterArt`
([design/zone-art](../design/zone-art.md) §3). The page swims upstream until a piece of the rig is
in view, then rests. 4 verdicts:

- every rock and whirlpool of its river is drawn with the rig (`regions()['zoneArt:rock#']`,
  `['zoneArt:whirlpool#']`), and none with a built-in `rock_` or `whirlpool_`;
- the rest of the river is drawn in the original images as without it;
- the rig is on screen and plays: both of its drawings show over a second (`zone-rig.png`);
- no page error.

The room's river is another every run, so whether two pieces start apart is held in Node
(`check:salmons-art`), not here. Trees are never a rig: `zone-art-play.mjs --cost` measures why.

## A stall (`--stall`)

```
node --experimental-strip-types --no-warnings --import ./scripts/ts-loader.mjs \
  scripts/playtest/salmons-play.mjs --runtime apps/lines/build --out .cache/salmons-stall --stall
```

One page (ST), a salmon in a room of 20 (the bots), holding ArrowUp. Three times it blocks the
page's main thread for 2 s while the room keeps sending, lets the held messages land, and steps
one frame. The page's own `performance.now` and timers are the determinism probe's virtual clock,
so the block and the timings use the real clock, kept by an init script that also times every
`ws.onmessage` (`__NET_TASKS__`). It reads `online.net` (`states` recorded, times one was
`applied`; `online.ts` `recordState` / `applyState`), which a runtime from before 2026-11-27
lacks. 4 verdicts:

- 2 s of the room's states queue (≥ 30) and each is recorded as it lands;
- they are applied a handful of times, not once a state: the next frame applies the newest, and
  before it only an event about the own salmon applies one (a step's events follow its patch);
- the newest state agrees with the prediction (no correction; under `--netcode colyseus` the probe
  counts none, so only the place is tested), and at rest after it the own salmon is drawn within
  a step of the room's place (it drifts in the current);
- no page error.

`result.json` `stall` keeps each trial's message count and handler time and the catch-up frame's
time beside the next frame's.

## Fingers on a phone (`salmons-touch-play.mjs`)

```
node --experimental-strip-types --no-warnings --import ./scripts/ts-loader.mjs \
  scripts/playtest/salmons-touch-play.mjs --runtime apps/lines/build --out .cache/salmons-touch-play \
  [--netcode colyseus]
```

The touch schemes ([arcade-touch-controls](../design/arcade-touch-controls.md)), on the same
runtime build and a real game server on localhost: a 390 × 844 window with a phone's user agent
and touch. Touches go in through the browser's own input pipeline (`Input.dispatchTouchEvent`),
so its pan and its `pointercancel` take part as on a phone. The pages boot the config with the
schemes Salmons ships, NOT normalized (the normalizer drops them; a publish ships them). Every
`salmons-play.mjs` page boots a normalized config, so those pages play WITHOUT a scheme: the
pointer block alone.

Three rooms of the authored band river, 25 verdicts per netcode (`--netcode engine`, the default,
or `colyseus`):

- **The salmon** below a waterfall: the canvas is `touch-action: none`; a finger held and dragged
  about is never cancelled, and the salmon keeps swimming upstream for as long as it is down,
  past where the finger was put, until the waterfall stops it; lifted, it stops (the current
  carries it back) and the lift is no leap; a tap sets a heading it keeps with no finger down,
  and is its leap; a tap on itself stops it; taps upstream take it to the waterfall, climb it and
  carry it over the top (`salmon-hold.png`, `salmon-at-the-waterfall.png`,
  `salmon-over-the-waterfall.png`).
- **The fisherman** on a bank by a salmon on a sandbank: a tap on the salmon casts there and
  hooks it, does not walk him off his spot, and the salmon is reeled in and landed
  (`fisherman-cast.png`); a held, dragged finger walks him, never cancelled, and lifting stops
  him. The salmon's page presses Respawn on its death screen with a finger: it comes back, and
  that touch neither leaps nor leaves a heading (`salmon-respawned.png`).
- **The bear** on a bank: each tap swipes, a swipe catches the salmon the current carries past,
  and the taps do not walk it (`bear-swipe.png`); a held, dragged finger walks it, never
  cancelled, and lifting stops it.

Each page also reports no error. `--only salmon` (or `fisherman`, `bear`) plays one room and
prints its measures. `--repro` boots the same rooms WITHOUT the schemes and prints what a held
and a dragged finger do there (numbers only, no verdict): run it on a runtime built before
2026-11-21 to see the hold that stops. Exit 1 when a verdict fails; `result.json` in `--out`.

**By hand on a phone:** open the published link (or the snapshot in a runtime build) on a real
phone, or in a desktop browser's device mode with touch on. As a salmon: hold a finger upstream
and move it about; the salmon keeps swimming until you lift. Tap once across the river: it leaps
that way and keeps going with no finger down. Tap on the salmon: it stops. As a bear or a
fisherman (`rooms_character=bear` / `fisherman`, or the start menu): hold to walk, lift to stop;
a tap swipes, or casts where tapped. Get caught as a salmon and press Respawn with a finger: it
comes back and neither leaps nor swims off. The page must not scroll or zoom under the finger.
The live game plays the schemes only after the owner's upload
([status/salmons](../status/salmons.md), Owner steps).

## A tour of a river (`salmons-river-tour.mjs`)

```
node --experimental-strip-types --no-warnings --import ./scripts/ts-loader.mjs \
  scripts/playtest/salmons-river-tour.mjs --runtime apps/lines/build --out <dir> \
  [--seeds 1,4] [--original] [--chrome <exe>]
```

One page per seed, on the same runtime build and a real game server on localhost, on the level the
seed makes with `SALMONS_LEVELS` (`--original`: the original's level). It stands the page's salmon
below each waterfall, in the middle of each reach that runs across the screen's other diagonal and
at each sharp bend, and saves a screenshot of each (`<out>/<seed>-<stop>.png`). The screenshots are
for a person to look at: no verdict reads them. Then it climbs the level's tallest waterfall with
the keys.

Its verdicts: the page made the level the room's seed makes in Node; a cliff stands under every
waterfall; each stop is on water the page draws its salmon on; the tallest waterfall is climbed by
tapping Space and swum over; no page error. Exit 1 when one fails. The shape's rules over many
seeds are `pnpm check:salmons-course`'s, not this run's.

## A page on other levels than its room (`salmons-room-levels-play.mjs`)

```
node --experimental-strip-types --no-warnings --import ./scripts/ts-loader.mjs \
  scripts/playtest/salmons-room-levels-play.mjs --runtime apps/lines/build --out <dir> \
  [--chrome <exe>]
```

Owner, 2026-11-25: "changing the seed generates a new level, but does not update collisions"
([status/salmons](../status/salmons.md)). On the same runtime build and a real game server on
localhost. The room is given the PUBLISHED config (no `arcade.online.levels`: the original's
river) and the page the LIVE one (`SALMONS_LEVELS`), as a launcher link boots between a **Save
levels** in `/editor` and a Publish. Five pages, one after the other, 1280 × 720 at 2×, 29
verdicts; `result.json` also keeps what each page's probe said (`online.level`) and what its room's
state said.

- **`authoring`** (`ie_authoring=1`, as every launcher link): the page adopted the room's levels
  (`online.level.adopted`), names `river` and `waterfalls` as what differed, and made a level with
  the room's fingerprint; it predicts on the room's zones (`online.zones` are the room sim's), drew
  the room's rocks, whirlpools and waterfalls, and its own config's level of that seed is another
  river. The notice is over the top of the game, small, clear of the middle, and still there four
  seconds on (`authoring-notice.png`, the strip alone in `authoring-notice-detail.png`); a
  pointer on its words reaches the game under it; its ✕ takes it away and the game goes on
  (`authoring-dismissed.png`).
- **`player`** (no `ie_authoring`, the same drift): the same adoption, and no notice.
- **`equal`** (`ie_authoring=1`, the room's own config): nothing adopted, no notice.
- **`reverse`** (`ie_authoring=1`, the published config in a room of the live one): the winding
  river adopted, and the notice (`reverse-notice.png`).
- **`refused`** (`ie_authoring=1`): the room is made while the generator in the game server's
  process is another release's (one rock a pixel over). The page cannot make that level from the
  room's own levels: it stops on the error screen with Reload and the reason, shows no notice, and
  has left the room (`refused.png`).

Look at `authoring-notice.png` as well as the verdicts: whether the strip is small and readable
over the game is a picture. What is decided over many seeds and configs is `pnpm
check:room-levels`, not this run.

**By hand, once the change is live** (Owner steps in the status file): in the launcher with
Salmons active, `/editor` → the river screen → **Generated level** → change **Waterfalls** →
**Save levels**, and do not publish. Open the game from its launcher card: the notice names
"waterfalls", and the river on screen is the one the banks and waterfalls stop you at. Publish in
Game Maker and open it again once the old room has closed: no notice, and your waterfalls.

## Another room on the same page (`salmons-rejoin-play.mjs`)

```
node --experimental-strip-types --no-warnings --import ./scripts/ts-loader.mjs \
  scripts/playtest/salmons-rejoin-play.mjs --runtime apps/lines/build --out <dir> \
  [--chrome <exe>] [--netcode engine|colyseus] [--timing] [--baked]
```

Owner, 2026-11-25: "when I finish a game and click join new room, the game restarts from the
loading screen, I would expect to be in a room already" ([status/salmons](../status/salmons.md)).
On the same runtime build and a real game server on localhost: the exported game (`salmonsMap`,
random seeds) with a lobby one person starts (a countdown of 5 s) and no bots. 58 verdicts; play
both netcodes, and `jo` and `fay` once more with `--baked` (below).

- **`jo`** (a salmon) plays three games on ONE document. In each the room stands its salmon in
  the source (the server runs in the script's process; Space is tapped, since only a free salmon
  wins), the win screen says "You Won!" and the room sends a pass. "Join New Game" is clicked, and
  then, 12 verdicts a switch:
  - the page did not load again: a mark set on its window before the click is still there, and
    the tab has still loaded one document (each document counts itself in session storage);
  - it has left its room and is in another (the server's own record of both sessions), of
    another seed;
  - at once the flow shows `basegame` and `salmonsLobby` and neither `salmonsWon` nor `loading`,
    and the room's phase is `waiting` (`switch-N-at-once.png`);
  - that first frame's camera is on the own salmon where the NEW room has it (the river's foot),
    not where the old room's camera stood (the source);
  - the lobby's note reads "You are Jo, a Salmon" in a river of one, and the win animation is
    not drawn (`switch-N-lobby.png`);
  - the level made and drawn is the NEW room's: the probe's zones are the room sim's and are not
    the old room's, `online.level`'s fingerprints are the room's `levelHash`, and the art drew
    that level's rocks and whirlpools;
  - one river is drawn (`fieldArt.live` 1), so the old one went with its room;
  - nothing of the old game is held: no `gameWon` or `winnerPass` among the page's events and
    signals, one instance spawned, no winner, and the flow's `phase` variable is `waiting`;
  - the countdown ends, round 1 starts and the lobby and its countdown go;
  - its salmon is golden (the pass followed it): marked by the room, drawn with the golden
    texture;
  - ArrowUp swims it upstream, predicted (`engine`: the page's predictor counts corrections;
    `colyseus`: the probe names the netcode), the camera on it (`switch-N-round.png`).

  After each switch `result.json`'s `measures.held` has the page's JS heap after a collection, its
  display objects (on the stage, and alive in the heap), its GPU textures and its sockets alive:
  read them across the three, they are reported and not judged. Sockets alive that grow by one a
  switch mean each old session is still held by something.
- **`fay`** plays four switches that fail, one after the other on one page whose launch names
  no character (so only a kept join spares it the start menu): a join the server refuses (the
  page's matchmaking request is refused), a join that never answers (the win screen's button
  must read "Joining…" meanwhile: `joining.png`; the switch gives up after 12 s of the page's
  clock), something thrown in the swap (the flow's own hide), and art that does not load for
  the new room. Each must end with the page loaded again (one more document) and the person in
  a new room's lobby as they were ("You are Fay, a Salmon", its three classes to press; golden
  while the pass was not spent), no start menu, the kept join spent, and the reason on the
  console (`failed-<which>-end.png`). No page error in the room it ends in.
- **`--baked`** plays `jo` and `fay` (not `tim`) on pages with no `runtime=1`, as a standalone
  build boots: the failures above must end the same way where the error screen is never drawn.
  It needs a runtime with this game baked in, one netcode's:
  `--write-bundle apps/lines/src/baked-editor-bundle.json --netcode engine`, build with
  `PUBLIC_IE_FAMILIES=arcade`, copy `apps/lines/build` out, `git checkout` the bundle file (never
  commit it), and pass the copy as `--runtime`.
- **`tim`** runs on the real clock (no `ie_determinism`), three switches: `measures.switchMs`
  has, for each, the ms from the click to the first frame that shows the new room's lobby and to
  the first frame whose stage holds the river's art, how many frames that was, the frame time,
  when the join was asked and answered, what the flow showed at each change, and how many
  documents loaded (0). `timing-N-lobby.png` and `timing-N-art.png` are that page. A headless
  shell draws the river in software at about 3 frames a second, so read the frames, not the
  seconds: the waits are frames. `--timing` plays only this page (four switches) and takes any
  runtime: on a build that still reloads it reports `documents: 1` and the loading screen among
  what was shown.

**The next game by itself** (2026-11-26; 15 verdicts more). `jo` played each round (it taps
Space), so on each win screen "Next game in N" counts from 10 (8 or more when first read) over the
button, inside the 1280 × 720 window and clear of the title and the button (the probe's
`online.screens.won.boxes`; `win-count-landscape.png`). Switches 1 and 2 click while it counts:
the next frame the stage reads "Joining…" and no "Next game in". Switch 3 clicks nothing: the
count is seen at every second from 10 to 1, then "Joining…", then the next room. Joins are sent
1.5 s late while a win screen is watched (`__ptSlowJoins`), so what it shows meanwhile is read;
from the press the probe has no session, so the stage's texts are read instead. Then `ida` and
`al` play `salmons-pair` (no start before both are in): `ida` joins first and never touches the
game (the probe's `online.played` stays false), `al` (a 390 × 844 window) wins. `al`'s count runs
in portrait, clear of the title and the button (`win-count-portrait.png`); `ida`'s screen ("Al
won!!!") counts nothing (`win-idle.png`). `al`'s page is hidden while it counts (the page's
`document.visibilityState` reads `hidden` and `visibilitychange` fires): the count stops; 14 s
of both pages' frames later both are still in their room with their buttons as they were; shown
again, 4 s more, `al` still has not joined. Each button then joins at once ("Joining…", another
room). No page error on either.

Look at `switch-1-at-once.png` and `switch-1-lobby.png` as well as the verdicts: the first is the
first frame drawn after the swap, the second the lobby over the new river's art a moment later.

**By hand, once the change is live:** win a game (or lose one: the button then reads "Start New
Session"), press the button. The fish swims off, and the next thing on screen is the new river's
lobby, with no boot screen, no loading screen and no tap to start. Then do not press it: "Next
game in 10" counts over the button and the same happens at 0. A round in which you touched
nothing ends with no count; a tab you leave while it counts waits for you.

## The fisherman's hold and throw (`salmons-throw-play.mjs`)

```
node --experimental-strip-types --no-warnings --import ./scripts/ts-loader.mjs \
  scripts/playtest/salmons-throw-play.mjs --runtime apps/lines/build --out .cache/salmons-throw-play \
  [--only <room>]
```

A `hook` ability's `carry`, on the same runtime build (`PUBLIC_IE_FAMILIES=arcade pnpm --filter
lines build`) and a real game server on localhost. Every page boots the game its room plays (the
`salmonsRiver` generator, the original art, no bots). Each room has a fisherman's page (Hal) and a
salmon's page (Gil), 1280 × 720 at 2×. Screenshots and what each page's probe said go to `--out`;
`report.json` holds the verdicts. Exit 1 when a verdict fails.

Five rooms (`--only` plays one):

- `throw-water`: Hal clicks on Gil's salmon; the line hooks it and reels it into his hands. Both
  pages draw it there (held, on his place, out of the water), with no stain anywhere. Hal walks
  and it goes with him. Hal clicks on the water: it flies (in the air on both pages), lands, Gil's
  page shows its death screen "by Hal", and the one pool of blood is where it landed. Gil respawns
  and swims through the pool: red, and a trail on the water.
- `throw-land`: the same catch, thrown onto the bank. The pool is on the grass.
- `throw-drop`: Hal never throws. After the hold time the salmon is dropped at his feet and dies
  there.
- `throw-leave`: Hal's page closes while he holds. The salmon is dropped and dies.
- `throw-phone`: Hal on a phone (390 × 844, touch). A tap on the salmon casts, a tap on the bank
  (not a cast's target) throws there, and a held finger still walks him.

Look at the 2× screenshots as well as the verdicts: whether the blood reads as on top of the water
is a picture, not a number (`<room>-5-landed-fisherman.png`, `throw-water-6-trail-salmon.png`).
The rules themselves are `pnpm check:salmons-throw`; how the pools and the trail are layered is
`pnpm check:salmons-art`.

## What the gates already prove (not replayed here)

`pnpm check:room-bots`: the river is the seed's and the config validates clean; a salmon that steers
for the water's middle reaches the source and wins the round; the current carries a salmon down and
a bank pushes it back; a bear bot on its bank catches a salmon near the shore (and, on P10.16's band
river, never steps into the water); a bot fisherman casts only at a salmon in his sight that a
device there would be sent, after his reaction time and short of it on a long cast (2026-11-20), to
the side of a moving salmon by as far as it moved in his lag, and not again until his rest after a
cast is over (2026-11-20, later), while on the shipped level a salmon that keeps still 4 or 8 cells
off is hooked within 3 s, where a person's cast goes out at once and lands where it is aimed, and a
room replays its bots' casts from its seed; on the exported config (the original's levels) a
person's bear walks from its bank into the water and bear bots wade in; bots fill to `fillTo`, give
their place to a person and win only where the game lets them (`bots.canWin`); a seeded room replays exactly; nearby-only state over a real
server. `pnpm check:online-rules` replays
Salmons' recorded traces exactly (`packages/engine-mechanics/fixtures/salmons-traces.json`: the
climb, the sandbank, the line with a landing and an escape, the golden salmon), places each
bloodstain (a catch's, a landing's at the hook), keeps them through a round and to their cap, sends
them to every device and a late joiner over a real server, and holds a device's prediction against
a rock and the river to the room's. `pnpm check:salmon-bots` (13): a bot salmon plays through a
move and the jump button only, minds a bear or a line only after its reaction time and only one
its device would be sent and it sees, reaches the source and is sent home without a win, is
never stuck for long, and a bear bot swipes at one. `pnpm check:room-size` (15): a room by
shares is exactly full at every size from 3 to 100, who a join, a leave, a drop and a respawn
send away or let back, a bot's start, and test rooms on a real server (their size, the refusals,
never met by a public join, the cap). `scripts/room-load.mjs` fills a Salmons
room with 100 devices, or with fewer and bots (`--devices 5`), and `--warmup 25` measures past
the export's lobby (status P10.16 and P11.3, and status/salmons 2026-11-21, have the numbers). `pnpm check:salmons-levels`
plays the original's rules on its levels in a room: the speeds, the bank that stops a salmon's
centre at the water's edge, the re-grounding on sand (within 0.8 cells of a sand cell, every time
it comes down), bears in the water stopped by a waterfall, the bank limit and the ends, a
fisherman across a bridge (its row, its height, its slopes) and kept out of the water elsewhere,
and the spawns (the room's picks replay from its seed).

### Bears in the water, and no circle on an attack (2026-11-20, owner report)

Played in a headless page against an in-process game server on the exported config (lobby off),
both netcodes; throwaway probes, not a script here (`docs/status/salmons.md`, 2026-11-20 entry).

- **A bear in the water: PASS.** Keys and the pointer walk a person's bear from its bank into the
  water with no correction from the room, along the river (stopped only by rocks), under a bridge
  (drawn behind its posts) and across a sandbank; it stops 1.5 cells below a waterfall's line, as
  the original. It is drawn at its terrace's ground, untinted, and other devices draw it there.
  Bear bots wade in and catch. The swipe caught a salmon one cell ahead in 8 of 8 directions: it
  lands where the claw is drawn. Gated by `check:room-bots` ("as exported, a bear walks into the
  water").
- **No circle on an attack: PASS.** A person's swipe and cast, and a bot's, draw the claw streak
  and the line and the float text, and no circle. The circle the owner saw was the old flow's
  `salmonsSwipe` / `salmonsCast` placeholder, which the committed flow no longer has; it goes from
  the live game with the re-upload of `flow-v2.json` (Owner steps). Gated by `check:salmons-art`
  ("a press draws no circle").

### The bear's wading (2026-11-25)

`pnpm check:salmons-art` (53) holds what a browser cannot read exactly: the waterline's arc and
the line of a body at a depth, the 250 ms ease, who wades where on the original's level (a bear on
open water; not on a bank, a sandbank, a rock or the sea; not a fisherman on a bridge's deck, nor
a salmon), that a look on land has no filter and one in the water has one whose colour uniform is
`underTint`'s own matrix, one mount a player and a look, what is let go and when, a GPU that
refuses the pass, and the pass's place on the screen at four zooms and resolutions; and since T5
that a code look drawing its own water never takes the pass (it is told the line; refused, the
pass draws it), the salmon's step being `ColorMatrixFilter`'s fragment, and the bear's quad where
a `Sprite` puts it, trimmed or not.

## Known gaps

- The wading (2026-11-25): no verdict plays a bear drawn by a plain published clip (it does not
  wade: [status/salmons](../status/salmons.md), Open items), nor a bear that turns between two
  rigs in the water (held by `pnpm check:salmons-art`), nor a phone. The waterline's shape is
  read off the probe and two pixels, not measured: the gate pins the pass's own sums and holds
  them to `waterlineAt`.
- `salmons-touch-play.mjs` is Chromium's touch emulation: no real phone has played the schemes.
  It plays Salmons' two schemes only; the other presets (a target, a second finger, the
  on-screen button, the virtual stick) are held by `pnpm check:arcade-touch`, not in a browser.
- No browser verdict plays a room filled by shares, a bot salmon, or a test room (`room_size`):
  the scripts here list their bots by count. What a device shows as a bot salmon reaches the
  source (it vanishes and comes back by the sea) is read off the code.
- No verdict yet for the 2026-11-18 screens' contents (the death screen's name and Respawn, the win
  animation's eggs and button, the floating catch text, the line to the bobber):
  the probe reports them (`online.screens`, `online.art.looks`); the respawn, the bobber and the
  river list need WS-B's server. Next verdicts: page G caught by H shows `salmonsCaught` with
  `screens.caught.by` H's name; `online.art.floats` has H's "you catch G!"; page C's
  `screens.won.title`.
- The swimming salmon is
  drawn under the water's tint by a colour matrix, without the old client's displacement wobble
  (no verdict reads it; `check:salmons-jump` pins the threshold and the tint). The clip path is
  played with stub clips only: the bear's and fisherman's one-shots,
  the reel and the `caught` hold are pinned by `pnpm check:character-clips`, not in a browser.
- A device that joins, or comes near, after a hook does not draw that line (it knows of a line
  only from the room's `hooked`).
- A climb and a reel move a body on the server only: the own device sees them as a correction.
  So does passing over a waterfall once the salmon is as high as it, over a rock at half a cell, or
  out of a whirlpool's pull, and a leap's launch (its carried move is predicted after it).
- `salmons-play.mjs` checks only the band river's one-tap waterfalls; the height-8 climb and its
  pose are in `salmons-levels-play.mjs`. Next verdict idea: at a waterfall of height 3 or more,
  `online.art.looks[me].lift` steps up by 2.4 × 24 px a tap.
- A device that closed stays in the room for its reconnection window and is still drawn there
  (seen in `14-golden-passes-on.png`).
- On the band river (P10.16) salmon are kept off the banks by a push, not a wall. On the original's
  levels a bank is a wall, but a salmon pressed into it slides along it where the original's stops
  dead (the engine's solids move x then y).
- A fisherman's bridge (its row and its height) is the server's: its own device sees it as a
  correction. He is drawn on the deck since 2026-11-26 (the probe's `drawn` has `aloft` 144 there).
