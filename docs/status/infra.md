# Infra — status

> **Reference (source of truth for URLs / env vars / secrets / the tunnel):** [docs/INFRA.md](../INFRA.md) · Agent: `.claude/agents/infra-railway.md`
>
> This file is a THIN status layer — current operational state + open items only. For any URL, env-var name, R2 key layout, tunnel id, or rotation procedure, go to **docs/INFRA.md**; do not duplicate its tables here.

**One-line state:** Healthy and serving — every cloud service is live in one Railway project and
production generation runs on RunPod Serverless. What is owed is owner-side: routine secret
rotation, the monitoring setup and the backups setup (see Blocked).

## Current state

The topology is **cloud-stateless Railway services + a shared R2 system-of-record**. ComfyUI runs in
three places: the **RunPod Serverless endpoint** the Atlas Maker generates on
(`COMFY_TRANSPORT=serverless`, owner-confirmed 2026-08-18), **RunPod R&D pods** for artist
experimentation (`/comfyui`, a fleet), and optionally a person's **own GPU over the Cloudflare named
tunnel** (⚙ _Run generation on_ = My computer). Nothing in production depends on a local machine
being up. See docs/INFRA.md for the diagram and the service/env tables.

- **Railway (one project, env `production`):** launcher (`app.invisiblewall.org`), `atlas-tool`,
  `sheet-tool`, `Invisible-test-Server` (`games.invisiblewall.org`), `game-server`
  (`rooms.invisiblewall.org`, since 2026-10-27) and Postgres. All auto-deploy
  from GitHub `main`; the repo-root Python services and the test server rebuild only on their
  Watch Paths.
