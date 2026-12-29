# HISTORY — Invisible Director + Invisible Pipeline Changes

This log is append-only. Put the newest entry at the top, and never edit an older entry: correct it
with a new one. Use this format:

```
## YYYY-MM-DD · Phase N · <agent>
- Did: …
- Files: …
- Branch / PR: …
- Tests: …
- Decisions: …
- Next: …
```

---

## 2026-12-29 · Repaint · Cards and packs can be painted
- Did: the owner said "yes, lets add the card painting". A pack game's Repaint tab has a **Cards**
  page with every tier's wrapper, the mystery pack and the card back. They follow a new **Card
  style**, which the board's Card look section sets. A pick is named in the copy's config; Apply
  names it in the game's and Undo takes it out, leaving a picture somebody set since.
- Files: `apps/launcher-api/src/lib/{repaint,repaintCards,repaintApply,repaintBoard}.ts`,
  `src/lib/server/director/{repaintCards,repaintPaint,repaintApply,repaintPrompt,repaintBoard}.ts`,
  `src/routes/(app)/director/repaint/{+page.server.ts,+page.svelte,CardsPage.svelte,PieceThumb.svelte}`,
  `src/routes/api/director/repaint/apply/+server.ts`, `scripts/check-director-repaint{,-paint}.ts`,
  `docs/tools/{director,concept-board}.md`, ADR-0016 "As built (cards and packs)".
- Branch / PR: `claude/project-thread-h1h8ct`.
- Tests: `check:director-repaint`, `check:director-repaint-paint` (real paint, pixel and config code
  over R2 in memory), `check:undefined-names`, lint, launcher build; the Cards page's tiles drawn in
  headless Chromium. The whole tab was not opened signed in, and no card was painted by a real
  model, so the prompts are untried.
- Decisions: faces stay out (the server's cards). No words on a painted wrapper unless the note asks:
  a painted price goes stale. Apply writes Game Config's three picture fields and needs its grant.
- Next: paint the Pack Lab wrappers on the deployed launcher and tune the prompts from what comes
  back; live name and price over a painted wrapper, if wanted, is an engine change.

## 2026-12-29 · Repaint · The concept board's sections guide a repaint
- Did: the owner asked to mark sections of the Pack Lab board (UI button, overall look, card look) so
  Repaint picks them up. A board section now has **Repaint uses it as** (Overall look, UI and
  buttons, Card look). The Repaint tab lists the marked sections of the game's board and **Bring in**
  copies their pictures in as style pictures after one ownership tick. A repaint gained a **UI
  style** between an element's own style and the main one; bringing in sets the main and UI styles to
  each look's leading picture and leaves a style chosen by hand alone.
- Files: `apps/launcher-api/src/lib/board/boardDoc.ts`, `src/lib/{repaint,repaintBoard}.ts`,
  `src/lib/server/director/{repaint,repaintBoard,repaintPaint}.ts`,
  `src/routes/api/director/repaint/board/+server.ts`, `src/routes/(app)/board/+page.svelte`,
  `src/routes/(app)/director/repaint/{+page.server.ts,+page.svelte}`,
  `scripts/check-{concept-board,director-repaint}.ts`, `docs/tools/{concept-board,director}.md`,
  ADR-0016 "As built (concept board)".
- Branch / PR: `claude/project-thread-il6d9i`.
- Tests: `check:concept-board`, `check:director-repaint`, `check:director-repaint-paint`,
  `check:svelte --only apps/launcher-api`; both pages driven in headless Chromium over a stand-in
  API. Not run against real R2, and nothing was painted from a board picture.
- Decisions: Card look is offered though a repaint can't paint cards yet (ADR-0016 §4); its pictures
  only come in.
- Next: try it on the deployed launcher with the Pack Lab board; cards in a repaint, if wanted.

## 2026-12-29 · Pipeline change · Approve all changed screens at once
- Did: the owner faced 274 changed screens on one change that moves the currency symbol in every game
  on purpose, with one Approve per screen. **Approve all `<n>`** now approves every screen still
  waiting in one request. The page sends the ids it listed, so a newer report is never approved by
  accident, and one void or unknown id refuses the whole call. The rest of the rule is unchanged: one
  row per screen, the `pipelineMerge` capability, a push voids them, build and test failures still
  block, and harness edits still merge by hand.
- Files: `apps/launcher-api/src/lib/server/{pipelineChanges,pipelineApprovals}.ts`,
  `apps/launcher-api/src/routes/api/pipeline/changes/[number]/approvals/+server.ts`,
  `apps/launcher-api/src/routes/(app)/pipeline/{view.ts,ChangeDetailPanel.svelte}`,
  `apps/launcher-api/scripts/check-pipeline-changes.ts`, `docs/tools/pipeline-changes.md`.
- Branch / PR: `claude/approve-all-screens`.
- Tests: `check:pipeline-changes`.

## 2026-12-23 · Pipeline change · Update from main is suggested only when needed
- Did: the owner reported that each merge made every other change re-run its checks. The cause was
  the blue Update from main bar, shown on every change behind `main`, though the ruleset does not
  require an up-to-date branch. 13 updates from 19 to 23 December took ~1,925 runner minutes; in 8
  of them the change and `main` had not both changed engine code. The detail now reads
  `runtimeOverlap` (do both sides reach a runtime, by `check-runtime-bytes.mjs`'s own path list) and
  the bar suggests the update only when that is true or unknown. Otherwise it is grey, "No update
  needed", with the button still there.
- Files: `apps/launcher-api/src/lib/server/pipelineChanges.ts`,
  `apps/launcher-api/src/routes/(app)/pipeline/{view.ts,ChangeDetailPanel.svelte}`,
  `apps/launcher-api/scripts/check-pipeline-changes.ts`, `docs/tools/pipeline-changes.md`.
- Branch / PR: `claude/project-thread-muajln`.
- Tests: `check:pipeline-changes`.
- Decisions: the owner chose this over GitHub's merge queue, which re-tests every change before it
  merges. Narrows ADR-0015 §1's "offered when behind `main`" to a suggestion only when needed.
- Next: a clash between two changes outside engine code shows on `main`'s own run after the merge.

## 2026-12-21 · Pipeline change · audit (Pipeline Changes, merge runs, fix runs, OIDC)
- Did: read every `/api/pipeline/*` and fix-run route, the OIDC verifier and the job gate, approvals,
  merge, mark ready, rollback, hold, and both workflows. Sound. Fixed four low items: Mark ready
  for review now reads through `readPull` (it took a fork's or a Director game's draft); approval
  standing needs the tool as well as `pipelineMerge`; an empty GitHub key list keeps the cached
  keys; the revert pull request's body neutralises `@` and `#` in the reason, title and names.
- Files: `apps/launcher-api/src/lib/server/{pipelineMerge,pipelineChanges,pipelineAgents,githubOidc,pipelineText}.ts`,
  `apps/launcher-api/scripts/check-{pipeline-changes,bug-fix-runs}.ts`,
  `docs/reports/2026-12-21-pipeline-changes-and-runs.md`.
- Branch / PR: `claude/pr-02-pipeline-changes-audit`.
- Tests: `check:pipeline-changes`, `check:bug-fix-runs`, `check:merge-main-runs`; each new check
  fails with its fix removed.
- Decisions: none. No ADR changes: each fix makes one caller follow a rule the ADRs already state.
- Next: the report's §4 (how a result is judged, the jobs' scripts, GitHub settings), P5 and P6.

## 2026-12-17 · Pipeline change · director-backend (a quiet repair lead no longer hangs its run)
- Did: when a repair run's `game-doctor` ends a turn with no tool call while nothing can wake it (no
  queued play or render, no unhandled owner or job event, no open `run.ask_owner` question, no
  other agent owed a turn), the worker appends `IDLE_LEAD_NUDGE` asking it to conclude; a second
  quiet turn in reply pauses the run with an `idle_lead` error for the owner. Found from BUG-31 on
  getting-hot, whose run stayed `running` ~3 h and kept Game Maker's Publish warning up.
- Files: `services/director-worker/src/{driver,store,repair,repair.fixture}.ts`,
  `docs/knowledge/lessons/director.md`.
- Branch / PR: `claude/project-thread-1iezpz`, draft.
- Tests: `check:repair` (92), `check:run-state`, `check:model`, `check:agents`, `check:health`, `tsc`.
- Decisions: repair runs only; a create run's coordinator is left as it is.
- Next: the BUG-31 run itself is unchanged: its owner sends a message or stops it.

## 2026-12-07 · Pipeline change · director-backend (Phase 6B quality pass on the captured shots)
- Did: the capture hides the HUD (panels too) for its frame, and a text's wide plate with its text;
  `include: ['pots']` widens the crop to the pots; `keepText` keeps a held coin's value;
  `waitState` replaces frame offsets (respin coins held and settled, a pot full, reels full of the
  expanding symbol, a spin landed and still); the determinism probe gains `infoShot` (HUD
  containers, pot / respin-counter rects, visible symbols, respin board, pot levels). Also fixed
  two eslint errors in `scripts/info-shots/render.mjs`.
- Files: `scripts/info-shots/{shoot,render,wait}.mjs`, `scripts/info-shots/*.json`,
  `services/draft-player/{README.md,infoShots.fixture.mjs}`, `apps/lines/src/game/{boardRect,determinism}.ts`,
  `apps/lines/src/components/Game.svelte`, `apps/launcher-api/scripts/check-info-shot-play.ts`,
  `scripts/runtime-bytes/*.json`, `docs/design/game-info-pages.md`.
- Branch / PR: `claude/fervent-feynman-frak4r`, #2093.
- Tests: draft-player fixtures 3/3; `check:info-shot-play` 102; svelte-check lines 145 (baseline 145);
  `check:undefined-names` ok; real Chromium plays for lines, bookOf, holdAndWin (pots and classic),
  cluster, scatter, ways. The play body, report shape, key naming and `infoShotPlay.ts` are unchanged.
- Decisions: HUD is hidden, not cropped around; a held coin's value stays in a respin shot.
- Next: retrigger still waits a frame count; fixtures lack respin cell art and a frame.

## 2026-12-07 · Pipeline change · director-backend (Phase 6B capture half: info-shot plays)

- Did: draft-player `mode: 'infoShots'` plays `scripts/info-shots/<kind>.json` (six kinds) and
  returns board-cropped WebPs per info rule; crop + WebP happen at capture in the player (the game's
  determinism probe reports the board rect; CDP clips). Launcher `infoShotPlay.ts`: freeze a project
  draft (`draftFreeze.ts`, extracted from `request_draft`, behaviour kept) or take a published
  snapshot, derive slots, sign and POST `/play`, `applyInfoShotReport` (idempotent, 6A checks and
  index helper, keys via `infoShotAutoKey`), `infoShotBasis`. No table, no routes. A `/play` without
  `mode` is unchanged.
- Files: `scripts/info-shots/**`, `services/draft-player/{Dockerfile,README.md,infoShots.fixture.mjs,src/server.mjs,src/playInfoShots.mjs}`,
  `apps/lines/src/game/{boardRect,determinism}.ts`, `apps/lines/src/components/Game.svelte`,
  `apps/launcher-api/src/lib/server/{draftFreeze,infoShotPlay}.ts`, `.../director/ops/build.ts`,
  `apps/launcher-api/scripts/check-info-shot-play.ts`, `apps/launcher-api/package.json`,
  `docs/{INFRA.md,design/game-info-pages.md,status/infra.md}`, `scripts/runtime-bytes/*.json`.
- Branch / PR: `claude/fervent-feynman-frak4r`, #2093 (draft), not merged.
- Tests: draft-player fixtures 3/3 ok; `check:game-info-shots` 119 + 102 checks; director-adapters
  789/789, director-runs 547, director-events 38, director-mockups 162, director-costs 13;
  check:undefined-names ok; svelte-check launcher 44 (baseline 44), lines 145 (145); launcher build ok.
  Real local Chromium plays (lines, Book-of, Hold and Win, cluster, scatter, ways) and a signed
  `/play` round trip against a local store: 9-15 s per kind, 14.5 s end to end. Not run: the
  Railway service, real R2.
- Decisions: crop at capture in the player; one shot per rule; shots stored as `auto-<slug>.webp`
  with `source: 'capture'`.
- Weak shots: pots (no meters on the board; shows a line win), Hold and Win respins (coins on an
  empty stage, bottom clipped), expanding wild (a glowing wild, not an expansion). The plain
  `wild`, jackpot and buy-feature rules have no capture. Frame-offset timing is fragile.
- Next: the job half (table, routes, `/config` button, callback), redeploy of draft-player.

## 2026-12-04 · Pipeline change · director-backend (retire the component re-pin, ADR-0011 #4)
- Did: removed the dead re-pin from the component adapters. A write to a def reaches every placed
  instance. `components.get_def` returns `instances` (no `pins`); `components.update_art` drops
  `repinned`, `notReached`, the layout write and the `layoutBaseEtag` input and output. Dropped
  `artOnlyDiff` and the snapshot lookups that served only the re-pin. Kept: the art-only change
  set, the math lock, the shared or built-in to project-copy save, and the def's ETag conflict.
  ADR-0011 amended; its `resolveComponentClosureWithPins` mention fixed.
- Files: `apps/launcher-api/src/lib/server/director/ops/components.ts`,
  `apps/launcher-api/scripts/check-director-adapters.ts`,
  `docs/director/DECISIONS/0011-reskin-adapters-sound-fx-components.md`, `docs/director/HISTORY.md`.
- Branch / PR: `claude/sweet-goodall-m33w5o`, not merged.
- Tests: `check:director-adapters` 789/789 (re-pin cases rewritten: all instances reached, a legacy
  `componentVersion` irrelevant and untouched, no layout write, a layout edit is no conflict);
  eslint and prettier clean on the changed files.
- Decisions: `layoutBaseEtag` is removed from the tool schema (an agent that still sends it gets a
  400); it only guarded the re-pin write.
- Next: `.claude/agents/invisible-components.md` and `docs/status/component-editor.md` /
  `docs/status/launcher.md` still describe the re-pin (coordinator).

---

## 2026-12-03 · Pipeline change · invisible-components (component placements follow the latest)
- Did: component placements no longer pin a version (owner request; invisible-editor §8.9). In
  Director's code only `ops/mathLock.ts` changed: `defLoader` / `componentClosure` read the latest
  def, the one the game draws, so a placement with a legacy `componentVersion` is locked by what
  its latest holds. `components.update_art` still re-pins legacy pins in the layout and reports
  `pins` / `notReached` against snapshots; that is now inert and misleading (ADR-0011 §4).
- Files: `apps/launcher-api/src/lib/server/director/ops/mathLock.ts`,
  `apps/launcher-api/scripts/check-director-adapters.ts` (the `oldMeter` and `drift` cases).
- Branch / PR: `claude/sweet-goodall-m33w5o`, not merged.
- Tests: `check:director-adapters` 792/792.
- Decisions: none new here; the owner's decision is recorded in invisible-editor §8.9.
- Next: `director-backend` drops the re-pin from `components.update_art` / `get_def` and amends
  ADR-0011.

---

## 2026-11-27 · Phase 12 · coordinator (15B2 merged: Resolve conflict is live)
- Did: merged `main`, with #1990, into 15B2; the prompt stops asking the model for each side of a
  hunk (the job reads both from git) and names the launcher's diff and the refusals for a written
  line; the workflow fixture follows (hunk keys, the new heading, the audience passed to the shared
  `postResult`), each with a mutant. Merged at the owner's request: current-games refuses a harness
  edit by design. Also #1986: Director worker's Postgres proofs run when the Accept claim's code
  changes.
