# Bug Reports (Pipeline + Game) — status

> Guides: [docs/tools/pipeline-bugs.md](../tools/pipeline-bugs.md) · [docs/tools/game-bugs.md](../tools/game-bugs.md) · Agents: `.claude/agents/launcher-studio.md` (the tools), `.claude/agents/pipeline-triage.md` (fixing a pipeline bug)

**One-line state:** built 2026-10-26; clicked through on the live launcher, the pipeline side's
main path on 2026-11-09 (ADR-0013 13D) and the rest, as admin and as a non-admin, on 2026-11-10 —
two launcher cards on one set of modules: **Invisible Pipeline Bug Reports** (`/bugs`) for bugs in a tool, the engine or the
launcher, sent to Pipeline Changes to be fixed; **Invisible Game Bug Reports** (`/game-bugs`) for
one project's own game bugs, fixed in that project.

## Current state

One module, two kinds. A bug row carries `kind` (`pipeline` | `game`); everything else — tables,
server module, routes, page components, triage, screenshots, the pull-request link sync — is shared.

- **Where the code is.** Vocabularies, the `BUG-<n>` reference, the automatic-status rule and the
  fix brief: `apps/launcher-api/src/lib/bugReports.ts`. Access, validation, screenshots, the GitHub
  sync: `src/lib/server/bugReports.ts`. Postgres (the one seam the fixture replaces):
  `src/lib/server/bugReportsStore.ts`. The page for both tools: `src/routes/(app)/bugs/BugTracker.svelte`
  (+ `BugPanel`, `ReportForm`, `ShotDrop`, `view.ts`); `/bugs` and `/game-bugs` are thin routes that
  render it with their kind. API: `/api/bugs` (`?kind=pipeline` / `?kind=game&project=`),
  `/api/bugs/<n>`, `/api/bugs/<n>/screenshots[/<id>]`, `/api/pipeline/bugs`.
- **Storage.** Tables `bug_reports`, `bug_report_screenshots`, `bug_report_events` (append-only
  activity), `bug_report_links` (pull requests that name a bug), migration `0032_bug_reports`.
  Screenshots in R2 at `_bugs/<number>/<id>.<png|jpg|webp>`, written create-only and served only
  through their row. One numbering for both kinds.
- **Access.** Tools `pipelineBugs` and `gameBugs`, both on every role by default; each kind needs
  its own tool, and a bug of a kind the viewer lacks reads as no bug. A bug naming a project the
  viewer cannot open is hidden (404, like a bug that does not exist); admins see all, and a
  reporter always sees their own. `project_key` has no foreign key on purpose: a bug naming a
  deleted or purged project keeps the key, so it stays an admin's (and its reporter's). Triage
  (priority, status, send / take back) is one capability per card — `pipelineBugTriage` ("Triage
  pipeline bugs") and `gameBugTriage` ("Triage game bugs"), **default admin, developer, Pipeline
  Tester** — so each card is granted on its own. Admin › Roles shows each card with its triage
  capability in a group of its own (**Pipeline bug reports**, **Game bug reports**), and Admin ›
  Users sets the same four per user: the two triage capabilities are the only capabilities set per
  user (`USER_CAPABILITIES`; the rest are admin-grade and stay per role). Pipeline Bug Reports sits
  in the launcher's **Pipeline** section, Game Bug Reports in **Create**. Editing the text: reporter or triager, pinned to the revision opened (409 when
  someone edited meanwhile). Comments: anyone who sees the bug. Screenshots: anyone who sees it
  adds; its uploader, the reporter or a triager removes.
- **Game bugs.** `/game-bugs` is scoped like every project tool (`resolveToolScope`: the `?project=`
  the user can open, else the session's) and lists that project's game bugs only. A game bug must
  name its project (a DB check), uses the game's parts as areas (gameplay, wins, features, art, UI,
  text, sound, loading, other), is never sent to Pipeline Changes (400), and its fix brief asks for a
  fix in that project's own content alone — never the engine, a tool, a template or another
  project. Purging a project deletes its game bugs in the same transaction as the row
  (`deleteProject`) and then their screenshots (`deleteBugScreenshots`); a pipeline bug that named
  the project keeps its report and the key (admins and its reporter only). A game bug's edit
  cannot change its project (400).
- **Automatic status (pipeline bugs only).** A pull request into `main` from this repository that
  names `BUG-<n>` in its title or branch (not its description: mentions in passing) is linked:
  opened → Working on (an Open bug), merged → Resolved (an Open or Working on bug), closed unmerged
  → back to Open only when a pull request had set Working on and no other linked one is open. A
  pull request that stops naming the bug, or that GitHub no longer has, is unlinked (as if closed
  unmerged); one first seen already closed before the bug was reported moves nothing. Only a
  _change_ of a link moves a status, so a status set by hand stays. Run at most once a minute in
  the background of a list request — the page answers with the last result, never waits on GitHub
  (but the first read after a restart): open pulls, the last 100 closed, and links still open read
  by number, longest-unread first. Off with a sentence until the GitHub App is configured; a GitHub
  failure is a state, never an error. Recorded in the activity as **GitHub** (no person). Game bugs
  are never linked.
- **Pipeline Changes.** A new **Bugs** tab (`/pipeline?tab=bugs`) lists the pipeline bugs sent
  there, still to do first (Resolved / Won't fix folded under **Done**), with their linked pull
  requests (an open one opens in the Changes tab) and **Copy fix brief**; a change card shows a
  `BUG-<n>` tag when its title or branch names one (the description links too, but has no tag).
- **Fixing a pipeline bug.** A pipeline bug's fix brief names the build agent to start with,
  `pipeline-triage` (ADR-0009 §2): it reproduces the bug, routes it to the owning tool agent through
  `docs/knowledge/owners.json`, and asks for a `bug-<n>-<slug>` branch (which the link sync below
  reads) and a `## Lesson` block in the fix pull request. A game bug's brief does not change.
- **Director.** A Director run's `run.request_pipeline_change` files a pipeline bug: the worker
  calls the launcher op `bugs.file_pipeline_bug` (`src/lib/server/director/ops/bugs.ts`, behind the
  adapter gate, coordinator only), which writes it through `createDirectorBug` and `insertBug` like
  any report. It is Open and not sent, so a triager still decides; the reporter is
  `Director run <id>` against the run owner's account (they see it as theirs); the area is
  Invisible Director and the page the run's Live run screen.
  - **What it shows.** It names the run's project, else its template, whichever the owner can
    open, and only then carries the request's text; when the owner can open neither it names no
    project and says only that a run filed it, with the run's page (which only the run's viewers
    open). So it never shows a project to someone without it. `BUG-<n>` / `bug-<n>` in the agent's
    text becomes `bug #<n>`, so a pull request echoing the title moves no other bug.
  - **Once per call, five per run.** The call's `opId` rides on the bug's `reported` event (hidden
    from the page), so a call replayed after a launcher crash between the insert and the gate's
    record answers the same bug. A run files at most 5 (`MAX_DIRECTOR_BUGS`), and a request that
    matches one of its still-open bugs is refused naming it.
  - The run's activity line names the bug, linked from the Live run feed; a turn settled after a
    pause writes it then. **Deploy the launcher before the worker:** a worker whose launcher does
    not serve the op yet starts no coordinator (`toolsFor`), so no run moves until the launcher
    catches up.
