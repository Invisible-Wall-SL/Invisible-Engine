# Hold and Win — collector bonus with random enhancements (plan, Phase 14)

> Status: [docs/status/hold-and-win.md](../status/hold-and-win.md) (Phase 14) · Parent design:
> [hold-and-win.md](hold-and-win.md) · Asked for 2026-11-08 by the owner. Owner agent:
> `hold-and-win-games` (the second respin mode, buy routing and the overlay side are `bonus-games`).

**On the partner's server** (their word, 2026-11-09): the game is named **Getting Hot**, game id
**8**. Their CDN alias is the name without spaces, `GettingHot`, so the launcher card must be named
"Getting Hot" for deliveries to find it (or the launch link passes `&alias=GettingHot`).

## Scope: their math, our client

As for every game we ship, **the partner's server owns the math and every outcome**, and our
client talks to it through the Play4Fun translator. The first draft of this plan wrongly treated
the math as ours; this section corrects it. Getting Hot is their proven Fortune Vault
Force 5 game: same math, same server logic, same wire. **We build the client:** it must read their
wire exactly and present it with our own art, names and theme. We copy no art or names
("Gold Strike", "Force 5", "Power Roll" stay theirs).

So the work is, in order of importance:

1. **Read their wire.** Map the captured events
   ([play4fun-collector-respin-capture.md](../reference/play4fun-collector-respin-capture.md)) into
   our engine's book events in the facade. For this game this is Phase 10.
2. **Show it.** The beats, parts and art for what is new to our engine (§4, slice 14b).
3. **Author and test without their server.** Our mock only has to speak their wire with
   plausible rounds; its numbers are pacing, not math.

Every config field in §3.1–§3.4 below that sets a rate, a weight or a table is therefore **mock
pacing only**: it shapes the rounds our mock deals for authoring and tests, never what a player
gets. The partner's server decides those.

## Why this exists

The owner wants a game that plays like the partner's own **Fortune Vault Force 5** (EAGaming /
Play4Fun), with our own art, names and theme, on the partner's server as game 8.

About 70% of that game's presentation already exists in our Hold and Win kind. This plan builds
the rest: four random enhancements, two trigger rules, a symbol top-up before the feature, and an
ante and buys that change the reels. Every new path is gated on a new, sparse config field. Its
absence leaves every current game byte-identical.

## 1. The reference game's rules (read 2026-11-08 from its in-game info pages)

- **Base game:** 5×3, 5 fixed lines, 9 paying symbols (×3 / ×4 / ×5).
- **Coin** lands on reels 1, 2, 4 and 5 only. It carries a cash value or a jackpot label (MINI,
  MINOR, MAJOR, GRAND at 25× / 50× / 150× / 1000× the total bet, all fixed).
- **Collector** ("Gold Strike") lands on reel 3 only.
- **Collect:** a collector on reel 3 with any coin in view pays every coin at once (base game).
- **Bonus** ("Gold Strike Bonus"):
  - Triggered by **3+ coins or collectors on adjacent reels, anywhere** (reels 3–4–5 triggered in
    the capture).
  - **More coins and collectors can be added** before the feature starts.
  - **Only the collectors stay.** A collector in the trigger spin first collects the coins in view;
    the bonus board then opens with just the collector(s), carrying that total. Every other cell is
    blank.
  - 3 respins. Any new coin or collector resets them to 3. **Coins do not stick:** each respin the
    collectors in view gather the new coins, which then vanish. Collectors land on reel 3 only and
    each keeps its own total. The bonus pays the sum of the collectors.
  - It always starts with **at least one** of four enhancements, drawn at random:
    - **Expand:** one more row, so the board is 4×5.
    - **Boost:** each respin may add 1–5× the total bet to one cash value in view.
    - **Multiply:** each respin may multiply one cash value in view by 2–5×.
    - **Respin:** the counter starts and resets at 4.
  - Boost and Multiply do not hit on every respin; a miss shows an **X** on the indicator.
  - It ends when the respins run out and pays the total collected.
