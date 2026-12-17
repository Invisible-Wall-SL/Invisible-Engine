# Invisible Game Maker — status

> Design: [docs/design/invisible-game-maker.md](../design/invisible-game-maker.md) · Guide: [docs/tools/game-maker.md](../tools/game-maker.md) · Agent: `.claude/agents/invisible-game-maker.md`

**One-line state:** shipped — create a project, then one-click **Publish** freezes an immutable published snapshot players boot (Make live = rollback, Republish all = bulk) on one shared engine runtime; no repo, no build. Math/config comes from [Game Config](game-config.md); behavior tracks (Phase 4) are unbuilt.

## Current state

Closes the "author online → play" gap without a per-game repo, CLI, or desktop build. Ships **one prebuilt generic engine runtime** that boots any project from R2 — players from the project's **published snapshot**, authors (launcher links, `ie_authoring=1`) from its live authoring data. Publish is a **data + manifest operation, not a build**.

- **Scaffold** — the `gameMaker` tool at `/game-maker` (full-page; `admin`, `developer`, `pipelineTester` by default). "Create a game" seeds the launcher project + its cloud scaffold (`editor/scenes.json`, `atlas_config.json`, `manifests/`, `input/refs/`, `sheet_config.json`, `localization/strings.json`) — same scaffold as the `/admin` create action. Any tool holder can create; you then author with the existing online tools (editor / atlas / sheet / fonts / symbols / localization).
- **Publish** (Phase 1, `/api/game-maker/publish`, `gamePublish` capability) — assembles the runtime bundle ONCE, re-checks the flow it actually ships, and freezes bundle + a copy of `deploy/` as an immutable **published snapshot** (`publishedRuntime.ts`; R2 `<client>/<project>/published/`), then mints/reuses a per-project **read-only token** for the runtime's public live fetches (never exposes the shared deploy token), read-modify-writes `test_server/games.json` with `{ protocol, name, runtime }`, upserts the portal `games` row with a runtime-pointed launch URL, best-effort refreshes the test server, and only then points players at the new snapshot. Result plays at `https://games.invisiblewall.org/<key>/` against the mock RGS. **Refusals** (409, before anything is written): flow validation errors (#833) and paytable drift against a stored partner reference (#855) — only the admin role may override them, and bulk skips them; a desktop-built game is final. **Draft sounds never refuse** (owner, 2026-11-13): the result's `draftSounds` names the shipped drafts. A desktop ☁ Publish / 📦 Deliver runs the same sound (a warning), flow and family checks through `publishChecks.ts` ([launcher.md](launcher.md), 2026-11-12). Non-blocking post-publish notes: draft sounds shipped, sound licences, a missing flow, and rig bundles that resolved to nothing (#839).
- **Published snapshots + rollback** (2026-09-29) — player boots (`/api/editor/runtime` without `authoring=1`) read the pointer's snapshot: no exporters, two cached R2 reads, `ETag` = snapshot id (reload → 304), `assetBase` = `/api/published/f/<token>/<project>/<id>/` served `immutable`. Five versions retained (a snapshot and the **+ feature pictures** one made from it count as one, 2026-12-07); the Game Maker card shows the live one and **Published versions → Make live** flips the pointer (`POST /api/game-maker/rollback`; reviving a flow-override version is owner-only). **Play ↗** opens the published version, **Live ↗** the current authoring data. A game published before snapshots falls back to the live assemble (logged `no published snapshot`) until republished. Design + the full-copy-vs-hashed-names decision: [live-assets.md § Published snapshots](../design/live-assets.md).
- **Feature pictures at Publish** (2026-12-07, game info pages Phase 6C) — **OFF by default**: it runs only where the launcher has `INFO_SHOT_PUBLISH_CAPTURE=1` ([INFRA](../INFRA.md); turn it on after one real project has been captured and re-staged on Railway), and without it Publish is byte for byte what it was and the row shows no line. On, a single Publish queues a capture of the snapshot it just made when the game's feature pictures are missing or older than its art, and returns without waiting; when the capture lands the published game gets them as a successor snapshot (the same version plus the pictures, tagged **+ feature pictures** in Published versions). One line on the row says where it stands. What was built and why: [design/game-info-pages §8.3](../design/game-info-pages.md#83-phase-6c--at-publish). Bulk republishes take none.
- **Publish pins the session** — after a successful publish the endpoint `setActiveProjectKey(session, project)` so the top bar + home selector land on the just-built project (fixed the "selection jumps to another client on Re-publish" footgun).
- **Generic runtime (Phase 0)** — `GET /api/editor/runtime?project=&k=` (`runtimeBundle.ts`) serves a project's full `BakedBundle` live; `apps/lines` boots it via opt-in `?runtime=1`, parity-guaranteed byte-identical when off. Assets served via the **path-form** `/api/deploy/f/<token>/<client>/<project>/<...rel>` route so rig/spritesheet/bitmap-font sub-pages resolve relative to their parent URL.
- **The live (authoring) assemble is single-flighted + briefly cached** (`runtimeBundleCache.ts`). A game-side retry (`fetchRuntimeWithRetry`) JOINS the in-flight assemble rather than starting another cold one; the two only work as a pair. Publish and a `/config` save invalidate it; TTL rules are in open item 4.
- **A stale fallback is now visible to AUTHORS** — `?ie_authoring=1` (added only by the launcher's own launch links, never by the published/copied URL) shows a red banner when the game falls back to baked data. `window.__IE_RUNTIME_STALE__` is set for every boot regardless.
- **Stale-ENGINE badge on each project row** (2026-07-27) — a game runs the SHARED runtime bundle (`_runtime/lines`), so an engine change reaches it only via a Runtime release; nothing in the UI signalled that the running game predated the current engine (the "my fix isn't showing" ghost-chase). The loader now compares the runtime bundle's release time — `headObject('test_server/_runtime/<id>/index.html').lastModified`, an existing R2 signal, no new stamp — against the game's own last publish (the manifest entry's `updatedAt`). When the runtime shipped AFTER the game's last publish it shows an amber **"Engine update available"** badge with a **Republish + Reconcile** button that runs the existing publish flow (re-export + cache invalidate + POST test-server `/refresh` = the reconcile) and, for admins, a "still stale? purge edge cache" link to `/admin`. Comparison is conservative: missing `runtime`/`updatedAt` or an absent bundle ⇒ not comparable ⇒ no badge (no false alarm); a comparable-and-current game shows a subtle "engine up to date". Read-only — it changes nothing about how games run. Helper: `runtimeBundleReleasedAt` in `testServerManifest.ts`.

- **Bulk republish — one button for a whole engine release** (2026-08-24). The stale badge told you a game was behind the shipped runtime, but clearing it was a per-project chore: open every project, press *Republish + Reconcile*. The hub header now carries **Republish N stale games** (shown only while something is stale) and **Republish all (N)**, gated on `gamePublish` like Publish itself, running the SAME `publishGame` flow per game — no second publish path to keep in sync. Shape: an in-memory job (`publishAllJob.ts`) walking targets **sequentially** in the BACKGROUND (`publishAllRunner.ts`), polled by the page at `/api/game-maker/publish-all` (GET status · POST start · DELETE stop).
  - **Background, not a long request** — a publish re-runs all seven exporters (~17-19s each measured), so a 20-game run outlives any request timeout and would pin the author's tab open. The job survives navigation; re-opening the page re-attaches to the run.
  - **Sequential, not fan-out** — the exporters are the launcher's most memory-hungry path (a parallel bake has OOM'd the service), and parallel publishes would also make the CAS retries on the shared `test_server/games.json` fight each other. The per-project Publish buttons are disabled while a run is in flight for the same reason.
  - **A blocked publish is `skipped`, not a failure** — a desktop-built game in the list is an expected outcome in bulk (`PublishBlockedError` → skipped with its reason), and a genuine failure is reported in place while the run continues. One bad project can't strand the rest. A game with draft sounds publishes; its item carries `draftSounds` ("shipped with N draft sounds").
  - **Cancel stops BETWEEN games** — the in-flight publish always finishes, because a publish is a multi-step R2 + manifest write and aborting mid-way half-registers a game.
  - **It deliberately does NOT pin the session's active project.** The single-project endpoint does (publishing one game is a statement about which game you mean); doing it for a bulk run would move the selection to whichever game happened to be last.
  - **One definition of "stale", shared** — the badge's comparison moved into `engineStaleness.ts` (`engineStalenessIndex`), used by both the page loader and the bulk endpoint, so the button's count and the run's target list can never disagree.
  - The job lives in process memory: a launcher restart mid-run loses the progress view but not the work (each publish is atomic); re-running is the recovery, and it is idempotent.

- **The project hub is now a browsable catalogue, not a list** (2026-08-20). Three changes to the `/game-maker` "Your projects" card:
  - **Per-project profile chips** replace the old row of tool-launch buttons (Edit/Atlas/Fonts/Symbols/Localization — they duplicated the tool top bar and said nothing about the game). A **Game** row states the identity (kind · win model · board · paylines · RTP · max win · runtime bundle · mock-RGS protocol · own-config-vs-template) and a **Using** row lists the optional mechanics actually switched on (wild/scatter/multiplier symbols, cascade, multiplier collect, expanding book, buy feature, ante, stacked pictures, win line + full-payline trace, per-line colours, win replay + dim/hold, highlight, board glow, book VFX, anticipation, explosion states, named symbols, big-win tiers, escalation). Built by `src/lib/server/gameProfile.ts`, which is **a data table of detectors over one `ProfileContext`** — a new mechanic is one entry there, no page/loader edit — deliberately so a shipped optional feature can't stay invisible on the hub. Costs **two extra R2 reads per project** (the Game Config + the Symbols doc); everything else was already loaded. One trap encoded: the special-property gate is "on the strips **OR** has a paytable", not `symbolsInPlay` alone — the reference `lines` wild `W` is dictionary+paytable and never on a *cosmetic* padding strip, so the strips-only gate reported "no wild" for a game that plainly has one.
  - **Filter / sort / group** toolbar — search (matching the profile chips too, so "stacked"/"cluster" finds the games that use them), client + game-type + status (incl. *Engine stale*) filters, four sort orders, and **group by client** on by default.
  - **Duplicate** (`POST /api/game-maker/duplicate` + `src/lib/server/projectDuplicate.ts`) — copy a game onto a new key in the same or another client, for reskins. Two scopes: `setup` (authoring docs only, NO art, sounds or fonts — the copy plays on placeholder art and its placed art draws blank until new art lands; the dialog and the result message say so) and `full` (the whole project prefix except the source's `published/` snapshots + pointer and the doc backups, so it starts unpublished; `deploy/` copied last; capped at 4000 COPIED objects and refused before writing over it). **Two roots are copied, not one**: `<client>/<project>/` AND `editor/<projectKey>/` (components + component-defaults live outside the project prefix; missing them yields scenes referencing prefabs that only exist for the source). Every `.json` body is **re-based** on the way across (project R2 prefix, component root, and the self-naming `projectKey`/`output_prefix` fields, matched by field name so a project key that is also a symbol id or a word in a string is never touched) — a byte copy would leave the duplicate silently reading the *source's* assets. Gated like Create (any `gameMaker` holder) + access to the source; the new project row is rolled back if the copy throws. Verified offline over the real modules (profile rendering for lines/ways/scatter/no-config, plan + rebase fixtures).

- **＋ Pots overlay — an add-on on an existing project** (2026-10-02, pots overlay Phase 6). A card action (and a checkbox on Create) merges a pots overlay preset (`threePots`, `potsToFreeSpins`, `coinsOnly`) into the project's Game Config through game-config's `addPotsOverlay`, then seeds, CREATE-ONLY, what a playable overlay needs: placeholder `/symbols` art for every token and Hold and Win bonus symbol, and the overlay screens merged into the layout (the Scene Editor's "＋ Add overlay screens", server-side). The Flow graft is opt-in, and Win Text is deliberately left at its coded defaults. `POST /api/game-maker/add-on` + `src/lib/server/projectAddOn.ts`; each doc is its own conditional write, a lost race is reported per part, and the action is safe to re-run. Rules and decisions: [status/pots-overlay.md](pots-overlay.md); guide: [add-pots-overlay.md](../guides/add-pots-overlay.md).
- **Import a bonus from another project / Re-sync** (2026-10-03, pots overlay Phase 7, #1022). On a project with a pots overlay, a card action copies one feature of another project of the SAME client (today a Hold and Win only) into it as the bonus its pots start: the Game Config feature with its provenance (`imports`) and a stored rename map, the `/symbols` art (source rigs promoted to `_shared/spines/imported/<project>/<source>/…` so they ship), the mode's screens, its Flow section and its Win Text lines. The overlay's own Hold and Win bonus is replaced only when asked. **Re-sync <mode> from <project>…** copies it again and overwrites only the imported pieces. `POST /api/game-maker/import` + `src/lib/server/projectBonusImport.ts`, mirroring the add-on's writes (leases, `If-Match`, per-part report); the source is only read. Rules and decisions: [status/pots-overlay.md](pots-overlay.md); guide: [game-maker.md](../tools/game-maker.md).

**Reskin / template games work today:** background, scenery, HUD, free-spin intro/counter/outro, loading splash, board position/shape/spin-feel, fonts, localized text, and per-instance prefab art are all doc + R2-driven.

## Open items / next
0. **Standing convention — a new optional mechanic ships with its detector.** When the engine gains an optional mechanic or presentation feature, add its row to `FEATURE_DETECTORS` in `apps/launcher-api/src/lib/server/gameProfile.ts` **in the same change**. It is one entry, it needs no page edit, and it is the only thing that keeps the hub's "Using:" list from silently under-reporting what a game does. If your signal isn't in `ProfileContext` yet, add it to the context and to the loader that assembles it — never do IO from inside a detector.
1. **Phase 2 — config from R2: ✅ done, as [Invisible Game Config](game-config.md).** A project with no saved `/config` doc plays its type's compiled template by design. **Residual still-compiled** = a few `constants.ts` feel knobs (`SYMBOL_SIZE`, `SYMBOL_RIG_FILL`, `REEL_PADDING`, `SPIN_OPTIONS_*`, background ratios, `zIndexes`) with no per-game authoring home; they rarely need one.
2. **Phase 3 — more game-types: resolved as ONE shared runtime, not a bundle per type.** `runtimeFor()` in `publishGame.ts` returns `SHARED_RUNTIME_ID` for every type: the shared bundle (built from `apps/lines`) adapts to the config's `winModel`, and a `_runtime/ways` built from the vanilla `apps/ways` could not consume a runtime bundle at all (Phase D of [game-type-templates.md](../design/game-type-templates.md)). A per-type bundle is worth revisiting only for a type that needs bespoke compiled code — `cluster`'s tumble board is the first candidate.
3. **Phase 4 — behavior tracks (the long pole).** Novel per-event animation is still per-game TypeScript (`bookEventHandlerMap.ts`); the declarative `tracks?: BehaviorTrack[]` format + interpreter + versioned vocabulary is a multi-quarter engine project, own design doc.
4. **Authoring boots still export on the read path.** Players boot a published snapshot (no exporter runs), so what is left is AUTHORING latency (launcher links, `ie_authoring=1`, ~20-26s per cold assemble), not correctness. The 10s `runtimeBundleCache` TTL is shorter than one assemble, so it only collapses concurrent bursts; getting under it needs the exports moved to save/publish (Publish already runs the exporter pass, `exporters.ts`), after an audit that every authoring tool exports reliably on save. **Do not raise the TTL without a real source fingerprint** — the bundle's inputs span `<client>/<project>/`, `editor/<projectKey>/components/` and `_shared/editor-components/`, and a fingerprint that missed one yields a false HIT. Client limits in `apps/lines/src/editor-scenes.ts`: authoring 150s per attempt / 210s budget, players 45s / 120s.
   - **Where the time goes (2026-09 profiling, #756/#762/#776/#782/#784: 83-97s → ~25.5s).** `art` (~23.6s, dominated by `art:manifests` ~9.1s, already 6-wide via `mapWithConcurrency`) is the ceiling; `symbols` and `flipbooks` run beside it. Measure quiet (60s apart) — back-to-back assembles contend and inflate every phase.
   - **Two lessons that moved nothing when ignored:** a fix counts only on the CRITICAL PATH (`art` and `symbols` run in parallel, so halving `symbols` bought zero), and removing duplicated work that ran CONCURRENTLY saves R2 load and memory, not wall clock. Only sequential work is a latency win.
   - **Concurrency hazards already closed in `editorArtExport.ts`:** stems are assigned in a synchronous planning pass (`plannedStems`) so two sheets can't claim the same `editor-art/<stem>/`; `PageStore.ensure` is single-flighted per source key; `sheets`/`spines` are canonically sorted so the bundle is byte-stable. `scripts/verify-art-export-concurrency.mjs` guards them. A sheet that bails after claiming its stem leaves a harmless `_2` gap.
   - **Reading the breakdown:** `Server-Timing` is emitted only for a request that actually assembled (none for a cache hit or in-flight join): `curl -D headers -o /dev/null "…/api/editor/runtime?project=<p>&k=<readToken>&authoring=1"`, then sort by `dur=`.
5. **Published-snapshot follow-ups (2026-09-29).**
   - **A snapshot freezes DATA, not the engine.** The shared `_runtime/lines` still re-points every online game on each engine merge, so an engine change that needs NEW bundle fields meets older snapshots until they are republished. The engine must keep reading older bundles (every field is already omit-when-empty/parity), and an engine PR that changes the bundle contract must be followed by **Republish all** — the existing "Engine update available" badge is the prompt. Rolling back to an older snapshot widens the gap.
   - **The launcher home's Games cards (and partner-RGS cards) still open LIVE authoring data** (`ie_authoring=1`), unlike Game Maker's **Play ↗**. Deliberate for now — they are author links — but it is a decision, not an accident; revisit if those cards become player-facing.
   - **Writers outside the launcher's lock:** the Python atlas tool writes `<client>/<project>/deploy/<atlas>/…` directly. Those files are exporter INPUTS, not files `runtime.json` references, so they cannot desync a snapshot, and since 2026-11-12 a version no longer copies them (`versionFiles`).
   - **A player tab open across five further publishes** can 404 on lazily-loaded assets once its snapshot is swept. Acceptable at five; raise `RETAINED_SNAPSHOTS` if sessions get long.
   - **Legacy games** (published before snapshots) keep the live-assemble fallback until republished. Which games are still legacy is visible on their Game Maker card (the amber "Published before versioned snapshots" note) and in the `X-IE-Runtime-Source` header of a player `/api/editor/runtime` fetch (`live-fallback`). On 2026-09-29 test1/2/3/6, cloud and the remake were republished within minutes of the release (test6: 26.2s → 0.53s); test4 and test5 were still legacy. **Republish all** freezes the rest, after which the fallback only covers a missing/corrupt `runtime.json`.
   - **Engine pinning is recorded, deliberately not enforced** (#849): `SnapshotMeta.engine` names the runtime release a version was published on, but no games.json `runtimeVersion` pin is written — a pinned game would stop receiving auto-releases and engine rollbacks. Data rollback and engine rollback stay separate levers.

## ⏳ Live-verify
- Published snapshots on a second launcher replica or across a Railway deploy overlap (two processes): the pointer is CAS-written and the sweep leaves unreferenced folders younger than 1h alone, but the per-project deploy lock is in-process only. Verified offline (`check:published-runtime`), not with two live processes.
- Bulk republish against real projects: the progress panel (bar, per-game states), a desktop-built game reported as *skipped*, **Stop after this game**, re-attach after navigating away, and the stale badges clearing when the run finishes. The walk's semantics (order, skip-vs-fail, cancel, timing) are covered offline over the real `publishAllRunner` module.
- Feature pictures at Publish (2026-12-07): **first** a `/config` capture of one real project on the deployed launcher (draft player redeployed), **then** `INFO_SHOT_PUBLISH_CAPTURE=1` on the launcher service and a real Publish of a lines game — the row's line going _Capturing feature pictures…_ → _n feature pictures captured_, the **+ feature pictures** version appearing and **Play ↗** showing the pictures on the info pages; then a second Publish reading _up to date_. Verified offline and in a local round trip with the real player (see Recent changes), not on the deployed services.
- On-screen Pixi render / boot-order timing for the runtime boot is owner-confirm only (headless gate PASSED).
- Publish pin fix: rebuild a non-active project → selection lands on it (owner verify owed).
- A `full` Duplicate against real R2 (the `borut-pots-sample` copy of the Borut remake): under the
  cap, no Published versions on the new card, Borut's art drawing, no "will render blank" warning.
  Verified offline (`check:project-duplicate`), not live.

## Recent changes
- 2026-12-17 — **Phase 7 of [book-feature.md](../design/book-feature.md):** the `bookOf` kind and
  its "retired" handling are gone from Create and `/admin` (`RETIRED_GAME_KINDS`,
  `offeredGameKinds`); Lines + Book of Thermopylae scaffolds from the `bookOfBorut` reference set.
  `/admin`'s migration is replaced by the read-only **Book-of census**. Merges only once that census
  is clear.
- 2026-12-07 — **Feature pictures at Publish: off by default, and the gaps two reviews found**
  (code + concurrency review of the entry below, same branch; the rules are in
  `docs/design/game-info-pages.md` §8.2 and §8.3). ⏳ Fixture-checked; nothing here has run on the
  deployed services.
  - **A switch, off by default.** `ENV.INFO_SHOT_PUBLISH_CAPTURE` (`1` / `true`). Off, `publishGame`
    reads no basis and calls nothing of `infoShotPublish.ts`, its answer has no `featurePictures`,
    the page load asks for no running captures, and a Publish capture that lands re-stages nothing.
    `/config`'s button is independent of it.
  - **The basis is the art and the board only** — the engine release is out of it, so a release no
    longer makes every game's pictures stale. Pictures taken before this read as stale once.
  - **Retention counts a version once.** `retain` groups a snapshot with its `infoShotsOf`
    successor: five versions kept means up to ten snapshots, and the four publishes before the
    live one are still there.
  - **A capture that landed while the publish assembled** (its export had already read the index)
    used to be answered `fresh` and never shipped. A `fresh` publish now re-stages its own
    snapshot, after it has answered; nothing is written when the snapshot already ships them.
  - **Taking a running capture** (`adoptInfoShotCapture`): also when the publish only met the job
    by losing the insert to it; only the snapshot the pointer names takes it, by a
    compare-and-swap on the snapshot the row names (an older publish that is slow between its
    commit and its decision no longer takes the job back); the settle re-stages the snapshot the
    row names when it gets there and pins its finish to it. The answer carries `adopted`.
  - **Re-stage:** with players already on the successor it answers `live` (a settle that died
    after the pointer moved was recorded _superseded_); who is live is read past the 30-second
    pointer cache (`livePointer`); captured pictures are copied pinned to the ETag they were
    listed with; a staged successor is deleted when its pointer write throws, unless the pointer
    turns out to name it.
  - **Stale pictures that cannot be retaken** no longer queue a capture at every publish: the
    decision is per rule, the answer counts the rules the last play could not picture on this art
    (`untaken`), and the line reads _n feature pictures, k could not be captured_ with what will
    happen next. The failed line's last sentence now depends on whether the play ran.
  - **Jobs** (`infoShotJobs.ts`, `infoShotJobsStore.ts`): expiry and the "player lost the play"
    answer respect a settle's claim; the finish and the release are conditional on the claim they
    were made under; a `/play` gets 30 seconds and a failed hand-over cancels the play; a row that
    cannot be marked `playing` is retried once, then failed; a finished play that names no slot
    fails as "probably an old build" instead of ending `applied`.
  - **Storage:** a capture and a delete of the same `auto-….webp` can no longer leave the index
    naming a missing file (each checks after its last step); the export sizes a file the index
    does not describe from its own bytes and pins its copy; a duplicate no longer copies
    `info-shots/captures/`.
  - **Guard:** `check:info-shot-publish` 114 → 165 (the switch off ⇒ the same writes, reads and
    answer as a publish that looks at no picture; an engine release; retention through six real
    publishes; the capture landing inside the assemble; the lost insert; the claimed job; the
    slow older publish; the settle that dies after the swap; the stale pointer cache; untakeable
    stale pictures; a refused and a lost-answer pointer write; a picture replaced under each
    copy — the interleavings held open with controllable promises), `check:info-shot-jobs`
    132 → 156 on the twin and on Postgres 16, `check:game-info-shots` (140),
    `check:info-shot-play` (the basis), `check:project-duplicate`, `check:published-runtime`.
    40 planted mutants, one per fix, each fails a gate.
  - **Not verified:** anything on the deployed launcher, draft player or real R2
    (`CopySourceIfMatch` on a server-side copy is exercised against the in-memory bucket only);
    the 26 mutants of the entry below were not planted again after these changes.
- 2026-12-07 — **Game info pages Phase 6C: Publish captures the feature pictures, and the
  published game gets them when they land** (`docs/design/game-info-pages.md` §8.3 "6C — built"
  for the rules and where it differs from the plan; same branch as 6A and 6B). How to use it:
  [tools/game-maker](../tools/game-maker.md) "Publish", **Feature pictures**. ⏳ Built,
  fixture-checked and played end to end locally; not yet run on the deployed launcher and draft
  player (see _Not verified_).
  - **Publish** (`publishGame.ts`, `infoShotPublish.ts`): reads the project's basis before the
    assemble, and after the snapshot is live decides — _fresh_, or one capture of that snapshot
    (`reason: 'publish'`), or the job already running. It answers with
    `PublishResult.featurePictures`. What it waits for is one index read, one job read and one row
    insert; never the capture service. `featurePictures: false` (publish-all, the Book-of
    migration) skips it.
  - **The re-stage** (`infoShotsRestage.ts`, called by `completeInfoShotCapture` for a Publish job
    that stored a picture): a successor snapshot — the snapshot's `deploy/` files copied, the
    captured pictures from the project, `info-shots/index.json`, `runtime.json` with `infoShots`
    — made live by a compare-and-swap that refuses when players have left the snapshot it was
    made from (`commitSnapshotOver`, `stageSnapshotFrom`, `listSnapshotDeploy` in
    `publishedRuntime.ts`). `SnapshotMeta.infoShotsOf` names the snapshot it came from. It
    assembles nothing, starts no capture and writes no manifest, game row or URL.
  - **A publish of the same art while the capture runs** re-points the job at its own snapshot
    (`adoptInfoShotCapture`, `retargetInfoShotJob`).
  - **Game Maker:** `FeaturePicturesLine.svelte` on the row, fed by the publish's answer and by
    `GET /api/game-maker/feature-pictures?project=` (the Game Maker tool gate, then the project
    scope; it reads and resumes, and starts nothing). The page load marks the projects with a
    capture running (`capturingProjects`), so the line is there on a page opened later. The poll
    is `/config`'s (`InfoShotCaptureWatch`, in `$lib/infoShotCaptureWatch.svelte.ts`): every 4 s
    only while a job is active.
  - **`abandon` no longer waits for the player's `/cancel`:** an expired job whose player does
    not answer delayed whoever read the status next, which is now also a publish.
  - **Guard:** `check:info-shot-publish` (114 checks, chained from the root `check:game-info`):
    the real publish, decision, jobs, play, re-stage, snapshot and manifest modules and the
    callback, Game Maker, runtime and asset routes, over an in-memory R2 and table and a
    signature-verifying stand-in for the player. It pins: a publish with no capture service, and
    one of a kind with no script, write byte for byte what a publish that looks at no picture
    writes; a player that never answers `/play` or `/cancel`, or is down, delays no publish;
    missing or stale ⇒ exactly one capture, fresh ⇒ none, a running job ⇒ none added; the
    re-staged snapshot is the old one's files plus the pictures and nothing else changes; it is
    safe to repeat and to retry after a failed copy; a snapshot players left is not re-staged;
    the re-stage and the next publish start no capture; pictures off and nothing to picture ⇒
    none; an expired job leaves no staging and the next publish starts another.
    `check:info-shot-jobs` (132) gained the new statements, on the twin and on Postgres.
  - **Verified:** both gates (the second also on Postgres 16 in the sandbox); 26 planted mutants, 25 of which fail them (a publish that awaits the hand-over or the `/cancel`, a pointer swap that does not check who is live, a re-stage that drops files, follows the draft config or re-reads uploads, a basis read after the assemble, a status route with no project scope…) and one that cannot fail: a publish that asks for a second job instead of attaching is answered the running one by the table's one-active-job index; `pnpm
    check:game-info`; the launcher's publish, snapshot, exporter, deploy, version-file,
    migration and gate fixtures; `check:svelte` at the launcher's baseline (44); the build; the
    root `pnpm lint`; `check:undefined-names`. **A local round trip** with the real
    `services/draft-player` and headless shell, the real Postgres store and the `cg-lines`
    stand-in game on the working-tree runtime: the publish answered in 49 ms with a capture
    started; the player read the published snapshot's files, played 20 s, uploaded five
    595 × 378 WebPs and called back over http; the job ended `applied` with `restage: live`, the
    pointer moved to a successor holding the five pictures and the index, a player's boot sent
    with the old ETag was answered 200 with the new bundle and `infoShots`, and each picture was
    served as the project's bytes. A second publish of the same art answered `fresh` in 12 ms
    and added no job; a third after an art change started one. **The line** in a throwaway
    harness (Chromium): every state, one read on opening a row that follows a capture, a read
    about every 4 s while capturing, none for a state that follows no job, none after the job
    ended or the page was left, and the row reloaded once when the pictures went live.
  - **Not verified:** the deployed launcher and draft player, real R2 (server-side copies of a
    real snapshot, presigned reads of one) and the callback over the public internet; the real
    assemble in front of the capture (the gate and the round trip stand in a small export around
    the real info-shots exporter); the signed-in Game Maker page against the live routes (the
    harness stubbed them; the handlers were driven by the gate and the round trip); a publish
    capture of any kind but lines through a real play; two launcher processes settling one job.
  - **Open:** a landed Publish capture uses one of the five retained versions. If rollback depth
    matters more than keeping the picture-less version, drop it from the list when its successor
    goes live (one line in `commitSnapshotOver`).
  - **Republish:** no — launcher only. No runtime file changed; no migration.
- 2026-11-13 — **Draft sounds ship with a warning on every publish path; nothing refuses them.**
  The owner: "I want to be able to ship even if I have draft sounds, it should not block me from
  bulk publishing as well." The sound gate refused a shipped draft unless a person chose *publish
  anyway*, and a bulk run (which never overrides) skipped every game with one: overlay-buffaloduel
  (15), overlay-wallstreet2, overlay-wishworld, commonoverlayproject, overlay-wallstreet,
  rocketreskintest1 (3 each), test6 (2), bookofborutremake (1). A desktop ☁ Publish stopped on the
  same list (#1650). Every other gate is unchanged: the flow gate (`invalid-flow` with its
  override, `flow-wrong-kind` with none), the family gate, paytable drift and the own-bundle guard.
  - **One list, still:** `checkSoundsForPublish` decides what counts as a shipped draft; nothing
    else does. `publishGame` calls it after the gates (it is no longer one), logs the drafts and
    returns them as `PublishResult.draftSounds`. `publishGateRefusal` (the Book-of migration's
    dry run) no longer reads the sound library.
  - **Single Publish:** the page shows *⚠ Shipped N sounds still marked draft: …* under the card,
    after the publish, instead of a confirm dialog. **Bulk:** `runPublishAll` records the list on
    the item (`PublishAllItem.draftSounds`) and the panel shows *shipped with N draft sounds*.
    **Desktop:** `runPublishChecks` lists drafts under `warnings[]`; detail in
    [launcher.md](launcher.md).
  - **Removed as dead:** the `allowUnapproved` option and body field, the page's confirm-and-retry
    branch, the `unapproved-sounds` refusal reason and its `canOverride` case.
  - `/sound`'s copy and the sound guide say drafts ship and are named. The decision is recorded in
    [invisible-sound.md](../design/invisible-sound.md) §6.
  - **Gates:** `check:online-publish` (a slot with drafts publishes and its result names them; a
    bulk run through the real `publishAllJob` → `publishAllRunner` → `publishGame` publishes it
    and records the drafts on its item; both fail on the old code with "skipped … still marked
    draft"), `check:desktop-publish-checks` (195 claims, 17 mutants, 4 new: the portal and the
    build refusing drafts again, a build that reads no warnings, a log without them),
    `check:book-of-migration` (`bookofpots` now blocked by a flow error; the remake ships a draft
    and republishes), `check-build-breakdown-desktop.mjs`, `check:sound-reachability` and
    `check:sounds-doc` (wording: the list is "named", not "blocks").
- 2026-11-12 — **A desktop build (☁ Publish, 📦 Deliver) ships only what the game loads, too.** The
  owner's `overlay_buffaloduel` build shipped 38 files of "Coded game art", 6.3 MB of exported art
  the boot never loads (test6's 4096² UI page via a shared component default, an unplaced rig) and
  the exports' KTX2 records. Reproduced and fixed: 337 → 272 files, 53.9 → 47.4 MB, every harness
  screen identical. Detail: [status/engine.md](engine.md) (the build's prune) and
  [status/launcher.md](launcher.md) (the pull and the breakdown). **Not done here:** the online
  version freeze (`versionFiles`) still keeps the generated subtrees whole, so a version carries the
  same art the boot skips and the same encode records; the stock audiosprite (4.7 MB of the build's
  6.15 MB of sounds) is the sound split's.
- 2026-11-12 — **A published version freezes only what a player loads.** `stageSnapshot` copied
  all of `deploy/` (`copyDeployTree`), so every version carried the Sheet Maker's and Atlas Maker's
  source folders (`sprites/`, `spines/`, which the exports repack into `_pages/`) and by-products
  the bundle embeds instead (`cinematics/`, top-level `flow*.json`). No player requests them, but the
  Build breakdown listed ~69 MB of them as **Same bytes shipped twice** and counted them in **Total
  incl. engine**.
  - **The rule:** `versionFiles` in `apps/launcher-api/scripts/lib/assetReachability.mjs`, beside
    `GENERATED_SUBTREES`. It is the build pull's rule with the runtime bundle as the only game
    source: the generated subtrees whole, plus any other file or folder the bundle names (a path
    inside any string, a string that is a listed file or folder, and what a kept descriptor names).
    When in doubt it keeps the file. The copy runs under the same `withDeployWrite` lock, and a kept
    file that vanishes still fails the publish.
  - **Director drafts use the same filter** (`director/ops/build.ts`). QA plays the set a version
    would freeze, so a filter mistake shows in QA before it reaches players.
  - **Measured on the 17 current versions** (read-only R2): 776 → 503 MB, 2,665 → 2,083 objects.
    Biggest: Test6 195.4 → 88.1 MB, test1 150.8 → 73.6 MB, Book of Borut remake 76.4 → 46.7 MB,
    borut_pots_sample 122.3 → 97.7 MB. No bundle names a file outside the generated subtrees, so
    on today's data the kept set is exactly those subtrees. A static walk from each bundle (named
    paths, font and sound catalogs, `_boot/`, then every path in each reached file) found no
    reachable file outside the kept set.
  - **Played, not only read:** the current-games harness rendered the `base` scenario of every
    current version on one main runtime, once from the full snapshot and once from the filtered
    one (files outside it 404). Result: 14 pass · 1 fail · 2 not rendered · 0 changed screens, 57
    of 57 screens byte-identical, and the same 918 file requests on both sides with no 404. The
    fail is `cloud`, which stops at the same step on the full snapshot too. The two not rendered are
    `salmons` and `test-card`, whose arcade and card runtimes were not built for the run.
  - **Existing versions are untouched.** They leave as the five retained versions roll over. The
    first new version's breakdown lists the dropped files under **Changes since the previous
    version → removed**.
  - Gate: `check:version-files` (Lint; 17 checks, 7 planted mutant filters).
    `check:director-adapters` now plants a raw sprite that a draft must leave behind.

- 2026-11-12 — **Client sections fold.** With Group by client on, each client heading is a
  chevron toggle that hides its cards; folds persist per client in `localStorage`
  (`iw-game-maker-folded-clients`, restored after mount). Cards themselves do not fold.

- 2026-11-10 — **Hold and Win: Base game → Lines game: collector + enhancements.** A third
  Base game choice that creates the partner's collector bonus game (Getting Hot): its config
  (`holdAndWin.enhancements.json`), the Enhancements screen with four Enhancement Dials and the
  collectors' total, an ANTE switch in the HUD bar, a starter Flow that shows the dials for the
  feature, and the coin and collector on placeholder art. Jackpots are always on. Detail and the
  local partner-wire play: [status/hold-and-win.md](hold-and-win.md) (Recent changes, 2026-11-10).
- 2026-10-27 — **Build breakdown counts the shared engine.** Online games run one shared engine
  runtime, so a version's files never included the engine code. The breakdown now lists that
  runtime's release files under an **Engine (shared runtime)** category (`engine/…` in Files), with
  **Engine (shared)** and **Total incl. engine** tiles (game files + `runtime.json` + engine).
  - **Which release:** `findEngineRelease` in `buildBreakdown.ts` lists
    `test_server/_runtime/<runtime>@<version>/` for the release the snapshot recorded
    (`SnapshotMeta.engine`). A version from before that record uses the live release
    (`current.json`), and a report check says so. Before versioned releases, the flat
    `_runtime/<runtime>/` is used, without its control files.
  - **Not judged as game files:** engine files are never dead, duplicate or oversized game files.
    `BREAKDOWN_VERSION` 2 recomputes every cached report.
  - Gate: `check:build-breakdown` 40 (recorded and live-release engine, totals, categories).
- 2026-10-27 — **Build breakdown: what a published version shipped.** A full page per retained
  version (`/game-maker/breakdown/<project>/<id>`, linked as **Build breakdown** on the live line
  and **breakdown** on each Published versions row) lists the snapshot's `deploy/` copy by category
  and size, the logical assets (sheets, images, rigs, fonts, sounds, loading splash) with the files
  each pulls in and how many times the game data names it, per-file reference counts and
  referrers, checks (not-shipped references, dead files, duplicates, >4096 px pages, the
  exporters' missing/collision lists, an overridden flow), the diff against the previous retained
  version, a content summary, and CSV/JSON downloads. Guide:
  [tools/game-maker.md § Build breakdown](../tools/game-maker.md).
  - `src/lib/server/buildBreakdown.ts`: pure `analyzeBuild` over the snapshot's listing, its
    `runtime.json` and the bodies of its text files (json/atlas/fnt/xml; rig skeletons and files
    over 8 MB are not read), plus `loadBuildBreakdown`, which caches the result as
    `published/<id>/breakdown.json` (a snapshot is immutable; `BREAKDOWN_VERSION` invalidates it)
    and is swept with the snapshot. Computed on first open, not at publish, so a bulk republish
    does no extra work.
  - **What "uses" counts:** exact occurrences of the asset's key (and a rig's bare bundle name, a
    font's family name) anywhere in the bundle EXCEPT the indices that list assets. A coded path
    that loads an asset by a name the data never states reads as 0 uses, so that check is info,
    not a warning.
  - **"Shipped but never loaded"** counts only asset kinds; subtree `index.json` files and the
    mirrored data files (flow, effects, clips, cinematics, shaders) are copies the desktop pull
    reads and are not flagged. The status doc's "dead bytes" note (Python atlas tool output in
    `deploy/<atlas>/`) is what this check shows.
  - Gate: `check:build-breakdown` (in `lint.yml`), the real modules over an in-memory R2 with two
    snapshots. Not browser-verified, and not run against a real project's snapshot.
- 2026-10-26 — **Re-scaffold replaces a flow or layout another kind left behind.** The scaffold's
  seeds are create-only, so a project whose kind was changed in `/admin` kept the old kind's
  `editor/flow-v2.json` through **Rescaffold**: `invisible_wall/salmons` went Book of → `arcade`
  and published an arcade game driven by the Book-of flow (`templateId: bookOf`).
  - **`scaffoldProject` now replaces two docs when they are provably another FAMILY's kind's**
    (`replaceOtherKindDocs` in `projectScaffold.ts`): the flow when `flowTemplateMismatch`
    (`engine-flow-v2`) says its `templateId` is a built-in starter of another family than the
    project's kind, and `scenes.json` when its `gameType` is a kind with a full scene set, of another
    family (`familyOfKind`), that does not load as the project's (`referenceLoadsAs`). Each is
    replaced by the seed a new project of the kind gets.
  - **Never replaced:** a same-kind or same-family flow or layout. That keeps the Book-of flow of an
    older cluster, scatter or Hold and Win project scaffolded before its kind had a starter
    ([status/flow.md](flow.md) open item 9, e.g. `hw-3pots-sample`), which the runtime plays, and a
    Book-of layout in a lines project (the Book of Thermopylae preset) or another slot kind's. Nor a
    corrupt doc, one naming no kind, or one in an author-created kind.
  - **Backed up, and the author wins a race.** Each write goes through `saveFlowV2Doc` / `saveDoc`
    with `backup: 'always'` (restorable from Invisible Flow's / the Scene Editor's **History…**) and
    is CAS'd on the ETag read just before, so a save landing in between wins and nothing is
    reported.
  - `scaffoldProject` returns `{ gameType, replaced }`. `/admin`'s Rescaffold note names what it
    replaced and where the old doc is (`rescaffoldMessage`). Duplicate runs the scaffold too, so a
    copy of such a project is fixed the same way.
  - **Trade-off:** the editor can SAVE a cross-kind layout on purpose (**Save as <kind>** after a
    cross-type load; the project's kind is not changed). When that kind is of another family (a
    slot layout in an arcade or match-3 project), a Rescaffold replaces it too. It is recoverable
    from History…, which the note points to.
  - Gate: `check:project-scaffold` (the Book-of flow and layout in an arcade project replaced and
    backed up; same-kind, corrupt and kind-less flows, a Book-of flow in lines, cluster and Hold and
    Win projects, and a Book-of layout in lines and ways projects untouched; a concurrent save
    wins). Not run against live R2. salmons still needs an admin **Rescaffold** and then
    **Publish**.
- 2026-10-08 — **Add a bonus mode…, ＋ Coin overlay…, and the Hold and Win template in the split form**
  ([bonus-games.md](../design/bonus-games.md) Phase 6; detail in
  [status/bonus-games](bonus-games.md)).
  - **"Import a bonus…" (pots overlay hosts only) is now Add a bonus mode… on every card.** A respin
    mode of a same-client project arrives as a NEW mode (`_2` on a clash). It is started by the pots,
    triggers, meters or buy tiers the author ticks, and re-syncs alone.
  - **"＋ Pots overlay…" is now ＋ Coin overlay…**, with a style picker (Classic, 3 Pots; Collector
    has no preset).
  - **The Hold and Win template saves the split form.** The config normalizes byte-identically to
    before.
  - PR #1149. Gate: `check:add-bonus-mode`. Guide: [tools/game-maker.md](../tools/game-maker.md).
- 2026-10-08 — **Book of Thermopylae is Lines plus a preset** ([book-feature.md](../design/book-feature.md)
  Phase 5c). Create's **Game type** list no longer offers **Book of** (`RETIRED_GAME_KINDS` /
  `offeredGameKinds` in `gameKinds.ts`; the kind stays listed so its projects keep their name);
  **Lines** gains a **Preset** dropdown (_None_ / **Book of Thermopylae**). With the preset, the
  scaffold saves `gameConfigSeedFor('lines', 'bookOfThermopylae')` and lays the screens out from the
  Book-of reference set as a `lines` layout (`LINES_PRESET_SCENE_SET`); the overlay add-on keys
  `lines:<preset>`. The create action refuses a retired kind or an unknown lines preset. `/admin`'s
  create picker drops Book of, and its per-project kind picker shows it only as a project's current
  value (both actions refuse switching to it). Not changed: the Director's kind picker (filtered by
  its templates), `/api/launcher/projects` and Director runs, which still accept the kind. Gate:
  `check:project-scaffold` (the preset seeds config and Book-of scenes on lines only). Not
  browser-verified.
- 2026-10-04 — **Duplicate is shared with Invisible Director.** The body of
  `POST /api/game-maker/duplicate` moved, unchanged, into `$lib/server/duplicateProject.ts`, so
  Director's `gamemaker.create_from_template` adapter creates a project exactly as a person's
  **Duplicate · Everything** does. New `projects.director_template` flag, set from Admin › Projects
  (published projects only); see [docs/tools/director.md](../tools/director.md). Director PLAN
  2.1–2.3.
- 2026-10-03 — **Duplicate: name and key start empty.** The dialog prefilled the name as
  "<source name> copy" and the key followed the name, never the reverse. The pots overlay checklist
  said "key `borut-pots-sample`", so the owner typed only the key and the copy was called
  "BookOfBorutRemake copy". Both fields now start empty, as in Create, and **Duplicate** stays
  disabled until both are filled. That copy keeps its name until an admin renames it in
  `/admin` → Projects. The selector half of that report is in [launcher.md](launcher.md).
- 2026-10-03 — **Import a bonus: free spins too** (pots overlay open item 00). A source's free spins
  or reels mode imports as a mode of this project's own (`freeSpins_2`) on its own strips; screens
  and Flow re-tagged, Win Text untouched. Detail: [status/pots-overlay](pots-overlay.md).
- 2026-10-03 — **Duplicate: `full` starts unpublished, `setup` says it copies no art**
  (the pots overlay hub's Duplicate fix). The pots overlay checklist sent the owner to a `setup` copy of
  Book of Borut, which shipped 0 sheets, 0 rigs and 0 fonts (every reference re-based onto a
  prefix with no art). That copy looked broken. Detail in
  [pots-overlay.md](pots-overlay.md) Recent changes.
  - **`full` no longer copies `published/`.** It used to take the source's snapshots and live
    pointer, so before its own first Publish a player boot of the copy would serve the SOURCE's
    snapshot, and the card listed the source's versions. The doc backups stay excluded. The 4000
    cap counts only copied objects, so up to 5 snapshots (~240 files each for the Borut remake) no
    longer push a project over it.
  - **`deploy/` still travels, by evidence.** The Atlas Maker's Deploy writes packed pages and
    TexturePacker JSON there; `findDeployedPage` prefers them over the source page, and neither
    Publish nor the live assemble writes them (the exporter subtrees are regenerated, those are
    not). The gate shows the copy's atlas reading its page from the copied deploy, and another
    page without it. `storybook/` travels too: only `publish-storybook.mjs` writes it, so nothing
    would rebuild it for the copy.
  - **`deploy/` is copied last.** R2 stamps a copy with its write time, and in listing order
    `deploy/` landed before `manifests/` and `sheets/`. So an atlas whose manifest was re-saved after
    its deploy, with the page under `sheets/` (the test6 Flipbook → Atlas Maker case), resolved to
    its deployed page in the source and to the source page, of another packing, in the copy.
    Trade-off: an atlas re-packed in the source but not deployed shows its last deploy in the copy
    (Deploy it there).
  - **`setup` is honest in the UI.** The option reads "Game setup only (no art, sounds or fonts)".
    The note says the copy plays on placeholder art and the original's art draws blank, and the
    result message repeats it. No third "game + art" scope: without `deploy/` it would lose the
    deployed pages, and with it, it is `full` minus a few folders, a third folder list to keep in
    step with every tool.
  - **Symbols export:** built-in frames (`isBuiltinRegion`) are no longer reported in `missing`,
    which ended the false "will render blank" warning on every pots overlay project.
  - Gates: new `pnpm --filter launcher-api check:project-duplicate` (per-scope folders, no
    `published/` or backups, unpublished copy via the real `currentPointer`, rebase, cap counting,
    `deploy/` evidence and order); `check:pots-overlay-add-on` §6 (the real `exportEditorSymbols`).
- 2026-10-03 — **Import a bonus / Re-sync** (pots overlay Phase 7, #1022). The card actions and
  `POST /api/game-maker/import` (above); gate `check:bonus-import`.
- 2026-10-02 — **＋ Pots overlay add-on** (pots overlay Phase 6, #1017). The card action, the
  create-a-game checkbox and `POST /api/game-maker/add-on` (above). The scaffold now passes
  `SceneSetOptions` from the stored config's add-ons, so a re-scaffold of an overlay project seeds
  the overlay screens (byte-identical for every project without one, pinned by
  `check:pots-overlay-add-on`). Found by the `pipeline-concurrency` review and fixed: the scaffold's
  seed PUTs now carry `If-None-Match: *` (a first save landing between the HEAD and the PUT was
  erased), and the add-on refuses to write over a Game Config, layout or Symbols doc that does not
  parse (the loaders' fallback carried the stored ETag, so its `If-Match` passed). No lease check:
  `If-Match` is the floor, and an open tab's next save gets its conflict banner.
- 2026-10-01 — **A new Hold and Win project is scaffolded with its symbols doc** (H&W Phase 9b).
  `scaffoldProject` binds every Hold and Win symbol of the project's stored Game Config to its
  placeholder art in `symbols/symbols.json`, create-only; without it the game drew no coin art.
  `/admin` Rescaffold backfills an older project that has no symbols doc. Detail:
  [hold-and-win.md](hold-and-win.md).
- 2026-10-01 — **A new Hold and Win project is scaffolded with its Game Config** (#956). `scaffoldProject` writes `gameConfigSeedFor(gameType)` — the kind's default preset (Pots) — through the config store (`If-None-Match: *`, so a concurrent first `/config` save wins and an authored config is never touched). **Only preset kinds are seeded**; lines/ways/scatter/cluster/bookOf stay un-authored, so they still play the compiled template byte-identically. Before this a fresh `holdAndWin` project was dealt plain lines until someone saved `/config` once. Publish also returns `holdAndWinConfigMissing` and the card notes **⚠ dealt plain lines** for an older project without the block. Pinned by `pnpm --filter launcher-api check:project-scaffold`. Re-scaffold (`/admin`) backfills an older project.
- 2026-10-01 — **Hold and Win preset picker on Create** (H&W Phase 9a). Picking Hold and Win shows
  a **Preset** dropdown (Pots / Classic sticky / Collector streak); the scaffold seeds that preset
  instead of the default Pots. Other scaffold paths (`/admin`, Duplicate, re-scaffold) still seed
  Pots. Detail: [hold-and-win.md](hold-and-win.md).
- 2026-09-30 — **Ten Hold and Win detectors** in `gameProfile.ts` (`respin`, `jackpots`, `collector`, `boost`, `payer`, `mystery`, `pots`, `luckySpin`, `columnLetters`, `wheel`), each reading `config.holdAndWin` — they fire only for a Hold and Win project. Shipped with the block itself (Hold and Win Phase 2); detail in [game-config.md](game-config.md).
- 2026-09-29 — **The mock RGS deals from the version players boot (#870).** Players' mock follows `/api/game-config/mock?source=published` (the snapshot, so **Make live** rolls the math back too); Live ↗ and the home game cards are routed to a per-game authoring mock (`/api/<key>/authoring`, `source=live`) by `asAuthoringLaunch`. The "republish after any math change" trap in [publish-and-deliver](../guides/publish-and-deliver.md) is rewritten accordingly. Full write-up in [game-config.md](game-config.md).
- 2026-09-29 — **Publish refuses a paytable that drifts from a stored partner reference** (`paytable-drift`, admin-only override, bulk skips it). Detail in [game-config.md](game-config.md).
- 2026-09-29 — **Each published version records the engine it was made on.** `SnapshotMeta.engine` = `{ version, shortCommit }` of the runtime pointer (`_runtime/lines/current.json`, #844) at publish; the Published-versions row shows **engine <commit>**, and "Make live" says which engine the version was published on and that the game stays on the live engine. Deliberately a record, NOT a games.json `runtimeVersion` pin: a pinned game ignores the pointer, so pinning at every publish would stop auto-releases and the engine Runtime rollback from reaching published games. Data rollback and engine rollback stay two separate levers. Snapshots published before this show no engine tag.
- 2026-09-29 — **Published snapshots are live (#841) — measured.** Launcher deploy flipped ~3 min after the merge; the runtime release went green and the served bundle changed (`bundle.8HXZCXr4` → `bundle.C9SYCDAf`). Player `/api/editor/runtime` fetch, before → after republish: **remake 20.2–25.3s → 0.26–0.35s** (113ms in-browser), **test2 5.0–6.5s → 0.27–0.43s** (187ms in-browser); a reload revalidates to a **304 in ~120ms**; assets come from `/api/published/f/…` with `immutable` caching (remake: 74 asset requests, 0 from live `deploy/`). Publish itself: test2 ~10s, remake ~26s. Snapshot integrity checked straight in R2: every asset path `runtime.json` names exists in the snapshot's `deploy/` copy (remake 105/105, 241 files / 131.5 MB; test2 18/18, 46 files / 16 MB). Rollback on test2: **Make live** on the older version flipped the served ETag on the next request, and back again. A wrong `?k=` on the live test2 URL stops on "This game could not load" with 0 canvases. Authoring boots (`authoring=1`) still answer `live` in ~5s (test2). Follow-up fix: the version rows inherited the project cards' `.projects li` styling (tall bordered boxes) — now `.projects > li`.
- 2026-09-29 — **Players boot an immutable published snapshot; the runtime read path no longer exports for them.** Publish (single + bulk) assembles once under the project's deploy lock, validates the flow the bundle actually ships (`checkShippedFlowV2` — the stored-doc check still runs first for an instant refusal), copies `deploy/` to `published/<id>/deploy/` (server-side `CopyObject`; a source that vanishes mid-copy fails the publish instead of freezing a hole), writes `runtime.json`, registers the game, and only then CAS-flips `published/pointer.json`. `/api/editor/runtime` serves players from it (`X-IE-Runtime-Source: snapshot|live|live-fallback`), authoring boots stay live. Every `deploy/` writer in the launcher — the live assemble, Publish, and the desktop bake's nine `/api/editor/export-*` endpoints — now runs under `withDeployWrite` (per-project mutex + at most 2 assembles launcher-wide, the OOM cap the read path never had). Rollback, versions list, Play vs Live links on the Game Maker card. The game side stops honestly: a `?runtime=1` boot whose bundle fails shows "This game could not load" and never mounts the engine's sample game (see [engine.md](engine.md)). Offline contract: `pnpm --filter launcher-api check:published-runtime` (37 checks). Reviewed by the launcher-studio + pipeline-concurrency agents; their findings are fixed or listed under open items.
- 2026-09-28 — **Publish lists rig bundles that will be missing in-game.** The publish response carries `spinesMissing: { scene, symbols }` (scene-placed and symbol-bound bundles that resolved to nothing) and the post-publish note shows them with a ⚠, next to the licence and flow notes. Never blocking, like the region guard. Detail in [symbols.md](symbols.md).
- 2026-09-28 — **Publish refuses a flow with validation errors** (admin override; bulk skips it), and warns (`flow: 'absent'`) when a project has no saved flow. Create/Duplicate now scaffold `editor/flow-v2.json`. Full write-up in [flow.md](flow.md).
- 2026-09-28 (security) — **Publish accepts only a project the publisher can access.**
  `POST /api/game-maker/publish` and the desktop launcher's `POST /api/launcher/register-game`
  checked only that the project EXISTED, while the hub, `publish-all` and `/api/launcher/projects`
  offer only accessible ones. Single publish then pins the session to the project it built, so a
  crafted body handed a `gamePublish` holder another client's project in every session-scoped tool.
  Both now require `canAccessProject` (403 otherwise; unchanged for admins). Details:
  [launcher.md](launcher.md) Recent changes, 2026-09-28.
- 2026-09-08 — **the THIRD writer of `test_server/games.json` is guarded too.** The 2026-08-04 entry below hardened the portal's `upsertTestServerGame` and `scripts/publish-game-bundle.mjs`; the desktop launcher's `publish_game()` (separate `invisible-launcher` repo) was still doing an unguarded read-modify-write of the same global key. It now mirrors the identical `If-Match`/retry loop — [detail in launcher.md](launcher.md).
- 2026-08-24 — **bulk republish** on the project hub (see Current state): `Republish N stale games` / `Republish all`, a background sequential job + `/api/game-maker/publish-all`, and the shared `engineStaleness.ts` index behind both the badge and the run. Launcher-side only; no runtime release.
- 2026-08-21 — **Publish stopped being how a config change reaches the RGS.** The mock's math contract used to travel only inside the manifest entry Publish writes, so editing `/config` and not republishing left the client drawing one board against a server dealing another. `publishGame` now writes `docBase` + `readToken` (a pointer to the project's live config, not a copy of it) and its whole grid/cascade/protocol derivation moved into the shared `mockContract.ts` — the test server re-reads it and rebuilds the mock on its own. Publish still snapshots the contract as the offline fallback. Full write-up in [game-config.md](game-config.md); the tool guide's Publish step no longer claims a republish is needed for a math change.
- 2026-08-21 — **`Full-payline trace` no longer shows on a non-lines game.** The `winLine` detector already stood down for a non-lines win model, but its sub-option `fullPayline` read the Symbols flag alone — so a `ways` project advertised a payline trace over an overlay the runtime never draws. Both detectors now share one `winLineActive()` predicate in `gameProfile.ts`, which also closes the other half of the same gap (the trace showed when the win line was switched off in the Symbols tool), and covers the third sub-option, `paylineColors`. **Convention for the detector table: a sub-option's gate must include its parent's** — the profile is read as an assertion about the game, so a chip for a surface that is stood down is a lie, not a stale flag. Launcher-side only; no runtime release.
- 2026-08-20 — **project hub: profile chips + filter/sort/group + Duplicate** (see Current state). Launcher-side only; no runtime release needed. ⏳ owner live-verify owed: the chips against a real project, and one `setup` + one `full` duplicate against real R2.
- 2026-08-04 — **Publish's `test_server/games.json` write is now race-safe (multi-user-concurrency Phase 0).** The manifest is one GLOBAL key that two users publishing different games on different projects both read-modify-wrote unguarded, so the loser's entry was silently dropped — a race no project lease can catch. `upsertTestServerGame` (`testServerManifest.ts`) now reads with an etag, merges, and PUTs under `If-Match` (or `If-None-Match: '*'` when absent), retrying on a lost CAS so a concurrent merge re-reads the winner first. The standalone `scripts/publish-game-bundle.mjs` (own S3 client, no DB) mirrors the identical conditional-retry loop. **Kept as an R2 blob, not moved to Postgres**, because the separate `services/test-server` reads it directly from R2 and the no-DB ops script writes it — a table would break both (see the design doc's Phase 0 note). Verified offline with a CAS fixture over the real `precondition`/`ConflictError` module (create-from-absent, sibling-preserving merge, lost-CAS retry keeps both entries, corrupt-overwrite).
- 2026-07-27 — **stale-engine badge** on each project row (see Current state). Launcher-side only: read-only version compare (`_runtime/<id>/index.html` mtime vs. the game's manifest `updatedAt`) + amber badge wired to the existing Republish flow; ships on a normal launcher deploy, no runtime release.
- 2026-07-22 — **symmetric publish guard**: the desktop launcher's `POST /api/launcher/register-game` now refuses (409) to overwrite a card that was published online (its URL carries `?runtime=1`, detected by `isOnlineRuntimeGameUrl`). Mirrors the `hasOwnBuiltBundle` guard `publishGame.ts` already applies in the other direction, so online and desktop publishes can never clobber each other's card on a same-key mistake. Convention: keep the two keys distinct — `<game>` for the desktop build, `<game>remake` for the online one (as Borut already does: `bookofborut` desktop vs `bookofborutremake` online).
- 2026-07-17 — `/api/editor/runtime` single-flight + 10s cache + game-side retry + author-only stale banner + per-exporter timing logs. Root-caused from "a duplicated FX node only shows once in the game": the node had saved and published correctly — the game had never received the live doc, because the endpoint 502'd and fell back to baked data silently ([detail in history](../history.md))
- 2026-07-02 — Publish now pins the session to the project it built (`setActiveProjectKey`) ([detail in history](../history.md))
- 2026-06-26 — fixed the runtime symbol-map boot-order race (online game rendered template symbols, ignoring authored Symbols State Machine bindings); shared `_runtime/lines` bundle republished ([detail in history](../history.md))
- 2026-06-16 — Phase 0 generic-runtime boot live (`/api/editor/runtime`, `?runtime=1`, path-form asset serving); headless gate vs `test1` PASS ([detail in history](../history.md))