- **Health:** the launcher's `/api/health` is a readiness check (DB + migrations); atlas-tool and
  sheet-tool `/healthz` name the running commit; the test server's `/healthz` reports its last
  hydrate and answers 503 when it serves nothing (#868). All four answered green on 2026-09-29.
- **DB migrations self-apply on boot** (SvelteKit `init` hook → Drizzle migrator, fail-soft,
  idempotent). All 20 migrations (`0000`–`0019`) are applied in production: `/api/health` reported
  `schema: current` on 2026-09-29. **Never run `db:push` on prod — use
  `pnpm --filter launcher-api db:generate` + the on-boot migrator.**
- **Cloudflare:** DNS zone `invisiblewall.org`; `www`/`app`/`games` = CNAME → Railway,
  **DNS-only** (proxying breaks Railway TLS); `comfy` = the named tunnel (proxied, behind an Access
  service token). With `games` DNS-only there is no edge cache to purge — the test server's own
  `no-store` / content-hashed headers keep games fresh (INFRA "Game freshness").
- **R2 bucket `invisibleassets`** is the unified single-project repo
  (`<client>/<project>/{input,manifests,atlas,batch,sheets,sheet_src,deploy,spines,localization,editor,published,…}`),
  shared by all tools. The online engine ships as versioned releases under `test_server/_runtime/`
  (Runtime release / rollback Actions). Nightly backups go to the separate bucket
  `invisible-backups`.
- **Tool launch tokens are on:** `ATLAS_TOOL_SIGNING_SECRET` + `SHEET_TOOL_SIGNING_SECRET` are set
  on both ends and were verified live 2026-09-29; they are the only way into either tool (the legacy
  `?k=` handoff was removed 2026-11-10 — INFRA "Tool launch tokens").
- **Repo security settings are on** (the repo is public): secret scanning, push protection and an
  active ruleset on `main`; the `Secrets` workflow also scans every PR and push.
- **CI runs every offline check** (`.github/workflows/checks.yml`, every PR + push to `main`):
  `check-all (1/3…3/3)` runs `pnpm check:all --exclude-lint` — every fixture, `check-*`/`verify-*`/
  `smoke-*` script, launcher `check:*`, package test, headless spike and codegen `--check`,
  DISCOVERED by file pattern, minus what `Lint` already runs (read from `lint.yml`, so a gate is
  never run twice nor dropped). A check that talks to the mock RGS gets a private one, seeded with
  the check's id, so it deals the same rounds on every run. `python tests` runs
  `scripts/check-python.py`: every `services/*/test_*.py`, the ComfyUI-SemanticLayers suite on CPU
  torch, and the backup CLI. Every deliberate skip carries its reason (`pnpm check:all --list`); a
  Python test declares a need with `# check: requires <module|network> — why`.
- **Every would-be required check reports on every PR** — `check-all (1/3…3/3)`, `python tests`,
  `eslint`, `check-secrets`. Checks and Lint dropped `paths-ignore`; their first step
  (`.github/actions/code-changed`) skips the rest on a docs-only change (`docs/**`, `.claude/**`,
  `*.md`), so those jobs pass in ~10 s with no install. All six are required checks in the `main`
  ruleset (INFRA "Branch ruleset on `main`"), so every change lands through a PR that passed them.
- **Lint covers the gates themselves** — `pnpm lint` is `eslint apps packages services scripts
  tools` against `eslint-suppressions.json`; the launcher's Lint gates run as one
  `node scripts/check-all.mjs --only …` (each reported, none hidden by an earlier failure). Every
  pnpm job installs through `.github/actions/setup` (INFRA "Job set-up").
- **svelte-check ratchet runs on every PR + push, NOT required yet** (`.github/workflows/svelte-check.yml`,
  jobs `svelte-check (1/2)` / `svelte-check (2/2)`). `pnpm check:svelte`
  (`scripts/svelte-check-ratchet.mjs`) type-checks each of the 17 workspace packages that have a
  `.svelte` file (`svelte-kit sync` first, 8 GB heap for `apps/lines`). It compares each package's errors, as
  a count per (file, `<source>:<code>`), to `svelte-check-baseline.json`. Any count going up fails;
  going down passes with a notice to lower it. A crashed run (no `COMPLETED` line) fails.
- **Dependabot** (`.github/dependabot.yml`): weekly grouped npm / pip / github-actions updates, capped
  open PRs, gated by the same required checks. `current-games` needs secrets Dependabot's runs never
  get, so a Dependabot PR touching the runtime is re-landed on a normal branch (INFRA "Dependabot");
  `@types/node` majors are ignored (types follow Node 22). Its security updates wait on the owner switch
  (Blocked). There is no rig runtime package to pin any more — rigs run on our own
  `packages/engine-rig` — and `scripts/check-rig-runtime-free.mjs` (check:all) fails any
  third-party rig runtime manifest entry, lockfile entry, import or vendored file (2026-10-06 below).

## Open items / next

1. **Pin a Railway `/data` persistent volume** on atlas-tool + sheet-tool — the incremental-hydrate
   skip only persists across deploys with a real volume; on ephemeral disk the first hydrate per
   boot re-reads everything, which costs R2 request operations (R2 has no egress fees). Disk growth
   is bounded (lazy hydrate + "Clear local cache"), but **no `railway.json` confirms `/data` is
   persistent — verify whether already done.**
2. **Launcher OOM-on-bake (Railway RAM):** the editor bake/export path has 502'd mid-bake from the
   launcher running out of memory (bake retries 5xx as a soft cover). Durable fix = more RAM on the
   launcher service / stream exports rather than buffering.
3. **cloudflared as a Windows service** (`cloudflared service install`) so a person's tunnel
   survives reboots. Low priority — production generation does not use the tunnel.
4. **Tool signing secrets have no dual-key window** — each tool verifies against one
   `*_TOOL_SIGNING_SECRET`, so rotating one signs everyone out of that tool for a short 403
   window. Accepting a previous secret during a rotation would close it.
5. **Make `svelte-check (1/2)` / `svelte-check (2/2)` required** once they have run green on `main`
   for a while — an owner ruleset change only (INFRA "Branch ruleset on `main`"). Until then a red
   run does not block a merge, so read it.
6. **Burn down the svelte-check baseline** (`svelte-check-baseline.json`). Every Svelte package
   carries errors; the largest share in `apps/lines` is the tracked `static/assets/**/index.ts`
   asset indexes. Lower an entry with `pnpm check:svelte --only <pkg> --update` in the PR that fixes
   it — the job prints a notice when a package is below its baseline.

## Blocked (owner / external)

- **Dependabot security updates (owner, ~2 min, GitHub → Settings → Advanced Security):** switch on
  Dependabot alerts, Dependabot security updates and Grouped security updates. Both are off today
  (read via `gh api`); the weekly version updates run without them, security PRs do not. Details
  and the read-back commands: INFRA "Dependabot".
- **Nightly backups setup (owner, ~25 min; the workflow is a green no-op until done):** the full numbered list is "One-time owner setup" in [guides/backups](../guides/backups.md). In short:
  - Cloudflare: create R2 bucket `invisible-backups`. Add lifecycle rules `postgres/` 35 d, `r2-docs/` 90 d, `r2-assets/` 14 d, `_restore-drill/` 7 d, and abort multipart after 1 d. Add 7-day bucket-lock rules on the first three prefixes.
  - Cloudflare: create R2 tokens `backup-writer` (Object R&W, that bucket only) and `backup-source-reader` (Object Read, `invisibleassets` only).
  - Postgres: create the `backup_reader` role (`GRANT pg_read_all_data`).
  - Your machine: `age-keygen` twice (main + break-glass). Store both identities offline.
  - GitHub: environment `backups`, restricted to `main`, with secrets `BACKUP_DATABASE_URL`, `BACKUP_SRC_R2_ACCESS_KEY_ID`, `BACKUP_SRC_R2_SECRET_ACCESS_KEY`, `BACKUP_R2_ACCESS_KEY_ID`, `BACKUP_R2_SECRET_ACCESS_KEY` and variable `BACKUP_AGE_RECIPIENTS`.
  - Then: run the workflow once, and do restore drill A with your real key.
  - **Railway:** if the workspace is on **Pro**, also enable Postgres → Backups → Daily + Weekly. It is Pro/Enterprise only; if the tab is missing or locked, you are on Hobby and ours is the only DB backup.
- **Monitoring setup (owner, ~30 min; everything is dormant until done):** (1) create a Sentry org in the **EU** region with projects `game-runtime` (Browser JS), `launcher` (Node), `pipeline-tools` (Python), alert rule "new issue → email" on each; (2) GitHub → Settings → Secrets and variables → Actions: secret `PUBLIC_SENTRY_DSN` (game-runtime DSN), optional variable `PUBLIC_SENTRY_SAMPLE_RATE`; the next runtime release bakes it; (3) Railway launcher: `SENTRY_DSN` + `PUBLIC_SENTRY_DSN` (launcher DSN) → Apply changes; (4) Railway atlas-tool + sheet-tool: `SENTRY_DSN` (pipeline-tools DSN) → Apply changes; (5) Railway launcher → Settings → Deploy → Healthcheck Path `/api/health`, timeout 300; (6) Better Stack monitors per the INFRA table; (7) Watch the repo (Custom → Issues) so "Runtime release failed" issues reach you; (8) readable stack traces: a Sentry auth token as `SENTRY_AUTH_TOKEN` + `SENTRY_ORG` / `SENTRY_PROJECT` in GitHub Actions and on the Railway launcher — the numbered steps are docs/INFRA.md "Readable stack traces — source maps".
- **cloudflared ≥ 2026.10.2 on the tunnel machine (owner, ~5 min):** upgrade every cloudflared copy
  on the PC that runs `comfy-gualtiero`, then confirm the connector version in Cloudflare →
  Networking → Tunnels. Then put the launcher's version check (docs/INFRA.md "ComfyUI tunnel") into
  `Invisible_Launcher.py`, which is outside the repo, so a fresh machine can't install an old build.
- **Secret rotation (owner, Railway / Cloudflare / RunPod dashboards):** rotate the secrets listed
  in docs/INFRA.md "Security / secret rotation", following that table and, for every consumer, the
  order and the verification, [guides/rotate-a-secret](../guides/rotate-a-secret.md). Verify the
  runtime after each, not just the dashboard. Since desktop launcher v1.0.56 the R2 key can be
  rotated without touching a publisher's desktop.
- **Invisible Game Server config credential (owner, Railway; P10.14):** the service is live
  (2026-10-27); what remains is its config credential, once this PR's route is deployed — one
  random value as the launcher's `GAME_SERVER_CONFIG_SECRET` and game-server's
  `GAME_SERVER_CONFIG_TOKEN`, plus `GAME_SERVER_CONFIG_URL` (deliberately unset until then). INFRA
  "Invisible Game Server" steps 5–7, with the verify curl. Also the Better Stack "Game server"
  monitor (INFRA "Uptime"), which the owner is adding.
- **ComfyUI-Manager prerequisite** for Blueprints model auto-install — needs ComfyUI-Manager at
  security level "middle" or below on whichever ComfyUI generates (else 403). The baked R&D pod
  image already ships it at `middle`; a person's **local** install is the one still to confirm. The
  feature is **code-complete** (install queue, poll, reboot, wait-for-back, recheck and a manual
  checklist, behind `BLUEPRINT_AUTO_INSTALL_MODELS`), and a declared model already resolves against
  the `comfyui-models/` mirror (#604, `services/atlas-tool/model_mirror.py`). What remains is
  delivering a missing model onto the machine that renders, plus one live run with a real Manager:
  [atlas-maker](atlas-maker.md) open item 7, [comfyui](comfyui.md).

## Recent changes
- 2026-12-23 — **A push that only re-records the runtime-byte manifests no longer re-runs every
  check.** `code-changed` diffed the whole PR with main, so committing `scripts/runtime-bytes/*.json`
  from a failed `runtime-bytes` run re-ran ~15 CPU-minutes of Checks, Lint and svelte-check on code
  that had just passed. Now, on a PR push whose only changes since the previous head are those
  manifests, each job looks up its own run on that head (`actions: read`, name passed as `check`) and
  passes in seconds when it succeeded; a failed, cancelled, unfinished or unfound run still runs in
  full, and `runtime-bytes` itself still builds.
- 2026-12-17 — **`check-all` shards no longer time out on a slow runner with every claim holding.**
  The by-index split put five of the six slowest checks (frame-rig, screen-fx, shader-compile and
  the two sheet-rig mutation checks) in one shard, which took ~1,350 s against the others' ~700 s;
  on a slow runner `sheet-rig-arranged` and `sheet-rig-update` passed 300 s and failed PRs, `main`
  and dependabot alike. `scripts/check-all.mjs` now deals its `HEAVY` list across the shards first
  (two each) and starts them before the quick checks, and those two plus `shader-compile` (up to
  282 s) get the 10-minute limit. A check that grows that slow joins `HEAVY` with its CI average.
- 2026-12-04 — **The test server's watch paths missed most of what its image copies.** Its
  Dockerfile copies every `scripts/mock-*.mjs` and two `packages/engine-mechanics` files, but
  Railway watched `scripts/mock-rgs-server*.mjs` only, so #2081 (`mock-holdandwin-engine.mjs`)
  ended "No deployment needed" and never went live — and `deploy-drift.mjs` used the same narrow
  list, so it could not see it. The list in `deploy-drift.mjs` and INFRA now matches the
  Dockerfile (as draft-player's does). **Owner:** set the same Watch Paths on the
  Invisible-test-Server service in Railway.
- 2026-12-04 — **A change only the debug twin carries now releases.** Skip-unchanged compared the
  player bytes alone, so #2075 (search, folding and Big wins in the Force outcome window, all
  `__IE_DEBUG__` code) ended "unchanged" and its window never reached authors. The `twin` step now
  also builds the debug twin with `IE_REPRODUCIBLE=1` and hashes it; the release records it as
  `debugReproducible` (`--debug-reproducible`), and a push is unchanged only when both hashes match
  the live release's (`--debug-unchanged` in `publish-runtime-bundle.mjs`). No live release has the
  debug hash yet, so the next push releases every runtime once.
- 2026-12-04 — **Debug twin of each runtime release, served to authoring boots only.**
  `runtime-release.yml` builds the same commit again with `PUBLIC_IE_DEBUG=1` (no source maps) and
  uploads it inside the release as `_runtime/<id>@<version>/_debug/`; the release records
  `debug: true`, and a live release without one is never "unchanged", so the first push after this
  releases every runtime once. The test server leaves `_debug/` out of the hydrate and reads it the
  first time an author opens a game on that release (`DEBUG_DIR`, `debugRuntimeFor` in
  `services/test-server/server.mjs`); a runtime game's `index.html` with `ie_authoring=1` answers
  302 to `/<gameKey>/_debug/` (query kept), which serves the twin (`X-Runtime-Release:
  <id>@<version>/_debug`). A release without a twin keeps every boot on the release. Players never
  get the redirect, and their channel refuses forcing regardless. Gate: `check:test-server-debug`
  (`services/test-server/debugRuntime.fixture.mjs`).
- 2026-12-04 — **Invisible Test Server crashed at boot after #2056** (`ERR_MODULE_NOT_FOUND:
  /app/scripts/mock-force.mjs`). The image copied a hand-kept list of `scripts/mock-*.mjs` files and
  the new shared `mock-force.mjs` was not on it. `services/test-server/Dockerfile` now copies
  `scripts/mock-*.mjs` by pattern, and `check:test-server-image` (new, run by `check:all`) walks
  the server's static relative imports and fails on any file the Dockerfile does not copy. Verified:
  the gate fails on the old Dockerfile with exactly this file and passes on the new one; a copy of
  only what the image holds boots and answers `/healthz`.
- 2026-11-27 — **Resolve conflict's workflow (ADR-0015 card 15B2), for the owner's hand merge.**
  `.github/workflows/merge-main.yml`: job `merge` holds nothing and runs no branch code (git and
  `main`'s `merge.mjs` only: no pnpm, no install, no build, no Actions cache), so a branch cannot
  poison the cache `main`'s workflows restore; a build rule's file stays `main`'s, `pending`. Job
  `propose` (`bug-fix` environment) installs `main`'s lockfile before the merged tree is laid out
  (pnpm would otherwise read the branch's `.npmrc`, `packageManager` and pnpmfile outside the
  sandbox), stages it, and runs Claude Code in `bug-fix.yml`'s sandbox, its steps copied word for
  word, only when conflicts are left and the budget is above 0. The model's prompt is
  `scripts/merge-main/coordinator.md`; since #1990 it no longer asks the model for each side of a
  hunk (the job reads both from git) and names the launcher's diff of what Accept changes, with the
  refusals for new lines. `pnpm check:merge-main-workflow` pins every rule with a
  mutant and holds the copied steps to `bug-fix.yml`'s, so a one-line change to either side fails
  it. INFRA "Resolve conflict (merge-main.yml)".
- 2026-11-18 — **Actions queue relief.** 178 runs were queued behind the free org plan's 20
  concurrent jobs, some for a week, and jobs began to time out unacquired. `current-games.yml`'s
  concurrency group dropped the commit for PR and push runs, so a new push cancels the superseded
  render (each run is about 13 jobs); manual runs keep theirs. `current-games-verdict.yml` skips its
  job for a push run, which posts no status anyway. `retry.mjs` never re-runs a superseded head
  (that re-run would now cancel the current one). `triggers.fixture.mjs` pins the new group and
  proves what it cancels. If the queue still backs up, the next step is capacity (the Team plan
  allows 60 concurrent jobs, or another runner provider), not more workflow changes.
- 2026-11-17 — **November Dependabot round.** Re-landed the npm minor/patch group (#1716, 29 bumps:
  pixi.js 8.23, `@colyseus/*` 0.18.28, Vite 6.4.6, three 0.187, Storybook 10.6.7, …) with the
  lockfile regenerated; Dependabot's own lock held two `@colyseus/core` copies, which broke every
  room join (lesson in `knowledge/lessons/infra.md`). pixi 8.23 moved the colour MSAA renderbuffer
  onto the GL texture, so `pixi-back-buffer.fixture.mjs` pins that path; the launcher's vendored
  rig bundles and the runtime-bytes manifests were rebuilt. Held back: `prettier-plugin-svelte` 4
  (#1673): peers are fine (prettier ^3, svelte ^5) but it reformats 46 `.svelte` files (~123
  lines; `></textarea>` closing-bracket placement), 9 of them clean under 3.3.3 today.
- 2026-11-09 — **CI/lint hygiene: lint the gates, one set-up action, unchained launcher gates.**
  - `pnpm lint` now also lints `scripts/` and `tools/` (~450 files, the gates included); their 52
    existing hits are baselined. `tools/**` joined the turbo env-var rule's exemption, as `scripts/`
    already was.
  - `svelte/no-navigation-without-resolve`: 41 of 54 baselined launcher hits fixed with
    `resolve()` / `asset()` (Kit 2.70 types them against the routes); 13 stay, each a URL that may be
    another origin, a helper-built download or a computed `replaceState`. Baseline 275 → 286.
  - `.github/actions/setup` replaces the pnpm → Node → install steps in 13 jobs over 9 workflows;
    job names, triggers and `if:` are unchanged. Dependabot also watches the action's folder.
  - Lint's 26-command `&&` chain of launcher gates is one `check-all --only` run; `--exclude-lint`
    reads that list, so Checks still skips exactly the same 26, and `--only` now fails on a term
    that selects nothing.
  - The launcher's 146 identical `precheck:*` hooks are gone: its `prepare` runs `svelte-kit sync`
    on `pnpm install` (SvelteKit's own template), and `check-all` still syncs once before a run.
- 2026-11-08 — **Fix runs: `bug-fix.yml` and its proof (ADR-0013 card 13B, #1525).**
  - **The run.** The App dispatches `bug-fix.yml` on `main`. The job runs Claude Code 2.1.311,
    pinned by version and by its npm tarball's sha512, in Claude Code's bubblewrap sandbox under the
    `bug-fix` environment, and POSTs the change to the launcher. No cache, no artifact; the log
    shows one line.
  - **The proof.** `bug-fix-proof.yml` (push on the harness paths; `contents: read`, no secret)
    runs `scripts/bug-fix/prove-cli.mjs`. It drives the real CLI through `bug-fix.yml`'s own step
    text with a scripted fake model, and checks what each command saw. Mutants and positive
    controls keep it honest.
  - **Holes the proof found, now closed:**
    - the sandbox could read `~/actions-runner/…/.credentials`;
    - a bare Grep allow searched outside the workspace;
    - Unix sockets: the CLI's messaging socket was offered to every command. The sandbox refuses
      them all, and `--restricted` starts none. tsx, which needs one, runs through its loader.
  - **Closed after the code review.** The CLI's file tools run outside the sandbox, so what later
    steps run is now root-owned: the pristine copy, the rendered settings, the CLI and the tsx
    shim. The key is root-only and read with `sudo` by the apiKeyHelper. Step 5 reads the
    workspace through `O_NOFOLLOW` descriptors. The proof plants links and a `.git` swap; 76 / 76.
  - **Setup.** The owner's three steps are done. The `bug-fix` environment (branch policy `main`)
    and its secret were checked with `gh api` on 2026-11-08; the App's Actions write shows on the
    first dispatch.
  - INFRA "Fix runs (bug-fix.yml)", the GitHub App's Actions read & write, and the key's rotation
    row.
- 2026-11-03 — **Runtime source maps reach Sentry again** (closes open item 7). The game is now an
  `index.html` shell plus ES-module chunks, each with its own hidden map and a debug ID, and the
  release uploads one map per shipped chunk; `pnpm check:sentry-sourcemaps` (CI) builds a real app
  to prove it. `runtime-release.yml`'s comments and `verify-runtime-live.mjs` (which HEADs the
  bundle again, now that the shell loads it by URL) follow. Detail: [engine](engine.md) 2026-11-03.
- 2026-11-03 — **The fix-run push filter is pinned to the launcher's ids.** `check:bug-fix-runs`
  reads current-games.yml's `push.branches-ignore` and fails unless it ignores
  `fixRunBranch(n, id)` for every id `newFixRunId` makes (now an export of
  `server/bugFixRuns.ts`) and accepts exactly what `FIX_RUN_ID` does. A launcher id of another
  length, a narrower glob, or a deleted glob each fail it (three planted mutants).
- 2026-11-03 — **current-games waits for a fix run's "Ready for review" (ADR-0013, owner-approved
  default; #1514).** A push to `bug-*-fix-` plus 10
  lowercase hex characters is ignored. `ready_for_review` is now a `pull_request` type. `prepare`
  is skipped for a fix run's draft (user type `Bot`, branch `bug-…-fix-…`) and for a
  `ready_for_review` on any other PR. The verdict posts `pending` for the draft and nothing for the
  other skipped runs, which also get a concurrency group of their own. `triggers.fixture.mjs`
  evaluates the workflow text over 38 events against the old workflow, and 13 planted mutants each
  fail it. Pipeline Changes' `harnessRunOf` skips a run that concluded `skipped`, so an ordinary
  PR marked ready keeps its report (`check:pipeline-changes`).
- 2026-10-28 — **Four runtimes, one per family (P11.1b, branch `ci/p11-1b-runtime-matrix`, not
  merged; needs the P11.1b engine branch's `scripts/check-family-runtime.mjs` beside it).**
  `runtime-release.yml` runs the gates once (`gates`), then a `publish` matrix over `lines`,
  `match3`, `arcade`, `card` (`RUNTIMES` in `packages/constants-shared/runtimes.ts`), each building
  `apps/lines` with its `PUBLIC_IE_FAMILIES` (`lines` stays `all`), its family gate, Sentry maps,
  upload, promote and served check. Concurrency is per job, keyed on the id; `fail-fast: false`, so
  one id's failure promotes nothing of its own and blocks none of the others; the failure issue
  names the id (`Runtime release failed: <id>`, or `… gates (no runtime released)`). A dispatch
  releases one id (a choice). `runtime-rollback.yml`'s `runtime` is the same choice. Publish now
  puts a game on its config family's id (`runtimeChoice.ts`), falling back to `lines` while that
  id has no release. The current-games cache key is `current-games-runtime-v3-<sha>` (one build per
  id). Nothing deployed or dispatched. Guide: [release-and-rollback](../guides/release-and-rollback.md).
- 2026-10-28 — **Game server boots again.** Since C3 (#1426) `game-config/src/cardGame.ts` imports
  `engine-mechanics`, and Node resolves that from the package's real path (`/app/packages/…`), where
  the image had no `node_modules`; the server crashed with `ERR_MODULE_NOT_FOUND` and every deploy
  failed its `/healthz` check. `services/game-server/Dockerfile` now also links both workspace
  packages under `/app/node_modules`. Verified on a copy of the image's file layout: boots,
  `/healthz` 200.
- 2026-12-07 — **`draft-player` gains `mode: 'infoShots'`** (Phase 6B capture half; not deployed).
  Plays `scripts/info-shots/<kind>.json` and returns board-cropped WebPs; the Dockerfile copies
  `scripts/info-shots/` and Watch Paths include it. **Owner: the service needs a redeploy** from the
  merge commit before the launcher's job half sends `mode`. Proven locally (real Chromium, signed
  `/play` against a local store); the Railway service and real R2 are unproven. See INFRA.md and
  `services/draft-player/README.md`.
- 2026-10-28 — **`draft-player` is live** (owner): Railway service `draft-player`, private only
  (`draft-player.railway.internal:8080`), built from `services/draft-player/Dockerfile` on its first
  try. Its log printed `[draft-player] listening on :8080` with the headless shell found, and a
  `/health` read from inside the launcher container (`railway ssh`; the launcher image has no
  `curl`/`wget` and `node` is at `/mise/installs/node/<v>/bin/node`, off PATH) answered
  `{"ok":true,"busy":false,"queued":0}`. `DRAFT_PLAYER_SECRET` is set on both, `DRAFT_PLAYER_URL` on
  the launcher. Not yet seen: a real play (a Director run needs Anthropic credits).
- 2026-10-27 — **The Invisible Game Server is live** (owner): Railway service `game-server`
  (`game-server-production-eda5.up.railway.app`), custom domain `rooms.invisiblewall.org` (Cloudflare
  CNAME, DNS-only); `/healthz` answered `{"ok":true,"commit":"b0a7f9e4638f","rooms":0}`. It is now in
  `scripts/deploy-drift.mjs` `SERVICES` with its Watch Paths (fixture-checked against INFRA), in the
  INFRA service map, services table and uptime table. It plays no game until its config credential
  is set (Blocked).
- 2026-10-27 — **The game server has its own read-only config credential.** The launcher's new
  `GET /api/game-server/config?project=` serves a project's PUBLISHED config (its published
  snapshot, not the authored doc) to the Invisible Game Server, gated on a bearer
  `GAME_SERVER_CONFIG_SECRET` only — never `k=`, the deploy token or a session — and that secret
  opens nothing else; unset, every read is a 401. Game-server's `GAME_SERVER_CONFIG_TOKEN` carries
  the same value, so the deploy token no longer has to sit in its env. Gate
  `check:game-server-config` (Lint). Not set in Railway yet: owner step in Blocked; setup, env
  rows and rotation in INFRA.
- 2026-10-27 — **`draft-player` documented** (ADR-0010, PLAN 9D; not yet created on Railway). INFRA
  has its service-map and Watch Paths rows (mirrored in `scripts/deploy-drift.mjs`, `health: null`
  like the worker), a section with URL, image, resources and the owner set-up, its env vars, a
  `/health` row and a `DRAFT_PLAYER_SECRET` rotation row (also in guides/rotate-a-secret). The
  `/deploy` skill lists it. Found and fixed: its IPv4-only listen address (now `::`); found: the
  player loads Typekit from Adobe with no mirror, unlike the CI harness.
- 2026-10-27 — **cloudflared minimum version documented** after Cloudflare's eMudhra advisory
  (builds before 2026.10.2 trust compromised intermediates). Only the desktop tunnel connector runs
  cloudflared — no Railway or RunPod service does — so production is unaffected. INFRA "ComfyUI
  tunnel" now gives the launcher's resolve → version-check → fetch-latest rule; the owner step is in
  Blocked.
- 2026-10-26 — **current-games renders on 8 shards, not 20** (`SHARDS` and the `render` matrix in
  `current-games.yml`). About half the old live games are gone, so each shard's units now take
  minutes. The 20 runner jobs per run were what kept PRs queued behind each other. The plan still
  balances units by measured cost (`costs.json`), so no other change is needed.
- 2026-10-26 — **October Dependabot round, applied in one branch.** Landed: the npm minor/patch
  group (#1358), `@sveltejs/package` 3.0.1 (#1362), `chromatic` 18.13.3 (#1359) and the pip group
  (#1357). Held back, Dependabot PRs left open:
  - `@sveltejs/vite-plugin-svelte` 7 (#1360) peers on Vite 8; we are on Vite 6.2.0. On Vite 6 it
    compiles `svelte/server.js` as a component, which is #1360's `check-family-tools` failure.
  - `@sveltejs/adapter-node` 6 (#1361) peers on SvelteKit 3; we are on 2.70.3.

  Both go with a Vite 8 / SvelteKit 3 upgrade. Dependabot's backup lock in #1357 moved
  `python-dateutil` to 3.0.0, which botocore forbids (`<3.0.0`), so `pip install --require-hashes`
  would fail; the lock here is re-run through pip-compile on Python 3.12 for the boto3 chain only.
  `svelte-package` output under v3 matches v2 file for file. The `lines` release `index.html` is
  byte-identical in size and still self-contained.

- 2026-10-23 — **TypeScript 5.9.3 → 6.0.3 (#1300, replaces Dependabot #1165).** No tsconfig used an
  option TS 6 deprecates (`baseUrl`, `moduleResolution: node10`, `downlevelIteration`, …). Three
  TS 6 changes hit:
  - `types` now defaults to `[]`, so a package's own `@types/*` are no longer pulled in
    automatically. `error-tracking` and `delivery-profile` (the two that rely on their
    `@types/node`) set `"types": ["node"]`.
  - `noUncheckedSideEffectImports` is on by default. `components-ui-html` declares `'*.scss'`
    (`src/styles.d.ts`) for `GlobalStyle.svelte`'s `import './global.scss'`.
  - Missing Node types are reported as ts:2591 instead of ts:2580 / ts:2307. The svelte-check
    baseline was re-recorded for those relabelled errors only; no file's count rose.

  `components-storybook` keeps a private TS 5.9.3 because Storybook 9's `@storybook/svelte-vite`
  depends on `typescript ^5`; it goes with the Storybook 10 upgrade. typescript-eslint 8.71.2
  accepts TS `<6.1.0`, so a TS 6.1 bump needs a typescript-eslint bump with it.

- 2026-10-23 — **The headless shell and its apt deps come from a cache.** The Azure mirror crawled
  again, and the 15-minute install step killed whole current-games render shards before any game
  rendered (runs 39939661842, 39930759968): 20 shards a run each fetched ~26 MB of fonts and
  libraries on their own. `scripts/current-games/headless-shell.sh` now owns the install for
  current-games and the four parity workflows. Cold, it runs the same `playwright install
--with-deps chromium-headless-shell` with the same retries, but points apt's archive dir at an
  `actions/cache` entry (`.cache/headless-shell`), keyed on the runner image version
  (`$ImageOS-$ImageVersion`) and the Playwright version, which then holds the exact .debs fetched,
  the unpacked browser and a version manifest. Warm, it installs those .debs offline (apt is given
  no sources and no lists, so it cannot reach a mirror), copies the browser back and checks the
  installed versions against the manifest. Any mismatch, or an entry from another image, falls
  back to the cold install. The current-games `build` job fills the entry before the builds
  (`continue-on-error`), so the shards restore it. Caches are scoped per PR, so a new PR pays one
  cold install in `build` and none in its shards. Both paths were exercised on an Ubuntu 24.04
  container: warm with apt's proxy pointed at a dead port.
- 2026-10-22 — **The headless-shell install waits for an orphaned `apt-get`.** On a slow Azure
  mirror, attempt 1 of `playwright install --with-deps` outlived its `timeout 240`, which kills pnpm
  but not the `sudo apt-get` it started. That apt-get ran on holding the dpkg lock, so attempts 2
  and 3 could only wait on it and fail, and every current-games job that hit it died before
  rendering anything (seen across #1294's runs). The install step in those workflows now waits for
  any `apt-get` / `dpkg` to exit before it retries; the step's `timeout-minutes: 15` still bounds
  it. The step's name is unchanged, so `scripts/current-games/retry.fixture.mjs` still classifies it
  as set-up. The wait loop was exercised against a stand-in `apt-get` process (held while it ran,
  none without).
- 2026-10-21 — **The deploy drift check follows pushes, not the clock.** Its first day showed the
  half-hourly cron is no alarm here: three slots in a row never ran, and the nightly backup set
  for 02:37 UTC has started between 07:09 and 08:02 every day this week. `deploy-drift.yml` now
  runs on every push to `main`: it waits 45 min for the deploy, then checks every 15 min while
  anything is behind (16 checks, about 5 h), so one run follows an outage to its end and closes the
  issue. A newer push cancels the waiting run; concurrency is per trigger, so a late scheduled run
  never cancels one. The cron stays as a backstop. The run's script was exercised with `node`,
  `gh` and `sleep` stubbed: an outage push, a clean push, a crash, a scheduled or manual run, and
  an outage outlasting the run. Its first real run (manual, 14:22 UTC) opened #1288 with atlas-tool
  and sheet-tool behind on `8db81ae`.
- 2026-10-21 — **The deploy drift check runs on a schedule.** `.github/workflows/deploy-drift.yml`
  runs `scripts/deploy-drift.mjs` at :07 and :37 and keeps one issue, _Deploy drift: a Railway
  service is behind main_, open while anything is behind. It edits the issue's body rather than
  commenting, so an outage is one notification, and closes it on catch-up. Its own PR, because a
  diff under `.github/workflows/**` makes `current-games` ask for a human review.
- 2026-10-21 — **Services report their commit, and `deploy-drift.mjs` finds a deploy Railway missed.** During a
  Railway outage, `b70cb58` merged and never deployed, and nothing would have retried it. Railway
  deploys on the push webhook only; a watch-path service misses such a deploy until a push touches
  its own files.
  - The launcher's `/api/health` and the test server's `/healthz` now report `commit` (12 chars of
    `RAILWAY_GIT_COMMIT_SHA`, as the Python tools' `/healthz` already did).
  - `scripts/deploy-drift.mjs` compares each public service's commit with `main`: commits after it
    that touch its watch paths, older than 45 min, are a missed deploy.
  - `scripts/deploy-drift.fixture.mjs` (12, in `check:all`) pins the verdict, the pathspecs on a
    real git repo, and the watch paths against `docs/INFRA.md`'s table.
  - Not covered: `director-worker` has no public URL. Down is the uptime monitor's alarm, not this
    one's. How-to: `docs/INFRA.md` "How to tell whether a push actually deployed".
- 2026-10-14 — **New gate: a Svelte component may not read a binding before it is initialized.**
  `scripts/check-svelte-init-order.mjs` (`pnpm check:svelte-init-order`, discovered by `check:all`,
  ~10 s) exists because #1190 crashed `/editor` on every load with a top-level
  `untrack(() => lease.readOnly)` above `const lease` (fixed in #1195), and no gate models
  declaration order. It compiles each `.svelte` file git knows for the client and walks the
  component function's top-level statements in order. A function body counts only where it runs
  on the spot: an IIFE, a top-level function called by name (transitively), a callback given to
  `untrack` (any alias), `$effect.pre`, a `$bindable` fallback, `new Promise` or an array method, and
  a `$derived` thunk the statement reads. `$effect`, `onMount`, handlers, snippets and stored
  functions are deferred, and an async body stops at its first `await`. A function's own
  declarations shadow the component's. A hit names the source line. Not modelled: class static
  initializers, `<script module>` order, and callbacks given to other callees. A self-test of
  known-bad and known-good components runs first, so a blind or noisy walk fails the gate itself.
- 2026-10-08 — **current-games no longer fails games republished mid-run.** Each render shard used
  to re-read `test_server/games.json` from R2 minutes after the plan hashed it. The launcher rewrites
  that one key on every publish (`upsertTestServerGame`, and the entry's `updatedAt` is part of the
  hashed contract), so a publish between the two reads failed that game on BOTH sides with "the
  game's mock contract changed during the run". Runs 37788159984, 37807647398 and Phase 5a's run on
  aab1ead each needed a re-run, and the one-side-only captures inflated "N changed screens". The plan
  now freezes the contracts it hashed in `contracts.json` beside `plan.json`
  (`scripts/current-games/lib/contracts.mjs`), sealed with AES-256-GCM under a key derived from the
  R2 read secret, because the plan folder is a public artifact. The shards deal from that copy and
  never read the manifest. The hash check stays as a safety net. Proof: `contracts.fixture.mjs`, plus
  a plan → rewrite → render run on the stand-in fixtures (in the PR).
- 2026-10-08 — **Dependabot #1049 (npm) and #1106 (pip) re-landed in one PR.** Neither could pass the
  required `current-games` check: Dependabot runs get no Actions secrets. The re-land carries
  #1049's bumps (pixi.js 8.21 → 8.22, @sentry/browser + node 11.1 → 11.4, @anthropic-ai/sdk 0.131,
  typescript-eslint 8.71, turbo 2.11.7, addon-svelte-csf 5.1.5, …) except
  `@sveltejs/adapter-static`, which was `"latest"` and would resolve to 4.0.0 (needs SvelteKit 3; we
  are on 2): it is now `^3` in config-svelte, config-storybook, components-storybook and
  pixi-svelte-storybook. `@types/node` in eslint-config-custom goes 26.2.0 → 22.13.5, like every
  other package (vite's optional peer still resolves to 26.2.0 in the lock; no manifest asks for
  it). #1106: boto3/botocore 1.43.108, tzdata 2026.5 (backup hashes checked against PyPI), sentry-sdk
  floor 2.71. `.github/dependabot.yml` ignores `@types/node` majors, and its header plus INFRA
  "Dependabot" now say why such PRs are re-landed. #1089 (actions) is re-landed in its own PR: it
  edits the harness.
- 2026-10-06 — **rig runtime gate replaced.** The old version gate (which pinned
  the third-party runtime packages to 4.2.x) is gone with the packages themselves; the new
  `scripts/check-rig-runtime-free.mjs` fails any of them coming back, and `.github/dependabot.yml`
  drops its rig ignore block. Detail: `docs/status/rigger.md` (Phase 6, `engine-rig`).
- 2026-10-01 — **The runtime release verifier accepts an inlined bundle.** #936's release
  (`lines@e81c0c21ce3f`) went red at "verify the served bundle" after 15 min and opened #940, though
  every game was already serving it. SvelteKit 2.70 deletes the emitted `bundle.<hash>.js` once it
  has inlined it into `index.html`, so the verifier's HEAD on `/_app/immutable/bundle.<hash>.js`
  404'd forever. `verify-runtime-live.mjs` now HEADs that file only when the served page loads it
  by `<script src>` (an embed build). For an inline build, the content-hashed name in the served
  `index.html` plus `X-Runtime-Release` is the proof. Run against live, it reports LIVE after 11 s.
  `publish-game-via-portal.mjs` and the desktop `verify_deploy_live()` only match the marker inside
  `index.html`, so they were unaffected. Source maps: open item 7.
- 2026-10-01 — **Dependabot's 34-package npm group (#929) and TypeScript 5.9.3 (#915) land in one
  PR.** This is a runtime release: pixi.js 8.8 → 8.21, svelte 5.35 → 5.57, the reference Pixi runtime 4.2.74 →
  4.2.120, SvelteKit 2.17 → 2.70, xstate, tsx 4.23, esbuild 0.28 and more. #929 was red for four
  reasons, plus one finding:
  - ESLint: svelte 5.57 no longer emits two a11y warnings, so two `svelte-ignore` comments became
    unused (editor `+page.svelte`, flow-v2 `PinDropMenu.svelte`). Removed.
  - svelte-check: pixi 8.21 types `container.filters` as `readonly Filter[]`
    (`cameraEffects.ts`). TS 5.9 made six launcher `new Response(bytes)` calls fail
    (`Uint8Array<ArrayBufferLike>` is not a `BodyInit`). Fixed once, in `getObjectBytes`, which now
    returns `Uint8Array<ArrayBuffer>` through a type predicate (no copy on Node). Baselines went down:
    components-storybook 8 → 7 and engine-layout 296 → 291.
  - `tools/flow-spike:slamcounter`: tsx ≥ 4.20 resolves through `module.registerHooks` and
    short-circuits every specifier, so the stub's off-thread `register()` hook never ran
    (ERR_UNKNOWN_FILE_EXTENSION ".svelte"). It now registers in-thread.
  - `cinematic-pixi`'s source regex broke on the reference Pixi runtime's rewritten `autoUpdate` setter. Verdict
    and the behavioural replacement: [cinematic](cinematic.md). The seven esbuild spikes stopped
    hard-coding `esbuild@0.25.5` ([rigger](rigger.md)).
  - Found in the browser proof: `<Cinematic>` had thrown on every in-game mount since it was written.
    The cause is a pre-existing bug, not the bump ([cinematic](cinematic.md)).
  - Before merge: a local `apps/lines` build played the remake's live data at 60 fps on the headless
    shell, against the book mock with `BIG_WIN=1`. It covered spins, a MEGA WIN, a bought 10-spin
    round with intro and outro, and the cinematic. Every rig track ran at 1.00× real time, no
    update ran twice in a tick, and there were 0 console errors. The 13
    `[Cache] already has key` warnings are also on the live pixi 8.8 build.
- 2026-10-01 — **Dependabot stops offering 4.3-format.** The weekly `npm-minor-patch` group (#911)
  carried the reference runtime + the reference Pixi runtime 4.2.74 → 4.3.13 among 34 bumps, because
  semver calls it a minor. For rig it is a data-format boundary: the runtime must match the editor
  version, and every exported skeleton and the Rigger's `.irig` are 4.2 JSON. CI caught it only
  because the Rigger spikes hard-coded the reference core runtime's 4.2.74 `.pnpm` store path
  (ERR_MODULE_NOT_FOUND).
  - `.github/dependabot.yml` ignores `semver-major` and `semver-minor` for the third-party runtime packages
    (4.2.x patches still come). A 4.3 move is a project: re-export the assets, move the Rigger's
    format, the vendored reference WebGL runtime and the spikes.
  - New version gate (discovered by check:all; since replaced by `scripts/check-rig-runtime-free.mjs`): every tracked
    `package.json`'s third-party runtime spec must be `4.2.x` / `~4.2.x` (a `^` range is refused —
    a fresh lock could resolve 4.3), and every lockfile entry must resolve to 4.2.x. Mutants: a
    `^4.3.13` spec in pixi-svelte and a 4.3.13 core-runtime lockfile key each fail it, exit 1.
  - The spikes resolve rig through one helper, `tools/rigger-spike/rig.mjs` ([rigger](rigger.md)).
  - #911 was asked to `@dependabot recreate` once this landed.
- 2026-09-30 — **The "no devtools endpoint" flake in the required `check-all (n/3)` jobs is fixed**
  (PR #921).
  - The five Chrome spikes (`skins-panel`, `rig-switch`, `rigtext-panel`, `rigtext-browser`,
    `trimmesh`) failed intermittently with "no devtools endpoint", and re-runs passed. On
    2026-09-30 alone: 14 spike failures in 9 Checks runs, including on `main`.
  - **Root cause, measured on the runner:** Chrome's install is 435 MB, and a fresh runner's disk
    reads it slowly the first time. A cold read took 3.3–7.9 s; a second read took 43–58 ms. The
    first launch waited on that read: 4–14 s on an idle runner, then ~0.2 s after it. Beside the
    shard's other checks it took 30.9 s and 39.6 s. Two spikes launching together shared the wait
    and finished in the same second, which is why they failed in pairs. The copied launchers read
    the DevTools URL off stderr with a 20 s limit. Ruled out by probes: CPU load, cold page cache
    (`drop_caches`), fontconfig.
  - **Fix:** `tools/rigger-spike/chrome.mjs` is the one launcher; all five spikes import it, and the
    copies are gone. The copies had drifted: two never closed Chrome, two never timed out a CDP call.
    - CDP runs over `--remote-debugging-pipe`, with a fresh profile per launch.
    - Chrome counts as started when it answers `Browser.getVersion` and a page is attached.
    - Only the launch is retried: 45 s per attempt, 3 attempts, on `about:blank`, so a thrown-away
      launch never reaches the spike's server. Nothing after the launch is retried; every CDP call
      has its own timeout.
    - Teardown is `Browser.close`, then a process-group kill, then removal of the profile. It also
      runs on process exit, and Chrome exits by itself when the pipe closes.
  - **Also:** `check:all` runs one browser spike at a time (`BROWSER_SLOTS`), and prints each one's
    `[chrome] ready in … (attempt n of 3)` line even when it passes, so a retry is visible.
    `checks.yml` pre-reads Chrome's install in the background while pnpm installs. Serialising
    costs 2–8 s per shard, within run-to-run noise.
  - **Proof:**
    - 150 local runs (30 rounds × 5 spikes, 5 at once) and 420 CI runs (14 runners × 30): no
      failures and no retries.
    - Worst CI time-to-ready was 39.6 s, in the synthetic case of 5 cold first launches at once,
      still inside one attempt.
    - In real check-all with the full fix, Chrome was ready in 0.3–2.2 s; the same shard-2 spike
      took 34.6 s before the pre-read.
    - Mutants on the runner: a flipped assertion still fails, with one launch and no retry. A page
      stuck in `for(;;)` fails on the CDP timeout, with no relaunch. A Chrome that never answers
      fails after 3 × 45 s (151 s), under the runner's 300 s per-check kill. A crashing Chrome
      fails in under 1 s, with its stderr. SIGKILLing a spike leaves 0 Chrome processes.
- 2026-09-30 — **svelte-check ratchet + Dependabot.** Closed the old open item 5 ("svelte-check is
  not a dependency anywhere").
  - `svelte-check@4.7.6` is now a devDependency of all 17 packages with a `.svelte` file. A new
    Svelte package is discovered automatically, and the run refuses it until it declares the dependency.
  - The baseline was taken on a fresh worktree after `pnpm install` and confirmed on CI's Linux:
    **1,165 errors**. Per package: `apps/lines` 166 · `apps/launcher-api` 53 · cluster 111 · price 119 · scatter 110 · ways 101 ·
    number-picker 26 · engine-layout 296 (276 in its Node `scripts/`, no `@types/node`) · engine-game
    38 · pixi-svelte-storybook 43 · components-shared 25 · -ui-html 24 · -ui-pixi 23 · pixi-svelte
    14 · components-storybook 8 · components-pixi 7 · components-layout 1.
  - The Windows-taken baseline matched Linux CI in all 17 packages except for one flaky error. In
    `components-shared`, 7 `svelte(style)` "No Lingui config found" errors appear on every Windows
    run, and on 1 Linux CI run in 3 of the same baseline (a YAML-only PR, #916). That run failed.
    The runner drops exactly that error on every platform (`withoutFlakyErrors`). Its root cause,
    the style preprocessor sometimes failing to load `lingui.config.ts`, is not investigated.
  - CI time: `svelte-check (1/2)` 2m11s, `(2/2)` 1m52s, in parallel with the other checks.
  - Why lines is below the ad-hoc ~189 and the launcher below ~59: the runner `svelte-kit sync`s
    first, so `$app/*` / `./$types` resolve.
  - `packages/pixi-svelte/tsconfig.json` now excludes `src/lib/transcoders`. The vendored Emscripten
    `libktx.js` is only loaded by URL, and `checkJs` reported 3,114 errors in it.
  - Proof: a planted `const x: number = "x"` failed the run with an `::error` annotation, exit 1.
    A re-run on an unchanged tree matched the baseline exactly. Local wall time is ~5.5 min for all 17
    packages in sequence.
  - `.github/dependabot.yml` was added (INFRA "Dependabot"). Security updates need the owner switch
    (Blocked).
  - Dependabot's first run on the merge: github-actions grouped as designed (#903, 7 updates in one
    PR). pip opened 5 single PRs (#904–#908), because the services pin floors, so a `minor`/`patch`
    filter matches nothing. A follow-up groups every pip bump by pattern alone. The 5 open PRs stay
    open: closing a Dependabot PR by hand tells it to ignore that version.
- 2026-09-30 — **Source maps go to Sentry and never ship.** The runtime release now builds the game
  with hidden maps, and `scripts/sentry-sourcemaps.mjs` re-bases the bundle's map onto
  `index.html` (the game is one inlined file, so frames are numbered by the page), tags page + map
  with one debug ID, uploads them for release `<sha12>`, deletes every `.map`, and gates the build;
  `publish-runtime-bundle.mjs` refuses a `.map` too. The launcher's Railway build does the standard
  inject → upload → delete when `SENTRY_AUTH_TOKEN` is set. No token = a notice, a failed upload = a
  warning; neither fails a release. Verified: fixture (`scripts/sentry-sourcemaps.fixture.mjs`, with
  line- and column-shift mutants), `--dry-run` of the real `sentry-cli` against a local stand-in API
  for both surfaces, and a real-browser frame resolved through the staged map to the exact call
  site. Owner setup under Blocked (8); detail in docs/INFRA.md "Readable stack traces".
- 2026-09-30 — **All six CI checks are required on `main`.** The owner added `check-all (1/3…3/3)`,
  `python tests` and `eslint` beside `check-secrets` in ruleset `24185070` (read back via `gh api`).
  Every name reports on docs-only and code PRs alike: #882 (docs-only test) 8–11 s each, #887 and
  #886 (code) ran them for real, and push runs on `main` report all six too.
- 2026-09-30 — **Retired service removed: `atlas-backend`.** The owner deleted the Railway service
  (nothing called it); this change deletes `services/atlas-backend/`, the launcher's unused
  `ATLAS_BACKEND_URL` / `ATLAS_MANIFEST_KEY` / `ATLAS_STYLE_REF_KEY` getters, the ComfyUI
  submit/poll/upload/fetch client in `iw_common/comfy.py` that only it imported (atlas-tool keeps
  `USER_AGENT`, `cf_headers`, `comfy_url`), and every doc, agent, CODEOWNERS and commit-scope
  entry that named it. Railway is now four app services + Postgres.
- 2026-09-30 — **Every CI check the owner wants required now reports on every PR** (#881). Checks
  and Lint dropped `paths-ignore`, which would have left a docs-only PR pending forever on a required
  check. A composite action, `.github/actions/code-changed`, diffs the PR merge commit against its
  base parent (or a push's `before..HEAD`) and, when only `docs/**`, `.claude/**` or `*.md` changed,
  every later step is skipped — the job passes without installing anything. It is a step, not a
  gating job, because a job skipped by `if:` reports the matrix name unexpanded. Job and matrix names
  unchanged. Proof: docs-only test PR #882 (closed) reported all six names in 8–11 s with every install
  and check step skipped; #881 itself ran them for real (3 × 87 checks, 44 Python tests, every Lint gate). Closed open item 6; the ruleset change itself is the owner's (Blocked).
- 2026-09-29 — **Test server: the refresh secret reaches it, and `/healthz` stops lying** (#868).
  - The launcher now sends `TEST_SERVER_SECRET` (a new launcher env var, as the
    `x-test-server-secret` header) on Game Maker Publish's and `register-game`'s `/refresh`
    (`src/lib/server/testServerRefresh.ts`). Before, setting the secret would have 403'd every
    Publish refresh, silently. The server takes the header or the old `?secret=` (workflows, desktop
    launcher), compared in constant time.
  - A manifest read that fails for any reason other than "absent" (R2 unreachable, bad key, corrupt
    JSON) now THROWS instead of emptying the registry: a refresh during an R2 blip used to take every
    game offline while reporting healthy, and a boot failure skipped the background retry.
  - `/healthz` reports `lastHydrate` (`succeeded`, `at`, error name) and answers **503 `"ok":false`**
    when it serves nothing, so the Better Stack `"ok":true` keyword check catches a failed boot.
    Verified locally (TEST_SERVER_LOCAL): empty dir → 200; corrupt manifest at boot → 503 + retry; a
    corrupt manifest on a later refresh → keeps serving, 200 with `succeeded:false`; secret via
    header/query → 202, missing/wrong → 403.
- 2026-09-29 — **Operations runbooks + a first-game walkthrough** (#867, docs only), so the platform
  can be run without the lead dev: [build-your-first-game](../guides/build-your-first-game.md),
  [publish-and-deliver](../guides/publish-and-deliver.md), [release-and-rollback](../guides/release-and-rollback.md),
  [rotate-a-secret](../guides/rotate-a-secret.md), [incident-first-response](../guides/incident-first-response.md);
  linked from ONBOARDING and STATUS. Author-facing gotchas that were only in personal memory now sit in
  each tool guide's **Traps** section (verified against current code; fixed ones left out), and stale
  tool-guide claims found on the way were corrected (published snapshots freeze flow + config; ways/cluster/
  scatter mocks + starter flows; symbol size comes from the art; atlas access via signed launch token).
  Gaps it recorded: the tool signing secrets have no dual-key window (still open — Open items); the
  launcher's missing `TEST_SERVER_SECRET` and the games host's always-ok `/healthz` (fixed the same
  day, #868); INFRA's rotation table lacked the deploy token, `TEST_SERVER_SECRET` and RunPod (rows
  added by the reconciliation below; GitHub, Cloudflare API and LLM keys stay in the rotate guide).
- 2026-09-29 — **Docs reconciled with the running infra.** INFRA's diagram now shows sheet-tool,
  the test server, RunPod Serverless + the R&D fleet, GHCR and the backups bucket; the Railway
  project structure reads one way throughout; `games` is recorded as DNS-only (checked live: no
  Cloudflare in front, so the republish purge has nothing to purge); the env tables gained
  `KTX2_ENCODE`, `PAGE_WEBP`, the sound, localization and RunPod vars and the test server's own,
  and lost the unused `RESEND_API_KEY`; the rotation table now lists every consumer of each
  secret by env-var name. Verified live: `/api/health` green with `schema: current` (all 20
  migrations applied), both tools' `/healthz` on `4837fcc8`.
- 2026-09-29 — **Tool launch tokens live** (#863, verified in #865): both signing secrets set on
  the launcher and each tool; the tools take their scope from a signed token and every path but
  `/healthz` is gated. Legacy handoff ends 2026-10-13.
- 2026-09-29 — **Nightly backups + restore runbooks** (#864). `.github/workflows/nightly-backup.yml`
  runs `scripts/backup/iwbackup.py` at 02:37 UTC and writes age-encrypted Postgres, authored-doc
  and authored-asset archives to the separate bucket `invisible-backups`, test-restoring every
  dump into a throwaway Postgres and opening "Nightly backup failed" on any failure. R2 has no
  object versioning, so the nightly copy is the recommendation; Railway's built-in DB backups are
  Pro/Enterprise only. A test restore from production sources into scratch targets matched every
  table row count and byte-verified every doc and asset; it also found 17 case-only key
  collisions, which `restore-r2` now handles. Design, owner setup and the drill:
  [guides/backups](../guides/backups.md). Still owed: the owner setup under Blocked.
- 2026-09-29 — **Game dev servers boot again after the error-tracking change.** Vite dev SSR
  externalized the `error-tracking` package and Node's ESM loader could not resolve its
  extensionless re-exports; `packages/config-vite` now sets `ssr.noExternal: ['error-tracking']`
  for all six apps. Production builds were never affected.
- 2026-09-29 — **Monitoring + error tracking** (#852). Sentry wired into the game runtime, the
  launcher (server + browser) and atlas-tool/sheet-tool — all no-ops until DSNs are set; partner
  deliveries off unless their profile opts in. `/api/health` checks the DB + migration state (503
  when behind). Runtime-release failures open/update a GitHub issue. Uptime: Better Stack free,
  config in docs/INFRA.md "Monitoring & error tracking". Owner setup under Blocked.
- 2026-09-28 — **Secret scanning hardened + a server-side backstop.** `scripts/check-secrets.mjs`
  recognises the provider key formats we use plus PEM keys and credentialed DB URLs, ignores
  documentation placeholders, and gained `--diff <base>` / `--history` modes and fixtures
  (`node scripts/check-secrets.test.mjs`). `.github/workflows/secrets.yml` runs it on every PR's
  added lines and every push to `main`, printing file/line/type only. A full-history scan (every
  branch and PR ref) with it and gitleaks found no live credential. The owner has since turned on
  GitHub secret scanning, push protection and a `main` ruleset.
- 2026-09-16 — **staging hydration no longer overwrites newer local work** (`iw_common.storage.pull_prefix`, so atlas-tool AND sheet-tool). It used to re-download over any local file whose byte count differed from the object; because `hydrate()` pulls producer prefixes (`atlas/`, `input/`) in a **background thread**, a pull landing mid-job could replace a file the tool had just written with the older copy from the bucket — and stamp it with a fresh mtime, which is how a stale atlas page got published under fresh rects ([atlas-maker status](atlas-maker.md), 2026-09-16). A local file newer than the object's LastModified is now skipped; a genuinely re-uploaded object (newer LastModified than our copy) still re-downloads, so the same-size/stale-pixels skip is unchanged.
- 2026-08-15 — **serverless worker hardened**: cu128 / torch 2.8 so one image spans Blackwell → Ampere, and a free-VRAM-conditional ComfyUI restart between jobs to fix the DepthAnything OOM (it loads a transformers model outside ComfyUI's memory manager, so `/free` can't release it). Detail in [status/comfyui](comfyui.md).
- 2026-08-13 — **ComfyUI went multi-host**: a RunPod Serverless endpoint for Atlas Maker generation (`COMFY_TRANSPORT=serverless`) + a multi-pod R&D fleet behind `/comfyui` + a baked pod image (`services/atlas-comfy-pod`) that survives RunPod recreating the container on resume. Runbook in [docs/INFRA.md](../INFRA.md) "ComfyUI R&D pod (RunPod)".
- 2026-06-13 — auto-migrate on boot shipped + prod baselined through `0010` after the `db:push` replay-from-0000 incident ([detail in history](../history.md)).