- **Super bonus** ("Force 5"): a collector landing on reel 3 has a **random chance** to start it.
  It plays like the bonus, but with 5 respins (reset to 5) and **all four enhancements on, each
  stronger**: the grid can grow to a full 5×5, and boosts and multipliers go higher (the game's
  web page; exact values not read).
- **Ante** ("Power Roll", operator dependent): a toggle costing 5× the bet. While it is on, **only
  collectors and coins land** (blanks elsewhere). Coin values stay multiples of the base bet.
- **Buy** (two options, read 2026-11-09): **Center Coin** at 50× the bet deals the ante's coin-only
  reels with a collector guaranteed on reel 3; **Gold Strike** at 100× buys the bonus. There is no
  super-bonus buy.
- **Indicators:** four dials above the reels, one per enhancement, lit when active.
- **The wire** of all of this, captured 2026-11-09:
  [play4fun-collector-respin-capture.md](../reference/play4fun-collector-respin-capture.md).

## 2. What we already have (config only, no code)

| Their mechanic                                                    | Ours                                                                                                                                                      |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lines base game, paytable                                         | `lines` base, `paylines`, `paytable`                                                                                                                      |
| Coins on 4 reels, cash + 4 fixed jackpots                         | `holdAndWin.coins[].reels`, `jackpots`                                                                                                                    |
| Collector on reel 3 only                                          | `specials.collector.reels: [2]`, `landsInBaseGame`                                                                                                        |
| Base-game collect                                                 | `specials.collector.instantCollectInBaseGame`                                                                                                             |
| Collector collecting in the respins                               | `specials.collector.collects: 'perRespin'`                                                                                                                |
| Collectors stick, coins are gathered, 3 respins, any-symbol reset | `stickiness: 'collectorsOnly'`, `respins {start: 3, reset: 'anySpecial'}` (14c checks that our `collectorsOnly` opens the board with only the collectors) |
| A second bonus with 5 respins                                     | a second respin mode (`GameModeDecl.holdAndWin`, bonus-games), own `respins`                                                                              |
| The bonus buy (100×)                                              | `coinOverlay.trigger` buy route `{betMode, mode, guaranteed}`                                                                                             |
| The Center Coin buy (50×)                                         | a buy bet mode dealing its own strips (14e) with reel 3 all collectors                                                                                    |
| The ante's price and toggle                                       | a bet mode with `presentation.kind: 'ante'`                                                                                                               |
| Art, dials, jackpot bar, counter                                  | Scene Editor + skinnable parts (Phase 12c), Symbols, Win Text                                                                                             |

## 3. What we build

### 3.1 Trigger rules (14a)

Two rules beside `count` and `pattern` in `HoldAndWinTrigger` (and as routes in
`coinOverlay.ts`, so a second mode can use them):

```ts
/** N+ symbols of `roles` on adjacent reels, anywhere on the board (a reel counts when it shows at
 *  least one; a reel with none breaks the run). */
run?: { min: number; roles: HoldAndWinSymbolRole[] };
/** A server-side chance, rolled only when `role` lands on one of `reels`. */
chance?: { role: HoldAndWinSymbolRole; reels?: number[]; rate: number; name?: string };
```

- **`run`** gets a predicate, a forced placer (`satisfyTrigger`), a cause and a validator check
  (`min ≤ numReels`; every role reachable on the reels it needs). Mock: `mock-holdandwin-engine.mjs`
  around `countTriggered` / `patternTriggered` and the cause order in `playBase`.
- **`chance`** replaces the hard-coded `RANDOM_METRE_RATE` pattern for this case: the roll moves
  **after** the deal (it needs the dealt board), and it fires only when the role landed. Its
  `rate` is math, so it lives in Game Config. It emits the existing `randomMetreTrigger` shape
  with a `chance` cause, so the current presentation (`presentRandomMetreTrigger`) works unchanged.
- New `HoldAndWinCause` values `run` and `chance` (`engine-game/src/game/holdAndWin.ts`).

### 3.2 Top-up before the feature (14b)

```ts
/** On a trigger, the server may add symbols to blank cells before the board locks. */
topUp?: { rate: number; count: WeightedValue[]; roles: HoldAndWinSymbolRole[] };
```

