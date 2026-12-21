# Runtime and publish-chain stability audit — 2026-12-18

> **Snapshot of `main` `92bafdf`.** A dated report, not a living doc: current state stays in
> `docs/status/<tool>.md`. Tracker item: Road to Gold Master **PR-01** ("check all the pipeline
> architecture, make sure there is stability and do the same on the published games; our games must
> be solid for delivery, held to high standards and bug free"). It follows
> [the 2026-09-28 readiness report](2026-09-28-pipeline-readiness.md).
>
> **Scope of this first piece.** The brief covers the whole pipeline. This piece takes the two
> places where a fault reaches a **player**: the shared runtime's failure paths (every online game
> boots `apps/lines` and talks to the RGS through `packages/rgs-translator-eagaming`) and the chain
> that puts a game in front of players (Publish, the runtime release on merge, partner delivery).
> The remaining pieces are listed in §5.
>
> **How it was made:** two read-only code audits (`engine-pixi-svelte` for the runtime,
> `invisible-game-maker` for the publish chain); the findings rated high, and R3, were then re-read
> by hand at the cited lines. The RGS fixture gates were run (`pnpm check:rgs`: all pass).
>
> **What it could not see:** a real browser session, the partner's server, live R2 contents, the
> GitHub ruleset and the Railway / Cloudflare dashboards. **No game was played.** Anything that
> depends on those is marked **(unverified)**. "Bug free" cannot be concluded from reading code;
> this report says what is proven by a gate, what is not, and what was found.
>
> **What this change fixes:** R3 only (with new fixture checks). The rest is listed for the owner
> to queue.

## 1. Verdict

- **Transport is solid and gated.** Timeouts, the resend at the same `seq` and `gid`, the
  one-at-a-time lane, the reload overlay when the transport gives up, and round resume on boot all
  behave as `docs/reference/play4fun-protocol.md` requires, and `check:connection`, `check:resume`
  and the `seq` fixture hold them.
- **The weak point is one layer up:** what the engine does with a failure the transport reports
  correctly. Two paths (R1, R2) can leave a real-money player looking at a game that will not
  continue or a win that was shown but not credited, with no message. Neither has a gate.
- **Publishing is staged and switched by a pointer** on three of its four paths (online Publish,
  the runtime release, the partner upload), with rollback. The desktop ☁ Publish is the one path
  that still overwrites the live bundle in place (P1).

## 2. Player-facing runtime

