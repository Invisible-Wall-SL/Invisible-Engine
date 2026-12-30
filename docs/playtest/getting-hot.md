# Playtest — Getting Hot (the partner's collector bonus, partner game 8)

Getting Hot is our reskin of the partner's Fortune Vault Force 5: a 5×3 lines game. Coins land on
reels 1, 2, 4 and 5 and collectors on reel 3. The collector bonus has four enhancements (Expand,
Boost, Multiply, Respin) and a super bonus (Force 5). The partner's server owns every outcome; we
build the client. Plan: [hold-and-win-enhancements.md](../design/hold-and-win-enhancements.md)
(Phase 14). Status: [status/hold-and-win.md](../status/hold-and-win.md).

This playbook covers the beats Phase 14b presents. 14e extends it with the real project, its art
and the first launch against the partner's server.

## Launch (local, no production data)

Three processes, each on its own free port:

1. **The partner-wire mock** (14d): `PORT=<rgs> SEED=7 node scripts/mock-rgs-server-holdandwin-partner.mjs`.
   On the Invisible Test Server the same mock deals any project whose Game Config marks the
   partner's collector game (`holdAndWin.enhancements`, which **Lines game: collector +
   enhancements** sets) — no env var.
2. **A `/api/editor/runtime` stub** answering `{doc, config, assetBase, name}` with CORS `*`.
   Easiest: serve what Game Maker's **Lines game: collector + enhancements** scaffolds — run
   `scaffoldProject(client, key, {holdAndWinJackpots: 'on', holdAndWinBase: 'enhancements'})`
   (`apps/launcher-api/src/lib/server/projectScaffold.ts`) over an in-memory R2, as
   `check:add-bonus-mode` does, and serve its layout as `doc`, its Game Config as `config`, its
   flow as `flowV2` and its symbols doc's `symbols` as `symbols.map`. That is the game a new
   project plays: the dials on the Enhancements screen (shown by the starter Flow), the HUD's ANTE
   switch, and the coin and collector on placeholder art. Or by hand:
   - `config`: a 5×3 Hold and Win Game Config. COIN (`coin` + `jackpot`) goes on reels 0, 1, 3
     and 4, COLLECT (`collector`, `instantCollectInBaseGame`) on reel 2, plus BLANK.
     `stickiness: 'collectorsOnly'` and `enhancements: true`, with no `expansion`: Game Maker's
     template authors none, and an `expansion` hides a board built too short (2026-11-13). Line
     symbols are the facade's names for PIC1–PIC9 (`H1`–`H5`, `L1`–`L3`, `L5`).
   - `doc`: `holdAndWinReferenceLayout(HOLD_AND_WIN_BOARD, { maxRows: 5, potIds: [], enhancements: true })`.
     The option adds the Enhancements screen (four Enhancement Dials, the collectors' total) and
     the two banner screens. Leave it out to see the coded dials.
3. **`apps/lines`** on Vite with `PUBLIC_RGS_TRANSPORT=play4fun`.

In a sandbox with no route to `use.typekit.net` the game never creates its canvas (it waits on the
web font script). Answer that request yourself, e.g. Playwright
`page.route(/typekit/, r => r.fulfill({contentType: 'application/javascript', body: 'window.Typekit={config:{fn:[]},load(){}}'}))`.
On a Vite dev server, poll for `loaded` in real time: the first module load is not a frame.

Then open
`http://localhost:<vite>/?runtime=1&project=gettinghot&k=x&editorDocBase=http://localhost:<stub>&rgs_url=localhost:<rgs>&sessionID=<sid>&ie_authoring=1`.
Add `&ie_determinism=7` to step frames from a harness (the `__IE_DETERMINISM__` API that
`scripts/playtest/sample-play.mjs` drives).

## Forcing a beat

`POST http://localhost:<rgs>/force?sid=<sid>&beat=<tokens>` before the spin, or
`play.context = "force:<tokens>"`. The tokens are 14d's:

- `enhancements:<bits>`: five bits in this order: expand, boost, powerFive, multiply, respin.
- `boostHit` and `multiplyHit`: each needs its bit (or Force 5). They hit on the first respin.
- `superBonus`: Force 5, which is `enhancements:00100`. The partner's bonus table lists Force 5
  alone, never mixed with the other four bits. As on their server, it arrives through a surprise
  trigger (`surpriseTrigger {state: 4}`).
- `twoCollectors`, `trigger`, `baseCollect`; `baseCollect,twoCollectors` is a base collect into two collectors.
- `jackpot:<TIER>` (MINI, MINOR, MAJOR, GRAND): a jackpot coin of that tier in the trigger run, e.g.
  `trigger,jackpot:GRAND`.
- `surprise`: a surprise trigger, as in the partner's real round. The dealt board has no coin and no
  collector. After it, `surpriseTrigger {state}` and the added coins and collector top it up into
  the bonus. `surprise,enhancements:10000` is that round's Expand bonus.

- `ENHANCEMENT_VALUES=1` on the standalone mock deals Boost and Multiply from the template's table
  (Boost 1, 3, 6, 10 × the bet; Multiply ×2–×5), Force 5 included, as the test server does for a
  project whose Game Config lists `holdAndWin.enhancementValues`. Without it the mock keeps its
  own tables (Boost 1–5; Force 5 up to 10 and ×10).
- `roll:<none|add|x2…x5>`: the collector roll's stop on the first respin, one token per collector
  in board order (`trigger,twoCollectors,roll:add,roll:x5`). Refused when the game has no roll
  table. The standalone mock takes the table from `COLLECTOR_ROLL=1` (a starter table) or
  `COLLECTOR_ROLL='<json>'`; the test server takes the project's `holdAndWin.collectorRoll`. A
  forced multiplier also lands a cash coin, since a multiplier needs one.

## Scenarios

### S1 — Base collect (`baseCollect`)

- **Expect:** each coin flies into the collector on reel 3, whose label counts up from $0.00 to
  the total the server gave it (`collectWindow`'s `COLLECT_<cents>`) and keeps it until the next spin.
  Then an "INSTANT WIN" banner with the amount. The HUD win equals the round's `gameEnd` win. No
  bonus.

### S1b — Base collect into two collectors (`baseCollect,twoCollectors`)

- **Expect:** each coin flies into BOTH collectors at once (one head each), and each collector's
  label climbs by the coin's full value and ends on its own server total. The banner reads
  "×2" and the sum.

### S2 — Trigger, Boost + Multiply hits (`enhancements:01010,boostHit,multiplyHit`)

- **Expect, at entry:**
  - The bonus board opens with the collector(s) on reel 3. The trigger spin's coins **stay on
    their seats**.
  - The Boost and Multiply dials light one after the other. Expand and Respin stay dim.
  - "BOOST · MULTIPLY ACTIVE" holds.
  - The entry collect flies the trigger coins into the collector, whose label climbs, and the
    coins clear.
- **Expect, on the first respin (the dial roll; the layout has the Dial roll screen):**
  - As the board starts spinning, the names on the Boost and Multiply dials give way to a strip of
    text running downward, streaked: X, "+$1.00", "+$3.00", "+$6.00", "+$10.00" on Boost; X, "×2"
    to "×5" on Multiply. Expand and Respin stay dim and still.
  - After the coin lands the Boost strip slows, overshoots a little and rests on "+$n.nn". The
    dial turns to its bright hit look with the same text, and a beam flies from it to the landing
    coin. The coin plays Coin enhance, its label shows "+$n.nn" for half a second (it pops), then
    counts up. Multiply keeps rolling meanwhile.
  - Then Multiply stops on "×n" the same way: the dial, the beam, the coin, the count.
  - Then the collect takes the coin's new value. Both dials keep their hit look.
- **Expect, later respins:** both dials go back to gold and roll again. A miss stops on a small
  red X, then the dial shows its red miss look (the large X) and keeps it until the next respin.
- **Expect, the template's two placed rolls (`place: here`, 2026-12-30):** the same strips, each
  drawn by its own Dial Roll over its dial. Moved inside a dial that is offset, scaled and
  rotated, each strip sits in that dial's space and turns with it. A Dial Roll on `both` inside
  the Boost dial rolls Boost; one inside the Expand dial draws nothing. With the old single Dial
  Roll still on its screen as well, only the placed rolls draw: no second strip on the dial.
  A placed roll keeps its stop (value or X) in its window until the next respin rolls it, and is
  empty again once the bonus closes.
- **Expect, Boost only (`enhancements:01000,boostHit`):** the Multiply roll never shows and its
  dial stays dim.
- **Expect, a layout without the Dial roll screen:** no strip. The dial flashes "+$n.nn" / "×n"
  while its beam flies and goes back to its name; a miss shows the X for a beat.
- **Money:** the collector's label after the respin is its total before + (coin + boost) × factor.
- **Expect, throughout:** the board stays **3 rows**, with no locked rows drawn.

### S3 — Expand (`enhancements:10000`)

- **Expect:** "EXPAND ACTIVE", then "ROW UNLOCKED · 4 ROWS" while the 4th row's locked cells fade
  open. Respins land in 4 rows. The 5th row is never drawn.
- **Expect, on every respin:** the 4th row's cells roll with the other rows, then land. A coin that
  appears there only as it sticks, with no roll, is a board built to the grid's 3 rows.

### S4 — Force 5 (`enhancements:00100,superBonus`)

- **Expect:**
  - "SUPER BONUS" (large), then all four dials light.
  - "ROW UNLOCKED · 5 ROWS": the board opens 5×5, and all 25 cells roll on each respin.
  - The counter starts at 5.
  - Boost and Multiply roll on every respin, as in S2; Expand and Respin are lit and still.
  - Expect a long feature: up to five collectors, each collecting every coin.

### S5 — Two collectors (`trigger,twoCollectors`)

- **Expect:** both collectors take every coin at entry and on each respin: each coin flies into the
  first collector, then into the second. Each label climbs on its own. The collectors' total readout climbs as each coin lands.

### S5b — Collector roll, optional (`trigger,roll:add` · `trigger,roll:x5` · `trigger,roll:none` · `trigger,twoCollectors,roll:add,roll:x5`)

Off by default: no template has it. Needs a roll table (see Forcing a beat) and the **Collector
roll** screen in the layout.

- **Expect:** a small text window appears over each held collector as the respin starts and its
  labels run downward, streaked, while the board spins. After the board lands it slows and stops
  with a small overshoot. `roll:add`: "+$1.00" turns green and pops, the collector's label counts
  up by it, the window fades. `roll:x5`: "×5" stays up while the coin flies in, and the collector
  grows by five times the coin. `roll:none`: an empty window dims and fades; coins count once.
  Two collectors stop one after the other. No dial reads Boost or Multiply.
- **Money:** each collector's label equals the wire's `collect.pay` after every respin.

### S6 — Respin (`enhancements:00001`)

- **Expect:** "RESPIN ACTIVE", and the counter starts (and resets) at 4.

### S7 — A jackpot coin (any trigger; one turns up within a few rounds)

- **Expect:** when a collector gathers a jackpot coin, the coin lights with a small banner naming
  its tier and amount. It is presentation only: the collector's value already holds it.

### S8 — A buy over the ante (needs the HUD's ante switch and the three bet modes of 14c)

- Ante on → buy either option → play the whole round. **Expect:** the switch stays lit through it,
  and afterwards the stake reads 5× and the next spin posts `bet [1, …]`.
- Ante off → buy → next spin `bet [0, …]`.
- Mock with `DISABLED_OPTIONS=3`, ante on → Bonus Buy. **Expect:** the toast, the board kept, the
  switch still lit, the next spin `bet [1, …]`.

### S9 — Surprise trigger (`surprise,enhancements:10000`)

- **Expect, base game:**
  - The reels stop on a board with no coin and no collector.
  - Then "SURPRISE!" holds while the server's coins and the collector on reel 3 drop onto their
    cells one by one, each playing Coin top-up (unauthored: Land).
  - The Flow cue `respinTopUp` fires once, with the cells and the server's `state` (16).
- **Expect, at entry:**
  - The bonus opens WITH the dropped collector, with the dropped coins carried on their seats.
  - The entry collect flies them in, and the collector's label and the COLLECTOR readout end on
    their sum.
  - Then Expand opens its row as in S3.
- **Expect, every respin:** a collector keeps its seat. A respin where nothing lands just counts
  down.
- With `superBonus` instead: the same drop-in, then SUPER BONUS and a 5×5 board whose two new rows
  open on top (with the template's **Rows added: Above the board**).

## Every round

- 0 console errors other than the stub config's known "no entry in the symbol map" for COIN and
  COLLECT (no Symbols doc). No "Missing handler" error.
- Balance after = before − stake + `gameEnd` win.

## Played (2026-12-30, placed rolls, branch `claude/project-thread-37elvp`)

Frame-stepped (`ie_determinism=7`) in Playwright's Chromium on SwiftShader, 1280×720, against the
partner-wire mock (`SEED=7 ENHANCEMENT_VALUES=1`) and Game Maker's collector + enhancements
scaffold, its layout changed per run by the stub. S2 on: the template as scaffolded (two placed
rolls on the Dial roll screen); a layout with the rolls inside a moved, scaled and rotated Boost
and Multiply dial, over a rectangle standing in for the cube face, the Boost roll on `both`, the
Multiply roll slanted, and a stray roll inside Expand; the same with the old single Dial Roll
kept; the old single Dial Roll alone. And `enhancements:01000,boostHit` on the nested layout.
Seen: each strip rolls on its face and turns with its dial, Boost stops on "+$3.00" and the dial
takes its hit look and fires its beam while Multiply still rolls, then "×5"; a miss lands a red X
on the face, then the dial's miss look; Expand's stray roll and an unlit Multiply draw nothing;
the dial never draws a second strip. 0 page errors; console: the blocked web font and one 404.
Not played: portrait, Force 5, a slam, a roll riding a rig slot, a resume, turbo.

## Played (2026-12-28, dial roll, branch `claude/project-thread-37elvp`)

Frame-stepped (`ie_determinism=7`) in Playwright's Chromium on SwiftShader, against the
partner-wire mock (`SEED=7 ENHANCEMENT_VALUES=1`) and Game Maker's collector + enhancements
scaffold served as a full runtime bundle. S2 in landscape 1280×720 and portrait 540×960, S4
(Force 5), S2 with a slam every two seconds, and S2 on the same layout without the Dial roll
screen. Seen: both dials roll, Boost stops and hits, then Multiply; hits and misses hold until
the next respin; a $10.00 collector took a $20.00 coin boosted by $1.00 and doubled and read
$52.00. 0 console errors apart from the blocked web font and the stub's missing `_boot/boot.json`.
Not played: a resume mid-feature, turbo, the real partner server.

## Played (2026-11-13, surprise trigger, branches `claude/gh-surprise-trigger-real-round` + `claude/gh-partner-mock-real-round`)

S9 was played on the real clock in the headless shell against the partner-wire mock (seed 7), with
the collector + enhancements template. The reels stopped on a board with nothing on it. Four coins
and the collector dropped in under "SURPRISE!". The bonus opened with the collector and carried
coins, and the entry collect made it $10.00 (4 + 1 + 5). 0 console errors apart from the stub's
symbol map. Frames: the session notes folder, `surprise-trigger-screens/`.

## Played (2026-11-09, Phase 14b, branch `hold-and-win/14b-collector-respin-presentation`)

S1–S7 were played frame-stepped in the GPU headless shell against the partner-wire mock, seed 7.
S1–S6 settled with 0 errors. S4 played all 56 respin requests; with five collectors each respin
takes about 5.5 s (Open items: pacing). The jackpot-coin beat showed as a MAJOR coin in a Force 5
entry collect.

## Played (2026-11-10, collect and hit visuals, branch `claude/hw-collect-visuals-03a848`)

Frame-stepped in the GPU headless shell against the partner-wire mock, seed 7: S1, S1b, S5
(`trigger,twoCollectors,enhancements:00001`), Multiply (`enhancements:00010,multiplyHit`) and
Boost (`enhancements:01000,boostHit`). Every round: balance after = before − stake + win; both
collectors ended on the server's totals (base $4.00 each, bonus $58.00 each). Screenshots: the
session notes folder, `hw-collect-visuals-screens/`.