- Mock: after the trigger is decided and before `holdAndWinTrigger`, roll `rate`; place `count`
  symbols of `roles` on empty cells their reels allow. New event `featureTopUp {cells}` (each
  `{reel, row, symbol, value?}`), so the client knows which cells are new (Lucky Spin does not).
- Runtime: a beat that drops each added symbol onto the base board (`coinStick`), then the
  usual trigger. Coded default first; a flow event `featureTopUp` and a Win Text line.
- The added symbols count in the trigger's `cells` and in the respin board seed.

### 3.3 Entry enhancements (14c engine, 14d presentation)

```ts
enhancements?: {
	/** Each enhancement the feature can draw, with its weight in the draw. */
	pool: Enhancement[];
	/** `atLeastOne` — draw 1..pool.length, never zero (weights per count); `all` — every one. */
	draw: { type: 'atLeastOne'; counts: WeightedValue[] } | { type: 'all' };
};
type Enhancement =
	| { kind: 'extraRow'; weight: number; rows: number } // opens rows at entry (needs `expansion`); 1 = 4×5, 2 = 5×5
	| { kind: 'extraRespins'; weight: number; start: number } // the counter starts and resets here
	| { kind: 'boost'; weight: number; hitRate: number; values: WeightedValue[] } // × total bet
	| { kind: 'multiply'; weight: number; hitRate: number; values: WeightedValue[] }; // factors
```

The super bonus is the same block with `draw: {type: 'all'}` and its own, stronger values
(`extraRow.rows: 2`, higher boost and multiply tables) in its own respin mode.

**Follow the partner's shapes where we now know them** (capture 2026-11-09): the drawn set as five
0/1 flags (`boostsAwarded`, repeated per respin as `boostsEnabled`), a multiply miss as
`multiplier {multiplier: "X"}` and a hit as `[{reel, row, startingPay, multiplier}]`, applied to a
coin as it lands, before the collect. The mock's new events should carry the same fields, so Phase
10's facade mapping for this game is a rename, not a redesign.

- **Wire.** `holdAndWinTrigger.context.enhancements: string[]` (the drawn kinds), beside
  `activeModifiers`. The respin counter's start is already carried by `respinUpdate.start`, so
  `extraRespins` just changes the server's start. Per respin, after the landed specials:
  - a hit sends `coinPay {source: 'enhancement', cells: [{reel, row, from, to}]}` (boost) or
    `coinBoost {source: 'enhancement', multiplier, cells}` (multiply), on one **cash coin that
    landed this respin**, never a jackpot coin (capture, second session);
  - a miss sends `enhancementMiss {kind}` (the X);
  - with no cash coin landing, it is a miss.
    Both events exist today with `source` values for specials and the wheel, so the reducer and the
    sums `check:holdandwin` re-derives keep one rule. Their `payer` / `booster` fields become optional
    when `source` is `enhancement`.
- **`extraRow`** uses the existing expansion. New expansion rule value `atEntry`: the board opens
  one row below the base grid when the feature starts, through the existing
  `rowsUnlocked {cause: 'enhancement'}` sent right after `holdAndWinTrigger`. `startRows` still
  equals the grid rows, so the validator's rule stays. The reducer already honours `rows`.
- **Order inside a respin:** boost and multiply apply to the landed coin before the collectors
  gather it. A respin with both on was not seen, so boost-then-multiply stays an assumption.
- **Collect with two collectors:** each collector adds the full value of every coin (capture), so
  a coin pays once per collector. 14c checks that our collector streak counts it the same way.
- **Validation:** `extraRow` requires `expansion` with `maxRows > startRows` and rule `atEntry`.
  `boost` / `multiply` need cash coins in the coin table. `atLeastOne` counts are 1..pool size.
- **Presentation (14d):**
  - An **Enhancement Dial** coded part, a skinnable component with a scope of kind `enhancement`
    (12a). It has unlit, lit, hit and miss states, and signals `enhancementOn`, `enhancementHit`
    and `enhancementMiss`. A Scene Editor template places four of them above the board.
  - Beats: the dials light at entry, each with a banner ("BOOST ACTIVE"). A boost or multiply
    beam goes from the dial to its coin, reusing the payer and booster beam and its count-up. A
    miss pulses the dial's X.
  - Flow vocabulary: `enhancementsDrawn`, `enhancementHit`, `enhancementMiss`. Starter-flow step.
  - Symbols / Win Text: Win Text lines per kind; value sources `enhancement.<kind>.on` (visibility
    - value).