| # | Severity | Finding | Where | Fix | Gate today |
|---|---|---|---|---|---|
| R1 | High | **One throwing presentation step stops the game.** The `play` and `ending` states of the bet machines invoke with no `onError`; `playBet` has `try/finally` and no `catch`; `broadcastAsync` is a bare `Promise.all`. A handler, flow effect or component subscriber that throws mid-round therefore errors the actor (XState 5 semantics; not run here). The HUD stays "playing" with the controls disabled, `endGame` never runs — so a feature round's collect is not sent — and no modal appears. Only a reload recovers, and boot resume then settles the round. | `packages/utils-xstate/src/createIntermediateMachineBet.ts:70-98`, `createIntermediateMachineResumeBet.ts:40-68`, `createIntermediateMachineAutoBet.ts:124-137`, `createGameActor.ts:45-67`; `packages/engine-game/src/game/playBook.ts:353-384` | `onError: { target: 'ending' }` on `play` and `onError: 'end'` on `ending` in both machines; in `onPlayGame`, catch, `captureError`, and show the error modal. | None: no fixture makes `onPlayGame` throw. |
| R2 | High | **A failed collect is swallowed.** `handleRequestEndRound` catches every error and only logs it. The facade does report a collect answered by a page or a 4xx as an error (gated), but the engine drops it: the win counts up, the balance stays at the interim figure, the round stays bound so balance polls stand down, and the next bet starts over a round the server still holds open (the server's answer to that is **unverified**). Separately, a *refused* collect on a non-match-3 game is returned as `SUCCESS`. | `packages/utils-xstate/src/createPrimaryMachines.ts:66-90`; `packages/rgs-translator-eagaming/src/engineFacade.ts:2484-2496` | Return the error shape for any refused collect (drop the match-3 condition); in `handleRequestEndRound`, show the error modal as `handleRequestBet` does, or call `fetcher.abandon` so the reload overlay appears and boot resume settles the round. | Facade half: `check:connection`. Engine half: none. |
| R3 | Medium — **fixed in this change** | **A boot answered by a page booted as a session with balance 0** and the placeholder bet ladder. `requestAuthenticate` did not call `httpFailure`, unlike `requestBet` and `requestEndRound`, so an edge's 403 or challenge page at boot showed no error. | `packages/rgs-translator-eagaming/src/engineFacade.ts` `requestAuthenticate` | The boot now returns the engine's error shape, which `Authenticate.svelte` already turns into the error modal. | `check:connection` §11, three new checks (fail without the fix). |
| R4 | Medium | **Legacy line encoding can charge more than the HUD stake.** With no `betOptions` and the placeholder ladder, a rung the line count does not divide is rounded up per line (for example 0.10 over 20 lines is debited as 0.20, shown as 0.10, wins shown at half). The only signal is a `console.warn`. Whether any live game is on this path is **unverified**. | `packages/rgs-translator-eagaming/src/translator.ts:59-62`; `engineFacade.ts` `warnOnStakeRounding`, `wholeCreditLadder` | Snap the placeholder ladder to multiples of the line count, or refuse an indivisible rung as `refuseUnpricedBet` does. | None (`check:stake` pins the multiplier, not the ladder). |
| R5 | Medium | **`settleRound` falls back to balance 0** when a success answer carries no `platform.balance`, and stashes that 0 as the round's final balance. | `engineFacade.ts:2378-2397` | Leave the balance undefined; `createPrimaryMachines.ts` already tolerates it. | None. |
| R6 | Medium, **unverified** | **No round-level watchdog.** Symbol beats are capped and interruptible waits always settle, but three waits are uncapped, and inside an unskippable presentation the slam escape is removed. Whether they can strand in practice was not proven. | `apps/lines/src/components/WinGate.svelte:357`, `FreeSpinOutroDriver.svelte:78`, `packages/engine-game/src/components/Transition.svelte:32`, `unskippablePresentation.ts:297-300` | A capped wait with a logged fall-through, as `symbolBeat.ts` does. | None. |
| R7 | Low | No `unhandledrejection` / `window.onerror` handler shows the player anything; error reporting is inert without a DSN or a delivery's telemetry opt-in; no `webglcontextlost` handling in app code (relies on PixiJS, **unverified**). | `apps/lines/src`, `apps/lines/src/game/errorTracking.ts:34-35` | A last-resort handler that reports and shows the error modal. | None. |

**Sound, by reading:** bet refusal (autoplay zeroed, board settled, modal shown); `BET` accepted
only in `idle`, with bet, buy and autoplay controls disabled otherwise; a single-round win is
collected before it is presented; amounts are integer credits rounded at the boundary; an unknown
book-event type is logged and skipped; the balance poll never queues behind a spin.

## 3. Publish, release and delivery chain

| # | Severity | Finding | Where | Fix |
|---|---|---|---|---|
| P1 | High (borderline) | **A desktop ☁ Publish overwrites the live bundle in place,** one file at a time, and is verified and pruned only at commit (by name, not content hash). The test server re-reads every game bundle on any `/refresh`, which every online publish and every runtime release fire. While a desktop game is uploading — or after an upload that dropped — players can be served the old `index.html` with a partly new `assets/` tree, until someone re-runs it. The publisher sees a failed upload; nobody is told players are on a mix. | `apps/launcher-api/scripts/publish-game-via-portal.mjs:123`, `:234-250`; `src/lib/server/gameBundleRelay.ts:250-291`; `services/test-server/server.mjs:602-710` | The pattern the other three paths use: upload to a versioned folder and let commit switch the `games.json` entry to it. Stopgap: the test server skips re-reading a game whose upload has no commit marker. |
| P2 | Medium | **Online Publish ships missing art silently.** It reports missing rigs, shader effects and draft sounds, but never reads `editorArt.missing`, `editorArt.clipMissing` or `symbols.index.missing`. The desktop bake stops on a missing clip and a delivery refuses all four lists. An atlas re-packed without a region publishes green and players get a blank sprite. Open since the September report. | `src/lib/server/publishGame.ts:347-389`; contrast `scripts/bake-editor-doc.mjs:503-515`, `scripts/build-delivery.mjs:195-211` | Add the three lists to `PublishResult`; make `clipMissing` a `PublishBlockedError` with owner override, like `invalid-flow`. |
| P3 | Medium | **A lost snapshot sends players to live authoring data.** If the published pointer names a snapshot whose `runtime.json` cannot be read, a player boot falls through to the live assemble: unpublished edits, flow gate bypassed, a `console.error` as the only signal. Needs an R2 loss or a manual delete. Games published before snapshots existed take the same path by design; how many remain is **unverified**. | `src/routes/api/editor/runtime/+server.ts:83-91`, `:170-173` | Answer 502 when a pointer exists but its bundle does not; keep the live fallback for "no pointer at all". |
| P4 | Medium | **A promoted runtime that fails its served check stays promoted.** The pointer moves before the verify step; on failure the workflow stamps and opens an issue, and rollback is manual. The verify proves the served bundle is the built one, not that a game boots; the screen comparison of current games runs on pull requests only (whether it is a required check is a GitHub setting, **unverified**). | `.github/workflows/runtime-release.yml:343-415` | On verify failure, call `runtime-pointer.mjs rollback` in the existing failure step, under the same compare-and-swap. This is a CI change: **owner decision.** **Decided 2026-12-20: no automatic rollback.** A failed served check keeps opening an issue, and the rollback stays by hand. |
| P5 | Low | The test-server manifest and game URL are written before the snapshot commit; if the commit throws, players stay on the old snapshot but the manifest carries the new protocol / runtime fields. | `src/lib/server/publishGame.ts:429-465` | Capture the prior entry and restore it in the `catch`. |
| P6 | Low | `releases.json` is written without compare-and-swap; a push release and a manual dispatch of the same id can drop each other's history entry. | `apps/launcher-api/scripts/lib/runtime-releases.mjs:170-222` | Pass `ifMatch`, as `setPin` does. |
| P7 | Low | `check:runtime-shell` and `check:ktx2-transcoder` run in no workflow ("run by hand"); the runtime-release path filter omits `pnpm-lock.yaml`, so a lockfile-only bump waits for the next engine merge. | `scripts/check-all.mjs`, `.github/workflows/runtime-release.yml:44-49` | A scheduled workflow for the two heavy gates; add the lockfile to the filter. **Owner decision** (CI). **Decided 2026-12-20: no to both.** The two gates stay run by hand, and the lockfile stays out of the release filter. |

**Sound, by reading:** online Publish stages into a new snapshot under a per-project lock, flips a
compare-and-swap pointer only after registration, discards the staged copy on failure and keeps 5
versions to roll back to; concurrent publishes are serialised and publish-all is a single
sequential job; a runtime release is an immutable folder with an upload count check, a refusal to
promote over a newer commit, a per-game pin for canaries, and a test server that keeps the old
release if the new one has no `index.html`; the partner upload is write-once with an MD5-verified
seal; a delivery build refuses invalid flow, paytable drift, the wrong family and missing art, and
records its provenance. No `continue-on-error` or `|| true` hides a gate in any workflow.

**From the September report, still open:** P2; the launcher is in every player's boot path and
streams all assets through one Node process with no CDN in front of it; no record of a delivery
rehearsed on the partner's real page **(unverified)**; a packaged delivery folder is never booted
automatically before hand-over.

## 4. Gates run for this report

- `pnpm check:rgs` (24 money and protocol fixture suites): **all pass**, before and after the R3 fix.
- `node scripts/check-all.mjs` (902 checks) did not finish in the audit container's time limit: 49
  finished, 48 passed. `tools/fx-spike:shader-compile` failed after 123 s in headless Chromium;
  this container has no GPU, so that is read as environmental, **unverified**. CI runs the full set
  in three shards.

## 5. Not covered — the next pieces

1. **Play each published game** with the `game-playtester` agent against its
   `docs/playtest/<game>.md` playbook. This audit read code; it did not play.
2. **Runtime, second half:** boot asset 404s and a bad baked config, audio unlock and decode
   failures, a hidden tab (tickers and GSAP paused mid-round), and the Hold and Win, pots,
   match-3, gamble and buy-feature presentations.
3. **Hard rule 8 per asset class:** each R2 asset class traced through export → deploy → bake →
   pull → register. Only the single exporter registry and its gate were confirmed.
4. **The game repositories** (Book of Borut, its remake, Getting Hot, Hot Fruits, the template):
   submodule age, build health and each game's own config.
5. **Services:** `services/game-server` (rooms), `services/test-server` beyond its refresh path,
   `services/director-worker`, and the Python tools.
6. **Architecture proper:** package dependency direction, bundle size per runtime, and the launcher
   as a single point in the player path (see §3).