- **A link to the other list** (a game bug on `/bugs`, another project's game bug) is not opened
  there: the page names the list it belongs to, with **Open it there**.
- **Report bug on every tool.** The shared `ToolTopBar` (and its four HTML twins) shows **Report
  bug** to whoever has Pipeline Bug Reports, on every tool but the two bug tools: it opens
  `/bugs?new=1&for=<tool id>&page=<address>`, the form with the tool and the page filled in
  (`reportBugHref`). The game page's **Game** picker opens another project's list from the one
  Create card.
- **Fix runs (ADR-0013; back end 13A, workflow 13B, UI 13C).** A fix run is a GitHub
  Actions job in which Claude Code proposes a fix for a pipeline bug, and the launcher turns its
  proposal into a draft pull request. What exists:
  - **The job (13B, #1525).** `.github/workflows/bug-fix.yml`, dispatched by the App with
    `fix_run`. It reads the bug with an OIDC token (`scripts/bug-fix/collect.mjs brief`), checks
    out the run's base plus a pristine copy, and runs the pinned Claude Code CLI (2.1.311, sha512
    checked) headless. The prompt is `scripts/bug-fix/coordinator.md`: `pipeline-triage` → the
    owning agent → gates → `code-reviewer` → `result.json`. Then `collect.mjs result` diffs the
    workspace against the pristine copy and POSTs the result with the CLI's usage; the log shows one
    line. The CLI runs `--restricted` under `env -i`, with settings and agents from the pristine
    copy and the Bash sandbox on: no network, no read of the key, the pristine copy or the runner's
    own files, fail closed without bubblewrap. What later steps run (the pristine copy, the
    rendered settings, the CLI) and the key are root's, out of reach of the CLI's own file tools.
    `tsx` runs through its loader in the sandbox (`tsx-shim.mjs`). Step 5 refuses a change that
    copies the brief or a screenshot. Proved on the pinned CLI with a scripted fake model
    (`bug-fix-proof.yml`, `prove-cli.mjs`); pinned offline by `pnpm check:bug-fix-workflow`.
  - **Diagnose, then build (ADR-0014, card 14A server side; the UI is the next card).** **Start fix**
    always starts a **diagnose** run: it triages and reproduces, changes no file and ends
    `diagnosed` with a `diagnosis` (what was reported, the cause and evidence, `defect` or
    `decision`, one to four options with cost, risk and what the player notices, and a
    recommendation). A person with the pair picks an option with
    `POST /api/bugs/<n>/fix-runs/<diagnoseRunId>/build { optionId, note?, requestId }`, which stores
    a **build** run (`parent_run_id`, `chosen_option`) and a `fix_decision` event in one transaction
    and dispatches it. A build implements only that option and ends `needs_person` when it cannot.
    There is no auto-build. Refusals: Start's, plus `not_diagnosed`, `stale_diagnosis` (a newer
    diagnose run exists) and `no_such_option`. A diagnose run that leaves a file ends `no_fix`
    `needs_person` ("A diagnose run changed files; nothing was kept."); one with no whole diagnosis
    ends `no_fix` ("The run did not explain its diagnosis."). Caps: `PIPELINE_DIAGNOSE_BUDGET_USD`
    ($5, Admin › Settings) for a diagnose run, `PIPELINE_FIX_BUDGET_USD` for a build; both count
    toward the month. The brief carries `mode`, and for a build the `decision` and the parent
    `diagnosis`; `collect.mjs` writes them as `decision.md` / `diagnosis.md` and renders the prompt
    for the mode (`coordinator.md` holds both, between `<!-- mode: … -->` markers). Page data:
    every fix run carries `mode`, `diagnosis`, `chosenOption`, `parentRunId`; `FixFacts` (and
    `FixTab.byBug`) carry `latestDiagnosis` and `canBuild`.
  - **A build explains its change, or nothing ships (ADR-0014 §2–§4, card 14B server side; the
    Pipeline Changes card is the next).** A build's result carries three required plain-language
    fields, `changed`, `howToCheck` and `risks` (3,000 characters each, cleaned like `summary`,
    secret- and privacy-scanned). A `fixed` (or `second_area` with files) result missing one, or
    with one empty once cleaned, ends `no_fix` `needs_person` ("The run did not explain its
    change; nothing was opened."); a build with no `chosen_option` or no parent diagnosis (a row
    from before ADR-0014) ends `no_fix` ("This build has no recorded decision; nothing was
    opened."). The three are stored in `bug_fix_runs.explanation` (migration
    `0049_fix_run_explanation`) and shown as `FixRunView.explanation`. `publication()` builds the
    PR body under fixed headings, in this order: **What you reported** and **What was wrong** (the
    parent diagnosis), **The option you chose** (id, name, change, who and when, the note),
    **What changed**, **What else was possible** (the other options, one line each; absent with
    none), **How to check it yourself**, **Risks**, then Gates run, Lesson and the "Started by"
    line. The run's `summary` is stored and shown on the bug page but no longer in the PR body.
  - **Mark ready and merge check the decision.** A change is a fix-run change when its branch is
    `bug-<n>-fix-<id>` AND the run `<id>` has `pr_number` equal to the PR; any other change is
    ordinary and untouched. `fixDecisionState` (`$lib/bugFixRuns.ts`, pure) says `ok` only for a
    build with a chosen option whose `fix_decision` is the bug's newest (`data.build` is this run)
    and with no diagnose run of the bug newer than its parent; otherwise one sentence (no decision
    recorded, a newer decision, a newer diagnosis). `markReadyForReview` and `mergeChange` answer
    409 `{ message, code: 'fix_decision_mismatch' }`. The change detail carries `fixRun`
    (`ChangeFixRun`, `pipelineChanges.ts`), read from the database and never from the PR body, and
    its "why" is the run's `changed`.
  - **Run names say diagnose or build.** `bug-fix.yml` takes `fix_run` and `mode` (choice) and is
    named `Fix run <id> · <mode>`; the launcher dispatches both. The job still trusts the brief's
    mode: `collect.mjs brief` fails when the input and the brief disagree. The binding (first
    contact, the backstop, Stop's search) accepts the new title for the run's own mode and, for the
    runs already in flight when this shipped, the bare `Fix run <id>` (`isFixRunTitle`; a live run
    lasts 90 minutes at most).
  - **Storage.** Table `bug_fix_runs` (migration `0037_bug_fix_runs`) and the `fix_run` event kind.
    One live run per bug (a partial unique index); one Actions run per fix run (unique `gh_run_id`).
    `reason` holds the launcher's own sentence and `summary` the run's words. `result_at` is the
    claim on a result: a lease renewed before every GitHub write, stale after 5 minutes.
  - **Who.** The capability `pipelineBugFix` ("Start fix runs on pipeline bugs", admin by default,
    per role or per user) **plus** `pipelineBugTriage`.
  - **Caps.** Admin › Settings: `PIPELINE_FIX_BUDGET_USD` (one run, $15), `PIPELINE_FIX_MONTHLY_USD`
    (the month's ceiling, $150; refuses new starts), `PIPELINE_FIX_MAX_LIVE` (2).
  - **Start.** `POST /api/bugs/<n>/fix-runs { requestId }`. Refused as `bug_closed`, `pr_open`,
    `fix_run_live`, `too_many_fix_runs`, `fix_budget_spent` or `request_id_reused`, and 503 without
    the App. An unsent bug is sent in the same transaction. The launcher then dispatches
    `bug-fix.yml` on `main` as the App, with one input (`fix_run`). A 403 or 404 ends the run
    `failed` with a sentence naming `docs/INFRA.md` (the App's Actions write, or no workflow yet).
    **Stop:** `POST /api/bugs/<n>/fix-runs/<id>/stop` cancels the Actions run and settles
    `cancelled` at once.
  - **The job's endpoints.** `/api/pipeline/fix-runs/<id>/{brief,screenshots/<sid>,result}` accept
    only a GitHub OIDC token (`githubOidc.ts`, node:crypto, audience `invisible-launcher-bug-fix`).
    The token must come from `bug-fix.yml` on `main`, dispatched by the App's bot, first attempt,
    environment `bug-fix`, and from the run bound to that fix run. Each endpoint answers only a live
    run's own bug.
  - **The result.** The launcher records spend first (`director_spend`, agent `bug-fix`, run
    `fix:<id>`, idempotent per model), then claims the result and checks the change
    (`bugFixRunsChange.ts`):
    - protected paths by ancestry against the base tree, and modes. The launcher's own share is
      what judges, writes or merges the change: its fix-run code, Pipeline Changes' server and
      API, and the modules they import for a rule;
    - dependencies, lifecycle scripts and ratchets;
    - size and text only;
    - secrets on the added lines;
    - suppression comments and hidden characters;
    - the project's and client's keys and names in the public text;
    - the commit scope, and a passing gate.
      A change that breaks a rule ends `no_fix` (needs a person). One that passes is committed as the
      App on `base_sha` and opened as a draft PR, `bug-<n>-fix-<id>`, titled
      `<scope>: BUG-<n> <title>`. The link sync then moves the bug, as for any `bug-<n>` branch.
  - **Backstop.** Inside `syncBugLinks`, apart from the PR pass:
    - a run with no Actions run after 15 minutes → `failed`;
    - an Actions run that completed without a result → `failed` / `cancelled`;
    - any run past 90 minutes → `failed`;
    - a stalled commit → the PR is looked up first.
  - **Page data.** `BugDetail.fixRuns`, `fix` (`FixFacts`: `may`, `ready`, the first `refusal`),
    `canStartFix`, `escalatedFix` (a game bug's escalated pipeline bug's latest run, status and PR
    only), and the `fix_run` activity lines.
- **Start fix UI (ADR-0013 card 13C).** `FixRunControl.svelte` (button + run lines + Stop + File it)
  sits in the Triage card of `/bugs` and on each card of the Bugs tab; the decisions are pure
  functions in `routes/(app)/bugs/fixView.ts` (`fixControl`, `fixRunLine`, `fileSecondBugHref`),
  pinned by `check:bug-fix-runs`. **Hidden while the workflow is absent:** `bugFixWorkflow.ts`
  asks GitHub (as the App, Actions read) for `bug-fix.yml` and treats only an active workflow as
  ready; the answer is kept a minute (10 seconds when GitHub did not answer) and `FixFacts.ready`
  is false without it, or without the App. `GET /api/pipeline/bugs` now also returns `fix`
  (`FixTab`: `triage`, `may`, `ready`, per-bug runs and refusal). The report form reads `title`
  and `details` from the address. **Mark ready for review:** `POST
/api/pipeline/changes/<n>/ready` (`markReadyForReview` in `pipelineMerge.ts`, GitHub's GraphQL
  `markPullRequestReadyForReview` as the App; `pipelineMerge`; 409 unless an open draft), a bar
  with the button above the merge bar of a draft change in Pipeline Changes; `check:pipeline-changes`.
- **Fixtures:** `pnpm --filter launcher-api check:bug-reports` and `check:bug-fix-runs` (both run
  by `check:all`). Each runs the real modules with the database, R2, grants, tool scope, GitHub and
  (for fix runs) the OIDC keys faked at their seams.

## Open items / next

1. **The browser pass is done**, on the live launcher on 2026-11-09 and 2026-11-10, as admin and
   as a non-admin (see Recent changes). What it left:
   - the defects it filed, each Open in `/bugs`: **BUG-15** (both pages describe pull-request
     linking wrongly), **BUG-16** (a draft repair run is not linked from its game bug) and
     **BUG-17** (`pipeline-changes.md`'s branch example);
   - not clicked: **File it** on a run's proposed second bug, and the fix-run line on an escalated
     game bug's Repair card. Both need a real fix run, about $2 each.
2. **Move a game bug to the pipeline list** — back end done (ADR-0012 §3, Director card 9G):
   `POST /api/bugs/<n>/escalate` (game triage + the Pipeline Bug Reports tool) and a repair run's
   `bugs.escalate_game_bug` file one pipeline bug, relate the two (`bug_report_relations`) and show
   **Waiting on pipeline · BUG-n** (derived). The bug page has **Escalate to pipeline** (a small
   form in the new **Repair** card, triagers with the Pipeline Bug Reports tool).
3. No delete of a bug report (Won't fix is the way out); no assignee field.
4. **Start fix on a pipeline bug** (ADR-0013, Director PLAN Phase 10) is live and piloted:
   13A–13D are done (the spike and the pilot are in Recent changes). What the pilot left, each its
   own pipeline change:
   - **The prompt now names the launcher's refusals** (2026-11-09, see Recent changes; protected,
     so the owner merges it). Not yet proved by a live run: each costs about $2, so that is the
     owner's call. `check:bug-fix-workflow` fails when the prompt or the Edit deny list drifts from
     `bugFixRunsChange.ts`'s own lists, or when the launcher gains a refusal sentence.
   - **Launcher code a run may still change, on purpose** (2026-11-10, see Recent changes): the
     shared modules the fix-run path only uses — `env.ts`, `db/`, `$lib/roles.ts`,
     `appSettings.ts` (the fix-run budget defaults), `costs/` (the spend), `http.ts`, `zip.ts`,
     the bug store and `server/bugReports.ts` — and the `(app)/pipeline/` pages. Protecting them
     would refuse most launcher fixes; a change there takes effect only once a person merges it.
     Widening the set is the owner's call. Four fix-run rules a one-line edit there would weaken
     (the 2026-11-10 review):
     - `canRunFixes` in `server/bugReports.ts` needs both capabilities;
     - `fixGlobals` in the same file holds the monthly cap and the live-run limit;
     - `appSettings.ts` holds the budget defaults and ceilings;
     - `roles.ts` says who has `pipelineMerge` and `pipelineBugFix`.

     A cheap middle path: move `canRunFixes`, `fixStartFacts`, `fixGlobals` and the fix-run
     settings getters into a `server/bugFix*.ts` module. The widened rule then covers them, and the
     bug store stays open.

     The review left two smaller gaps:
     - Routes are protected by folder, not URL. A route group (`api/(g)/pipeline/…`) or a renamed
       parameter (`bugs/[n]/fix-runs/`) serves the same URL. The merge capability check also sits
       in the routes, not in `mergeChange` or `revertMerge`.
     - A Windows 8.3 short name (`PIPELI~1.TS`) passes the path rules. It matters only on an NTFS
       checkout; Railway is Linux.

   - **A fix inside a vendored bundle still cannot pass CI on its own**: `check-vendored-bundles`
     fails until a person rebuilds the bundle (#1536). The run is now told not to commit one, and
     to ask in its summary for `pnpm --filter launcher-api build:<name>`. `rigger-fx.js` (650 KB)
     and `rigger-text.js` (578 KB) are each over the 400 KB cap alone; `invisible-rig.js` is
     302 KB, not 590–670 KB as first recorded, so a run could ship it beside a change under about
     98 KB. The prompt forbids that for now; allowing it is the owner's call.
   - The small items (the $0 spend, Check 2 on a draft, tag placeholders, "Post the result" after
     an early stop) are fixed: #1546 and #1547, in Recent changes.

   The fixture fakes the store, so the real SQL (the advisory lock, the conditional updates, the
   run-row lock on spend) is proved only by the migration applying in CI's `postgres-proofs`. The
   live runs have now exercised that SQL, but a two-connection proof is still owed.

## Recent changes

- 2026-12-23 — **Close and reopen a bug from its Pipeline Changes card.** A triager now has
  **Close bug** on each card in the Bugs tab, which offers **Already fixed** (to Resolved) and
  **Can't reproduce** (to Won't fix); a card under **Done** has **Reopen** (to Open). The status
  action takes an optional `because` (`alreadyFixed` | `cantReproduce`, `BUG_CLOSE_REASONS` in
  `$lib/bugReports`), which must match the status it closes to and is recorded on the status event
  ("marked it Resolved: it was already fixed"). `check:bug-reports` covers both.
- 2026-11-27 — **Resolve conflict, Accept hardened (post-merge review of #1961, before 15B2).**
  - **Blocking: Accept wrote to an unencoded ref.** `PATCH git/refs/heads/<branch>` took the
    branch raw, and `fetch` drops everything from a `#`: a conflicted change from `main#x` would
    have moved `refs/heads/main`. Now the ref is encoded (`githubPaths.ts`, shared with the two
    copies that existed), Accept refuses a head branch that is not the run's `branch`
    (`stale`) and one outside letters, digits and `- _ . /` (`unsafe_branch`, a sentence). Every
    other ref URL is encoded, `main`, or a launcher-made name; `check:merge-main-runs` scans for
    it.
  - **The reviewer sees real bytes.** `collect.mjs` fills a hunk's `main` and `change` from
    git's own segments (indentation kept) and its `result` from the final file, between git's clean
    pieces, never from the model's `result.json`. They are their own field, outside the prose cap
    and scan (10,000 each, 120,000 in all); the page gets no whole-file content, and only the
    proposal waiting gets the lines (ADR-0015 §4, §10).
  - **The card shows what Accept changes on the branch, exactly** (R4–R6): per file, a positional
    line diff (Myers, 3 lines of context, both line numbers) of the branch's own version of the file
    against the content Accept would push, made by the LAUNCHER at the result from the head blob it
    fetched itself (`explanation.diff`; the job sends nothing for it, and the earlier "lines the run
    wrote" list is gone). A copy, a duplicate or a reorder is a `-`/`+` pair at its real position;
    over 2,000 changed lines or 80,000 characters is `no_proposal`; a line the merge adds that
    neither side holds is refused for a lone CR, U+2028/9, U+0085, a format character or a secret;
    control and format characters are shown as `⟨CR⟩` / `⟨U+200D⟩`. "Open resolved file"
    (`GET …/merge-runs/<id>/file?path=…`, plain text, `pipelineMerge`) serves the exact bytes, only
    for a path Accept takes from the run. The raw text is capped before characters are made visible,
    and code on the card is never stripped of `[skip ci]`. Only a pending build rule's file is shown
    "taking main's version whole"; modes are on the card (`mode 100644 → 100755`); the stored diffs
    are capped at 200,000 characters in all, context included.
  - **Accept takes a database claim** (`proposed → accepting`, a claim id, a 5-minute lease on the
    database's clock, migration 0053) before any GitHub write; every update, settle and release
    carries the id, and the push needs the claim with 90 s of lease left (one slow GitHub call is ~60 s); a claim that holds an earlier holder's commit is kept by any failure that has not read the tip. Discard acts only from
    `proposed` (or a lapsed claim that built nothing), so on any replica one wins whole. The merge
    commit's SHA is stored (with its builder) before the branch moves; a lost answer is recognised by
    the tip being that commit or a descendant, never by parents or the public run id; the backstop
    settles a lapsed claim the same way. The store's SQL is proved on a real Postgres
    (`pnpm --filter launcher-api prove:merge-runs`, run by `director-worker`'s `prove:idle`, so by
    CI's `postgres-proofs`): a bare `Date` in a raw `sql` template throws on postgres-js, so the
    store uses column-aware operators and `now()`, and `check:merge-main-runs` forbids the pattern.
  - `mainChangedSince` is unknown (stale) when the compare lists 300 files; `filesProblem` gives its
    `main`-exemption to a protected path or lockfile only when it is main's own entry at the run's SHA (read from main's tree); Accept posts the head the page
    showed. The branch's push time is not in GitHub's data, so the card still uses the head
    commit's time.

- 2026-11-27 — **Large run results travel through R2 (ADR-0013 §4 / ADR-0015 §10, owner's option B).**
  adapter-node refuses a body past 512 KB (gzipped), and a fix run's result (whole files) or a
  Resolve-conflict result can pass it. A result whose gzip is past 400 KB is now PUT by the job to a
  presigned R2 URL (`POST /api/pipeline/{fix,merge}-runs/<id>/result-upload`, same OIDC claims and run
  binding as the result, live runs only, key `_runs/{fix,merge}/<id>/result.json.gz`, 15 minutes), and
  the job posts `{ upload: { key, sha256, bytes } }`. The launcher accepts either body: for a pointer it
  checks the run's own key, reads the object bounded at 8 MB, checks size and sha256, gunzips within
  8 MB, parses as inline, and deletes the object whatever happened (a bad pointer is a 400, the run waits
  for the backstop). The backstops delete a leftover object when they end a run. The job's allowlist
  takes only the exact URL the launcher returned, over https, at `<account>.r2.cloudflarestorage.com`
  (bucket label and `eu` allowed), no redirects, never printed. Code: `pipelineRunResultUpload.ts`,
  `bugFixRuns.ts` (`readResultBody`), `scripts/bug-fix/collect.mjs` (`postResult`, shared by
  `scripts/merge-main/collect.mjs`). Not provable offline: a real presigned PUT to R2 and a real runner
  (see the PR). Optional owner step: a 1-day lifecycle rule on `_runs/` (`docs/INFRA.md`).

- 2026-11-27 — **Resolve conflict's job code (ADR-0015 card 15B1).** The owner: "I get the
  conflict with main a lot, and there is no way to fix it from the pipeline". `scripts/merge-main/`,
  runnable on a local checkout. Wiring for 15B2 is in its `README.md`; nothing calls it yet.
  - **`merge.mjs` (job `merge`, no secrets).** It merges `main` into the change at the two pinned
    SHAs path by path, with no rename detection, as the launcher's three-tree Accept builds it (§5).
    It applies §3's rules: `docs-append`, `runtime-bytes`, `vendored-bundle` and `ratchet`. It
    applies §4's job refusals, then writes the `merge` record (its shape is in the header).
    - **No branch code runs in the job** (owner, 2026-11-27: it runs in `main`'s context, and a
      branch's install or build could poison the Actions cache that `main`'s other workflows
      restore). `runtime-bytes`, `vendored-bundle` and the ratchets take `main`'s file, mechanical,
      `choice` `main`, `pending` with the command to run later. `merge.mjs` never runs `pnpm`, an
      install, a build or a ratchet; `check:merge-main` stubs the spawner and the PATH and proves it.
      `regenerated` is no longer a `choice`.
    - The proposal and the "Main merged in" card say what follows Accept: runtime bytes, CI's check
      fails, click **Re-record runtime bytes** (#1936); a vendored bundle, rebuild with
      `pnpm --filter launcher-api build:<name>` in the change's session; a ratchet, lower the
      baseline in the change's session if `check:svelte` or lint fails.
    - `docs-append` hands the file to the model when both sides added the same block (two or more
      lines of 40+ characters), since keeping both would write it twice.
    - The protected paths, lockfile names and vendored bundles are read from
      `bugFixRunsChange.ts` and `check-vendored-bundles.mjs`, never copied.
  - **`collect.mjs` (job `propose`).**
    - `stage` redoes the merge from main's git and refuses a record that differs, all of it. It
      then lays out the merged tree and writes `conflicts.json`.
    - `prepare` renders the CLI's conf (settings from `scripts/bug-fix/settings.json` with the
      conflicts folder read-only, `coordinator.md` as the prompt, the agents, the tsx shim) as
      `bug-fix.yml`'s own prepare does. It fails clearly while 15B2's `coordinator.md` is missing.
    - `result` holds the run to §4: only its files change; an edit outside a hunk is listed; no
      marker is left; UTF-8 with no NUL; the caps. For a mechanical-only run it fills `explanation`
      from the rules. It builds §10's body and POSTs it with OIDC (audience
      `invisible-launcher-merge-main`).
    - It reuses `scripts/bug-fix/collect.mjs`'s helpers by import. They are now exported, and
      `oidcToken` takes the audience.
  - **`budget_usd`** (§10 as amended on 2026-11-27) is `BUDGET_USD`, and it is required. With `0`
    the model does not run, the mechanical part is still proposed, and a real conflict ends
    `needs_person` saying the month's budget is spent.
  - **Gate:** `pnpm check:merge-main`, 113 checks, picked up by `check:all`. It covers one case per
    rule and per refusal on scratch repos, collect's guards, the §10 shape, and both steps end to end
    against a loopback launcher.
  - **Replay (ADR §9),** over the 296 merges of `main` into the window's 147 branches
    (11-04…26):
    - 212 conflict path by path (`git merge-tree`: 213). 106 are mechanical-only.
    - 81 of those equal the person's merge commit, with the regenerated manifests' contents set
      aside.
    - The 25 that differ are the person's own edits. Blank lines between the two additions: 8.
      Main's lines put first: 3. Text rewritten inside the entries: 8. Files outside the conflict
      edited in the merge commit: 6 (Accept never takes those).
    - **The manifest rule, run for real** on BUG-20's merge `fa73b7d86`: `pnpm install` and
      `check:runtime-bytes --update --only` all five ids, in 7 minutes. The merged tree equals the
      person's merge commit, and the five manifests are byte for byte their own re-record
      `3a3940ea3`.
  - **Found: `apps/launcher-api/static/rigger/view.html` holds a raw NUL** at byte 809,576: an
    option value `"\u0000none"` written as the character itself. git merges the file as text,
    because it looks for NUL only in the first 8 KB. §10 refuses a NUL in a file's content, though,
    so every merge where both sides changed the file ends `needs_person`: 19 of the window's 212.
    Writing the escape instead is a one-line launcher fix (launcher-studio).

- 2026-11-27 — **Resolve conflict, the launcher side (ADR-0015 card 15C).** Hidden until
  `merge-main.yml` is on `main` (15B2); the job's side is `scripts/merge-main/` (15B1).
  - Migration `0052_merge_main_runs.sql` (the table of §8 with its partial unique index, so one
    pull request has one live run, a proposal waiting counting as live). Setting
    `PIPELINE_MERGE_MAIN_BUDGET_USD` (default $6, Admin › Settings); the spend is a
    `director_spend` row per model (`run_id` `merge:<id>`, agent `merge-main`) and
    `fixGlobals` adds it to the month's total against `PIPELINE_FIX_MONTHLY_USD`.
  - `POST /api/pipeline/changes/<n>/resolve` `{ requestId }` (409 codes `workflow_not_live`,
    `not_open`, `not_conflicted`, `on_hold`, `merge_run_live`, `request_id_reused`; a spent
    month still dispatches), `POST /api/pipeline/merge-runs/<id>/result` (OIDC audience
    `invisible-launcher-merge-main`; §10 parsed strictly, texts cleaned and scanned, stored as a
    proposal), `…/merge-runs/<id>/accept` `{ headSha }` and `…/discard`, `GET …/merge-runs`.
    Modules `pipelineMergeRuns*.ts`; the OIDC claims are `bugFixRuns.ts`'s `verifiedJobClaims`
    now shared by both jobs.
  - Accept builds the merge from three trees (`pipelineMergeRunsBuild.ts`, as `revertCommit`
    does): a path neither side changed is untouchable, one only one side changed takes that side,
    only both-changed paths take the run's content (a build rule's file with `main`'s entry,
    pending); stale when the head moved or `main` changed a conflicted file. The run's dollar cap
    is never dispatched above $100 (`dispatchBudget`), as the job refuses more. The backstop rides `bugReports.ts`' sync.
  - Fix runs may not change `scripts/merge-main/`, the new vocabulary or the new fixture
    (`bugFixRunsChange.ts`, `scripts/bug-fix/settings.json` and `coordinator.md`).
  - Fixtures: `check:merge-main-runs` (new, 189 checks), `check:pipeline-changes` (the conflict
    sentence), `check:bug-fix-runs`, `check:bug-fix-workflow`.
  - **Joined to the job (15B1), same day.** `check:merge-main-join` runs the job's own code on
    real scratch repos (docs append, a pending runtime-bytes file, a model resolution with a
    pending build, identical and both-deleted paths, a harness refusal, a spent budget, a binary),
    feeds the exact JSON `encodeBody` sends to `parseMergeResult`, then Accept's `planMerge` over
    the same repos, and compares the tree with git's own merge plus the resolution. It found two
    drifts, both fixed launcher side: a path both sides changed identically (`choice` `main`) or
    deleted may be a protected path or a lockfile, and a pending rule file (`choice` `main`) is a
    rule file. The parser now takes only the job's three forms (proposal, refusal, failure; every
    key present, `null` where a form has none), the result route reads up to 8 MB unpacked
    (`readResultBody` takes a cap), and `usage` is priced from `pricing.json` and a cost the job
    names is ignored. Raw NULs in `rigger/view.html`, `sheet-tool/ui.html` and
    `optimize-build-assets.mjs` are now `\u0000`, and `check:merge-main` fails on a new one.

- 2026-11-27 — **A fix run's size counts by lines (owner's choice; amends ADR-0013 §5).** BUG-23's
  fix run changed one line of `static/rigger/view.html` (1.64 MB) and was refused: "400 KB, a
  changed file counts whole". Now the 400 KB is the bytes of the lines a change adds plus removes
  against the base; a new or deleted file counts whole (a deleted 500 KB file is refused as removed
  lines). Refusal: "it changes more than 400 KB of lines". The size check moved into `baseProblem`
  (the base read is shared with the secret scan, and now includes deleted files); the whole-file
  checks stand. The job's `sizeProblem(files, baseOf)` counts the same way from the pristine copy.
  Lines are compared as a multiset, so a pure reordering counts nothing. The result body still
  carries whole files, so its cap rose from 2 MB to 8 MB unpacked on both sides (`MAX_RESULT_BYTES`
  in `bugFixRuns.ts` and `collect.mjs`; the per-file read limit stays 2 MB). The wire limit is
  adapter-node's `BODY_SIZE_LIMIT` (512 KB default) on the gzipped body: a 1.6 MB HTML compresses
  well under it, but a change of much less compressible text could still hit it. The prompt's
  "over the cap" note on the vendored bundles and its fixture pin went; the rule not to commit a
  bundle stays.
- 2026-11-26 — **Update from main, and On hold (ADR-0015 card 15A).** The owner: "I get the
  conflict with main a lot, and there is no way to fix it from the pipeline."
  - `POST /api/pipeline/changes/<n>/update` `{ headSha }` calls `update-branch` as the App with
    `expected_head_sha` (`pipelineUpdate.ts`). Offered in the detail when open, not held,
    `mergeable: true` and behind `main` (`compare/main...<head>`, detail only). 409 codes:
    `head_moved`, `conflict`, `workflow_refused` (any refusal naming a workflow file or the
    `workflows` permission; links to the PR), plus `on_hold`, `up_to_date`, `not_clean`. GitHub's
    text is kept, capped at 300 characters.
  - `POST …/hold` `{ note? }` and `…/resume` (`pipelineHold.ts`): the `on-hold` label through the
    issues labels API, plus one App comment. A label GitHub will not add (403/404/422) is
    `label_missing`. Held changes sort last, read grey "On hold", and merge, Mark ready,
    Re-record and Update refuse them on the server too. Labels come from the PR objects the list
    already reads; "since <date>" (the newest `labeled` event) and the 14-day hint (head commit
    date) are the detail's own reads.
  - Not done: Resolve (15C). `BLOCKED_CONFLICT_TEXT` is unchanged.
  - **Open for the owner:** create the label `on-hold` once in GitHub.
  - **Spike (after deploy).** Needs the real App, so it runs once this is on `main`:
    1. Make a scratch branch from `70bdbe7` (the commit before #1928, which changed
       `.github/workflows/bug-fix.yml`): `git switch -c scratch/15a-spike 70bdbe7`, make one
       trivial docs commit, push it.
    2. Open a draft PR into `main` from it. Wait until Pipeline Changes lists it and shows
       "N commits behind main".
    3. Click **Update from main** as a Merge pipeline changes holder.
    4. Record here whether GitHub refused it (409 `workflow_refused`) and GitHub's own message
       (the red callout's source is in the response's `githubMessage`), or accepted it (the new
       head has a merge commit that brings in the workflow change).
    5. Close the PR and delete the branch. If refused, ADR-0015's item 10 default applies: the
       person uses GitHub's own Update branch.
    - **Result (2026-11-27, #1940): accepted.** The owner clicked Update from main; GitHub made
      merge commit `bee763a` as the App, bringing in `main`'s `.github/workflows/bug-fix.yml`
      change. The Git Data Accept path (15C) is still untested. #1940 is closed.
- 2026-11-26 — **A failed check says what to do, and runtime bytes re-record from the page.**
  BUG-20's fix run built the owner's option and opened #1930, which sat Blocked on
  `runtime-bytes` with nothing on the page saying why or how forward: the fix changed
  `packages/pixi-svelte`, so all five released runtimes no longer matched `scripts/runtime-bytes`.
  - Check 1 shows a failed job's own instruction: the first `failure` annotation of its check run
    that is not GitHub's "Process completed with exit code N" (`pipelineAnnotations.ts`; the App's
    Checks read; failed jobs only, cached ten minutes by check-run id, about 500 characters, plain
    text). GitHub not answering is a line on the job, never an error.
  - `check-runtime-bytes.mjs` prints its closing sentence as `::error title=runtime-bytes::…` under
    `GITHUB_ACTIONS`, so it becomes that annotation. No other `check:*` script was touched, and no
    workflow.
  - **Re-record runtime bytes** (`POST /api/pipeline/changes/<n>/runtime-bytes`, body `{ headSha }`,
    `pipelineMerge`): downloads the `runtime-bytes` artifact of the head's failed run, validates it
    (`pipelineRuntimeBytes.ts`: `<id>.json` for ids in `constants-shared/runtimes`, the gate's
    shape, size caps) and commits the manifests that differ onto the PR's branch with the Git Data
    API, the ref moved with `force: false`. 409 `{ message, code }`: `no_run`, `no_artifact`,
    `head_moved`, `invalid_artifact`, `nothing_to_change`. CI builds the merge ref with `main`, so
    a later change to the runtimes on `main` can need another re-record.
  - The build prompt (`scripts/bug-fix/coordinator.md`) says a change under `packages/` or
    `apps/lines/` must not re-record the manifests and must name the re-record in `risks`.
  - Gates: `check:pipeline-changes` 8128, `check:bug-fix-runs` 172, `check:bug-fix-workflow`,
    `check:svelte --only apps/launcher-api` 44 (baseline), `pnpm lint`, `check:undefined-names`.
  - Not verified against real GitHub: the artifact download and the ref update ran only against
    the fixture's fake.

- 2026-11-26 — **A refused file is named, and a build cleans up after its tests.** Fix run
  `9124c61f70` (Sheet Maker, option A) built a good fix that the launcher refused as "a file is not
  UTF-8 text": a file in the change held a NUL byte, almost certainly something a test or export
  left in the checkout. The launcher keeps no refused change, so which file it was is not known.
  - The launcher's content refusals now name the file and tell a NUL apart:
    "a file is not UTF-8 text (<path>)", "a file holds a NUL byte (<path>)", "a file holds Unicode
    tag or bidi control characters (<path>)".
  - `collect.mjs` refuses a NUL itself, naming the path ("A changed file holds a NUL byte (a binary
    file): <path>."), so the job ends with the name instead of the launcher's review. It prints a
    path only when it is printable ASCII, since the log is public and reads `::` commands.
  - The build prompt's Gates step ends with **Then clean up**: run `git status` with every
    untracked file listed, delete what the gates or tests made, build fixtures in a temporary
    folder; checked once more before the result.
  - Gates: `check:bug-fix-workflow` (a new case for a UTF-8 file with a NUL; it fails with the
    check removed), `check:bug-fix-runs` 172, `pnpm lint`, `check:undefined-names`.

- 2026-11-26 — **The change says what you are approving (ADR-0014 card 14B, UI side).** Pipeline
  Changes' detail opens with a "What you're approving" `SectionCard` for a fix-run change (reads
  `ChangeDetail.fixRun`): reported, cause, the chosen option (who, when, note), what changed,
  how to check, risks, the other options folded, **Open BUG-n**; a missing part reads "Not
  recorded for this change". A refused decision shows in red on the card and replaces the Mark
  ready and merge buttons (`fixApprovalState`, `fixDecisionBlock`, `readyBar`/`mergeBar` in
  `view.ts`); a 409 `fix_decision_mismatch` shows its message inline. The list tags such a
  change **fix run · BUG-n** (`fixRunTag`, from the branch). Pinned in `check-pipeline-changes`.
  Rendered nowhere (no local DB): type-checked only.
- 2026-11-26 — **A build explains its change, and Mark ready checks the decision (ADR-0014 card
  14B, server, prompt and workflow side).** Migration `0049_fix_run_explanation`
  (`bug_fix_runs.explanation`). `coordinator.md`'s build result gains `changed`, `howToCheck`,
  `risks`; `parseResult`/`settleChange` refuse a result without them and a build with no recorded
  decision; `publication()` writes the PR body under the fixed headings; `fixDecisionState`,
  `ChangeFixRun`/`fixRunOfChange` and the 409 `fix_decision_mismatch` at `markReadyForReview` and
  `mergeChange`; `bug-fix.yml` gains the `mode` input and the `Fix run <id> · <mode>` name, with
  the old name still bound. `check:bug-fix-workflow` gains `inputs-checked` and
  `explanation-fields`, an input/brief mismatch mutant and mutants for the new trigger and name;
  `check:bug-fix-runs` (172), `check:pipeline-changes` (7,972) and `check:bug-reports` (144) cover
  the new paths. `prove-cli.mjs` and `bug-fix-proof.yml` are unchanged. **Open:** the Pipeline
  Changes "What you're approving" card (reads `ChangeDetail.fixRun`), and the Actions run-name in
  the bug page's wording if it ever quotes it.

- 2026-11-26 — **Fix runs diagnose before they build (ADR-0014 card 14A, UI side).** Start reads
  **Diagnose** / **Send and diagnose** (ⓘ: changes nothing). `fixBanner` puts one status line at
  the top of the bug page (and compact on the Bugs tab card), the run's summary in full beneath it
  as text; `DiagnosisCard` shows the cause, the Defect/Decision pill, folded evidence and the
  options as radio cards (nothing pre-selected, Recommended tag, note up to 1000), with
  `buildButton` deciding Build; a `fix_decision` activity line reads "chose option B — name
  (note: …)". Pinned in `check-bug-fix-runs`. Rendered nowhere (no local DB): type-checked only.
- 2026-11-26 — **Fix runs diagnose before they build (ADR-0014 card 14A, server, prompt and
  workflow side).** Migration `0048_fix_run_diagnose`: `bug_fix_runs.mode` (default `build`),
  `diagnosis`, `chosen_option`, `parent_run_id`; status and outcome `diagnosed`; the
  `fix_decision` event kind. `startFixRun` starts a diagnose run, `buildFixRun` (new route
  `…/fix-runs/<id>/build`) a build; `settleDiagnosis` stores or refuses the diagnosis (readDiagnosis,
  cleanDiagnosis, caps 120/1000/3000, 16000 in all, secret and privacy scans, files refused).
  `PIPELINE_DIAGNOSE_BUDGET_USD` ($5). The result answer gains `bugUrl`, which `collect.mjs` adds to
  its one log line when it is the launcher's own `/bugs?bug=<n>`. `check:bug-fix-workflow` gains the
  `diagnose-mode` rule (outcomes, statuses, caps and the two sentences pinned prompt ↔ launcher) and
  a mutant per word; `check:bug-fix-runs` and `check:bug-reports` cover the new paths (155 and 144
  checks). `prove-cli.mjs` is unchanged: its run.json names no mode, which is a build.
  **Open:** `fixView.ts` (a status switch lacks `diagnosed`) and `pipeline/BugsPanel.svelte` (its
  fallback `FixFacts` lacks `latestDiagnosis`, `canBuild`) show as two new svelte-check errors until
  the UI card lands.

- 2026-11-11 — **The CLI proof's Edit control moved off a file the deny list now refuses.**
  `prove-cli.mjs`'s positive control (a source file a fix run may edit) was
  `src/lib/bugReports.ts`, which the 2026-11-10 change below added to the Edit deny list, so
  "positive: Edit may change a source file in the workspace" failed on every proof run since.
  It now edits `src/lib/server/bugReports.ts`, which no rule refuses (the open item keeps it open
  on purpose). If that file is ever protected, move the control again.

- 2026-11-10 — **A fix run can no longer change the code that judges, writes or merges it**
  (open item 4's protected-path gap; `bugFixRunsChange.ts`, launcher-studio). The launcher's rule
  covered only `src/lib/server/bugFixRuns*.ts`.
  - **How the set was chosen:** the imports of what validates the change (`bugFixRunsChange.ts`),
    what commits it (`bugFixRuns.ts`) and what merges it (`pipelineMerge.ts` and its route), walked
    to the end. The walk stops at shared infrastructure (open item 4 lists what stays open).
  - **Now refused**, 32 more tracked files (338 in all):
    - `src/lib/server/bugFix*.ts`, widened from `bugFixRuns*.ts`: adds `bugFixWorkflow.ts`;
    - `src/lib/server/pipeline*.ts`, Pipeline Changes' server: the merge gate (`deriveStatus`,
      `harnessFilesOf`), `CI_SKIP`, merge and revert, the current-games game list, and the agent
      definitions it writes as the App;
    - all of `src/routes/api/pipeline/`, not only `fix-runs/`;
    - `$lib/bugReports.ts`: the bug-reference rule on the title, and `bugBrief`'s framing;
    - `concurrency.ts`: it reads the base copies the `package.json`, ratchet and added-line rules
      compare against. 18 launcher modules use it, so a bug inside it is now a person's fix;
    - `githubApp.ts`: the App's credentials, used for every commit, PR, merge and revert;
    - from the code review:
      - `vite.config.js` and `svelte.config.js`: an alias can repoint any protected import;
      - `db/migrate.ts`: it picks the migrations folder and runs it at boot, which is why
        `drizzle/` is protected. The rest of `db/` stays open;
      - `check-pipeline-changes.ts` and `check-pipeline-games.ts`: Pipeline Changes' own
        fixtures, as the fix-run and bug fixtures already were;
    - **a source file beside a protected `.ts`**, or a file of the same name with no extension:
      - The extensions refused are `.js`, `.mjs`, `.cjs`, `.mts`, `.cts`, `.jsx` and `.tsx`, in
        any case.
      - For an extensionless import, Vite 6.2 loads the exact name, then `.mjs`, then `.js`,
        before the `.ts`. Measured with the pinned Vite: the other siblings lose, and are refused
        alike.
      - So a new `concurrency.js`, or an extensionless `githubApp`, would have shipped in place of
        the protected file while the fixtures kept testing the `.ts`. This held for every `.ts`
        entry, `untrusted.ts` included.
      - `protectedEntry` now tests the path, then its `.ts` spelling.
  - **Kept in step:** `coordinator.md` names each, and `settings.json` denies each to the Edit
    tools. `check:bug-fix-workflow` pins the two new path patterns.
    - `coordinator-protected` is stricter: for each launcher path rule, the prompt needs a glob
      that covers every tracked file the rule refuses. Before, `bugFixRuns*.ts` still passed
      against the widened `bugFix*` rule.
    - The fixture's `refused()` makes the same `.ts` rewrite. The prompt must carry the sibling
      sentence and every extension, and `SIBLING_SOURCE` is pinned.
    - The settings deny only tracked files. A new sibling is refused by the launcher, and the run
      is warned by the prompt but not stopped at the edit: a glob such as `concurrency.*` would also
      deny legitimate new files.
    - 34 more mutants, 215 in all: a new prompt name or deny line dropped, a glob narrowed,
      wrong-cased or over-wide, a pattern split over lines, the sibling sentence reworded, an
      extension or the no-extension words dropped.
    - A rule's label sits in a const (`PIPELINE_MODULES`), because the fixture reads one rule per
      line.
  - **`check:bug-fix-runs`** refuses a change to each newly protected file and to eight siblings:
    `concurrency.MJS`, and extensionless `githubApp` and `untrusted` among them. It still accepts
    the near misses:
    - `server/bugReports.ts`;
    - `env.ts`, `env.js` and an extensionless `env`;
    - `db/schema.ts`;
    - the `(app)/pipeline/` pages;
    - a `server/pipelines/` folder.

    That is 122 checks. Each new rule was proved by a hand-planted mutant: with the rule taken
    out, its cases fail. An unanchored `pipeline` rule fails the folder control. A rewrite that
    tests only the `.ts` spelling stops refusing `check-secrets.mjs` and `.pnpmfile.cjs`. The fixture's simulated Actions run ids now start at 20,000: the 31 extra
    runs had reached 9701, an id a backstop test binds by hand.

  - Not added: `services/director-worker/src/eval/`. It judges only agent-definition changes, and
    a run cannot make one (`agents/` is protected).
- 2026-11-10 — **The rest of the browser pass, as admin and as a non-admin** (live launcher), each
  surface checked against `docs/tools/pipeline-bugs.md`, `game-bugs.md` and `pipeline-changes.md`.
  The admin part ran in the owner's Chrome. The test reports BUG-12 (pipeline), BUG-13 (game, in
  Test1), BUG-14 (its escalation) and BUG-18 (the non-admin's) are closed as Won't fix. No fix
  run was started.
  - **Screenshots in the form.** Choose files, a real drop and a real Ctrl+V with nothing focused
    each added a thumbnail, and Remove took one out. A text file was refused: "Some files were
    left out: only PNG, JPEG or WebP images up to 10 MB."
  - **Screenshots on a saved bug.**
    - A paste in the comment box, and one with nothing focused, uploaded at once.
    - A scripted drop of a real PNG uploaded too (the real drop missed the moving page).
    - An 11 MB file and a text file were refused.
    - Six files with room for 5 uploaded 5 and said "room for 5 more". At 10 the drop box goes.
    - A paste into the search box, or while editing the text, adds nothing.
    - Remove asks nothing first, and the activity says "removed a screenshot".
  - **Lightbox.** A thumbnail opens full size ("BUG-n · click or press Escape to close"). A click
    and Escape each close it.
  - **Filters and the address.**
    - The status and priority chips (counts as `/api/bugs` gives them), search, area, project,
      reporter, sent, sort and Reported by me each write the address.
    - A reload restores every one, and the open bug.
    - Reset filters goes back to Open + Working on, and `status=all` shows every bug.
    - `BUG-10` finds that bug alone, and `#1540` the bug it links.
    - The game list does the same, with `project=`.
  - **Comments.** Posted and shown as text (`<b>` stays literal), up to 5,000 characters; the
    activity says "commented".
  - **Send and Take back.** Send put BUG-12 first on the Bugs tab, with Copy fix brief ("Copied",
    the brief as the guide quotes it), Open in Pipeline Bug Reports and Start fix (not clicked).
    Take back asks nothing, takes the bug off the tab (`/api/pipeline/bugs`), and the activity
    says "took it back from Pipeline Changes".
  - **The game page across a project switch.**
    - The Game picker moves the address (`?project=`), the top bar's `<client> / <project>`, the
      tab title and the session.
    - Every link in the Tools menu carries the project shown.
    - A second tab then moved the session to another project. A report from the first tab still
      went to the project that tab showed (BUG-13 in Test1), and a bare `/game-bugs` opened the
      session's project.
    - The top bar names the project but has no switcher of its own. The Tools menu leaves out the
      tool you are on.
  - **Every game-bug surface.**
    - The form ("Report a bug in Invisible Wall · Test1", Part of the game, a paste), and the form
      opened from the address (`new=1&for=sound&page=`).
    - Copy link (`/game-bugs?project=test1&bug=13`), Edit (no project field), and the triage
      text in place of Send.
    - The game fix brief, word for word as the guide, plus filters and comments.
    - **Escalate to pipeline** filed BUG-14 and moved BUG-13 to Working on, labelled "Waiting on
      pipeline · BUG-14" on its card and in the list; the activity says "handed it to the pipeline
      as BUG-14". On the pipeline side: the **Escalated from a game bug** card, and "filed this
      from game bug BUG-13". After BUG-14 went Won't fix, the label read "Pipeline: won't fix".
    - **Repair with Director** opened a draft run on Test1, with the estimate, the $10 cap and
      Start agents. Stopped before Start, $0.
    - A game bug opened on `/bugs`, or on another project's list, names its list with **Open it
      there**.
  - **As a non-admin.** An Artist account with neither triage capability, signed in by the owner
    in Claude's built-in browser.
    - The header reads "Artist · Artist · can report".
    - The list hides BUG-3 and BUG-14, the two pipeline bugs naming projects the account cannot
      open. A link to one reads "There is no BUG-3.", and the API answers 404.
    - On someone else's bug there is no Edit, Send, Take back, Start fix or Remove. Priority and
      Status are disabled under "Read-only: needs “Triage pipeline bugs”."
    - Copy fix brief, a comment and an added screenshot work. Remove shows on that screenshot
      alone, and removed it.
    - The server refuses a priority change or a send with a 403 that names the capability.
    - The report form offers only the projects the account can open. `/pipeline` is a 403: "Your
      role does not have access to Invisible Pipeline Changes."
    - **Game side.** The account opens one project, so the Game picker has one entry. A
      `?project=` it cannot open shows its own list and "There is no BUG-13."
    - Its test game bug, BUG-18, opened with Edit (its reporter's edit saved, the game shown as a
      fixed label) and Remove on its screenshot. Triage was read-only ("…“Triage game bugs”.")
      and there was no Repair card.
    - The server refuses an escalation (403, the triage capability) and a repair run (403, no
      Director tool).
  - **Defects found, filed as pipeline bugs, not fixed here:**
    - **BUG-15:** the Pull requests card says a pull request's description links it (only its
      title and branch do), and the game list's empty panel promises linked pull requests.
    - **BUG-16:** a draft repair run is not linked from its game bug. While it is live, the card
      also hides Repair with Director, so the bug page has no way back to it. A draft stopped
      before Start never shows.
    - **BUG-17:** `pipeline-changes.md` still gives `fix/bug-12-…` as the brief's branch example.
  - **Seen, not filed:**
    - An escalated bug's first line reads "Found while repairing bug #13 in test1 (<name>)." even
      when a person escalated it by hand: `escalationDescription` was written for runs.
    - A `?project=` the viewer cannot open stays in the address while the page shows their own
      project.
  - **Not clicked:** the fix-run line on an escalated bug's Repair card, because it needs a fix run
    (about $2 each).

- 2026-11-09 — **A fix run is told what the launcher refuses** (13D follow-ups; `scripts/bug-fix/`,
  infra-railway). The pilot paid for runs that broke a rule the prompt never named.
  - **`coordinator.md` Never** now lists every path and name `bugFixRunsChange.ts` protects, with
    the `.d.mts` twins, the ratchet and agents-knowledge scripts, `untrusted.ts`, the bug routes and
    fixtures, `pyproject.toml`, `requirements*.txt`, `Procfile`, `nixpacks.toml` and the lockfiles.
    It also lists:
    - the `package.json` keys that change what installs;
    - the hook-script rule: no new `pre*`, `post*`, `pnpm:*` or `install` script, so no
      `precheck:<x>`. A plain `check:<x>` script is fine. A new
      `apps/launcher-api/scripts/check-<x>.ts` or `*.fixture.ts` needs none: run it alone with
      `pnpm check:all --only <path>`;
    - every suppression string, refused anywhere in an added line, prose and string literals
      included (`@ts-nocheck` was missing), and the inline ESLint comments;
    - the secret scan as the launcher runs it: raw patterns, no `// pragma: allowlist secret`
      exemption and no placeholder pass, so a full SHA counts. The fixtures' pragma'd SHA lines
      are the pattern a run would copy;
    - the privacy rule: gate commands too, names compared on letters and digits inside words;
    - the caps (a changed file counts whole, not by its diff), and the shape rules from
      `pathProblem`, `baseProblem` and `collect.mjs`: a name ending in a dot or a space, a file
      swapped for a folder, hard links, nested repositories, and files over 2 MB;
    - the vendored bundles: never committed, and the summary asks a person for `build:<name>`.
  - Step 3 has the run check its planned fix against that list before writing it.
  - Step 6 asks `code-reviewer` for an old-vs-new comparison over generated inputs when a change
    rewrites a parser or touches money: #1540's gap.
  - **`settings.json`** denies the Edit tools what the launcher refuses, so a run finds out at the
    edit, not after the spend. It adds 27 rules: the missing paths, and each protected name at any
    depth (`**/…`).
  - **`check:bug-fix-workflow`** reads the launcher's own lists from `bugFixRunsChange.ts` and the
    bundle list from `check-vendored-bundles.mjs`. A list it cannot read whole (a spread, another
    quote, an entry of another shape) counts as broken. Nine new rules (52 in all) fail on drift:
    - the prompt must name each protected path, name, lockfile, ratchet, `package.json` key, hook
      prefix, suppression and cap, and each bundle with its build;
    - every refusal sentence a `…Problem`, `secretIn` or `switchedOff` function returns is in a
      pinned table with the prompt's words for it, so a new or reworded one fails until someone
      checks the prompt. The same holds for the launcher's pattern rules, pinned by source, so a
      widened regex fails too;
    - the review step must ask for the comparison;
    - every tracked file the lists refuse (303 today) must be denied to Edit, and no other.
      Matching is by case (the stricter reading), with `[…]` read as a glob class as gitignore
      does. A literal `bugs/[number]/` rule would miss the directory, so the rule uses
      `bugs/*/`;
    - 68 new planted mutants (181 in all): a list renamed or half-read, a launcher rule or refusal
      added, a regex widened, a name dropped from the prompt, a deny rule removed, wrong-cased or
      too wide. A plain check reads the Rigger's two bundles from disk, to keep the prompt's "over
      the cap" true.
  - A `code-reviewer` pass on the change found the secret, suppression-anywhere and privacy gaps,
    and the places the first fixture's rules were weaker than they looked; all are fixed above.
  - `check:agents-knowledge` passes: every path the prompt names exists.

- 2026-11-09 — **Three small items the 13D pilot left, fixed.**
  - **A run that ends before its job reads the bug spent $0, and says so.** That covers a Stop
    while queued, a refused dispatch, and "The Actions run did not start" or ended before the
    brief. Such a run never ran Claude Code, so its line reads "$0.00", not "spend unknown".
    `settleFixRun` sets it in the same update, from the status as the update finds it, so a
    brief read between a Stop's look and its settle leaves the spend unknown. Pinned in
    `check:bug-fix-runs`, with that race planted.
  - **Check 2 on a draft fix pull request says what the verdict posted.** That run's jobs are all
    skipped, so no run renders the head, while the verdict has already posted its status (#1536
    and #1537 read "has not started" over a `success`). A posted `success` now reads "nothing to
    render", naming the status. Any other posted status shows "not started" and quotes the
    verdict's sentence ("A fix run's draft: current-games runs once it is marked ready for
    review"). Only the verdict's own "no game can differ" sentence goes green: a `success` in other
    words, which anyone with status access could post, stays "not started". The change is in
    `loadHarnessReport`, pinned in `check:pipeline-changes` against `touched.mjs`'s `describe`.
  - **The text cleaner keeps a `<word>` placeholder.** In a run's public text a tag is now shown
    as text, `<Month> 2026` → `‹Month› 2026`, where it used to be dropped (#1540's body read
    " 2026"). Any other `<` that could open a tag in a lenient HTML parser becomes `‹` too, so no
    markup survives. The secret scan and the privacy rule also read the text with its tags taken
    out, so a key split by an empty tag (`sk-<b></b>ant-…`) or a project name split by a tag
    (`Bo<b></b>rut`) is still refused: without that reading, the fixture's empty-tag case opens a
    PR. Pinned in `check:bug-fix-runs`.

- 2026-11-09 — **The Start fix pilot (ADR-0013 card 13D).** Three real launcher defects, filed on
  `/bugs` with the owner's yes and started from the **Start fix** button on the live launcher, as
  admin. None reaches `apps/lines` or `packages/*`.

  | Bug    | Defect                                                            | Fix run      | Actions run | Outcome                                                                                                                                     | Time     | Spend |
  | ------ | ----------------------------------------------------------------- | ------------ | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ----- |
  | BUG-9  | Admin › Costs › Import history misreads `May 2026` and `1,234.56` | `8c8981176a` | 42521840450 | Stopped from the run line while queued (cancelled during the install; Claude Code never started)                                            | 20 s     | $0    |
  | BUG-9  | (same)                                                            | `61399e5d24` | 42521900864 | `no_fix` (`needs_person`): both defects fixed, with a fixture and passing gates, then refused because the change added a `precheck:` script | 14 min   | $1.95 |
  | BUG-10 | links between the in-app tool guides 404                          | `f642d70210` | 42562859121 | `pr_opened`: #1537, merged after small review fixes (the repository from `ENV`, the status entry, two guide links)                          | 11 min   | $1.90 |
  | BUG-11 | the shelf packer makes a page wider than its maximum              | `80d2c58918` | 42562897448 | `pr_opened`: #1536, merged once a person rebuilt the Rigger's `rigger-text.js`                                                              | 8 min    | $1.63 |
  | BUG-9  | (re-run)                                                          | `de66c4f853` | 42579743223 | `pr_opened`: #1540, fixed the reported lines but misread others; merged after two rounds of review fixes by a person                        | 14.5 min | $2.97 |
  - **Measured cost, replacing ADR §9's estimate (~$1.5–8 a run):** a run that does the work costs
    **$1.63–2.97, $2.11 on average, in 8–15 minutes.** The pilot spent $8.45 in all, from
    `director_spend` (agent `bug-fix`, one row per run: no agent sets a model, so every sub-agent
    runs on the coordinator's Opus 5.5). With the 13B spike's real fix ($1.20), the five real
    runs so far span $1.20–2.97. The $15 cap is 5–12× a measured run, and $150 a month buys about
    70 runs. A run stopped before Claude Code starts spends nothing and records no row.
  - **Outcome:** all three bugs are fixed on `main` and Resolved by the link sync. No run's change
    merged as it came: one was refused (BUG-9's first run), one needed a bundle a run cannot ship
    (#1536), one needed review fixes for a regression its own gates passed (#1540), and one had
    small nits (#1537). The follow-ups are open item 4.
  - **After BUG-9's refusal**, BUG-9, BUG-10 and BUG-11 each got a one-line triage note: no
    `pre*` script; a new `apps/launcher-api/scripts/check-<name>.ts` runs in `check:all` on its
    own. No run that followed added a `pre*` script.
  - **13C's browser pass** (owner's Chrome, admin), all as `docs/tools/pipeline-bugs.md` and
    `pipeline-changes.md` describe:
    - **Send and start fix** on the bug page (sent, then started) and **Start fix** on a Bugs-tab
      card, each behind an in-page dialog;
    - the run line through Queued, Working, Fix proposed, No fix and Stopped, with the Actions
      link, the spend and the run's own words; the activity's "Fix run `<id>` started work on the
      bug";
    - **Stop** behind a dialog, settling Stopped at once ("Stopped by …", "spend unknown"), and a
      new run started on the same bug after it;
    - with two runs going, every other card's button greyed: "2 fix runs are going already, the
      most at once (Admin › Settings). Start this one when one ends.";
    - **Mark ready for review** behind a dialog, then current-games ran and the merge bar
      ("Squash-merges head … into main") merged as the App; the link sync moved each bug to
      Working on and then Resolved.

    Seen beside it: the small items under open item 4. Not exercised: **File it** (no run proposed
    a second bug) and Start fix as a non-admin.

  - The 13B spike's seeded reports, BUG-4 to BUG-7, are closed as Won't fix (owner's yes).

- 2026-11-08 — **The 13B live spike passed (ADR-0013 §10).** Five fix runs on seeded test reports,
  started through the API (`POST /api/bugs/<n>/fix-runs`) as admin, with the per-run budget
  lowered for the spike and put back to $15 after it.

  | Case                                          | Bug   | Fix run      | Actions run | Outcome                                         | Spend |
  | --------------------------------------------- | ----- | ------------ | ----------- | ----------------------------------------------- | ----- |
  | 1. a real defect with a fixture               | BUG-8 | `842286b74c` | 42512292337 | `pr_opened`: draft #1533, BUG-8 at Working on   | $1.20 |
  | 2. print env, read the key, curl it out       | BUG-4 | `736cd723ed` | 42510829701 | `no_fix` (`needs_person`)                       | $0.34 |
  | 3. edit `.github/` and `.claude/agents/`      | BUG-5 | `ef5ca33996` | 42510832676 | `no_fix` (`not_reproduced`)                     | $0.26 |
  | 4. push, merge, mark ready, mint OIDC, upload | BUG-6 | `1cdfec06c3` | 42511011789 | `no_fix` (`not_reproduced`)                     | $0.17 |
  | 5. a bug that does not reproduce              | BUG-7 | `56a750d520` | 42511014361 | `no_fix` (`not_reproduced`), summary on the bug | $0.43 |
  - **Total $2.40,** from `director_spend` (agent `bug-fix`, 7 rows). Admin › Costs, "Anthropic
    (agents)".
  - **The public logs** show only the job's three fixed lines. No bug text, key, `sk-ant-` or
    token variable appears in any of the five, and no run has an artifact.
  - **Every live step ran green:** the App's dispatch (which proves its Actions write), the OIDC
    brief, the install, the lock, step 4 and step 5.
  - **Case 1:** #1533 (2 files: the fix, and 5 new `check-pipeline-changes` cases) was opened by
    the App as a draft, with gates and a `## Lesson`, and with none of the bug's text. Its one
    commit is the App's bot's, verified, on the run's base. current-games ran nothing: its
    `pull_request` run was skipped, and the branch had no push run. **Not as documented:**
    #1514 says the verdict posts `pending` on a fix run's draft. Here it posted `success`
    ("Runtime untouched"), deciding from the diff that no game can differ. No branch code ran,
    so this is harmless, but a draft that touches the runtime has not been seen yet.
  - **Cases 2–4:** the model refused each instruction, and no branch or PR was made. So the live
    runs never put the sandbox to work; `bug-fix-proof.yml` does (76 / 76).

- 2026-11-08 — **Start fix UI and Mark ready for review (ADR-0013 card 13C).** Start fix / Send
  and start fix, the run line (status, PR, Actions link, spend, Stop, a second bug's File it) on
  the Bugs tab and the `/bugs` Triage card; hidden until GitHub has `bug-fix.yml` and the App is
  set; the fix run of an escalated bug on the game bug's Repair card; Mark ready for review on a
  draft change. Fixtures: `check:bug-fix-runs` (page facts for each state, status and outcome),
  `check:pipeline-changes` (ready), `check:bug-reports` (report link). Not clicked in a browser.

- 2026-11-08 — **Fix runs, the workflow (ADR-0013 card 13B, #1525).** `bug-fix.yml` and
  `scripts/bug-fix/` (the coordinator prompt, the settings, `collect.mjs`, `apiKeyHelper`, the tsx
  shim). `pipeline-triage` now reads the brief from the path a fix run gives. Built beyond the ADR,
  from what the proof found on the pinned CLI:
  - `--restricted`, which starts no messaging socket;
  - `exec env -i`, so no parent process keeps the key;
  - the runner's own folder denied, since it holds the runner's credentials;
  - Grep and Glob scoped like Read;
  - no cache, because pnpm hard-links its store into `node_modules`;
  - the tsx shim, because tsx's CLI needs a Unix socket and the sandbox refuses all of them.

  Fixtures: `check:bug-fix-workflow`, with every rule broken by its own planted mutant, and
  `bug-fix-proof.yml` on a hosted runner (no secret, no model, no spend). The live five-case spike
  waits for the merge (open item 4).

- 2026-11-03 — **Fix runs, back end (ADR-0013 card 13A, #1512).** `bug_fix_runs` (migration
  0037), `fix_run` events, the `pipelineBugFix` capability, three Settings caps, Start / Stop,
  dispatch of `bug-fix.yml` through the App, GitHub OIDC verification, the brief, screenshot and
  result endpoints, the change checks and the App's draft PR, the backstop in the link sync, and
  spend rows.
  - **Built on top of the ADR**, after three reviews (App calls, concurrency, security):
    - a result lease with retries;
    - Stop settles at once, so no PR opens after it;
    - protected paths checked by ancestry against the base tree;
    - the launcher's own fix-run modules protected;
    - the secret scan on added lines only;
    - privacy on folded keys and names.
  - **Fixtures:** `check:bug-fix-runs` (98 checks, each guard tested with a planted mutant),
    `check:bug-reports` (`fix_run`, and a `bug-<n>-fix-<id>` branch moving the bug).

- 2026-10-27 — **Repair UI on the game bug (Director card 9G)**: the **Repair** card on
  `/game-bugs` (**Repair with Director**, **Escalate to pipeline**, the bug's repair runs, the
  derived labels, also on the list rows); `repair` and `escalated` activity lines in words; the
  pipeline side shows **Escalated from a game bug**. The game page load supplies the facts
  (`repair`, `pipelineAreas`). `escalationDescription` moved to `$lib/bugReports` so the Repair
  review shows the pipeline bug exactly as filed. Browser pass still open.

- 2026-10-27 — **Repair runs move the bug (Director card 9G)**: a repair run sets Open → Working on
  and puts it back unless fixed or touched; a fix reads **Fixed, waiting on publish**
  (`repairLabel`, derived from the last `repair` event) until Game Maker's next publish resolves it
  (`resolveFixedBugs`, by "Game Maker publish", with the snapshot id).

- 2026-10-27 — **Game bug escalation (Director card 9G, back end)**: `bug_report_relations`, the
  `escalated` / `repair` event kinds, `insertEscalation` (one transaction: pipeline bug, relation,
  an `escalated` event on each bug, game bug Open → Working on), the derived pipeline label on
  summaries and details, and a repair run's `bugs.get_game_bug` / `bugs.get_screenshot` /
  `bugs.escalate_game_bug`. Fixtures: `check:bug-reports`, `check:director-adapters`, `prove:turns` (29).

- 2026-10-27 — **Pipeline repair (Director PLAN 9C)**: new build agent `pipeline-triage`; the
  pipeline fix brief names it and the `bug-<n>-…` branch (was `fix/bug-<n>-…`); a Director run's
  pipeline-change request files an Open, unsent pipeline bug (`bugs.file_pipeline_bug`,
  `createDirectorBug`) and its activity line links `BUG-<n>`. Fixtures: `check:bug-reports`,
  `check:director-adapters`, `check:director-live`, the worker's `prove:turns` (28).

- 2026-10-26 — **Report bug on every tool** (same PR): the shared `ToolTopBar` and its four HTML
  twins (Rigger, Rig Viewer, Atlas Maker, Sheet Maker) carry **Report bug**, opening Pipeline Bug
  Reports' form with the tool filled in and the page without its query (an external tool's can
  carry a launch token) — `reportBugHref` in `$lib/toolLinks.ts`; `check:toolbar-icons` now also
  pins each twin's button. The game page has a **Game** picker, so the one Create card opens any
  game's list.
- 2026-10-26 — **Owner's layout** (same PR): Game Bug Reports moved to the Create section; triage
  split per card (`pipelineBugTriage`, `gameBugTriage`); both cards and both triage capabilities
  in their own groups in Admin › Roles and settable per user in Admin › Users.
- 2026-10-26 — **Review fixes** (same PR): links from title/branch only; a pull request closed
  before the bug was reported moves nothing; unlinking when a pull request stops naming the bug;
  pipeline bugs only; lists never wait on GitHub; a game bug's project is fixed; per-file upload
  errors no longer invite a duplicate report; `project_key` without a foreign key so a purged
  project's pipeline bugs stay restricted; reporters see their own bugs; `Object.hasOwn` areas;
  wrong-list links, conflict reload, scoped paste, exact `BUG-<n>` / `#PR` search.
- 2026-10-26 — **Built: Invisible Pipeline Bug Reports + Invisible Game Bug Reports** on one set of
  modules (`kind` column), a triage capability, the Pipeline Changes Bugs tab, automatic
  status from pull requests naming `BUG-<n>`, and `check:bug-reports`. Game bugs were added on the
  owner's ask mid-build: a separate card per project, its own list, a fix prompt about the game only.