### 3.4 Ante reel set (14e)

The ante today changes the price only. Here it changes **what the base reels deal**.

```ts
/** Per bet mode, the base strips it deals with — a key into `paddingReels`. Absent ⇒ `basegame`. */
betModeStrips?: Record<string, string>;
```

- Math: the ante's strips (collectors, coins and blanks only) are authored like any strip set in
  `/config` → Reels. A bet mode with no entry deals the base strips (parity).
- Mock: `dealBase` picks the strip set by `round.betMode`; the line evaluation is unchanged (no
  line symbols means no line wins).
- Runtime: the spinning filler uses the active bet mode's strips, so the reels look right while
  the ante is on. The ante toggle and its badge already exist (`BetModeText.betAmountLabel`).
- Validation: the key names a real strip set with the base grid's reel count. Every symbol on it
  exists.
- The **Center Coin buy** is the same field on a buy bet mode: coin-only strips whose reel 3 is all
  collectors, so every bought spin shows one.
- This is not the coin board (Phase 13). The coin board replaces the whole base game. This is a
  per-bet-mode strip swap on a lines game. It is generic, so any kind's ante can use it.

### 3.5 Sample game and docs (14f)

- A Game Maker preset **Collector + enhancements**, with all of the above set (`holdAndWinPresets.ts`):
  - 5×3, 5 lines;
  - collector on reel 3 with instant collect, coins on reels 1, 2, 4 and 5;
  - the bonus (3 respins, at least one enhancement) and the super bonus (5 respins, all four);
  - two buys and the ante.

  Its numbers are mock pacing only; the partner's server holds the real math.

- A sample project scaffolded from it with our own art (Atlas Maker / ComfyUI), a playtest playbook
  `docs/playtest/hw-enhancements-sample.md`, guide updates (`docs/tools/game-config.md`,
  `symbols.md`, `editor.md`), and `scripts/current-games/screens/holdAndWin.json` gains the dials
  and a boost hit.

## 4. Build plan (each a PR on its own branch; pipeline rules apply)

The partner's wire first, then the look, then our mock.
Each slice ships with its fixture and docs. `check:holdandwin`'s parity digests (400 seeded rounds
per preset) must stay equal for every existing preset.

| #   | Slice                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Owner agent                                              |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| 14a | **Facade: read the partner's collector-respin wire.** Map the captured events into engine book events: `COIN_<n>` / `COIN_<TIER>` and `COLLECT_<cents>` cells; `collect`, `bonusWin`, `cellPayAmount`; `boostsAwarded` / `boostsEnabled` flags; `boost` and `multiplier` hits and X misses; `retrigger` and `left`; 4- and 5-row boards; the base-game collect round closed by `collect`; `betOptions` (Base, ante, two buys). A fixture built from the capture's shapes. This is Phase 10 for this game. | hold-and-win-games                                       |
| 14b | **Presentation of what is new:** the collectors-only bonus board (per-collector totals; each collector takes a coin's full value; the trigger spin's collect carried in), the four enhancement dials (off / on / hit / miss), boost and multiply beams onto the landing coin, Expand opening its row(s) at entry, the super-bonus entry, the base-game collect. Flow vocabulary, Scene Editor template, Symbols states, Win Text.                                                                         | hold-and-win-games, invisible-flow, invisible-components |
| 14c | **Ante and buys in the HUD:** the ante toggle and the two buy cards from `betOptions`; while the ante is on, the spinning filler reels show only coins, collectors and blanks (a client-side strip set, no math).                                                                                                                                                                                                                                                                                         | engine-pixi-svelte, invisible-game-config                |
| 14d | **Our mock speaks their wire** for authoring and tests without their server: same events and shapes, forced beats (`force:enhancements:<bits>`, `force:boostHit`, `force:multiplyHit`, `force:superBonus`, `force:twoCollectors`), rates as pacing. §3.1–§3.4's config fields live here.                                                                                                                                                                                                                  | hold-and-win-games                                       |
| 14e | **Getting Hot itself:** the project from a preset, our art (Atlas Maker / ComfyUI), a playtest playbook, the delivery to the partner CDN as `GettingHot`, and a first launch against their server as game 8 (`&on=partner&game=8`).                                                                                                                                                                                                                                                                       | invisible-game-maker, docs-keeper, game-playtester       |