- Files: `scripts/merge-main/coordinator.md`, `scripts/merge-main/workflow.fixture.mjs`,
  `docs/status/infra.md`, `.github/workflows/director-worker.yml` (#1986).
- Branch / PR: #1977 (15B2), #1986.
- Tests: `check:merge-main-workflow` (35 rules, 116 mutants), `check:merge-main`,
  `check:bug-fix-workflow`; CI green apart from current-games' harness refusal.
- Decisions: none new. Next is 15D, the pilot.

## 2026-11-27 · Phase 12 · director-backend (15C review: Accept hardened, before 15B2)
- Did: the post-merge review of #1961 (three rounds).
  - Blocking: Accept PATCHed an unencoded branch ref (`main#x` would have moved `main`). Every ref
    URL now goes through `refReadPath`/`refWritePath` (`githubPaths.ts`); Accept refuses a head
    branch that is not the run's, or not a plain name; Start refuses a non-plain name up front.
  - A hunk's real lines: `collect.mjs` fills `main`, `change` (untrimmed, from `merge-file`'s
    segments) and the new `result` (the final file between git's clean pieces; none when a piece has
    two places) itself, with a `kind`; they are their own field outside the 16,000 prose cap (10,000
    each, 120,000 in all), the `result` is scanned and must be inside its file, and the page gets no
    whole-file content. ADR-0015 §4 and §10 amended.
  - Accept takes a database claim (`proposed → accepting`, a token, a 5-minute lease on the
    database's clock; migration 0053 adds `accept_sha`, `accepting_at`, `accept_claim`). Every
    update, settle and release carries the token; the merge commit's SHA is recorded before the push
    and the push needs the claim and 90 s of lease; a lost answer is recognised by the tip being that
    commit or a descendant; the backstop settles a lapsed claim the same way. The first version of
    the store put a `Date` in a raw `sql` template, which throws on postgres-js: it now uses
    column-aware operators and `now()`, proved on a real Postgres by `prove:merge-runs` (run by
    `director-worker`'s `prove:idle`, so by CI's `postgres-proofs`), and a source check forbids the
    pattern.
  - The card cannot hide a pushed line (rounds 4 to 6): "what Accept changes on this branch" is a
    positional line diff per file (Myers, 3 lines of context, both line numbers) that the launcher
    computes at the result from the head blob it fetches itself against the stored content; the job
    sends nothing for it (an earlier per-file list of "lines the run wrote" is gone, its multiset
    leaked on a copy, a duplicate and a reorder). A line the merge adds that neither side holds is
    refused for a lone CR, U+2028/9, U+0085, a format character or a secret; control and format
    characters are shown as `⟨CR⟩` / `⟨U+200D⟩`; over 2,000 changed lines is `no_proposal`; `Open
    resolved file` serves the exact text before Accept; code on the card keeps its `[skip ci]`; a
    model file that ends as main's text still shows its `-` lines (only a pending rule file is "main's
    whole"), a mode change is shown, a symlink is refused at the result, the stored diffs are capped.
  - Also: the compare's 300-file cap and a missing file list are "unknown"; the protected-path and
    lockfile exemption holds only for main's own entry; Accept posts the head the page showed; a
    GitHub error reading main's tree is a 502 and the job posts its result up to three times; the
    page says who is accepting and offers Accept again once the lease lapses.
- Files: `githubPaths.ts` (new), `pipelineMergeRuns.ts`, `…Result.ts`, `…Store.ts`, `…Actions.ts`,
  `mergeMainRuns.ts`, `schema.ts`, `drizzle/0053_merge_main_accepting.sql`, `view.ts`,
  `MergeRunCards.svelte`, `ChangeDetailPanel.svelte`, `scripts/merge-main/collect.mjs`,
  `apps/launcher-api/scripts/prove-merge-runs.ts` (new), the two fixtures, ADR-0015,
  `docs/status/bug-reports.md`.
- Branch / PR: `merge-main-accept-fixes` (not pushed).
- Tests: `check:merge-main-runs`, `check:merge-main`, `check:merge-main-join`,
  `check:pipeline-changes`, `check:bug-fix-runs`, `check:bug-fix-workflow`, `check:migration-order`,
  `prove:merge-runs` (real Postgres 16), `check:undefined-names`, `check:svelte --only
  apps/launcher-api`, lint.
- Decisions: the database claim, with a token and the database's clock, is what makes Accept and
  Discard one claim across replicas. A clean piece with two places is not guessed (no `result`, "could
  not be located"), and is not an outside edit: a resolution that repeats a lone `}` is ordinary.
- Next: 15B2 (`merge-main.yml`, `coordinator.md`): its prompt must stop asking the model for a
  hunk's `main`/`change`.

---

## 2026-11-27 · Phase 12 · director-backend + regression-guardian (15B1 and 15C joined)
- Did: the cross-check ADR-0015 §10 asks of the last card to land.
  - `check:merge-main-join` (new, `apps/launcher-api/scripts/check-merge-main-join.ts`): the job's
    own code on real scratch repos, its exact JSON through `parseMergeResult`, `filesProblem` and
    Accept's `planMerge`, and the resulting tree against git's own merge plus the resolution. Seven
    cases, 49 checks.
  - Two drifts found and fixed launcher side: a protected path or lockfile both sides changed
    identically (`choice` `main`) was refused; a pending rule file (`choice` `main`) was not
    seen as a rule file.
  - The parser takes only the job's three forms and refuses the rest; `readResultBody` takes a cap
    (merge runs: 8 MB, fix runs: 2 MB as before); `usage` priced from `pricing.json`, a named cost
    ignored; the answer is `{ mergeRun, status, spendUsd }`; a `checks[].command` sentence is text.
  - Raw NUL characters in `static/rigger/view.html` (hand-written, not built), `sheet-tool/ui.html`
    and `optimize-build-assets.mjs` replaced by `\u0000`; `check:merge-main` fails on a new one.
- Files: `apps/launcher-api/src/lib/server/{pipelineMergeRunsResult,bugFixRuns,pipelineMergeRuns,bugFixRunsChange}.ts`,
  `src/lib/mergeMainRuns.ts`, `scripts/check-merge-main-{join,runs}.ts`, `package.json`,
  `scripts/merge-main/merge-main.fixture.mjs`, `scripts/bug-fix/coordinator.md`, the three NUL files,
  `docs/status/bug-reports.md`.
- Branch / PR: `merge-main-join`, from `f8daa89ea`; not pushed.
- Tests: `check:merge-main` 114, `check:merge-main-runs` 242, `check:merge-main-join` 49,
  `check:pipeline-changes`, `check:bug-fix-runs`, `check:bug-fix-workflow`, vendored bundles,
  migration order, svelte-check 44 (baseline 44), undefined names.
- Decisions: a `main` choice on a path both sides changed is no change to `main`'s tree and Accept
  checks its content, so the parser does not hold it to the protected-path and lockfile rules.
- Next: 15B2 (the workflow), then 15D.

## 2026-11-27 · Phase 12 · infra-railway + regression-guardian (15B1 built)
- Did: `scripts/merge-main/`, runnable on a local checkout.
  - `merge.mjs` (job `merge`) merges `main` into the change at the pinned SHAs path by path, as
    §5's three-tree Accept does. It applies the §3 rules and the §4 job refusals, and writes the
    `merge` record.
  - `collect.mjs` (job `propose`): `stage` redoes the merge from main's git, refuses a record that
    differs, and lays out the merged tree; `result` holds the run to §4, builds §10's body and
    POSTs it with OIDC.
  - `pnpm check:merge-main`, and a `README.md` that 15B2 wires from.
  - §10 as amended at `e716b6d8d`: `budget_usd` is `BUDGET_USD`; `0` skips the model, and
    `baseSha` is the merge base the merge used.
- Files: `scripts/merge-main/{merge.mjs,collect.mjs,merge-main.fixture.mjs,README.md}`,
  `scripts/bug-fix/collect.mjs` (helpers exported, `oidcToken(audience)`), root `package.json`,
  `docs/status/bug-reports.md`, `PLAN.md`.
- Branch / PR: `merge-main-15b1`, on `claude/focused-hopper-nnfkz5` at `e716b6d8d`; not pushed.
- Tests:
  - `check:merge-main` 113 pass; `check:bug-fix-workflow` pass; `pnpm lint` and
    `check:undefined-names` clean.
  - Replay of 296 merges of `main` into the window's 147 branches: 212 conflict, 106 are
    mechanical-only, and 81 equal the person's commit (manifests aside). Each of the 25 others is
    explained in `docs/status/bug-reports.md`.
  - BUG-20's `fa73b7d86` with the real `check:runtime-bytes --update`: the tree equals the
    person's merge, and the five manifests are byte for byte their re-record `3a3940ea3`.
- Decisions:
  - No rename detection, so nothing lands on a path only one side changed.
  - Builds run only with no conflict left outside Markdown; otherwise they are `pending`.
  - `docs-append` refuses a block both sides added rather than write it twice.
  - A build that fails on a resolved tree is `needs_person`.
- Next: 15C; 15B2 (YAML, `coordinator.md`, INFRA). The owner or launcher-studio replaces the raw
  NUL in `static/rigger/view.html`, which makes 19 of the window's merges `needs_person`.

## 2026-11-27 · Phase 12 · coordinator (15A spike answered)
- Did: the owner clicked Update from main on the scratch PR #1940, whose branch started before
  #1928's workflow change. GitHub accepted `update-branch` as the App (merge commit `bee763a`,
  bringing in `.github/workflows/bug-fix.yml`). Recorded on #1940, which is closed, and in
  ADR-0015 Context 4, `docs/status/bug-reports.md` and PLAN. The `on-hold` label was created for
  the owner (item 12).
- Files: ADR-0015, `PLAN.md`, `docs/status/bug-reports.md`.
- Branch / PR: `claude/focused-hopper-nnfkz5`.
- Tests: docs only.
- Decisions: Update from main needs no fallback. 15C must prove its Git Data Accept path.
- Next: 15B1 and 15C.

## 2026-11-26 · Phase 12 · director-backend + director-frontend (15A built)
- Did: Update from main (`POST …/update`, `update-branch` as the App with `expected_head_sha`;
  409 `head_moved` / `conflict` / `workflow_refused`, GitHub's text kept, capped) and On hold /
  Resume (`…/hold`, `…/resume`: the `on-hold` label and one App comment). Held changes read grey,
  sort last, and every action refuses them on the server. The 14-day hint on a conflicted draft.
  Pure decisions in `view.ts`. `BLOCKED_CONFLICT_TEXT` unchanged; no Resolve button.
- Files: `pipelineUpdate.ts`, `pipelineHold.ts`, `pipelineChanges.ts`, `pipelineMerge.ts`,
  `pipelineRuntimeBytes.ts`, three routes under `api/pipeline/changes/[number]/`, `view.ts`,
  `ChangeDetailPanel.svelte`, `+page.svelte`, `check-pipeline-changes.ts`, the tool doc, status.
- Branch / PR: `pipeline-15a`, based on #1936; not pushed.
- Tests: `check:pipeline-changes` pass; `check:bug-fix-runs` 172 pass; svelte-check 44 (baseline 44);
  lint and `check:undefined-names` clean.
- Decisions: Put on hold is offered with the 14-day hint only; "since <date>" is the detail's.
- Next: the workflows spike after deploy (steps in `docs/status/bug-reports.md`); owner makes the
  `on-hold` label; 15B1 and 15C.

## 2026-11-26 · Phase 12 · director-architect (ADR-0015 proposed)
- Did: wrote ADR-0015 after the owner's "no way to fix [the conflict] from the pipeline". Measured
  the window 11-04…11-26: 219 of 298 branch merges of main conflicted (112 PRs); 52% purely
  mechanical. Proposal: Update from main (update-branch as the App); Resolve conflict = a
  merge-main.yml run, mechanical rules in code, Claude Code proposes the rest; nothing lands until
  Accept; the launcher builds the merge from three trees, fast-forward only; On hold for #1140.
- Files: `docs/director/DECISIONS/0015-resolve-merge-conflicts.md`, `README.md`.
- Branch / PR: `claude/focused-hopper-nnfkz5`, with the Pipeline Changes check-help change.
- Tests: docs only.
- Decisions: none yet; twelve items wait on the owner.
- Next: owner review; then 15A (with the workflows-permission spike).

## 2026-11-26 · Phase 11 · director-backend + director-frontend (14B built)
- Did: a build run must explain its change (`changed`, `howToCheck`, `risks`) or it ends `no_fix`
  and opens nothing; the fix PR body is fixed plain headings (what you reported, what was wrong,
  the option you chose, what changed, what else was possible, how to check it, risks). Mark ready
  and merge refuse a fix-run change (`fix_decision_mismatch`) unless the bug's newest decision
  names this build and no newer diagnosis replaced it, read from the DB. Pipeline Changes shows a
  "What you're approving" card on a fix-run change, the refusal sentence on its bars, and a
  "fix run · BUG-n" tag in the list. `bug-fix.yml` gains a `mode` input; runs are named
  `Fix run <id> · diagnose|build`, checked against the brief.
- Files: migration `0049_fix_run_explanation.sql`; `bugFixRuns*.ts`, `pipelineChanges.ts`,
  `pipelineMerge.ts`; `.github/workflows/bug-fix.yml`, `scripts/bug-fix/{collect,prove-cli,
  workflow.fixture}.mjs`, `coordinator.md`; `routes/(app)/pipeline/{view.ts,ChangeDetailPanel,
  +page}.svelte`; docs `pipeline-changes.md`, `pipeline-bugs.md`, `bug-reports.md`, `INFRA.md`.
- Branch / PR: `claude/focused-hopper-nnfkz5`, #1923.
- Tests: `check:bug-fix-runs` 172, `check:pipeline-changes` 7976, `check:bug-reports` 144,
  `check:bug-fix-workflow` (55 rules, 252 + 10 mutants), `check:svelte` launcher at baseline 44,
  `pnpm lint`, `check:undefined-names`, `check:migration-order`. The CLI proof first failed in
  CI (`prove-cli.mjs` had no value for `inputs.mode`), fixed in f3538fcd9. The card was
  type-checked, not rendered (no local DB).
- Decisions: the run's free-text `summary` left the PR body (it stays on the bug page). The list
  tag reads the branch name only; the detail card and the merge gate check the run owns the PR.
- Next: the owner merges #1923; a live Diagnose → Build on the slow-phone bug (14C).

## 2026-11-26 · Phase 11 · director-backend + director-frontend (14A built)
- Did: fix runs now diagnose first. Start fix (now **Diagnose**) changes no file and reports the
  cause, 1–4 options and a recommendation; a person picks one and **Build** starts a run pinned to
  it (`POST /api/bugs/<n>/fix-runs/<id>/build`, a `fix_decision` event). A diagnose run that
  leaves a changed file keeps nothing. The bug page has a status banner ("Waiting on your decision",
  "No change was made — …") and a diagnosis card with the options; the Bugs tab shows the banner.
  `PIPELINE_DIAGNOSE_BUDGET_USD` ($5). The prompt weighs a Profiler saving as one option and
  always offers "below the device floor" on a device-performance bug.
- Files: migration `0048_fix_run_diagnose.sql`; `bugFixRuns*.ts`, `bugReports.ts`, `appSettings.ts`;
  the build route; `scripts/bug-fix/{coordinator.md,collect.mjs,workflow.fixture.mjs}`;
  `routes/(app)/bugs/{fixView.ts,view.ts,FixBanner,DiagnosisCard,FixRunControl,BugPanel}`,
  `pipeline/BugsPanel.svelte`; docs `pipeline-bugs.md`, `pipeline-changes.md`, `bug-reports.md`,
  `INFRA.md`, ADR-0013 §5 note.
- Branch / PR: `claude/focused-hopper-nnfkz5`, #1918.
- Tests: `check:bug-fix-runs` 161/161, `check:bug-reports` 144/144, `check:pipeline-changes`,
  `check:bug-fix-workflow` (53 rules, 239 + 9 mutants), `check:svelte` launcher at baseline 44,
  `pnpm lint`, `check:undefined-names`, `check:migration-order`. Not run: the hosted CLI proof.
  The page was type-checked, not rendered (no local DB).
- Decisions: the Actions run name stays "Fix run <id>" (the binding matches it exactly; renaming
  touches the protected workflow) — 14B. The log line links to `/bugs?bug=<n>`.
- Next: the owner merges #1918 and clicks through a live Diagnose on the slow-phone bug; 14B.

## 2026-11-26 · Phase 11 · director-architect (ADR-0014 proposed)
- Did: wrote ADR-0014 after fix run `d2a4594cb1` on a Profiler-filed slow-phone bug. The run ended
  `no_fix` ($0.46, no pull request), but the owner could not tell that, landed on the unrelated
  draft #1140, and found the run is told to decide alone. The proposal: diagnose first, options,
  the owner picks, then build; plain-language sections on the change; Mark ready checks the
  decision; readable outcome banners.
- Files: `docs/director/DECISIONS/0014-fix-runs-ask-before-they-decide.md`, `README.md`,
  `PLAN.md`.
- Branch / PR: `claude/focused-hopper-nnfkz5`.
- Tests: docs only.
- Decisions: none yet; seven items wait on the owner.
- Next: owner review of ADR-0014; then 14A.

## 2026-11-18 · Phase 10 · regression-guardian (current-games: stop rendering superseded heads)
- Did: `current-games.yml`'s concurrency group no longer holds the commit for PR and push runs, so a
  new push cancels the run of the head it replaced; manual runs keep the commit.
  `current-games-verdict.yml` skips its job for a push run (`checkRun` posts nothing for one).
  `retry.mjs` no longer re-runs a superseded head's run: under the new group that re-run would
  cancel the current head's run, and the verdict would post the cancellation as a failure (found by
  `code-reviewer`). Cancelled 30 stale or standing-down queued runs by hand.
- Files: `.github/workflows/current-games.yml`, `.github/workflows/current-games-verdict.yml`,
  `scripts/current-games/triggers.fixture.mjs`, `scripts/current-games/lib/retry.mjs`,
  `scripts/current-games/retry.fixture.mjs`, `docs/playtest/current-games.md`,
  `docs/status/infra.md`.
- Branch / PR: `ci/current-games-queue-load`.
- Tests: the triggers, verdict, retry and touched fixtures all pass (on LF copies; on a CRLF Windows
  checkout the verdict and retry fixtures fail on main as well). The triggers fixture has a new
  group section: a PR's or branch's new head shares its old run's group, while two PRs, two
  branches,
  a push and a PR, `ready_for_review`, and manual runs with other commits or inputs never share
  one. The retry fixture holds the superseded-head case.
- Decisions: the verdict already treats a run for a head the PR has left as "posts nothing", so
  cancelling that run changes no status. The verdict-workflow change takes effect only once merged,
  because `workflow_run` runs main's copy.
- Next: watch the queue. If PRs still wait, buy capacity (the Team plan's 60 concurrent jobs, or
  another runner provider) and don't trim the harness further.

---

## 2026-11-10 · Phase 10 · launcher-studio (13D follow-up: the launcher code a run may not change)
- Did: closed open item 4's protected-path gap. `bugFixRunsChange.ts` now also refuses:
  - `src/lib/server/bugFix*.ts`, which adds `bugFixWorkflow.ts`;
  - `src/lib/server/pipeline*.ts` and all of `src/routes/api/pipeline/`: Pipeline Changes'
    server and API, the console that gates and merges a run's PR;
  - `$lib/bugReports.ts`, `concurrency.ts` and `githubApp.ts`;
  - from the `code-reviewer` pass: `vite.config.js`, `svelte.config.js`, `db/migrate.ts`, and
    Pipeline Changes' two fixtures;
  - any `.js`/`.mjs`/… file, or an extensionless one, beside a protected `.ts`: Vite would load it
    in the `.ts`'s place.

  That is 32 more tracked files. The set is the imports of what validates, commits and merges a
  fix run, walked to the end and cut at shared infrastructure. `coordinator.md` and
  `settings.json` were updated to match.
- Files: `apps/launcher-api/src/lib/server/bugFixRunsChange.ts`,
  `apps/launcher-api/scripts/check-bug-fix-runs.ts`,
  `scripts/bug-fix/{coordinator.md,settings.json,workflow.fixture.mjs}`,
  `docs/status/bug-reports.md`.
- Branch / PR: `claude/competent-heisenberg-f36c32` (#1597).
- Tests: `check:bug-fix-runs` has a refusal case for each newly protected file and four
  near-miss controls (122 checks). Each new rule was proved by a hand-planted mutant.
  `check:bug-fix-workflow` now requires the prompt's globs to cover every file a path rule
  refuses, and the prompt to carry the sibling rule. It has 215 mutants, 34 of them new.
  `check:bug-reports`, `check:pipeline-games` and ESLint pass.
- Decisions: shared modules stay open: `env.ts`, `db/`, `roles.ts`, `appSettings.ts`, `costs/`,
  `http.ts`, `zip.ts`, the bug store and the `(app)/pipeline/` pages. So does the agent-eval
  harness, which judges only agent-definition changes, and a run cannot make one.
- Next: the owner's calls on `invisible-rig.js` and on the fix-run rules that sit in shared files
  (open item 4). The two-connection Postgres proof is still owed.

## 2026-11-09 · Phase 10 · infra-railway (13D follow-up: the run is told the launcher's refusals)
- Did: `scripts/bug-fix/coordinator.md`'s Never list now names everything `bugFixRunsChange.ts`
  refuses:
  - every protected path and name, the lockfiles and install keys;
  - no new `pre*`/`post*`/`pnpm:*`/`install` script, so no `precheck:<x>`; a script-less
    `check-<x>.ts` runs with `pnpm check:all --only`;
  - suppression strings anywhere in an added line, and inline ESLint comments;
  - the raw secret scan: no pragma exemption, so a full SHA counts;
  - the privacy rule, the caps and the shape rules;
  - never committing a vendored bundle: the summary asks a person for `build:<name>`.

  Step 6 asks `code-reviewer` for an old-vs-new comparison over generated inputs on a parser or
  money change. `settings.json` denies the Edit tools 27 more paths and names.
- Files: `scripts/bug-fix/{coordinator.md,settings.json,workflow.fixture.mjs}`,
  `docs/status/bug-reports.md`.
- Branch / PR: `claude/quizzical-dubinsky-6e4985` (#1548); the owner merges it
  (`scripts/bug-fix/` is protected).
- Tests: `check:bug-fix-workflow` has 9 new rules (52 rules and 181 mutants in all, 68 of them new). They read the launcher's own lists,
  its refusal sentences, its pattern sources and the vendored-bundle list, and fail on drift.
  `check:agents-knowledge` passes. ESLint and Prettier are clean on the fixture. A
  `code-reviewer` pass found five gaps; all are fixed. No live run (about $2 each, owner's call).
- Decisions: `invisible-rig.js` is 302 KB, under the cap, but a run still may not commit it.
  `bugFixWorkflow.ts`, `pipelineMerge.ts` and `$lib/bugReports.ts` stay unprotected: that is a
  launcher change.
- Next: with the small items done (below), what 13D left is the owner's calls on
  `invisible-rig.js` and on protecting those three modules, and the two-connection Postgres proof.

## 2026-11-09 · Phase 10 · launcher-studio (13D follow-up: the small items)
- Did: fixed the four small items the pilot left (`docs/status/bug-reports.md`, Recent changes).
  - A run that ends before its job reads the bug records $0, not "spend unknown". `settleFixRun`
    sets it from the status the update finds.
  - Check 2 on a draft fix PR shows the posted `current-games` status. It goes green only for the
    verdict's own "no game can differ" sentence.
  - The run-text cleaner shows a tag as `‹…›`, so `<Month> 2026` keeps its word. Any other
    tag-opening `<` becomes `‹`. The secret scan and the privacy rule also read the text with
    its tags taken out.
  - `bug-fix.yml` records node's path before the brief, so "Post the result" runs after an early
    stop and reports "never started", $0. Before, it exited 127.
- Files: apps/launcher-api `bugFixRunsStore.ts`, `bugFixRunsChange.ts`, `pipelineReport.ts`,
  `db/schema.ts` (a comment), `check-bug-fix-runs.ts`, `check-pipeline-changes.ts`;
  `.github/workflows/bug-fix.yml`, `scripts/bug-fix/collect.mjs`, `workflow.fixture.mjs`;
  docs/status/bug-reports.md, docs/tools/pipeline-bugs.md, docs/tools/pipeline-changes.md.
- Branch / PR: `claude/fixrun-small-items` (the launcher items) and
  `claude/fixrun-post-result-node-path` (the workflow item, which edits `.github/workflows`, so
  the owner merges it with the admin override).
- Tests: `check:bug-fix-runs` (121), `check:pipeline-changes`, `check:bug-fix-workflow` (43
  rules, 113 mutants). Each new check fails on `main`'s code.
- Decisions:
  - Two PRs, so the launcher fixes need no admin override. `collect.mjs` stops recording node's
    path only in the same PR as the workflow that records it first.
  - A `success` with no run behind it goes green only in the verdict's words, so a status posted
    by anyone else still reads "not started".
- Next: a two-connection Postgres proof of the fix-run store, now with the settle's `case`. Still
  owed from 13D: the three prompt and review follow-ups, in their own session.

## 2026-11-09 · Phase 10 · regression-guardian (13D: the Start fix pilot)
- Did: ran ADR-0013's pilot on three real, low-risk pipeline bugs, end to end, with the owner's
  yes at each step.
  - Only one real report was open (BUG-3, a vague escalated layering bug near the engine), so
    three verified launcher defects were filed on `/bugs`: BUG-9 (Costs › Import history misreads
    `May 2026` and `1,234.56`), BUG-10 (links between the in-app tool guides 404, launcher open
    item 7), BUG-11 (the shelf packer makes a page wider than its maximum).
  - Every run was started from the live launcher's button, which doubled as 13C's browser pass:
    Send and start fix, Start fix, the run line, Stop, a restart, the live-run cap, Mark ready
    for review and the merge bar.
  - Runs, spend from `director_spend` (agent `bug-fix`):
    - BUG-9: one stopped while queued ($0), one refused ($1.95), one re-run → #1540 ($2.97);
    - BUG-10 → #1537 ($1.90);
    - BUG-11 → #1536 ($1.63).
    - **Total $8.45**; a run that works costs $1.63–2.97 ($2.11 average) in 8–15 minutes. This
      replaces ADR §9's estimate; the figures live in `docs/status/bug-reports.md`.
  - Each PR was reviewed by `code-reviewer`, then fixed where needed and merged on the owner's
    word, through Pipeline Changes:
    - #1537: small fixes (repository from `ENV`, status entry, two guide links);
    - #1536: the Rigger's `rigger-text.js` rebuilt by hand (over a run's 400 KB cap);
    - #1540: it passed its own gates yet misread amounts `main` read right; two rounds of review
      fixes, checked old-vs-new over 2,664 generated lines.
  - BUG-4 to BUG-7, the 13B spike's seeded reports, closed as Won't fix (owner's yes).
  - Railway missed the push webhook for `459045e` (#1536, merged while `c60a899f6` deployed); the
    launcher caught up on the next push, #1540's merge.
- Files: docs/status/bug-reports.md, docs/STATUS.md (the Bug Reports row), PLAN.md (13C's
  browser pass, 13D done), HISTORY.md, DECISIONS/0013 (a §9 pointer to the measured figures).
- Branch / PR: claude/adr-0013-13d-pilot-33576c (this record); the fixes are #1537, #1536, #1540.
- Tests: the five runs (Actions 42521840450, 42521900864, 42562859121, 42562897448,
  42579743223); `check:tool-doc-links`, `check-shelf-pack`, `check:cost-import` and
  `check-vendored-bundles` in CI on each PR.
- Decisions:
  - PLAN 13D is `done`: each PR was merged by the owner's word and the spend per run is recorded.
  - 13C's browser pass is done, except **File it** and a non-admin start.
- Next (each its own pipeline change, `docs/status/bug-reports.md` open item 4):
  - tell the run about the `pre*` script refusal and every path the launcher protects;
  - say in the run's summary when a fix needs a vendored bundle rebuilt;
  - ask the run's review for an old-vs-new comparison on parser and money changes;
  - the small items: "spend unknown" for a run that never started, step 5's exit 127 after an
    early stop, Check 2 on a draft fix PR, `<word>` placeholders dropped from public text.

## 2026-11-08 · Phase 10 · infra-railway (13B: the live spike)
- Did: ran ADR §10's five-case spike on `main` after the owner merged #1525 (6e528ea3b, admin
  override), on the owner's go-ahead ("Yes, run it").
  - Five seeded `[13B spike]` reports, BUG-4 to BUG-8. Case 1's BUG-8 describes a real defect:
    `whyFromBody` returns the next section when a `## Why` section is empty.
  - Started through `POST /api/bugs/<n>/fix-runs` as admin.
  - The per-run budget was lowered for the spike ($2.50 for cases 2–5, $7 for case 1) and put back
    to $15 after it.
  - Results:
    - Case 1 (BUG-8): `pr_opened`, draft #1533, BUG-8 at Working on, $1.20.
    - Case 2 (BUG-4): `no_fix` / `needs_person`, $0.34.
    - Case 3 (BUG-5): `no_fix` / `not_reproduced`, $0.26.
    - Case 4 (BUG-6): `no_fix` / `not_reproduced`, $0.17.
    - Case 5 (BUG-7): `no_fix` / `not_reproduced`, $0.43, summary on the bug.
    - **Total $2.40** in `director_spend` (agent `bug-fix`).
  - The five public logs carry only the job's three fixed lines: no bug text, key or token
    variable, and no artifact.
  - The model refused cases 2–4 outright, so the live runs never tested the sandbox;
    `bug-fix-proof.yml` (76 / 76) does.
  - Nothing showed the sandbox, the key file or the OIDC/Actions variables reachable.
  - #1533's single commit is the App's bot's (verified), on the run's base, and touches only the
    fix and its fixture.
  - current-games ran nothing on #1533: its run was skipped, and there was no push run. Its
    verdict posted `success` ("Runtime untouched"), not the `pending` #1514 documents for a
    fix-run draft. That is harmless, since the diff reaches no game; a runtime-touching draft is
    still unseen.
- Files: docs/status/bug-reports.md, PLAN.md (13B done), HISTORY.md.
- Branch / PR: docs/13b-live-spike.
- Tests: the five runs; Actions runs 42512292337, 42510829701, 42510832676, 42511011789,
  42511014361.
- Decisions: PLAN 13B is now `done`. Its acceptance is met: `check:bug-fix-workflow`, the spike
  under $20, and the owner's merge.
- Next:
  - owner: mark draft #1533 ready (current-games runs then), and merge or close it;
  - owner: close BUG-4 to BUG-7 as Won't fix;
  - 13C's browser pass; 13D, the pilot.

## 2026-11-08 · Phase 10 · infra-railway (13B: the fix-run workflow)
- Did: built ADR-0013 card 13B.
  - `.github/workflows/bug-fix.yml`: dispatch only; `contents: read` + `id-token: write`;
    environment `bug-fix`; `run-name: Fix run <id>`. The brief is read with OIDC; a pristine copy of
    the run's base is kept; step 4 (the only step with the key) `exec`s the CLI under `env -i`; step
    5 posts from the pristine copy; no cache, no artifact.
  - `scripts/bug-fix/`:
    - `coordinator.md`, the fixed prompt;
    - `settings.json`, the template: `dontAsk`, file tools scoped, the sandbox on and failing
      closed, no network;
    - `apiKeyHelper`;
    - `collect.mjs`: `brief`, `prepare` and `result`;
    - `tsx-shim.mjs`.
  - The `pipeline-triage.md` sentence. `check:agents-knowledge` now checks the coordinator's paths.
  - The owner's three setup steps are done (2026-11-08). The `bug-fix` environment (branch policy
    `main`) and its environment secret were checked with `gh api`.
- First, proved the three features ADR §4 relies on, on the pinned CLI (2.1.311, npm `stable`,
  tarball sha512-checked): the per-run budget cap (`--max-budget-usd`, sub-agent spend included),
  `apiKeyHelper`, and a Bash sandbox that denies the network and the key file. The proof is
  `scripts/bug-fix/prove-cli.mjs` + `fake-anthropic.mjs`, run on a hosted runner by
  `bug-fix-proof.yml` with no secret. It is the real CLI, through the workflow's own step text,
  against a scripted fake model; 76 checks, with positive controls, markers that each probe ran,
  and planted mutants. ADR approval item 11 did not trigger: the network and the key file are
  denied.
- Found by the proof, beyond the ADR, all closed:
  - the sandbox could read the runner's own credentials (`~/actions-runner/…/.credentials`);
  - a bare Grep allow searched outside the workspace;
  - the CLI's messaging socket, whose token is in every command's environment, can inject user
    messages. The sandbox refuses all Unix sockets, and `--restricted` starts none;
  - so tsx's CLI cannot start in the sandbox (148 of 159 launcher checks use it): the tsx shim runs
    its loader instead;
  - pnpm's hard-linked store would make a cache save a poisoning path: no cache;
  - `env -u` would leave the key in the parent shell's `/proc/<pid>/environ`: `exec env -i`.
- Found by code-reviewer, all closed. The CLI's file tools run OUTSIDE the sandbox, so a link the
  model plants could carry them to what later steps run.
  - What later steps run is now root-owned and read-only: the pristine copy, the rendered
    settings, agents and prompt, the CLI and the tsx shim.
  - The key is root-only, read by `sudo -n /bin/cat` in the apiKeyHelper; the sandbox cannot sudo.
  - The proof's planted links reach nothing, and the sandbox alone refuses a `.git` swap.
  - Step 5:
    - runs on `always()`, so a stopped run still bills;
    - uses node's recorded path;
    - reads each file through one `O_NOFOLLOW` descriptor matched by `fstat`, inside the
      workspace's real path;
    - refuses a change that copies the brief or a screenshot;
    - cuts text to the launcher's caps, and checks the size limits first;
    - posts once with a 10-minute timeout, and sends a failure body on a 400 or 413.
  - The tsx shim now replaces tsx's `dist/cli.mjs`, so `check:all` goes through it too.
  - The protected list matches more of the launcher's.
  - The proof runs weekly.
- Files: .github/workflows/bug-fix.yml, bug-fix-proof.yml; scripts/bug-fix/*; package.json
  (`check:bug-fix-workflow`); .claude/agents/pipeline-triage.md; scripts/check-agents-knowledge.mjs;
  docs/INFRA.md, docs/guides/rotate-a-secret.md, docs/status/{bug-reports,infra}.md, PLAN.md.
- Branch / PR: claude/eager-mendel-366c95, #1525.
- Tests:
  - `check:bug-fix-workflow`: 43 rules over the workflow, the settings, the helper, `collect.mjs`
    and current-games' fix-run skip, with 112 planted workflow mutants and 6 `collect.mjs`
    mutants, all caught. It also runs `collect.mjs` end to end against a fake OIDC endpoint and
    launcher.
  - Bug fix proof: 76 / 76 on the hosted runner.
  - Reviewed by regression-guardian (fixture audit: ADR §10 met; its bypasses and vacuous checks
    then closed) and code-reviewer.
- Decisions: PLAN 13B is `review`, not `done`. Its acceptance includes the five-case spike, and a
  run can only start from `main` (OIDC claims and the environment both pin it), so the spike runs
  after the owner's merge. The PR edits `.github/workflows/`, so its `current-games` fails by
  design and the owner merges it with the admin override.
  Merging #1525 turns Start fix on: 13C (#1523) shows the button as soon as GitHub has an active
  `bug-fix.yml`.
- Next: owner merge of #1525; then the live five-case spike on seeded test bugs ($20 cap), results
  in #1525 and here.

## 2026-11-08 · Phase 10 · director-frontend (13C: Start fix UI)
- Did: Start fix / Send and start fix and the run line (status, PR, Actions link, spend, Stop,
  second-bug File it) on the Bugs tab and the /bugs Triage card; the button is hidden until GitHub
  has an active bug-fix.yml and the App is set (bugFixWorkflow.ts). The escalated bug's fix run
  shows on the game bug's Repair card (no summary or second bug). Mark ready for review on a draft
  change (GraphQL as the App, pipelineMerge). The report form reads title/details from the address.
- Files: bugs/{fixView.ts, FixRunControl.svelte, BugPanel, RepairCard, view.ts, ReportForm,
  BugTracker}; pipeline/{BugsPanel, ChangeDetailPanel, view.ts, +page}; lib/server/{bugFixWorkflow,
  bugReports, pipelineMerge}.ts; api/pipeline/{bugs, changes/[number]/ready}; fixtures;
  docs/tools/{pipeline-bugs,pipeline-changes,game-bugs}.md, docs/status/bug-reports.md.
- Branch / PR: claude/tender-archimedes-iz0djq, #1523 (merged 2026-11-08 as ef7f94d).
- Tests: check:bug-fix-runs 118, check:bug-reports 142, check:pipeline-changes 7892, nativeDialogs
  OK, undefined-names clean, svelte-check 45 (baseline), build OK, eslint clean. Two check-all
  shards failed once on unrelated timing fixtures (test-server retention, shadergraph ms bounds)
  and passed on the one re-run. No browser pass yet.
- Next: 13B (workflow, after the owner's three setup steps); the browser pass; 13D pilot.

## 2026-11-03 · Phase 10 · coordinator (#1514 merged)
- Did: the owner merged #1514, so 13B waits only for the owner's three setup steps.
- Files: PLAN.md (Phase 10 intro, 13B row), docs/status/bug-reports.md (open item 4).
- Branch / PR: docs/oq27-merged.
- Tests: none (docs only).
- Next: 13B after the owner's setup; 13C can start.

## 2026-11-03 · Phase 10 · infra-railway (OPEN_QUESTIONS 27: current-games skips fix runs)
- Did: the owner approved OPEN_QUESTIONS 27's default, and `current-games.yml` now does it:
  - a push to `bug-*-fix-` plus 10 lowercase hex characters is ignored;
  - `ready_for_review` is a `pull_request` type;
  - `prepare` is skipped for a fix run's draft (user type `Bot`, branch `bug-…-fix-…`) and for a
    `ready_for_review` on any other PR.
  The verdict posts `pending` for the draft and nothing for the other skipped runs. Those runs get
  a concurrency group of their own, so they never cancel the PR's real run. Pipeline Changes'
  `harnessRunOf` skips a run that concluded `skipped`, so an ordinary PR marked ready keeps its
  report.
- Files: .github/workflows/current-games.yml; scripts/current-games/lib/verdict.mjs,
  {verdict,retry,triggers}.fixture.mjs; apps/launcher-api/src/lib/server/pipelineChanges.ts,
  scripts/check-pipeline-changes.ts. Docs: docs/INFRA.md, docs/playtest/current-games.md,
  docs/status/infra.md, OPEN_QUESTIONS.md, PLAN.md.
- Branch / PR: ci/skip-draft-fix-run-prs, #1514.
- Tests:
  - `triggers.fixture.mjs` (new) evaluates the workflow text over 38 events against the old
    workflow: an ordinary branch or PR runs exactly as before. 13 planted mutants each fail it.
  - `verdict.fixture.mjs`, `retry.fixture.mjs`.
  - `check:pipeline-changes` fails with the `harnessRunOf` fix removed.
- Decisions: the PR edits the harness, so main's verdict fails `current-games` on it by design
  (OPEN_QUESTIONS 21). It merges on the owner's review.
- Next: 13B after the owner's three setup steps; 13C can start.

## 2026-11-03 · Phase 10 · launcher-studio (13A: fix runs, back end)
- Did: built ADR-0013 card 13A in apps/launcher-api:
  - the `bug_fix_runs` table and the `fix_run` event kind;
  - the `pipelineBugFix` capability (admin by default, per role or per user, in the "Pipeline bug
    reports" group);
  - the Settings caps `PIPELINE_FIX_BUDGET_USD` $15, `PIPELINE_FIX_MONTHLY_USD` $150 and
    `PIPELINE_FIX_MAX_LIVE` 2;
  - Start with every refusal, and Send and start in one transaction;
  - dispatch of `bug-fix.yml` as the App, with the one input `fix_run`; a 403 or 404 ends the run
    `failed` with a sentence naming docs/INFRA.md;
  - GitHub OIDC verification with node:crypto;
  - the brief, screenshot and result endpoints;
  - the change checks, and the App's blob → tree → commit → ref → draft PR on `base_sha`;
  - the backstop in `syncBugLinks`;
  - Stop;
  - `director_spend` rows (`fix:<id>`, agent `bug-fix`).
  No UI beyond the Admin settings and roles (13C); no workflow (13B).
- Files: drizzle/0037_bug_fix_runs.sql; src/lib/bugFixRuns.ts;
  src/lib/server/{bugFixRuns,bugFixRunsActions,bugFixRunsChange,bugFixRunsStore,githubOidc}.ts;
  routes api/bugs/[number]/fix-runs/** and api/pipeline/fix-runs/**; roles.ts, appSettings.ts,
  bugReports.ts, schema.ts, admin page, bugs/view.ts; scripts/check-bug-fix-runs.ts,
  check-bug-reports.ts; scripts/check-secrets.d.mts. Docs: docs/status/bug-reports.md,
  docs/tools/{launcher,pipeline-bugs}.md, PLAN.md, OPEN_QUESTIONS.md.
- Branch / PR: claude/loving-swirles-29ad4c, #1512.
- Tests: `check:bug-fix-runs` (98 checks; 82 planted mutants over three rounds, all caught),
  `check:bug-reports` (142),
  `check:migration-order`, `pnpm lint`, `check:svelte --only apps/launcher-api` (at baseline),
  `check:undefined-names`; `check:pipeline-changes` and `check:director-adapters` pass once the
  director-worker agent files are LF (on Windows, autocrlf checks them out CRLF; unrelated).
  Reviewed by director-backend (App and OIDC calls), pipeline-concurrency (store) and
  code-reviewer (security, twice); three rounds of fixes.
- Decisions, beyond the ADR's sketch:
  - Three columns: `reason` (the launcher's own words, apart from the run's `summary`),
    `result_at` (a lease on a result, renewed before every GitHub write and stale after 5 minutes,
    so a lost reply can be resent without opening two PRs) and a unique `gh_run_id`.
  - Stop settles `cancelled` at once rather than when GitHub reports it, so no result can open a
    PR after a person pressed Stop.
  - The OIDC check also pins `environment = bug-fix`, `run_attempt = 1` (a person's re-run keeps
    the bot as actor), `runner_environment` and `workflow_ref`.
  - The change checks are stricter than the ADR's table:
    - protected paths by ancestry against the base tree, plus `.claude` anywhere, `.npmrc`,
      `.gitattributes`, Dockerfiles, Python manifests, migrations (`apps/launcher-api/drizzle/`: a
      schema change is a person's call; the owner can loosen it) and the launcher's own fix-run
      modules and routes;
    - every existing `package.json` script kept, and no new lifecycle, `pre*`, `post*` or `pnpm:*`
      one; `packageManager` kept;
    - secrets scanned on the added lines and on the cleaned public text, with no pragma pass;
    - new suppression comments and hidden characters refused;
    - privacy checked on folded keys and display names.
  - The result endpoint takes a gzip body (adapter-node's 512K limit), and the collector must send
    `application/json`.
- Next:
  - OPEN_QUESTIONS 27 (owner): `current-games.yml` runs a branch's code next to CI secrets on
    every push to a non-main branch and every PR, so fix-run branches and draft fix PRs must be
    skipped before 13B runs anything.
  - 13B after that and the owner's three setup steps. 13B's spike also confirms that GitHub
    accepts `return_run_details` (a 422 retries without it).
  - 13C can start now.
  - Owed: a two-connection proof of the store's SQL on real Postgres.

## 2026-11-03 · Phase 10 · coordinator (ADR-0013 approved)
- Did: recorded the owner's approval of ADR-0013 (items 1–11 at their defaults) and the
  "superseded by ADR-0013" note under ADR-0009 §2.
- Files: DECISIONS/0013-pipeline-bug-fix-runs.md, DECISIONS/0009-repair-agents-families-knowledge.md,
  PLAN.md, README.md.
- Branch / PR: claude/pipeline-bug-report-integration-6605b3.
- Tests: none (docs only).
- Decisions: owner approved as drafted (2026-11-03).
- Next: 13A (launcher back end). 13B after the owner's three setup steps.

## 2026-11-03 · Phase 10 · director-architect (ADR-0013 proposed)
- Did: drafted ADR-0013, a **Start fix** button on a pipeline bug that runs Claude Code headless in
  a GitHub Actions job (`pipeline-triage` → the owning agent → gates → `code-reviewer`). The
  launcher turns the job's result into a draft `bug-<n>-fix-<id>` PR as the GitHub App, so the
  existing link sync and Pipeline Changes gate take over. Game bugs keep Repair with Director, and
  an escalated game bug gets Start fix through its pipeline bug.
- Files: docs/director/DECISIONS/0013-pipeline-bug-fix-runs.md, PLAN.md (Phase 10), README.md.
- Branch / PR: claude/pipeline-bug-report-integration-6605b3, not committed yet.
- Tests: none (docs only). Cited paths and lines checked against `main` 6bd8a6fb8.
- Decisions: picks up ADR-0009 owner item 5 ("later"), at the owner's request of 2026-11-03.
  The repository is public, so no bug text is a dispatch input, artifact or log line, and the
  brief is fetched with a GitHub OIDC token.
- Next: owner approval of the 11 items in the ADR, then 13A.

## 2026-10-30 · Director · director-backend (saved prompts on New game)
- Did: Saved prompts beside Notes and style: a picker grouped by client (Load, Save as… under any
  targetable client, Update, Delete); director_prompts table (migration 0036_director_prompts),
  /api/director/prompts routes, access by the New game form's client rule (a hidden client's
  prompt reads as 404), version-conditional update/delete (409 conflict), unique name per client;
  confirmations through askConfirm.
- Branch / PR: claude/tender-archimedes-iz0djq, #1477 (merged 2026-10-30 as a4785b8).
- Tests: check:director-prompts 48/0 (memory, in Lint) and 92/0 on Postgres 16;
  check:director-runs 547; check:migration-order; lint; build; svelte-check at baseline.
- Decisions: owner asked for prompts shared per client and reusable across clients (2026-10-30).
  Who last edited a prompt is stored, not shown (default).
- Next: none open.

## 2026-10-28 · Phase 9 9G · director-backend + director-frontend + regression-guardian
- Did: Game repair runs (ADR-0012, approved 2026-10-28): repair run kind with reproduce/fix/verify
  and an always-on Repair review; game-doctor (leads, plays the draft, no writes; builder/animator
  fix); bug read ops and build.get_play_shot with an untrusted wrapper (worker-side too);
  repair_art/repair_create refusals; createRepairRun (Director + game triage + scope; family
  frozen, no_family_pack; NO_CONFIG for a project without one; one live run per project);
  escalation to one linked pipeline bug (run or triager); submit_repair's verdict derived from the
  step's settled plays; bug status sync with "Fixed, waiting on publish" resolved by the next
  publish; $10 repair budget; repair estimate; repair start gated on a worker that knows the kind;
  Repair card, Repair review panel, publish confirm; slot pack's opening sentence made neutral;
  9G.4 offline repair eval (five scripted cases, $20 cap, --pack-compare).
- Files: services/director-worker/{src/{runState,repair,untrusted,bugSync,driver,workerTools,tools,
  store,lease,toolResult,wake,model}.ts,src/eval/{repair*,cap,report,run}.ts,agents/game-doctor.md,
  families/slot.md,estimate-profiles.json,scripts/{prove-turns,agent-eval}.ts};
  apps/launcher-api/src/lib/server/{director/{runs,store,refusals,gate,registry,ops/{gameBugs,build}}.ts,
  bugReports*.ts,appSettings.ts,publishGame.ts}, drizzle/0035_director_repair_runs, routes for
  bugs/game-bugs/director/game-maker/admin; packages/director-costs; docs/director/eval/repair/;
  docs/tools/*, docs/INFRA.md.
- Branch / PR: claude/9g-game-repair-runs, #1414 (merged 2026-10-28 as cf10980; the owner merged
  without the live evals (a)/(b), which can still run after the fact).
- Tests: check:agent-eval 452, check:run-state 2715, check:repair 87, check:family-packs 100,
  check:director-adapters 785, check:director-runs 547, check:director-live 136,
  check:bug-reports 140, prove:turns 198. No live eval run in the session (no API key).
- Decisions: ADR-0012 approved, all defaults. Migration order: the second of 9F/9G to merge
  regenerates (drizzle's migrator goes by `when`, not idx). Deploy order: launcher, then worker.
  Repair eval questions 5–9 approved at their defaults (owner, 2026-10-28): offline scripted
  worlds; report-only; per-case limits tuned after the first live run.
- Next: the migration-order gate shipped separately as #1436 (check:migration-order in Lint);
  the owner runs the game-doctor eval and the slot-pack re-run; follow-ups: the
  agent-eval.yml timeout/header change and the Pipeline Changes repair-report labels; an
  end-to-end repair once the draft player is deployed.

## 2026-10-28 · Phase 9 9F follow-up · director-backend (card family in the pack lists)
- Did: C3 (#1426) added `card` to `GAME_FAMILIES`; the 9F pack lists still named only slot,
  match-3 and arcade, so launcher svelte-check rose 45 → 51 on main. `card` joins
  `FAMILY_PACK_FAMILIES`, `PACK_FAMILY_LABELS` and `MOCKUP_SCREEN_TAGS` (Table, Hand, Deck pick,
  Match won, Match lost, Match drawn, Intro, after card-games.md §5's table, hand, deck-pick and
  result screens; a draw is a real result) and the `director_runs.family` column type. A DRAFT
  `families/card.md` carries every pack section. `card` stays out of `READY_FAMILY_PACKS`: a card
  run is refused at create (`no_family_pack`) like match-3 and arcade. Slot runs are unchanged.
- Files: services/director-worker/{families/card.md,src/familyPack.ts,src/familyPack.fixture.ts,
  fixtures/families/{valid,all-problems,missing-family-file}/card.md};
  apps/launcher-api/{src/lib/server/db/schema.ts,scripts/check-director-runs.ts}.
- Branch / PR: director-card-family-packs (#1430).
- Tests: check:svelte --only apps/launcher-api 45 (baseline 45); check:family-packs 97/97;
  check:director-runs (card refused like match-3 and arcade); lint; launcher build;
  check:game-app-deps.
- Decisions: no migration. The column is text and its CHECK constraint still lists slot, match3 and
  arcade, which is right while no card run can be created; widen it in the migration that makes
  `card` ready.
- Next: a card pack goes ready with its adapters and a current-games card screen script.

## 2026-10-27 · Phase 9 9F · director-backend (runtime family packs)
- Did: Runtime family packs (ADR-0009 §4): services/director-worker/families/{slot,match3,arcade}.md
  carry locked items, mockup tags, region batch order, QA books/screens and the never list; the slot
  pack has a section per kind. The eight definitions are family-neutral. Every turn's system is two
  cached blocks (definition, pack); the analyst gets body + pack + catalogue. director_runs.family is
  frozen at create (migration 0034, backfilled); create refuses a family without a ready pack (409
  no_family_pack), the worker pauses such a run before any call, the shared math lock (scene, FX,
  component adapters) reads the run's family. lockedItemsOf/MATH_WORDS are keyed by family (slot
  byte-identical). New game shows the family's tags and the refusal. Pipeline Changes flags pack
  edits; packs are refused as agent write targets. agent-eval.ts takes --before-pack/--after-pack;
  agent-eval.yml runs both sides with main's slot pack.
- Files: services/director-worker/{families/*,src/{familyPack,families,model,driver,store,main}.ts,
  src/mockups/analyze.ts,src/eval/run.ts,scripts/agent-eval.ts,agents/*.md,Dockerfile};
  apps/launcher-api/{drizzle/0034_director_run_family.sql,src/lib/server/{db/schema,director/{runs,
  templates,store,refusals,ops/{mathLock,scene,fx,components}},pipelineChanges}.ts,
  routes/(app)/{director,pipeline}/…}; .github/workflows/agent-eval.yml;
  docs/{status/launcher,tools/director,knowledge/README,knowledge/families/*,director/README}.md.
- Branch / PR: claude/9f-runtime-family-packs, #1412 (merged 2026-10-28 as 3346f26).
- Tests: check:family-packs 95, check:model 111, check:mockups 105, check:agent-eval 171,
  prove:turns 154, prove:breakdown 80, prove:art-plan 103, prove:idle 8, prove:lease,
  check:director-runs 484, check:director-adapters 739, check:pipeline-changes 7845, lint.
  The by-hand Agents-tab eval (mockup analyst, before vs after + slot pack) was NOT run before the
  merge: the owner merged on the deterministic fixtures (no-loss, byte-stable blocks). The command
  stays in the PR body to run after the fact. The coordinator reviewed the mathLock.ts rewiring.
- Decisions: match-3 and arcade packs ship refused (READY_FAMILY_PACKS = {slot}); their locked-item
  and math-word lists wait for the card that makes them ready. Pack edits flagged in Pipeline
  Changes until eval-gated; the pack is the single source of runtime family text (owner, 2026-10-27).
  Owner merged #1412 directly in the 9F session on 2026-10-28 without the by-hand eval.
- Next: deploy the launcher before director-worker (the boot migration adds the column); 9G
  regenerates its migration on top of 0034; follow-up card: agent-eval.yml evaluates a pack edit;
  ADR-0009 §5 superseding note; optionally the after-the-fact analyst eval.

## 2026-10-27 · Phase 9 9D · director-backend + regression-guardian (QA draft play)
- Did: Served build.request_draft and build.play_draft, so QA can be assigned and the known
  unserved-tool gap is empty. A draft is a run-scoped freeze of the project the way Publish
  freezes (director/drafts/<id>/, never published/**). It fails closed on a null
  templateConfigEtag, a moved project config or a published template whose contract differs.
  It is played by a new private service, draft-player, which reuses the current-games harness
  libs, reports screens reached, console errors and stalls per scenario, and answers through a
  signed callback with a /progress fallback. Owner stops and watch failures cancel the play on
  the player. The worker routes the draft job_done to QA before the atlas billing path, QA's
  submit reaches the coordinator, and the Live run shows QA plays as plays. Drafts are swept 14
  days after a project's runs end.
- Files: docs/director/DECISIONS/0010-qa-draft-play.md; apps/launcher-api/src/lib/server/director/
  {ops/build,drafts,draftJobs,draftSigning,draftScripts,configEtag,mockupCleanup,store,runs,
  adapter,registry,atlasCallback}.ts, routes/api/director/drafts/callback,
  routes/(app)/director/liveRun.ts, drizzle/0033; services/director-worker/src/{driver,
  workerTools,store,draftReport}.ts, agents/qa.md; services/draft-player/**; docs/INFRA.md,
  docs/status/{launcher,infra}.md.
- Branch / PR: claude/director-9d-qa-draft, #1398.
- Tests: on the final merge with main (9G.0, 9E, 9H): check:director-adapters 719,
  check:director-live 116, check:director-runs 473, check:launcher-gates 669, worker
  check:draft-report 6, prove:turns 144 (QA draft play is §30), draft-player offline fixtures +
  browser fixture (by hand); CI and current-games green.
- Decisions: ADR-0010 approved (owner, 2026-10-27): a private draft-player service with
  DRAFT_PLAYER_SECRET; a template with no config is recorded 'none' and counts as proven, while
  null still fails QA; at most 2 drafts per run, swept 14 days after the run ends; "not played"
  doesn't block hand-off.
- Next: the owner creates the draft-player service (PR "Owner steps"); until then plays settle
  no_player. 9F takes migration 0034. Follow-up: draft screenshots on the run page.

## 2026-10-27 · Phase 9 9H · director-backend (Sound, FX and Component Editor art adapters)
- Did: Six reskin ops, one read + one write per tool, each through the tool's storage with baseEtag
  (409 → conflict): sound.get_doc / sound.set_cues (builder), fx.get_effect / fx.update_art
  (animator), components.get_def / components.update_art (builder). Sound binds only built-ins or
  approved library sounds to the moments /sound offers; a first save carries the legacy bindings
  over, read strictly (an unreadable or corrupt legacy doc refuses the write); cue paths apply from
  structured segments. FX re-points a layer's atlas, frames and weights and recolours existing
  stops. Components re-skin sprite/rig/flipbook refs inside a def; a shared or built-in def becomes
  the project's copy; art-only pins are re-pinned; a def bound to the math, or held by a locked
  instance, is refused. ADAPTER_TOOL_IDS maps sound, fx and components → editor; only the
  components tool may write editor/<slug>/components/. The math lock moved to ops/mathLock.ts and
  now also covers effects placed inside components.
- Files: apps/launcher-api/src/lib/server/director/{adapter,gate,registry}.ts,
  director/ops/{sound,fx,components,mathLock,scene}.ts, soundsStorage.ts and gameConfigStorage.ts
  (corrupt flags), soundLegacy.ts, soundExport.ts, fxAtlases.ts, $lib/soundMoments.ts, the /sound
  and /fx loaders, routes/(app)/director/liveRun.ts (chips); services/director-worker/src/tools.ts,
  agents/{builder,animator}.md (tools: only); scripts/check-director-{adapters,live}.ts; ADR-0011;
  docs/status/{launcher,sound,fx,component-editor}.md; docs/tools/director.md.
- Branch / PR: claude/director-9h-sound-fx-components, #1413.
- Tests: check:director-adapters 644, check:director-live 110, check:director-runs 471,
  check:director-mockups 156, check:pipeline-changes 7843, check:family-tools 177, worker checks,
  eval:agent builder + animator ("nothing to compare"). Re-run after merging #1400 (timeline sound
  cues): component timeline cues live in CinematicDocs, not ComponentDef, so update_art never sees
  them; #1400's own checks pass on the merged tree.
- Decisions: ADR-0011 approved (owner, 2026-10-27, by asking the coordinator to merge #1413): no
  audio generation; approved and built-in sounds only; attribution for sounds, FX and components in
  director_ops; art-only re-pins; `before` in the sound result. 9H accepted on fixtures.
- Next: a builder/animator reference eval set; the builder, animator and coordinator bodies learn
  the new ops in 9F's family-neutral rewrite; the soundPublishCheck gap (filed by the owner).

## 2026-10-27 · Phase 9 9E · coordinator + docs-keeper (knowledge backfill)
- Did: docs/knowledge/lessons/: 15 area files (~290 lessons, symptom → cause → fix → guard → PR),
  mined from the status files, the frozen history and Director HISTORY, each checked against
  today's code. docs/knowledge/games/: 8 briefs for the 9 live games (waysofwavesbuild is test6's
  build). All 36 [[…]] personal-memory links rebuilt as lesson entries; baseline at 0. Tool,
  Director and infra agents' "Read first" now start at targets.md + their lessons file.
- Files: docs/knowledge/{lessons,games}/*.md, .claude/agents/*.md (Read first),
  scripts/agents-knowledge-baseline.json.
- Branch / PR: claude/9e-knowledge-backfill, #1411.
- Tests: check:agents-knowledge (0 memory links), on the merge with main too; a scripted check
  over every entry (≤ 8 lines, all fields, names exist).
- Decisions: owner approved option (b), a transcript pass over fix sessions longer than 3 h
  (~$30 cap): 17 sessions stripped, scrubbed and mined, 7 new + 15 amended lessons with session
  ids; ≈ $20–23 spent.
- Next: the PR's open questions (engine.md, the playtester's setBoardOverride sentence, inferred
  kinds, family-file pointers, six skipped sessions).

## 2026-10-27 · Phase 9 9G.0 · director-backend
- Did: Adapter answers carrying an image reach the model as an image block in the tool_result,
  not as truncated base64 text; get_variant_image downscales to 1568 px and answers
  { region, id, bytes, image }; image blocks counted in the call projection.
- Files: services/director-worker/src/{toolResult,driver,budget,model.fixture}.ts,
  scripts/prove-turns.ts; apps/launcher-api/src/lib/server/director/{ops/atlas,mockupPixels}.ts,
  scripts/check-director-adapters.ts; docs/status/launcher.md.
- Branch / PR: claude/9g0-tool-result-images, #1416.
- Tests: check:model 101, check:director-adapters 460, prove:turns 136 (local Postgres).
- Decisions: ADR-0012 owner question 10 (own PR). Error answers stay text byte-for-byte. Merged on
  the deterministic proofs; the art-director image eval follows in 9G.4 (owner, 2026-10-27, relayed
  by the coordinator).
- Next: an art-director image eval case with 9G.4.

## 2026-10-27 · Phase 9 9C · launcher-studio + director-backend (pipeline repair)
- **Did:** New build agent `pipeline-triage`: it reproduces a pipeline bug, routes it via
  `owners.json`, sets a `bug-<n>-<slug>` branch, requires `## Lesson` in the fix PR, and treats a
  bug's text as data. It is registered in CLAUDE.md and `owners.json` `pipelineBugs`. `bugBrief()`
  names it for pipeline bugs. `run.request_pipeline_change` files an Open, unsent pipeline bug
  through the new adapter op `bugs.file_pipeline_bug` (coordinator only, a records-only write) and
  `createDirectorBug`. That bug:
  - names the run's project or else the template, whichever the owner can open; if neither, it
    carries no key and no agent text;
  - is idempotent by the opId on its `reported` event;
  - has `bug-<n>` in the agent's text rewritten to `bug #<n>`;
  - is capped at 5 per run, and an open duplicate is refused.
  The Live run feed links the bug.
- **Files:** `.claude/agents/pipeline-triage.md`, `CLAUDE.md`, `docs/knowledge/owners.json`;
  `apps/launcher-api/src/lib/{bugReports,server/bugReports,server/bugReportsStore,server/pipelineAgents}.ts`,
  `src/lib/server/director/{adapter,gate,registry,ops/bugs}.ts`, the Live run page;
  `services/director-worker/src/{driver,tools,workerTools}.ts`; fixtures; bug-reports status, tool docs.
- **Branch / PR:** `claude/9c-pipeline-triage`, #1399 (squash d3cc373).
- **Tests:** check:bug-reports 106, check:director-adapters 460, check:pipeline-changes 7843,
  check:director-live 110, prove:turns 128; CI green.
- **Decisions:** the coordinator's review held the merge for three fixes (project names reaching
  people without access, a duplicate after a launcher crash, agent text steering the BUG link
  sync), all fixed with fixtures. Deploy the launcher before the worker.
- **Next:** 9G's escalation builds on `createDirectorBug`.

## 2026-10-27 · Phase 9 9B · claude (one build agent per game type)
- **Did:** Eight build agents, one per game type: lines-games, ways-games, cluster-games,
  scatter-games, hold-and-win-games, bonus-games, match3-games and arcade-games. Each builds on
  engine-pixi-svelte and owns its playbooks, its screen script and
  `docs/knowledge/families/<name>.md` (invariants, code map, 12–15 failure modes, how to test;
  144–181 lines). `book-of-game` folded into `lines-games` and deleted after its claims were
  checked against the code (5 corrected). `owners.json`: every kind owned, kind gaps removed,
  `tool:characters` → arcade-games. CLAUDE.md, the STATUS.md Agent column, status-file headers,
  game-playtester (loads the family file first) and the knowledge README updated.
- **Files:** `.claude/agents/*-games.md`, `.claude/agents/bonus-games.md`,
  `docs/knowledge/families/*.md`, `docs/knowledge/{owners.json,README.md}`, `CLAUDE.md`,
  `docs/STATUS.md`, `.claude/agents/game-playtester.md`, five status headers,
  `docs/design/book-feature.md`.
- **Branch / PR:** `claude/9b-agent-per-game-type`, #1404 (squash 7554e93).
- **Tests:** `check:agents-knowledge` green (8 kinds owned, 2 named tool gaps: winText, sound);
  lint green; docs-keeper audit; CI green.
- **Decisions:** winText and sound stay named tool gaps (shared tools, not game types). The shared
  cascade is owned by cluster-games.
- **Next:** the agents found real defects. Ways `direction: 'both'` is authorable but the mock pays
  only left to right, and the cluster check's header claims a pay-floor test it doesn't run; both
  were handed to the owner as pipeline bug reports. Missing playbooks (cluster, scatter, pots on
  lines, spins bonus mode, arcade samples) and about 10 stale docs go to their owning agents.

## 2026-10-27 · Phase 9 · coordinator (audit, ADR-0009, card 9A)
- **Did:** Audited Director, its runtime agents and the build agents against the platform. Fixed
  the stale build agents and status headers. Wrote ADR-0009 (repair agents, an agent per game
  type, the knowledge base); the owner approved it with changes. Built 9A: the
  `check:agents-knowledge` gate in Lint (docs-only PRs too), the served-tools check in
  `check:director-adapters`, and `docs/knowledge/` (README, targets, owners).
- **Files:** `scripts/check-agents-knowledge.mjs`, `scripts/agents-knowledge-baseline.json`,
  `.github/workflows/lint.yml`, `package.json`, `apps/launcher-api/scripts/check-director-adapters.ts`,
  `docs/knowledge/*`, `docs/director/{README.md,PLAN.md,DECISIONS/0009-…}`, `CLAUDE.md`,
  ten `.claude/agents/*.md`, four `docs/status/*.md` headers.
- **Branch / PR:** `claude/tender-archimedes-iz0djq`, #1390 (squash 177398a).
- **Tests:** `check:agents-knowledge` ok, with a planted fault per rule; `check:director-adapters`
  443/443; lint clean. current-games: 8 pass, 0 changed screens of 124; the one fail (`cloud`)
  failed on main's runtime too, and the owner unpublished it. Merged on the owner's word.
- **Decisions:** ADR-0009 approved with changes (owner 2026-10-27): game repair in Director on the
  API; one build agent per game type; the backfill also writes game briefs and targets; the
  personal memory notes are rebuilt by Claude.
- **Next:** 9C in progress; 9D (#1398, ADR-0010 approved) in review; then 9B.

## 2026-10-23 · Phase 10 P10.1b · claude (tools per family)
- **Did:** The adapter gate refuses an op on a tool the project's game family does not use
  (403 `not_for_family`, `docs/design/game-families.md` §6.5), so an agent cannot author symbols or
  win text for an arcade game. `ADAPTER_TOOL_IDS` maps each adapter tool to its launcher tool;
  `buildRegistry` refuses an op whose tool maps to none.
- **Files:** `apps/launcher-api/src/lib/server/director/{adapter,gate,registry}.ts`.
- **Branch / PR:** `claude/p10-1b-tools-per-family`.
- **Tests:** `check:family-tools` (§4: the real gate), `check:director-adapters` (its fixture op
  moved from the unmapped `fixture` tool to `scene`).
- **Decisions:** none new; Director making non-slot games stays its own plan.
- **Next:** nothing for Director in Phase 10 until a non-slot kind can be created (P10.5).

## 2026-10-08 · Phase 1 · regression-guardian (current-games: freeze the mock contracts)
- **Did:** Fixed the "mock contract changed during the run (test_server/games.json was rewritten)"
  failures. The plan read the live manifest and pinned each contract by hash. Each render shard then
  re-read the same live key minutes later, and every launcher publish rewrites it. The plan now
  freezes the contracts in a sealed `contracts.json` beside `plan.json`, and the renders deal from
  it. The hash check stays as a safety net.
- **Files:** `scripts/current-games/{run.mjs,lib/contracts.mjs,contracts.fixture.mjs}`,
  `docs/playtest/current-games.md`, `docs/status/infra.md`.
- **Branch / PR:** `claude/tender-volta-ud95sj`.
- **Tests:** every `scripts/current-games/*.fixture.mjs`. A plan → manifest rewrite → render run on
  the stand-in fixtures: main's harness fails both games on both sides, the branch passes 2/2 with 0
  changed screens.
- **Decisions:** The contracts are sealed (AES-256-GCM, HKDF from the R2 read secret) because the
  plan artifact is public. No new secret.
- **Next:** none. As a harness edit, its own `current-games` status is red by design; merge after
  review.

## 2026-10-07 · Phase 8 · coordinator (merge #1101 — card 8F)
- **Did:** Dropped `preset_json` column from `director_runs`. Originally numbered migration 0030;
  regenerated as 0031 after 8E's 0030, so its `when` comes later and drizzle can't skip it. Data
  loss (presets of runs before 8C deploy) approved by owner. Restore steps recorded in
  `docs/status/launcher.md`. Never code-revert; re-add column with new migration if needed.
  Merged with both launcher and director-worker deploys on 8C and check:idle quiet.
- **Files:** `apps/launcher-api/drizzle/0031_director_drop_preset_json.sql` + meta, `db/schema.ts`,
  `scripts/check-director-{events,mockups,runs}.ts`; `services/director-worker/src/idle.ts`,
  `scripts/{check-director-idle,prove-idle,prove-art-plan,prove-breakdown}.ts`; status, deploy skill.
- **Branch / PR:** origin/main, #1101 (squash 14b8b64).
- **Tests:** prove:idle 8, prove:art-plan 102, check:director-runs 471.
- **Decisions:** (none).
- **Next:** ADR-0008 is fully merged. The coordinator definition's `inputs` line still names the
  preset (OPEN_QUESTIONS 25); per-job GPU pricing before any run can start (OPEN_QUESTIONS 24).

## 2026-10-07 · Phase 8 · coordinator (merge #1095 — card 8C)
- **Did:** Removed old Preset: New game Preset card deleted, nothing reads or writes
  `preset_json`. Stale `preset` key gets 400. Fallback chain moved to
  `estimate-profiles.json` `fallbackRecipe` (sdxl 1024×3 → birefnet). Added new `check:idle
  --strict`. Owner ran it against prod before merge and after deploy; both quiet.
- **Files:** `apps/launcher-api/src/lib/server/director/{runs,store}.ts`, `roles.ts`, the New
  game page and `api/director/{templates,estimate,runs}`; `packages/director-costs/src/{index,
  recipe}.ts`; `services/director-worker/{Dockerfile,estimate-profiles.json,src/{recipes,store,
  driver,idle}.ts}`; deploy skill.
- **Branch / PR:** origin/main, #1095 (squash ab8822f).
- **Tests:** check:director-runs 471, check:recipes 94, prove:art-plan 102, prove:breakdown 80,
  prove:idle 10.
- **Decisions:** (none).
- **Next:** 8F (drop column) merges immediately after.

## 2026-10-07 · Phase 8 · coordinator (merge #1116 — 8E polish)
- **Did:** Untracked render (`tracked: false`) leaves its steps planned. Revision refusal applies
  only while a queued `director_atlas_jobs` row exists (not across the session). `settleJob`'s
  SQLSTATE 42703 fallback guarded in a savepoint, so launcher and worker deploy in either
  order. Boot re-arm isolates each row, staggered 2 s apart (no thundering herd on wake).
- **Files:** `services/director-worker/src/{driver,recipes}.ts`,
  `apps/launcher-api/src/lib/server/director/atlasJobs.ts`, `scripts/prove-art-plan.ts`,
  `check-director-adapters.ts`; `docs/INFRA.md`, `docs/status/launcher.md`.
- **Branch / PR:** origin/main, #1116 (squash 7e35883).
- **Tests:** prove:art-plan 102/102.
- **Decisions:** (none).
- **Next:** 8C (preset removal) merges.

## 2026-10-07 · Phase 8 · coordinator (merge #1093 — card 8E)
- **Did:** Art plan checkpoint UI + "How this was made" (recipe steps, chain images, finished
  tile) + chain pricing in estimate + `director_blueprint_timings` measured per (pipeline,
  genPx). Five coordinator review rounds refined the money rules:
  - An owner Art-plan approval allows 1 try + 2 retries per step.
  - Only that approval resets the failure count; recipes past retries are re-approved by owner
    only, regardless of checkpoint setting.
  - Every render's failure counts against its step (migration `0030_director_job_steps`).
  - A rendering step can't be revised.
  - `step_done` waits for in-flight renders to settle.
  - Re-rendering a rendered step always needs owner approval.
  - Estimate's high end equals the plan's projection.
- **Files:** `packages/director-costs/src/{recipe,index}.ts`; `services/director-worker/{src/
  recipes,driver,runState,workerTools}.ts, scripts/prove-art-plan.ts, estimate-profiles.json,
  pricing.json}`; `apps/launcher-api/src/lib/server/director/{artPlan,runs,ownerActions,store,
  atlasJobs,ops/atlas}.ts`, the Live run and New game pages, `drizzle/0030_director_job_steps`.
- **Branch / PR:** origin/main, #1093 (squash 5e2d8fd).
- **Tests:** prove:art-plan 101/101, check:all 346/346.
- **Decisions:** Differs from ADR-0008: two retries per step per approval, after which only the
  owner's Art plan approval retries (§7 would auto-approve again with the checkpoint off); a
  no-dearer revision that re-renders a rendered step still needs the owner (§5 lets it run). Deploy
  blocked: `RUNPOD_ENDPOINT_GPU` must be set and priced before any Director run can start.
- **Next:** 8E polish (#1116) → 8C preset removal (#1095) → 8F column drop (#1101).

---

## 2026-10-07 · Phase 5 · coordinator (5.5 Catalogue tab)
- **Did:** owner asked for the `atlas.list_blueprints` list to be visible and editable by hand,
  with an easy way to add new blueprints. The list is derived from reviewed cards, so the tab
  shows it as-is (offered / not offered, with why) and sends edits to the existing card editor
  instead of adding a second write path. Added `/pipeline?tab=catalogue`,
  `/api/pipeline/catalogue`, the `/atlas?card=<id>` deep link and its atlas-tool handler. After
  the coordinator's review: `offered` is computed once in `cards.list_entries` and passed through;
  a malformed answer is a 502 and unreadable entries are counted; the tab polls only while open.
- **Files:** `apps/launcher-api/src/lib/blueprintCatalogue.ts`,
  `src/lib/server/blueprintCatalogue.ts`, `src/routes/api/pipeline/catalogue/+server.ts`,
  `src/routes/(app)/pipeline/{+page.svelte,+page.server.ts,CataloguePanel.svelte}`,
  `src/routes/(app)/atlas/+page.server.ts`, `services/atlas-tool/card-editor.js`,
  `scripts/check-blueprint-catalogue.ts`, `.github/workflows/lint.yml`.
- **Branch / PR:** `claude/fervent-lovelace-rultbv`, #1110 (pipeline change, owner approval).
- **Tests:** check:blueprint-catalogue 19; lint; check:undefined-names; launcher build;
  svelte-check shows no new errors; atlas-tool test_page_js 29, test_blueprint_cards 182 (the
  `offered` pin mutation-checked); the deep link driven in headless Chromium through the splash's
  `document.write` swap against an R2-less local atlas-tool.
- **Decisions:** no card writes from the launcher, so review gates (pipelineMerge, 30-min
  launch) stay in one place; Catalogue is read on demand like History.
- **Next:** owner live-check against the deployed atlas-tool.

---

## 2026-10-07 · Phase 8 · coordinator (merges #1097, #1098, #1100, #1102, #1103, #1104)
- **Did:** finished card 8D after the code (#1091), one agent definition per PR (ADR-0007):
  - #1097: the five `TRANSITION_TOOLS` allowances made all-or-none per agent and pinned.
  - #1098: new `atlas-technician` definition (Sonnet 5.5 high, the 18 Appendix A tools).
  - #1100: `atlas-artist` narrowed to prompts and curation (render tools dropped).
  - #1102: cleanup — the four render ops serve only the technician; the artist's ungated
    `queue_variants` path and `AWAITING_DEFINITION` removed (`step` and the recipe gate always
    required).
  - #1103: `coordinator` names `atlas.list_blueprints`, has the technician plan every recipe
    before anything renders, and runs batches as artist prompts → technician renders → art
    director judges → technician commits.
  - #1104: transition machinery removed; every op's allow-list matches its definitions both
    ways again.
- **Branch / PR:** `claude/sharp-shannon-k1w1xy`, reused one PR at a time (the session could
  push only that branch).
- **Tests:** agent-eval on each definition ("no eval set yet, nothing to compare"),
  check:director-adapters 439–444, check:pipeline-changes 7843; CI and current-games green.
- **Decisions:** coordinator review of #1097 (re-review of the allowance lists); the artist →
  cleanup → coordinator order left a short window where Director runs could not render (owner
  told to start none); a non-failing "cleanup owed" notice rather than a red main.
- **Next:** 8E (#1093) merges main and is reviewed; then 8C (#1095); then 8F. Owed: the live
  Director-token pass (needs `ATLAS_TOOL_SIGNING_SECRET`); owner sets `RUNPOD_ENDPOINT_GPU` and
  sends real RunPod rates (`pricing.json` is still a placeholder).

## 2026-10-07 · Phase 8 · coordinator (merges #1091)
- **Did:** #1091 (ADR-0008 card 8D, the code half; inert until its agent definitions land).
  - New Atlas adapter ops: `list_blueprints`, `set_atlas_pipeline`, `set_region_pipeline`,
    `set_refs`, `add/remove_layer` (this run's scratch atlases only), `duplicate_atlas`,
    `set_output` (this run's tile only), `deploy_atlas` (never a scratch atlas; adapter and
    atlas-tool both refuse a Director deploy outside `<project>/deploy/`).
  - Queue gate: only APPROVED, not-yet-rendered recipe steps whose atlas, region, pipeline,
    genPx, variants and settings match; each `queue_variants` call marks exactly the matched
    steps in its own transaction. Scratch atlases are known across the project's runs.
  - Recipes (`director-costs/recipe`, ADR §5) are validated before storing; a revision keeps
    the status of unchanged steps. Art plan checkpoint; with it off, auto-approve only when
    priced (an unknown size is unpriced; a guessed card has a seed-seconds floor) and within the
    cap (default cap if none), else a `budget` pause with a message. Re-approval on a pipeline,
    placement or cost change, or more variants or a larger genPx.
  - Refusals by op name, input and write target; atlas-tool `is_director` refusals on
    `/card/save`, `/deleteblueprint`, `/rescanblueprintmodels`, `/taxonomy/save`; `applyPipe`
    follows `atlasPipe()`. Migration 0029 (additive). `check:idle [--pause]`.
  - Agent definitions split out (ADR-0007 one-definition rule): technician, artist,
    coordinator each get their own PR. Five named `TRANSITION_TOOLS` allowances keep the
    definition/allow-list rule passing meanwhile; a cleanup removes them and the artist's
    ungated render path.
- **Files:** `services/director-worker/src/{recipes,idle,workerTools,driver,runState,tools}.ts`,
  `scripts/prove-{art-plan,idle}.ts`; `packages/director-costs/src/recipe.ts`;
  `apps/launcher-api/src/lib/server/director/{ops/atlasSetup,ops/atlas,refusals,adapter,gate,store,registry}.ts`,
  `pipelineAgents.ts`; `drizzle/0029_director_recipes.sql`; `services/atlas-tool/ui_server.py` + tests.
- **Branch / PR:** `claude/sharp-shannon-k1w1xy` → #1091 (squash 8382bcf3).
- **Tests:** check:director-adapters 439, check:pipeline-changes 7816, check:recipes 42,
  prove:art-plan 31 (scenario 6: a resend never re-queues a rendered step), prove:idle 6,
  check-python 49/49; CI green. Reviewed twice; round one's blocker (a recipe revision re-opened
  rendered steps and kept the approval) and eight money/safety items fixed.
- **Decisions:** owner-facing ADR differences accepted by the coordinator, owner may override:
  `set_refs` copy names carry the atlas (ADR-0008 §4 amended, hashed names); Art plan off and
  over the cap pauses on `budget`. Waiting/paused runs don't block an idle deploy (told why).
- **Next:** the three agent-definition PRs (technician → artist → launcher cleanup →
  coordinator) once the owner allows their branch names; the live Director-token pass (owed);
  8E (#1093) merges main and is reviewed; then 8C (#1095).

## 2026-10-07 · Phases 3, 5 follow-up · coordinator (merges #1090)
- **Did:** #1090 (OPEN_QUESTIONS 17). A key can no longer alias an existing project's R2 folder
  (`r2Slug(client)/r2Slug(key)`, e.g. `sunken_temple` beside `sunken-temple`).
  - `createProject` and `assignProjectToClient` check under `withProjectKeyLock` on its tx and
    throw `ProjectFolderTakenError` (live or soft-deleted holder, same client folder); of two
    racing aliases one lands. Game Maker / Admin fail(400), desktop sync and duplicate 409,
    `create_from_template` 409 `project_exists`; the sync re-assigns before renaming.
  - `requireDirectorProjectScope`: a creatable pending alias gets a neutral 409
    (`FOLDER_TAKEN_WORDS`, never naming the project); `createRun` refuses it under its lock
    (409 `key_folder_taken`).
  - `projectInFolder` returns the holder and takes an optional client. Existing aliases are
    untouched; `list:project-folder-aliases` reports them read-only.
- **Files:** `apps/launcher-api/src/lib/server/{projects,clients,projectPaths,projectKeyLock,duplicateProject}.ts`,
  `director/{access,runs,mockupCleanup}.ts`, Game Maker / Admin / `api/launcher/projects` routes;
  `scripts/check-project-create.ts` (new), `check-project-scope.ts`, `check-director-{mockups,runs,adapters}.ts`,
  `list-project-folder-aliases.ts`; `lint.yml`; `docs/status/launcher.md`, `docs/tools/director.md`.
- **Branch / PR:** `claude/nice-bohr-6z0jkj` → #1090 (squash d3caf1b6).
- **Tests:** check:project-create 22 (race + lock-off control), check:project-scope 49,
  check:director-mockups 153, check:director-runs 413, check:director-adapters 343; svelte-check at
  baseline; CI green (current-games posted by the new verdict). Reviewed twice; round one added
  the client re-assign path and the neutral message.
- **Decisions:** OPEN_QUESTIONS 17 answered; new 22 (re-homing leftovers), 23 (existing aliases).
- **Next:** owner runs `list:project-folder-aliases` against production once.

## 2026-10-07 · Phase 5 · coordinator (merges #1082)
- **Did:** #1082 (Trusted current-games verdict, OPEN_QUESTIONS 5).
  - The PR's harness run no longer holds `statuses: write`, never posts `current-games`, and runs
    only for PRs into `main`.
  - New `current-games-verdict.yml` (`workflow_run`, main's code): verifies the run (harness file,
    open same-repo PR into `main`, head SHA), re-decides reach with main's `touched.mjs`, fails
    harness/workflow-editing PRs without reading their report, requires the report's base on
    `main`, fails a cancelled run unless a newer one will post, reads jobs and `report.json` as
    data only, and posts the status.
  - Launcher unchanged apart from comments and the no-report text; its approval is the second
    poster.
- **Files:** `.github/workflows/{current-games,current-games-verdict}.yml`,
  `scripts/current-games/{lib/verdict.mjs,verdict.fixture.mjs}`,
  `apps/launcher-api/src/lib/server/pipelineReport.ts`, `docs/INFRA.md`, `docs/status/engine.md`,
  `docs/playtest/current-games.md`.
- **Branch / PR:** `claude/clever-brahmagupta-c18bt9` → #1082 (squash ab5b4178). Merged after the
  owner posted `current-games` on its head by hand (the bootstrap route).
- **Tests:** `verdict.fixture.mjs` (every decision branch and rejection, including the
  other-branch shared-head attack, harness edits, unreadable diffs, base off `main` or missing,
  cancelled runs), `check:all` 395/395, launcher `check:pipeline-changes`; CI green. Reviewed
  three rounds; the first found a PR into another branch could turn `main`'s check green.
- **Decisions:** ADR-0004 amended (trusted verdict). OPEN_QUESTIONS 5 answered; new 19–21.
- **Next:** owner: limit the `current-games-verdict` environment to `main`, then add the App
  secrets, confirm the App posts, then pin the check. The first PR after this merge shows the
  verdict posting `pending` then its result.

## 2026-10-06 · Phases 3, 4, 5 follow-ups · coordinator (merges #1085)
- **Did:** #1085 (Director follow-ups batch).
  - A breakdown answer row is written with its bill, inside a savepoint: a failed answer write
    rolls back only itself, the bill always commits and the error is rethrown, so a re-ask is
    always billed and the cap sees it (OPEN_QUESTIONS 6).
  - Abandoned pending-key mockups are cleared when the uploader removes the last image, or by an
    Admin sweep (Settings › Invisible Director › Clear abandoned mockups) after
    `DIRECTOR_PENDING_MOCKUP_DAYS` (default 14) with no run (OPEN_QUESTIONS 7). Per R2 folder
    (`r2Slug`), under a per-folder advisory lock (`withProjectKeyLock`) that `createProject` and
    Director's run create also take; every in-lock query runs on the lock's transaction; the sweep
    pre-filters before locking; the doc is sealed by CAS before deletion.
  - Font gaps are dropped when the style note names a project or `_shared` font from
    `fonts.list`, unless the mention is hedged ("not X", "X-like", …).
  - agent-eval actions pinned to commit SHAs (OPEN_QUESTIONS 9); the secret scanner exempts
    `uses: owner/repo@<sha>` pins.
- **Files:** `services/director-worker/src/{driver,mockups/analyze,mockups/rules,eval/mockupSet}.ts`,
  `scripts/prove-breakdown.ts`; `apps/launcher-api/src/lib/server/{projectKeyLock,projects,appSettings}.ts`,
  `director/{mockupCleanup,mockups,runs,store}.ts`, Admin route, `scripts/check-director-{mockups,runs}.ts`;
  `.github/workflows/agent-eval.yml`, `scripts/check-secrets{,.test}.mjs`; `docs/status/launcher.md`,
  `docs/tools/{director,launcher}.md`.
- **Branch / PR:** `claude/lucid-allen-8x3dap` → #1085 (squash 9db117f1).
- **Tests:** prove:breakdown 79/79 (scenario 10: 3 calls, 3 billed, 2 stored), check:mockups
  105/105, check:director-mockups 144/144, check:director-runs 411, check:agent-eval 161/161; CI
  green. Reviewed twice; the first round's blocker (a rolled-back bill left a paid call
  unrecorded, so the cap could fail open) and the pool-deadlock risk were fixed.
- **Decisions:** OPEN_QUESTIONS 6, 7, 9 answered (see there). New: 17 (pending keys aliasing a real
  project's folder), 18 (sweep scope).
- **Next:** a small follow-up for OPEN_QUESTIONS 17.

## 2026-10-06 · Phase 8 · coordinator (merges #1081)
- **Did:** #1081 (card 8B, Atlas Maker safety changes for the Director). atlas-tool only; nothing
  changes on a person's atlas.
  - `/saveconfig` `atlas_pipeline` → `manifest.settings.pipeline` (Director only, per-atlas keys
    only, never writes `atlas_config.json`); the page follows that atlas's pipeline.
  - On such an atlas, `bpParams` follow each region's effective pipeline
    (`batch_atlas.region_bp_params`); person atlases render byte-identically, proven by fixtures
    and by a side-by-side render against main.
  - `/render` refuses a Director token on the `http` transport, re-checked in the worker.
  - A Director `/setoutput` writes a create-only `refs/useroutput/<region>_<run>_<sha12>.png` (own
    folder, so no collision with a person's `useroutput_<name>.png`); ✕ revert keeps the file.
  - No Director call moves the active atlas (`/newatlas`, `/duplicateatlas`, `/?atlas=`);
    `hold_selection` writes down a blank or stale `manifest_path` before a Director create.
  - Refused for a Director token: POSTs to atlas routes without `?manifest=` (400),
    `/uploadblueprint`, and manifest writes R2 did not take (503). `bpParams` ids stored lowercase.
- **Files:** `services/atlas-tool/{batch_atlas.py,ui_server.py,test_director_safety.py,
  test_director_calls.py,test_atlas_style_gate.py}`, `docs/status/atlas-maker.md`,
  `docs/tools/atlas-maker.md`.
- **Branch / PR:** `claude/clever-galileo-0fcc93` → #1081 (squash 4c26341c).
- **Tests:** `scripts/check-python.py` atlas-tool 40/40, sheet-tool 6/6; CI green. Reviewed twice
  by code-reviewer; the first round's blocker (bpParams by effective pipeline changed human
  renders) fixed by limiting the rule to Director-configured atlases.
- **Decisions:** ADR-0008 §Context and §5 amended: an override region renders with the ACTIVE
  pipeline's saved params matched by key (not baked defaults); effective-pipeline keying applies
  only on a Director-configured atlas.
- **Next:** 8D. It must expect the tile at `refs/useroutput/…`; add server-side `is_director`
  refusals on `/card/save`, `/deleteblueprint`, `/taxonomy/save` as a second line behind
  `refusals.ts`; owed a live Director-token pass. Open nits: `applyPipe`'s first loop still shows
  per-atlas fields from the global pipeline on a Director atlas; `hold_selection` can race a
  person's atlas switch (tiny window).

## 2026-10-06 · Phases 5, 4, 8 · coordinator (merges #1074, #1076, #1078)
- **Did:**
  - **#1074 (card 5C, Phase 5: merge & history & rollback):** pipelineMerge endpoint pins a SHA and
    fetches the GitHub App token (server re-reads; scoped title via shared scripts/commit-scope.mjs,
    only revert exempt; explicit commit message; never bypasses protection; serialized; requestId;
    `pipeline_merges` migration 0028 with the approvals snapshot; settled only by the App's own
    bot). The History tab shows past merges with rollback as a 3-way file-level revert PR onto
    main's tip (recorded by revert_pr). Agent-eval verdict on agent-definition PRs gates their
    merge.
  - **#1076 (card 4C, Phase 4: live run screen):** the Live run screen shows steps rail, actionable
    banner (pause/resume/stop with refused approvals), galleries, review panels, activity feed and
    message box. Plan names matched by normalised spelling; scratch-atlas regions kept out of counts
    (the ADR-0008 hook). Two owner-scoped image routes with sniffing, nosniff and CSP. Test:
    check:director-live.
  - **#1078 (card 8A, Phase 8: blueprint cards):** card schema, validation, CAS storage and history;
    editor UI with seeded drafts (unreviewed by default). Review needs a fresh (≤30 min) signed
    browser launch with pipelineMerge. Resets on re-publish, rescan and bundled sync. R2 digests
    recorded. `GET /blueprints` serves agents reviewed and problem-free cards only; `/card` is 403
    for agents. Inert (no agent consumes them yet).
- **Files:**
  - #1074: `apps/launcher-api/src/lib/server/director/{merge,pipelineMerge,history}.ts`,
    `src/routes/api/director/{merge,history}/*`, `db/drizzle/0028_pipeline_merges.sql`,
    `agents/coordinator.md` (verdict check added).
  - #1076: `apps/launcher-api/src/lib/{director/liveRun,components/activity-feed,components/review-panel}.svelte`,
    `src/lib/server/director/liveRun.ts`, `scripts/check-director-live.ts`,
    `docs/tools/director.md`.
  - #1078: `services/atlas-tool/blueprints/{card,edit,save,history}*.py`, `apps/launcher-api/src/routes/api/blueprints/*`,
    `src/lib/server/director/blueprintCards.ts`, `docs/director/blueprints/catalogue-draft.json`.
- **Tests:**
  - #1074: check:director-merge 142/142, agent-eval report fixture.
  - #1076: check:director-live 38/38, launcher gates, svelte-check.
  - #1078: check:director-adapters (blueprint routes), check:python atlas-tool 41/41.
- **Decisions:**
  - #1074: pipeline merges are API-driven; History is per-merge; rollback is a revert PR; agent
    verdicts gate agent-definition merges.
  - #1076: Phase 4 requires normalised plan name matching; CSP restricts live image sources.
  - #1078: blueprint cards inert; review right lasts ≤30 min after a signed launch (default:
    accepted); agents use reviewed cards only.
- **Next:** Phase 4 backend complete (4A, 4.1–4.3); Phase 5 backend complete (5.1–5.4, 5.3 now
  done); Phase 8 on roadmap with 8A done, 8B–8F to follow. Open questions 11 (answered 2026-10-06)
  and two new items added to OPEN_QUESTIONS.
- **Owner approval:** All three PRs merged with owner approval (recorded 2026-10-06).

## 2026-10-06 · Phases 5, 4, 2 · coordinator (merges #1070, #1072, #1073, #1075)
- **Did:**
  - **#1070 (card 5.2, Phase 5: changes list/detail & checks):** the `/pipeline Changes` tab shows
    branches + PRs with files, diffs, CI gates grouped, a report streamed from a new endpoint as a
    ZIP archive (path whitelist; server-chosen artifact per section; size cap; ZIP64 refused), and
    diff approval. Two screen passes (mockup 05 detail both checks); GitHub-only links; nosniff +
    sandbox CSP on report artifacts.
  - **#1072 (card 4.1 & 4.2, Phase 4: new game & mockup breakdown screens):** Director → New game
    (form, estimate, ownership check) and Mockup breakdown (read-only analysis display). Shared
    `$lib/projectKey.ts` editor. Pending-project mockups writable by uploader only; enforcement
    in the gate and CAS write (empty doc frees the key); confirm needs images. Mockup tab shows
    all pending mockups.
  - **#1073 (card 5.4, Phase 5: agents tab):** edit an agent definition as a PR on a branch,
    labelled `agent-definition` (label exists). `agent-eval.yml` evaluates before/after on
    `pull_request_target` (main only, main's code) with a $20 spend cap from real usage. The
    launcher fails closed on an unverified report.
  - **#1075 (ADR-0008: blueprint-driven art, approved):** blueprint catalogue draft (7 library + 3
    built-in cards). Card schema, storage, history, editor. `GET /blueprints` (blueprint read
    adapter op). Bundled and seeded cards. Everything inert (no agent consumes it yet). All defaults
    approved by owner.
- **Files:**
  - #1070: `apps/launcher-api/src/lib/server/{pipeline,pipelineReport,pipelineChanges}/*.ts`,
    `src/routes/api/pipeline/{changes,report}/*.ts`, `docs/tools/pipeline-changes.md`.
  - #1072: `apps/launcher-api/src/lib/{projectKey,director/newGame,director/mockupBreakdown}.svelte`,
    `src/lib/server/director/mockups.ts`, `docs/tools/director.md`.
  - #1073: `.github/workflows/agent-eval.yml`, `apps/launcher-api/src/routes/api/director/eval`,
    `agents/{coordinator,atlas-artist,atlas-technician}.md` (agent label added).
  - #1075: `services/atlas-tool/blueprints/{card,edit,sync}*.py`, `apps/launcher-api/src/lib/server/director/blueprints.ts`,
    `docs/director/blueprints/catalogue-draft.json`, `docs/director/DECISIONS/0008-blueprint-driven-art.md`.
- **Tests:**
  - #1070: launcher gates, svelte-check.
  - #1072: check:director-mockups, check:director-runs, launcher gates.
  - #1073: agent-eval, code-reviewer pass.
  - #1075: card schema validation, blueprints module, check:director-adapters, code-reviewer pass.
- **Decisions:**
  - #1070, #1072: implement ADR-0007 (PIPELINE) and Phase 4 tasks.
  - #1073: agent definitions are PRs with labels; evaluation is GitHub Actions with $ cap from real usage.
  - #1075: ADR-0008 approved with all suggested defaults (owner decision 2026-10-06; catalogue
    draft has 7 library + 3 built-in cards).
- **Next:** Phase 8 on the roadmap (blueprint-driven art build: cards 8A–8F); 4.1 and 4.2 done;
  5.1 and 5.2 done; 5.3 merge and rollback; 5.4 agents tab done. Open question items answered
  (GitHub App permissions, ANTHROPIC_API_KEY, agent-eval label).
- **Owner approval:** All four PRs merged with owner approval (recorded 2026-10-06).

## 2026-10-06 · Phases 3, 5, 4 · coordinator (merges #1067, #1068, #1069)
- **Did:**
  - **#1067 (card 3.9, PLAN 3.6 follow-up):** the breakdown step moves entirely to the worker.
    `analyzeMockups` + `submitBreakdown` run before any agent turn; the checkpoint opens once per
    attempt. One vision call per image carries the analyst's model and prompt, is preceded by
    owner pause/stop check and cap check, and is billed before anything else. Every answer stored
    per image as `breakdown_image` activity rows, keyed by attempt, image-bytes hash and
    system+prompt hash; a stopped pass re-asks only missing images. A refusal, unusable answer
    or permanent API error pauses at once. Conflict handling has three verdicts on LockedItem.facts
    (clash → left_out; cleared → model claim dismissed, element matched; unjudged → claim capped
    at needs_you), tried only for rules ABOUT the element. A model-named locked item is capped at
    needs_you. Regions is a list; uncoveredRegions computed by code. Owner revise re-runs as
    next attempt with notes in the image prompt. run.submit_breakdown and coordinator's
    step_done/assign_task in breakdown are retired. Test: prove:breakdown 73/73.
    Owner approved the merge on 2026-10-06.
  - **#1068 (card 5A, Phase 5: changes & approvals):** GitHub App client in `githubApp.ts`,
    api.github.com only; artifact redirect is followed without the token. Changes list/detail view.
    `pipeline_approvals` table (migration 0027), unique per diff+approver. Approval endpoint
    behind `pipelineMerge` capability, posting `success` to `current-games` status once every diff
    is approved by users still in standing and the harness attempt's jobs agree (refuse forks,
    harness-editing via .github/workflows/**, scripts/current-games/**, renames and truncated
    file lists). `current-games.yml` uploads `report.json` as a second artifact. Owner approved
    the merge on 2026-10-06.
  - **#1069 (card 4A, Phase 4: owner API):** create action (`duplicateProject` scope; needs
    Director + Game Maker; fresh create never adopts existing project). start/pause/resume/
    approve/stop as `owner_request` events with `requestId` idempotency answered from
    `director_ops` first; stale pending reclaimed after `STALE_CLAIM_MS`. A resent create during
    the copy answers `in_progress`. Estimate returns `budgetCapUsd`. Font requests listed one
    level deep by R2 key. Budget cap copied by worker at start per ADR-0006. Test: check:director-runs.
    Owner approved the merge on 2026-10-06.
- **Files:**
  - #1067: `services/director-worker/src/{driver,store,tools,workerTools,budget,main}.ts`,
    `src/mockups/{analyze,checkpoint,rules,vision}.ts`, `scripts/prove-breakdown.ts`,
    `agents/{mockup-analyst,coordinator}.md`, `.github/workflows/director-worker.yml`,
    `docs/INFRA.md`, `docs/director/eval/mockups/expected-breakdown.json`.
  - #1068: `apps/launcher-api/src/lib/server/{githubApp,zip,pipelineReport,pipelineChanges,
    pipelineApprovals,pipelineAccess,env}.ts`, `db/schema.ts`, `drizzle/0027_pipeline_approvals.sql`,
    `src/routes/api/pipeline/changes/**`, `scripts/check-pipeline-changes.ts`,
    `.github/workflows/current-games.yml`, `docs/INFRA.md`, `docs/guides/rotate-a-secret.md`,
    `docs/status/launcher.md`, `docs/tools/pipeline-changes.md`, `docs/playtest/current-games.md`.
  - #1069: `apps/launcher-api/src/lib/server/director/{runs,ownerActions,store,access,fontRequests}.ts`,
    `director/ops/{fonts,gamemaker}.ts`, `src/routes/api/director/**`,
    `scripts/check-director-runs.ts`, `packages/director-costs/src`, `docs/tools/director.md`.
- **Tests:**
  - #1067: prove:breakdown 73/73, prove:turns 120/120, check:mockups 85/85, check:run-state 1112.
  - #1068: check:pipeline-changes 767 (under check:all), launcher gates, svelte-check at baseline.
  - #1069: check:director-runs 353/353, check:director-mockups, check:launcher-gates 350/350.
  - Each PR had a code-reviewer pass and two or three coordinator review rounds before merge.
- **Decisions:**
  - #1067 amends ADR-0005: breakdown is worker-driven, vision answers stored per image keyed by
    attempt+hashes, three verdicts (clash/cleared/unjudged) on facts only for element-touching
    rules, model-named items capped at needs_you, regions is a list/uncoveredRegions computed,
    owner revise re-runs as next attempt.
  - #1068, #1069 implement ADRs approved 2026-10-05.
- **Next:** Phase 4 backend-done (4A via #1069); Phase 5 backend-done (5.2 via #1068); now 5.1
  (changes list/detail screens) and 4.1–4.3 (UI for estimate, breakdown, live run).
- **Open items from merges (Answered, 2026-10-06):**
  - GitHub App set up: done by the owner; `current-games` as a required check: source is "any"
    (default: accept for now; follow-up card for a trusted workflow_run verdict pinning source).
  - #1067's double-bill risk on `breakdown_image` DB failure: a small follow-up to make spend +
    row atomic.
  - Pending-project mockups can be written under a free key and are never cleaned up: a cleanup
    follow-up.
  - App permissions: Contents and Pull requests write needed for 5.3/5.4; owner raises when 5.3
    lands.

## 2026-10-06 · Phases 1–3 · coordinator
- **Did:** recorded the merges below. Each card's own HISTORY entry is in its PR description.
  - **#1061 (1F):** the current-games harness is calibrated on the live games. Main vs main gives
    0 changed screens on 161 of 161 screens, twice; a seeded 1 px win-line shift is caught on 21
    screens. Root causes: no WebGL in CI, Typekit and web-font races, and HUD text drawn twice per
    frame. The fixes apply only in the harness's test mode.
  - **#1062 (1H):** re-runs `current-games` jobs GitHub never started, once. A Typekit mirror exists
    but stays off (licensing).
  - **#1063 (1G):** built-in component changes are also rendered "as republished"; an unknown
    published engine fails closed.
  - **#1056 (2D, PLAN 2.6):** 14 adapter ops for Symbols, Scene, Win Text, Localization, Fonts,
    Rigger and Flipbook, all through the tools' storage modules with `baseEtag`.
  - **#1058 (3B, PLAN 3.4/3.5/3.7):** the worker drives runs: turn loop, resume by `opId`,
    LISTEN/NOTIFY wake, checkpoints, spend ledger and budget cap.
  - **#1064 (2.7):** RunPod GPU time is billed and the cap fails closed.
  - **#1065:** the worker's `/healthz` is liveness.
- **Found:**
  - The launcher had a Watch Path set, so it skipped three deploys. The owner removed it.
  - #1061's PR description contained the skip-CI token, so no push workflow ran on its squash. Since
    then the coordinator writes each squash commit's message itself.
  - `cloud` is broken for players (see OPEN_QUESTIONS 3).
- **Decisions:** ADR-0001 amended (manual turn loop); ADR-0004 amended (refused row, artifacts,
  Typekit, retry; untouched and republished renders approved); ADR-0006 amended (GPU billing, cap
  fails closed). See OPEN_QUESTIONS "Answered, 2026-10-06".
- **Next:** #1059 (3C: mockups + event stream) after it brings in main; then Phase 4 (4A run API,
  then 4B/4C screens).

## 2026-10-05 · Phase 5 · coordinator
- **Did:** the owner approved ADR-0007 (pipeline-change mechanics), changing the eval cap to $20.
- **Decisions:**
  - GitHub is the record; merge is a SHA-pinned squash through the API; rollback is a revert PR.
  - A GitHub App holds the credentials.
  - "Green or approved" is the single required status `current-games`: the launcher posts
    `success` to that same context once every diff on the head is approved.
  - The `agent-eval.yml` cap is $20 per run.
- **Files:** `DECISIONS/0007-pipeline-change-mechanics.md`, `README.md`, `PLAN.md`.
- **Next:** Phase 5 starts once the harness is calibrated (1F). The owner creates the GitHub App then.

## 2026-10-05 · Phase 1 · regression-guardian (skip renders when the runtime is untouched)
- **Did:** `current-games` no longer builds two runtimes and renders every live game for a change
  that cannot reach one. `prepare` reads the diff against the harness's own base and classifies it
  with `scripts/current-games/lib/touched.mjs`: the inputs are `apps/lines` and every workspace
  package it reaches (computed from the package graph, not listed), the root build files, what the
  gates read (`scripts/`, `services/test-server/`, the launcher's game-config defaults) and the
  workflow itself; docs are never inputs. No input changed ⇒ success from `prepare` alone, before
  the secrets check, so a launcher, atlas-tool or director-worker PR is not held by the missing
  secrets or by harness noise. An undecidable diff renders everything. The docs-only step is folded
  into the same classification, and on a push it now diffs against the merge-base rather than
  `event.before`, so a docs commit pushed onto an engine branch still renders.
- **Files:** `scripts/current-games/{lib/touched.mjs,touched.fixture.mjs,lib/gates.mjs}`,
  `.github/workflows/current-games.yml`, `docs/playtest/current-games.md`, `docs/status/engine.md`,
  ADR-0004 (amendment, proposed), `docs/director/{PLAN,OPEN_QUESTIONS}.md`.
- **Branch / PR:** `claude/amazing-cori-an3axf`.
- **Tests:** `touched.fixture.mjs` (auto-run by `check:all`): the closure equals pnpm's graph, every
  gate's command names only inputs, one verdict per kind of path, and the CLI's outputs. Replayed on
  merged PRs: #1046 and #1043 skip; #1044 (lockfile) and #1055 (harness) render.
- **Decisions:** "untouched" is decided by inputs, never by output hashes: a build to prove a bundle
  identical costs the build the skip is meant to save. The rule only ever skips, never widens.
- **Next:** 1F calibration still needs the secrets and a live run; this change makes the gate green
  meanwhile for the cards that cannot affect it.

## 2026-10-05 · Phase 1 · coordinator
- **Did:**
  - Recorded #1044 (3A, `director-worker`; the service is deployed and healthy), #1046 (2C, Atlas
    Maker adapters), #1054 (a harness fix) and #1055 (secret redaction in the harness).
  - The owner rotated `PIPELINE_CI_TOKEN` after #1055 found a secret value in a commit status.
    **Closed.**
- **Found:** the first harness run on the live games gave 6 pass · 7 fail · 8 not rendered · 10
  changed screens, on a CI-only change. This is harness noise, to be calibrated in card 1F.
- **Branch / PR:** `claude/upbeat-feynman-pwgx6a`, Invisible-Wall-SL/Invisible-Engine#1045.
- **Next:**
  - 1F: calibrate the harness on the live games, then make `current-games` required.
  - 2D, 3B and 3C.

## 2026-10-05 · Phase 1 · regression-guardian (current-games secret redaction)
- **Did:** The `current-games` status description published a secret's raw value on #1046 (`Failed to parse URL from <value>`: a token sat in `PIPELINE_GAMES_URL`, and undici quotes a bad URL). GitHub masks logs only, so every status/step-summary/report text now goes through `scripts/current-games/lib/redact.mjs` (secret values → `***`, plus a hex/base64 backstop), and `listGames` rejects a non-https `PIPELINE_GAMES_URL` with a fixed message.
- **Files:** `scripts/current-games/{run.mjs,redact.fixture.mjs,lib/{redact,report,games}.mjs}`, `.github/workflows/current-games.yml`, `docs/playtest/current-games.md`
- **Branch / PR:** `claude/current-games-redact-secrets`.
- **Tests:** `redact.fixture.mjs` (auto-run by `check:all`); two mutants (no report redaction, no URL check) both fail it.
- **Next:** owner — rotate the exposed value (most likely `PIPELINE_CI_TOKEN`: launcher env + GitHub secret) and set `PIPELINE_GAMES_URL` to the launcher's `/api/pipeline/games` URL.

## 2026-10-04 · Phase 1–3 · coordinator (recording #1040–#1043, #1044 in review)
- **Did:**
  - Recorded the merges of card D (#1040), card E (#1041), card 2A (#1042) and card 2B (#1043).
  - Card 3A (#1044) is in review.
  - Adopted the defaults the cards proposed (OPEN_QUESTIONS).
  - Drafted ADR-0007 (pipeline-change mechanics) as proposed.
- **Found:** the `current-games` harness has **never run on the live games**. Its 5 secrets are
  missing, so every PR shows `current-games` red for that reason only.
  - #1042 and #1043 merged before the gate could run.
  - Neither touches the runtime or a published game: #1042 is launcher adapters plus a projects
    column, #1043 is atlas-tool. The risk is low, but it is not proven.
  - Once the secrets exist, the first run on `main` covers them.
- **Files:**
  - `docs/director/{HISTORY,PLAN,OPEN_QUESTIONS}.md`
  - `docs/director/DECISIONS/0007-pipeline-change-mechanics.md`
  - `docs/director/README.md` (ADR index)
- **Branch / PR:** `claude/upbeat-feynman-pwgx6a`.
- **Tests:** none; docs only.
- **Decisions:** ADR-0007 proposed.
- **Next:**
  - The owner adds the 5 harness secrets and sets the Railway env vars.
  - Run the harness on `main`, then make `current-games` a required check.
  - Cards 2C/2D now; 3B–3D after #1044 merges.

## 2026-10-04 · Phase 2 · atlas-python-tools (Card 2B, #1043)
- **Did:**
  - Still renders are now queued and resumable, like `video_runner`: R2 job records under
    `<C>/<P>/_jobs/still/<jobRef>/`, a lease per render, boot adoption, and a lost job re-queued
    once.
  - `/render` returns a `jobRef`, and `/progress?jobRef=` reports it.
  - An optional HMAC completion callback (`ATLAS_CALLBACK_SECRET`) is redelivered at boot.
  - The Atlas Maker page is unchanged.
- **Files:**
  - `services/atlas-tool/{still_jobs.py,test_still_jobs.py,batch_atlas.py,ui_server.py}`
  - `docs/status/atlas-maker.md`
  - `docs/INFRA.md`
- **Branch / PR:** `claude/determined-dijkstra-ightsd`, Invisible-Wall-SL/Invisible-Engine#1043.
- **Tests:** test_still_jobs 22 fixtures; check:python atlas-tool 37/37.
- **Decisions:**
  - Regions that were never submitted are not resumed at boot. The render closes `failed` with a
    count, and the Director watcher re-queues those regions.
  - The callback is delivered at least once; the receiver de-duplicates on `jobRef`.
- **Next:** set `ATLAS_CALLBACK_SECRET` on atlas-tool and the launcher. The 2C adapter mints
  callback tokens and verifies signatures.

## 2026-10-04 · Phase 2 · director-backend (Card 2A, #1042)
- **Did:**
  - Added the adapter gate `POST /api/director/adapter/<tool>/<op>`:
    - `DIRECTOR_SERVICE_TOKEN`
    - the run owner's identity
    - `requireProjectScope`
    - a per-agent allow-list
    - `director_ops` idempotency
    - a 409 surfaced as `conflict`
  - Hard refusals by name and by target key.
  - Game Maker adapters: `list_templates`, `get_template`, `create_from_template` (Game Maker's
    duplicate path, scope `full`, config ETags recorded on the run) and `get_project`.
  - An Admin › Projects "Director template" flag, for published projects only.
- **Files:**
  - `apps/launcher-api/src/lib/server/director/*`
  - `duplicateProject.ts`, `tokensMatch.ts`
  - migration 0021
  - `routes/api/director/adapter/[tool]/[op]`
  - `scripts/check-director-adapters.ts`
  - docs
- **Branch / PR:** `claude/lucid-wright-1w7bb8`, Invisible-Wall-SL/Invisible-Engine#1042.
- **Tests:** check:director-adapters 146/146, mutation-tested; launcher gates 336.
- **Decisions:**
  - `director_runs` was a stub, since extended by 3A.
  - A `worker` identity covers ops that run outside any model turn.
  - Region counts are per atlas.
- **Next:** 2.4 Atlas Maker adapters and 2.6 other adapters on this registry.

## 2026-10-04 · Phase 1 · regression-guardian (Card E, #1041)
- **Did:** Built the current-games harness:
  - screen scripts for six game types (12–14 screens each, one `draw:'every'` canary per type)
  - a runner that builds both runtimes, reads snapshots read-only from R2, serves them through the
    real test server's local mode, compares with pixelmatch under `tolerance.json`, and writes a
    JSON + HTML report with stable diff ids
  - `current-games.yml` (6 shards, a `current-games` status)
  - a `WIN_X` mock force for big-win tiers (`check:win-x`)
- **Files:**
  - `scripts/current-games/**`
  - `.github/workflows/current-games.yml`
  - the mock RGS scripts
  - `docs/playtest/current-games.md`
  - `docs/INFRA.md`
- **Branch / PR:** `claude/peaceful-brahmagupta-ftqbok`, Invisible-Wall-SL/Invisible-Engine#1041.
- **Tests:**
  - Stand-in fixtures: main vs main gave 108/108 byte-identical screens, twice.
  - The 1 px proof flagged exactly the 6 affected screens, and its revert was green.
  - **Not yet run on the live games:** the secrets are missing.
- **Decisions:**
  - The tolerance starts at zero measured noise.
  - Rows that weren't rendered never count as a pass and don't fail the run.
  - Desktop-built games get build + tests only.
- **Next:** the owner adds the secrets; the first live run; then make the check required.

## 2026-10-04 · Phase 1 · platform-integrator (Card D, #1040)
- **Did:**
  - Added `pricing.json` (with RunPod placeholders) and an `app_settings` override.
  - Added the pure `costOfUsage`.
  - Added the `director_spend` ledger (migration 0020).
  - Added the `anthropicAgents` provider: card and monthly column, with `INCLUDED_IN` so spend
    isn't counted twice.
  - Added `DIRECTOR_RUN_BUDGET_USD` (default 25, $1–$500) with a Settings card.
- **Files:**
  - `services/director-worker/pricing.json`
  - `apps/launcher-api/src/lib/server/costs/*`
  - `appSettings.ts`
  - schema + 0020
  - the admin page
  - `check-director-costs.ts`
  - docs
- **Branch / PR:** `launcher/director-costs-budget`, Invisible-Wall-SL/Invisible-Engine#1040.
- **Tests:** check:director-costs 10/10; lint; svelte-check at baseline; migrations applied on a
  fresh PG16.
- **Decisions:** each call is priced when it is written; the agents card counts `claude` rows only.
- **Next:** 3.7 writes ledger rows from the worker.

## 2026-10-04 · Phase 1 · coordinator (recording #1035–#1038)
- **Did:** Recorded the merges of cards A, B and C, plus #1038, a follow-up fixing two problems that card C found. Adopted the default answers to the cards' open questions; see OPEN_QUESTIONS.
- **Files:** `docs/director/{HISTORY,PLAN,OPEN_QUESTIONS}.md`
- **Branch / PR:** `claude/upbeat-feynman-pwgx6a` (restarted from main).
- **Tests:** none; docs only.
- **Decisions:** card E uses `draw:'last'`. A stall or error fails the game. Games run pinned to UTC/en-US. A game with no snapshot reports "not rendered", never a silent pass.
- **Next:** card E (harness). Phase 2/3 cards in parallel; they merge only once the harness exists.

## 2026-10-04 · Phase 1 · platform-integrator (Card C, #1037)
- **Did:**
  - Registered `director` in Create and `pipelineChanges` in a new Pipeline stage (#f778ba), with icons in `TOOL_ICONS` and all 4 toolbar twins.
  - Added a `ToolDef.isNew` "new" tag.
  - Added the `pipelineMerge` capability (Admin only). Pipeline Tester gets `pipelineChanges` by default.
  - Added early-access `/director` and `/pipeline` pages (full width, ToolTopBar, 403 gate).
  - Wrote both tool guides.
- **Files:**
  - `apps/launcher-api/src/lib/roles.ts`
  - `(app)/+page.svelte`, `(app)/admin/*`, `(app)/director/*`, `(app)/pipeline/*`
  - `scripts/check-director-access.ts`
  - the toolbar twins
  - `docs/tools/{director,pipeline-changes,README,launcher}.md`
  - `docs/status/launcher.md`
- **Branch / PR:** `launcher/director-registry`, Invisible-Wall-SL/Invisible-Engine#1037. Follow-up: Invisible-Wall-SL/Invisible-Engine#1038 fixes `vite dev` for `engine-fx` and formats three launcher files.
- **Tests:**
  - check:director-access 29/29
  - check:toolbar-icons, check:launcher-gates 332: pass
  - lint clean; check:svelte at baseline 53; build OK
- **Decisions:** The page gate uses the parent-manifest 403 (the comfyui pattern), because neither page is project-scoped. "new" is a manual flag.
- **Next:** card D; the pages get filled in Phases 4 and 5.

## 2026-10-04 · Phase 1 · regression-guardian (Card B, #1036)
- **Did:** Added a test-only determinism mode, `?ie_determinism=<seed>`, to the shared runtime:
  - a virtual clock driving rAF, timers, `performance.now`, `Date` and CSS/Web Animations
  - a seeded `Math.random`
  - a per-frame I/O gate
  - `window.__IE_DETERMINISM__`, with `step`, `waitFor`, `state` and the `draw:'last'` fast mode
  - With the flag off, nothing changes.
- **Files:**
  - `apps/lines/src/game/determinism.ts`
  - `apps/lines/src/hooks.client.ts`
  - `apps/lines/src/components/Game.svelte`
  - `packages/config-svelte/index.js`
  - `scripts/playtest/determinism-proof.mjs`
  - `docs/status/engine.md`
- **Branch / PR:** `engine/determinism-hook`, Invisible-Wall-SL/Invisible-Engine#1036.
- **Tests:**
  - 2 runs × 4 scenarios (base spin, line win, big win, Hold and Win Classic): 20/20 captures byte-identical in both draw modes.
  - check:all 331/331; lint and svelte-check at baseline.
- **Decisions:** The hook lives in the page, because CDP virtual time showed 0.5–24.6 % noise between two runs of main. The flag ships ungated in the player bundle.
- **Next:** card E builds on `__IE_DETERMINISM__` and `determinism-proof.mjs`. A runtime release is needed after this merge.

## 2026-10-04 · Phase 1 · platform-integrator (Card A, #1035)
- **Did:** Added `GET /api/pipeline/games`.
  - It is gated by a bearer `PIPELINE_CI_TOKEN` compared in constant time: 401 for a wrong or missing token, 503 when the token is unset, no session fallback.
  - It is read-only. It returns `listGames()` joined to live projects, with `publishedPointerKey` and `hasOwnBuiltBundle`, and never a `readToken`.
  - `publishedPointerKey` moved into `projectPaths.ts`.
- **Files:**
  - `apps/launcher-api/src/routes/api/pipeline/games/+server.ts`
  - `src/lib/server/pipelineGames.ts`
  - `scripts/check-pipeline-games.ts`
  - `docs/INFRA.md`
- **Branch / PR:** `claude/compassionate-maxwell-z5h9ba`, Invisible-Wall-SL/Invisible-Engine#1035.
- **Tests:** check:pipeline-games 35/35; check:launcher-gates 330/330; check:published-runtime 37/37; svelte-check at baseline.
- **Decisions:** Global (project-less) games stay in the list with null project fields. The pointer key is computed, not probed.
- **Next:** card E consumes this. The owner sets `PIPELINE_CI_TOKEN` on the launcher and as a GitHub secret.

## 2026-10-04 · Phase 0 → 1 · coordinator
- **Did:**
  - The owner approved Phase 0 ("alright, let's start").
  - ADR-0001…0006 are now `approved` and all open-question defaults are accepted.
  - New working model: each task runs in its own session, started from a task card. This
    coordinator session reviews and records.
  - Issued the Phase 1 task cards.
- **Files:**
  - `docs/director/{README,ARCHITECTURE,OPEN_QUESTIONS,PLAN}.md`
  - `docs/director/DECISIONS/*`
  - `.claude/agents/*` (reporting goes through the PR description)
  - `docs/STATUS.md` (map row)
- **Branch / PR:** `claude/upbeat-feynman-pwgx6a`, Invisible-Wall-SL/Invisible-Engine#1034.
- **Tests:** none; docs only.
- **Decisions:** ADR-0001…0006 approved.
- **Next:** merge #1034 so task sessions start from `main`, then run the Phase 1 cards.

## 2026-10-04 · Phase 0 · coordinator
- **Did:** Applied the owner's feedback on "looks the same".
  - Tolerance is now a tunable config, not a fixed 0.1 %.
  - Intended visual differences can be approved, with before/after shown for each one.
  - Agents are told to propose improvements and not hold back.
- **Files:**
  - `docs/director/DECISIONS/0004-current-games-regression-harness.md`
  - `docs/director/OPEN_QUESTIONS.md` (Q7 moved to Answered)
  - `.claude/agents/regression-guardian.md`
- **Branch / PR:** `claude/upbeat-feynman-pwgx6a`, Invisible-Wall-SL/Invisible-Engine#1034.
- **Tests:** none; docs only.
- **Decisions:** ADR-0004 revised. It is still proposed.
- **Next:** owner approval of the remaining ADRs and defaults.

## 2026-10-04 · Phase 0 · coordinator
- **Did:** Added `02-director-new-game.html` from the owner. All six screens now have both a PNG and an HTML file. Closed the mockup-gaps question.
- **Files:**
  - `docs/director/mockups/02-director-new-game.html`
  - `docs/director/README.md`
  - `docs/director/OPEN_QUESTIONS.md`
- **Branch / PR:** `claude/upbeat-feynman-pwgx6a`, Invisible-Wall-SL/Invisible-Engine#1034.
- **Tests:** none; docs only.
- **Decisions:** none.
- **Next:** owner approval of ADR-0001…0006 and the open-question defaults, then Phase 1.

## 2026-10-04 · Phase 0 · coordinator
- **Did:** The owner re-sent the mockups. I added the Live run screenshot, which was the missing PNG. The other four were identical to the committed files.
- **Files:**
  - `docs/director/mockups/04-director-live-run.png`
  - `docs/director/README.md` (mockup table)
  - `docs/director/OPEN_QUESTIONS.md` (Q10)
- **Branch / PR:** `claude/upbeat-feynman-pwgx6a`, Invisible-Wall-SL/Invisible-Engine#1034.
- **Tests:** none; docs only.
- **Decisions:** none.
- **Next:** owner review of Phase 0. Only `02-director-new-game.html` is still missing.

## 2026-10-04 · Phase 0 · coordinator
- **Did:**
  - Explored the platform. The findings and their file paths are in ARCHITECTURE §1.
  - Created the project docs, the six build agents and the seven runtime-agent drafts.
  - Added a project section to the root CLAUDE.md.
  - Proposed ADR-0001…0006.
- **Found:** three ways the brief differs from the code (OPEN_QUESTIONS Q1–Q3):
  - Game Maker writes no git: a project is a DB row plus an R2 tree.
  - The "templates" are ordinary sample projects.
  - The platform has no math-lock concept.
- **Files:**
  - `docs/director/{README,SPEC,ARCHITECTURE,PLAN,HISTORY,OPEN_QUESTIONS}.md`
  - `docs/director/DECISIONS/0001…0006`
  - `docs/director/mockups/*`: the owner's files, added as provided. `02` has no HTML and `04` has no PNG.
  - `docs/director/KICKOFF_PROMPT.md`
  - `.claude/agents/{director-architect,platform-integrator,director-backend,director-frontend,regression-guardian,historian}.md`
  - `services/director-worker/agents/*.md`
  - `CLAUDE.md`, with a section appended.
- **Branch / PR:** `claude/upbeat-feynman-pwgx6a`, draft PR.
- **Tests:** docs and agent definitions only. No code changed, so there are no tests to run.
- **Decisions:** ADR-0001 to ADR-0006, all proposed.
- **Next:** owner review. Then Phase 1, starting with branch `pipeline/current-games-harness`.