**Order.** 14a first: everything visible depends on reading their events right. 14b and 14d can
then run in parallel (14b against 14a's fixture, 14d against the capture), and 14c beside them.
14e needs the others; its art can start now from the brief.

**14d as built (2026-11-09):** the §3.1–§3.4 fields are not Game Config fields. They live as
`DEFAULT_PARTNER_PACING` in `scripts/mock-rgs-server-holdandwin-partner.mjs`, a mock of its own
that speaks the partner's wire. The test server deals a game with it when its Game Config carries
`holdAndWin.enhancements` (since 2026-11-11; it was the `PARTNER_WIRE_GAMES` env var before). Our own Hold and Win mock and its presets are unchanged. Details:
[status](../status/hold-and-win.md).

**14c as built (2026-11-09):** the per-mode strip swap is a presentation field on the bet mode,
`betModePresentation.<mode>.fillerSymbols` (the base strips filtered to those symbols while that
mode is the stake), not a `betModeStrips` key into `paddingReels`: `/config` has no strip editor, so
a named strip set could not be authored, and the presentation is already matched to the server's
options. The ante's HUD switch is `toggle` on the same entry. Details:
[status](../status/hold-and-win.md).

**What we no longer build as math:** the trigger rules, top-up rate, enhancement draw and hit
rates, and per-bet-mode strips are the partner server's. They stay in the plan only as mock pacing
(14d). The `run` / `chance` triggers and `featureTopUp` matter to the client only if their server
sends something for them; the capture never showed a top-up event, so 14a records what it finds.

## 6. Collector roll (2026-12-28) — optional, off by default

> **Not what the owner asked for.** This section was built on a misreading of the ask below. The
> owner meant the reference game's own behaviour: the Boost and Multiply **dials** roll every
> respin (§7). The collector roll stays in the engine as an optional feature that no template
> turns on: a project gets it only by authoring `holdAndWin.collectorRoll` in Game Config.

Owner: the collector bonus "is still acting like the Force 5 example. We need a multiplier and an
ADD, random, picked up during a spin, with extra text spinning on top of the special bonus symbol
that stops on the actual add or multiplier, from 0 to ×5."

**The rule.** On every respin each collector held when the respin starts rolls once. The roll is one
of: nothing; an **add** of N × the base bet, put on that collector's total (also on a respin that
lands no coin); a **multiplier** ×2…×5 on the cash coins that collector gathers on this respin. A
jackpot coin counts once, as Boost and Multiply never touched one. A collector that lands on this
respin does not roll until the next. A multiplier is dealt only on a respin that lands a cash coin;
drawn on a quiet respin, it lands as nothing.

**It replaces Boost and Multiply.** With a roll table the server draws neither, and the reference
template then places only the Expand and Respin dials (and no Dial roll screen). Expand, Respin and Force 5 are unchanged. The
client still plays a `boostHit` / `multiplyHit` a server sends.

**Config** — `holdAndWin.collectorRoll`, sparse (absent = no roll, and config, wire, mock and
pixels are what they were):

```ts
collectorRoll?: {
	outcomes: (
		| { kind: 'none'; weight: number }
		| { kind: 'add'; value: number; weight: number } // × base bet
		| { kind: 'multiply'; factor: number; weight: number } // integer 2..5
	)[];
};
```

Validation: needs `stickiness: 'collectorsOnly'`, a collector special and `enhancements: true`
(today only the partner-wire mock deals it; lift the last when our own mock does); factors are
integers 2–5; a stop listed twice is an error; a table of blanks only is a warning. The table is
math: Game Config owns it. No template carries one (`HOLD_AND_WIN_ENHANCEMENTS_TEMPLATE` did for a
few hours on 2026-12-28); ticking **Collector roll** in `/config` starts from a starter table.

**Wire.** `collectorRoll` on the partner's collector-respin wire is OUR extension, not theirs
(`scripts/mock-rgs-server-holdandwin-partner.mjs` header): per held collector
`{reel, row, kind: 'none'}`, `{…, kind: 'add', startingPay, add}` (cents) or
`{…, kind: 'multiply', multiplier}`, after the respin's `cellPayAmount`s and before its `collect`s.
`collect.pay` and `bonusWin` include it. The facade turns it into two events above the seam:
`collectorRollSpin {cells}` before the respin's board (it names no outcome) and
`collectorRoll {rolls}` after the board and before `coinsLand`. An add is `{value, from, to}`; a
multiplier is already inside that collector's `coinCollect` amounts. A respin whose server sends no
`collectorRoll` gets neither event: the client never invents an outcome, and adds no money.

**Presentation.** Drawn only from the layout: the **Collector Roll** built-in component
(`COLLECTOR_ROLL_COMPONENT`; params font, size, three fills, stroke, offset from the collector,
strip speed, plate) on the **Collector roll** mode screen, which the reference template places for
a config with a roll and **Add to layout** offers otherwise. With none placed nothing draws and
every beat keeps its timing. Each collector gets a masked one-label window; the strip runs while
the board spins (labels stretch and thin with speed), then stops one collector at a time (320 ms
apart) with a small overshoot on the dealt stop. An add pops in its fill and the collector's label
counts up; a multiplier pops and stays up until that collector's coins have arrived multiplied; a
blank dims and fades. Labels are Win Text's `boostHit` ("+{amount}") and `multiplyHit`
("×{count}"). Flow: beats `spinCollectorRoll` / `stopCollectorRoll`, cues `collectorRollStart`,
`collectorRollStop`, `collectorRollHit`, `collectorRollMiss`. Forces: `roll:none`, `roll:add`,
`roll:x2`…`roll:x5`, one per collector in order, on the first respin.

**Open.** Our own-wire mock does not deal the roll. A blank stop reads as an empty window (no
"0" label; it would be a Win Text line). A resume mid-feature shows a reel from the next respin.
The partner has not seen this event: it needs their agreement before a real server deals it.

## 7. Dial roll (2026-12-28)

What the reference game does, and what the owner asked for: "extra text spinning on top of the
special bonus symbol, that stops on the actual add or multiplier, from 0 to ×5 … if you get no
multiplier it could be an X for now, but as always we should be able to author the graphic
ourselves from a component … ×2, ×3, ×4, ×5 for the multiplier; the same for the ADD, X for
nothing, then 100, 300, 600, 1000 … this data will all come from the server in the end."

**What plays.** On every respin, while the board spins, the face of each lit **Boost** and
**Multiply** dial rolls a strip of text through its stops. When that dial's outcome for the respin
arrives (the partner's `boost` / `multiplier` event: a hit, or the `"X"` miss — our
`enhancementHit` / `enhancementMiss`), the strip slows, overshoots a little and rests on it: the
hit's value ("+$3.00", "×4") or the miss stop. The dial's own Hit or Miss look then takes the face,
today's hit beat runs unchanged (beam to the coin, the coin's label, the count-up), and the dial
**keeps that look until the next respin starts rolling**. A roll placed `here` also keeps the
stop itself in its window until then (an empty `missText` leaves a miss to the dial's art). Expand and Respin never roll. In Force 5
all four dials are lit and the same two roll.

- **No new wire, no new book event, no money.** The roll starts with `respinReveal` and stops on
  the existing hit / miss events, in the wire's order: Boost first, then Multiply, each as its own
  beat begins (so with both hitting, Multiply keeps rolling through Boost's beam and count-up).
- **Or on a reel** (2026-12-30, owner: "stop the dial roll at a specific reel … so it doesn't end the
  same time as the reel"). `stopReel` N starts the stop as reel N of the respin board lands (its last
  spinning cell; a reel full of held coins stands aside for the nearest one to its left that spins,
  else to its right). The hit or miss is read ahead in the same book, at the play seam
  (`recordBookEvent`, `dialRollStop.ts`), so it is still only what the server sent; the dial takes
  its Hit or Miss look as the strip rests, and the beam, the coins and the cues stay on the hit or
  miss beat, which waits for the strip. `stopDelay` (ms) rolls it on after that moment, or after the
  beat begins with `stopReel` 0. `stopTime` (ms) is how long the slow-down takes; 0 is about a
  second at the default speed, longer than the reels need to land one after the other, so a roll
  meant to rest before the last reel sets it.
- **Never an invented outcome.** A dial stops only on a hit or a miss the server sent. A respin
  that brings a rolling dial neither ends with its strip taken off and the dial back on, no stop
  shown. A resume opens the dials lit with no stop, and they roll from the next respin.
- **Skip, turbo, slam:** the stop lands at once on the same value; nothing waits on the strip.

**The stops** — `holdAndWin.enhancementValues`, sparse:

```ts
enhancementValues?: { boost?: WeightedValue[]; multiply?: WeightedValue[] };
```

`boost` values are × the base total bet, as the partner's `boost` is in cents; `multiply` values
are whole ×2…×5. The strip cycles the miss stop, then each value with a weight above 0, in table
order; whatever the server deals, the slot it stops on is written with the dealt value, so a value
the table does not list still lands correctly. Absent, the strip cycles
`DEFAULT_ENHANCEMENT_VALUES` (Boost 1, 3, 6, 10; Multiply 2, 3, 4, 5).

**The owner's ADD numbers.** "100, 300, 600, 1000" are read as cents at a 1.00 bet, so the table
is **1, 3, 6 and 10 × the base bet** ("+$1.00" … "+$10.00" at a $1 bet, scaling with the bet like
every coin). That reading is ours; the partner's server sets the real amounts.

**Mock pacing.** The partner-wire mock's own tables (`DEFAULT_PARTNER_PACING`: Boost 1–5, Multiply
2–5; Force 5 Boost 2–10, Multiply 2–10) are fixed constants and are unchanged, so a game with no
`enhancementValues` is dealt what it was, byte for byte. A game that lists them is dealt from its
table in the bonus **and** in Force 5 (the test server passes it; the standalone mock takes
`ENHANCEMENT_VALUES=1` or a JSON table). Game Maker's **Lines game: collector + enhancements**
lists the tables above, weights 4 / 3 / 2 / 1.

**Presentation, drawn only from the layout.**

- The **Dial Roll** built-in component (`DIAL_ROLL_COMPONENT`, coded part `DialRollPart`). Its
  `place` param says where the strip draws (2026-12-30):
  - `here`: the Dial Roll draws the strip itself (`DialRollFace` with its own look), in its own
    box, for ONE kind, so it is placed, scaled, turned and slanted (`skewX` / `skewY`, degrees:
    a layout node has no skew of its own) like any node and moves with whatever holds it. The kind
    is the one `dials` names; with `both` it is the kind of the Enhancement Dial it is drawn
    inside (`EnhancementDialPart` names its kind to its skin by context), and outside a Boost or
    Multiply dial it draws and rolls nothing. The template's **Dial roll** mode screen holds two,
    **Boost roll** and **Multiply roll**, each on its dial's spot; the screen comes after
    **Enhancements** in the set, so it stacks over the dials.
  - `onDial`, the default and so every Dial Roll saved before the param: like the Collector Roll
    it draws nothing where it stands and hands its params to the dials (`dialFaceLook`), each of
    which draws the strip on its own face, inside its pulse, at its centre plus the offset.

  A kind's strip rolls in one look (`dialRollLook`): a roll placed `here` comes before an
  `onDial` one, and a dial draws no face for a kind a placed roll draws, so an old look-carrier
  and new placed rolls can share a layout. Params: `place`, `dials` (both, boost, multiply),
  font, size, `fill`, `missText` (the miss stop on the strip, "X"; empty for none), `missFill`,
  outline, offset, window width, speed,
  `stopReel`, `stopDelay`, `stopTime`, plate, `skewX` / `skewY`. The game's part and the Scene
  Editor's preview read them through one resolver (`engine-layout` `dialRollLook.ts`).

- **Moving with art.** A placed roll is an ordinary node: inside a dial's own nodes (its skin)
  or any group, it takes that container's transform, pulse, timeline and alpha. Beside a rig in
  the same group it can ride one of the rig's slots (`BaseNode.rigSlot`, the existing rider path
  in `LayoutNodeView`), which the Scene Editor now offers as **Follow a rig** on any node with a
  rig beside it. The stage does not preview the ride.
- **Active and inactive.** A placed roll draws only while a strip rolls on its kind: the
  enhancement is lit in this bonus and a respin started it (`startDialRoll`), until it rests.
  Not mounted (deleted, its screen hidden by Flow, a `visible` binding off) ⇒ that kind does
  not roll and plays the old hit / miss beat. An author drives other art by
  `enhancement.<kind>.state` (≥ 1 is "active") and `enhancement.<kind>.roll`. There is no
  `enabled` param: removing or hiding the node is the switch.
- **The stop's graphic is the dial's own state art**, the pattern the dial already uses: the hit is
  the dial's **Hit** look with its label, the miss its **Miss** look. To replace the X with art,
  swap the template dial's `X` text box (in its Miss group) for a sprite in the Scene Editor, or key
  the Miss state of a ⧉ copy of the Enhancement Dial in the Component Editor. The **rolling**
  state is the Dial Roll's params plus the new value `enhancement.<kind>.roll` (1 while the face
  rolls), which shows any art of the author's; the dial's label source reads empty meanwhile, so
  its name steps aside for the strip.
- One strip for both rolls: `RollStrip.svelte` and `rollStrip.ts` (the motion), used by the
  collector roll's reels and the dials.
- Signals and cues, scoped by enhancement: `enhancementRollStart`, `enhancementRollStop`
  (emitter `respinEnhancementRollStart` / `respinEnhancementRollStop {kind, hit}`); the existing
  `enhancementHit` / `enhancementMiss` follow the stop.

**Gating.** No Dial Roll placed ⇒ no dial rolls, the name stays, a hit flashes and a miss shows its
X for a beat, exactly as before (played on a layout without the screen). A new game from the
template has the screen with its two placed rolls. An existing collector + enhancements game:
open `/editor`, **＋ Add screen ▾ → Hold and Win piece ▸ → Dial roll** (or **Add to layout**),
publish. A game that already has the screen from before 2026-12-30 keeps its single `onDial`
Dial Roll and plays as it did; to place rolls, set that node's **place** to `here` or add Dial
Rolls inside the dials ([editor guide](../tools/invisible-editor.md)). Nothing in Game Config is
required.

**Open.** The built-in Enhancement Dial's state machine has no spinning state of its own (a copy adds
one on `enhancement.<kind>.state` == 4; rolling art also shows by the `roll` value). With `stopReel` 0 two dials stop as their own beats begin, not together. The miss stop on the
strip is text; only the dial's Miss look can be art. A placed roll leaves its box once it rests,
like the dial's face: the stop is held by the dial's Hit / Miss look, not on the placed window.
The Scene Editor's stage draws a rig-slot rider where it stands, not in the slot.

## 5. Open questions

Answered by the 2026-11-09 capture: adjacent reels anywhere (not only from reel 1); the collector
gathers every respin and coins do not stick; the two buys (Center Coin 50×, the bonus 100×); the
ante at 5× with coin values on the base bet. The second session added: boost and multiply hit only
a cash coin landing that respin, never a jackpot coin; two collectors each take a coin's full
value; Expand opens its row at entry.

Still open:

- **Boost and Multiply on the same respin:** can both hit one coin, and in which order? No bonus
  in 17 had both on. The plan assumes boost, then multiply.
- **Our names and theme** for Getting Hot (the art brief uses placeholders). The math is the
  partner's and already proven; nothing to decide on our side.

For Phase 10: the capture
([play4fun-collector-respin-capture.md](../reference/play4fun-collector-respin-capture.md)) is the
partner's real respin wire for this game. It is enough to start mapping the facade for a collector
respin game. Jackpot coins, meters and other partner titles are still unseen.
