# Launcher / Studio platform — status

> Design: [unified-project-repo](../design/unified-project-repo.md) · [r2-client-isolation-and-scaffold](../design/r2-client-isolation-and-scaffold.md) · [project-explicit-tool-scoping](../design/project-explicit-tool-scoping.md) · [unified-tool-bar](../design/unified-tool-bar.md) · [multi-user-concurrency](../design/multi-user-concurrency.md) · Guide: [tools/launcher.md](../tools/launcher.md) (portal) · [tools/invisible-launcher.md](../tools/invisible-launcher.md) (desktop) · Agent: `.claude/agents/launcher-studio.md`

**One-line state:** Shipped and live at **app.invisiblewall.org** — the portal every Invisible tool
is reached through, with auth, roles, admin and the client → project model all working. Desktop
publishing goes through the portal (no R2 key on any publisher's machine), and players boot
published snapshots.

## Current state
The **portal** (`apps/launcher-api`) runs as the `launcher` service on Railway, with Postgres
(`docs/INFRA.md`):

- **Auth / sessions** — invite-only email+password (scrypt), server-side sessions in Postgres/Drizzle, "remember me" (`REMEMBER_TTL_DAYS` vs `SESSION_TTL_HOURS`). Not signed in → `/login`. Users change their own password at `/account/password` (header link); a new password — self-service or admin create/reset — needs 12+ characters (`$lib/passwordPolicy.ts`), never checked at sign-in.
- **Roles + tool matrix** — seven roles (admin, developer, artist, animator, pipelineTester, localizationReviewer, audio; labels in `ROLE_LABELS`). Three-layer entitlement: `TOOLS`/`ROLE_TOOLS` registry (`src/lib/roles.ts`) → editable role→tool matrix → per-user overrides. Managed capabilities gate sensitive actions (`gamePublish` for every publish path, `fontPublish`/`blueprintPublish` for shared-library writes, `pipelineMerge` for Pipeline Changes merges, `adminPanel`).
- **Access scoping** — ONE gate for tool APIs, `$lib/server/toolScope.ts`: `gate()` (auth + tool + the session's project, re-checked every request), `requireProjectScope` for APIs that name a project, and the single `allowedPrefixes()`. Desktop-facing routes go through `$lib/server/launcherAuth.ts`. Pinned in CI by `check:launcher-gates`, `check:project-scope`, `check:lease-scope`, `check:change-password`, `check:deploy-read`.
- **Admin panel** — `/admin`, tabbed + full-bleed: users, roles, tools, projects, clients, games, sessions, **costs**, plus **Settings** (deploy token, engine boot mark, ComfyUI pod fleet, …). Login expiry configurable.
- **Costs** — `/admin` → Costs reads RunPod, Railway, Cloudflare R2 and whichever LLM provider Localization bills at, plus **Anthropic (agents)** (Invisible Director's spend, from the `director_spend` ledger), cached 10 min, with euro figures at the ECB rate and a monthly history per calendar year. See [tools/launcher.md](../tools/launcher.md) §Admin → Costs.
- **Client → project hierarchy** — accounts get scoped project access; R2 is **isolated per `<client>/<project>/`** (one unified repo per project shared by all tools). Home game cards are scoped to the active project (`games.project_key`; null = global). Projects soft-delete (restore / purge from /admin).
- **Tool pages** — full-page, never iframes: each route runs an auth+role gate then renders in the launcher or `throw redirect(303,…)` (atlas/sheet with a signed launch token; rig/rigger to a static `view.html`). Shared `$lib/ToolTopBar.svelte` (`.iw-toolbar`) owns the chrome (see unified-tool-bar).
- **Ask the AI** — every `ToolTopBar` has an **Ask the AI** button (left of Report bug) that opens `$lib/AskAiPanel.svelte`: a floating chat, dragged by its title bar, closed or minimized only by its own buttons. `POST /api/ask-ai` (`$lib/server/askAi.ts`) checks the asker has the tool, then streams Claude's answer as NDJSON. The system prompt is the tool's guide (`docs/tools/<slug>.md`, prompt-cached), its owning agents (`docs/knowledge/owners.json` + each `.claude/agents/<name>.md` description, written to `src/lib/tool-docs/agents.json` by `scripts/copy-tool-docs.mjs`) and the other tools the asker can open. Read-only, sees no project data. Chat per tool in sessionStorage, window position in localStorage. **Voice:** a 🎤 in the form dictates with the browser's `SpeechRecognition` (hidden where there is none, e.g. Firefox) and a 🔊 on each answer reads it with `speechSynthesis`, in short utterances (`speechChunks` in `$lib/askAi.ts`, twinned in `ask_ai.js`); an answer to a dictated question is read aloud by itself, never one to a typed question. Browser-only — no audio reaches our server. **When Claude fails**, the chat names the cause (`$lib/server/askAiFailure.ts`, gate `check:ask-ai-failure`): an invalid or expired key, no credit, the spend limit, a model the key can't use, a rate limit, an overload, a timeout — instead of one generic "try again". **Atlas + Sheet Maker:** their HTML bar mounts the vanilla twin `iw_common/ask_ai.js`, which posts to the tool's own `POST /ask-ai`; `iw_common/ask_ai.py` relays it to `/api/ask-ai` with an `X-IW-Relay` token (`{typ:"relay", aud:"launcher", iss, uid}`, 60 s, signed with the tool's `*_TOOL_SIGNING_SECRET`), verified by `$lib/server/toolRelay.ts`; the launcher re-reads the user and their access from Postgres, and a relay may only ask about its own tool. Contract: `check:tool-relay-token` + `services/atlas-tool/test_ask_ai.py` share one vector. **Rigger:** its static `view.html` loads `/shared/ask-ai.js` (generated from `iw_common/ask_ai.js` by `scripts/sync-ask-ai.mjs`; CI's `check-all` runs its `--check`) and posts to `/api/ask-ai` on the session, same-origin. Guide: [tools/launcher.md § Ask the AI](../tools/launcher.md).
- **Loading screens** — ONE boot experience across stacks: the CRT boot splash (`$lib/BootSplash.svelte` · `static/shared/boot-splash.js` · `iw_common/splash.py`) covers a tool that is still opening; the dimmed overlay + card (`$lib/BusyOverlay.svelte`) covers loading INSIDE an open tool. See `docs/ui-inventory.md` §12.
- **Tool registry + docs** — `roles.ts` is the single registry; the launcher **serves the guides** at authed `/docs/[slug]` (rendered from `docs/tools/*.md`). `/onboarding` walks each role through its tools with a guide link per tool and saves each user's local-tool install paths (`tool_installs`). CLAUDE.md rule 9 keeps a new/renamed tool from shipping doc-less.
- **Desktop launcher support** — the `.exe` (separate `invisible-launcher` repo) is served over open routes `/api/launcher/download` + `/api/launcher/latest`; it self-updates via the manifest. `/api/launcher/projects` (session-scoped project sync, with a **derived** build profile from the project's game kind when none is stored, published under `<project>build` — `launcherProfile.ts`, `mockProtocol.ts`), `/api/launcher/game-upload` (the publish relay), `register-game`, `publish-check` (the online Publish's checks for a desktop build), `deploy-token` and `git-credentials` (`gamePublish`-gated).
- **Saving together** — every authoring tool saves through `$lib/saveState.svelte.ts` with R2 conditional writes, holds a soft lease (`/api/lease`, `doc_leases`) with a presence banner, and keeps rolling backups of its whole-doc saves (`docBackups.ts`).
- **DB migrations** — applied by the launcher at boot (`init` hook → `runMigrations()`); `0000`–`0028` are live, `0029_director_recipes` ships with Director card 8D, `0030_director_job_steps` with 8E `0031_director_drop_preset_json` with 8F (it drops data) and `0033_director_draft_jobs` with 9D, and `/api/health` reports `schema: current`. **`db:push` is banned on prod** — `db:generate` + the boot migrator.
- **UI** — full-bleed home: online tools grouped into **game-making stage sections** (Create / Assets / Build / Files & Reference / Pipeline) plus Games and Local tools, Invisible Wall emblem branding. Stages are the single source `TOOL_STAGES` in `roles.ts`; the top-bar switcher tints each tool icon by its stage accent.

## Open items / next
- **SvelteKit 3: deferred until a trigger (owner decision, 2026-11-16).** `@sveltejs/adapter-node` 6
  (Dependabot #1486, closed) needs SvelteKit 3, which needs Vite 8 and `@sveltejs/vite-plugin-svelte`
  7 across the whole workspace (Vite is in ~44 packages, the plugin in ~36), so it is one
  migration, not a bump. Do it when the first of these is true: SvelteKit 2 stops getting patches
  (the `version-2` npm tag; 2.70.4 shipped 2026-11-05), build time starts to hurt, or we want
  production sourcemaps for `error-tracking`. Known work: `$lib` → `#lib` (~471 files, explicit
  extensions), `$app/paths` loses `base`/`assets`/`resolveRoute` (30 files), adapter-node drops the
  `ORIGIN` env var for `kit.paths.origin` (`src/lib/server/env.ts` reads it; Railway env changes),
  cookie `path` defaults to `/`, every error goes through `handleError`, and every game must show 0
  changed screens. First step then: check whether Kit 2 accepts Vite 8 alone and time a build.
  Dependabot ignores these majors meanwhile (`.github/dependabot.yml`).
- **Ask the AI on the Rig Viewer.** Its `view.html` bar has no Ask the AI button yet (mount
  `/shared/ask-ai.js` the way the Rigger does).
0. **Key Vault: first live run (owner).** Release launcher v1.0.61 (Actions → Release in
   `invisible-launcher`), create the vault, fill the three *Vault access* rows and ⚙ Settings, **Set**
   each key's current value, then rotate one low-risk secret (*Pipeline CI token*) and one Cloudflare
   one (*R2 read token (current-games harness)*), and check them end to end. The Railway mutations
   (`variableUpsert`, `serviceInstanceRedeploy`, `deployments`) and the Cloudflare token clone are
   written against the public APIs but have only met fakes so far.
1. **Grant `gamePublish`** to the non-admin publishers (owner) — `developer` and `pipelineTester` are the roles that can open Game Maker at all. Every publish endpoint reads the capability (2026-09-18); the grant itself is owed in /admin → Roles. It also opens the desktop Sync's zero-login clone (`git-credentials`).
2. **Hand-rolled `.modal-backdrop` divs still to migrate** (`docs/ui-inventory.md` §17) — 3 in `game-maker`, 1 in `config`, 1 (`.lp-modal-backdrop`) in `editor`. These are rich panels rather than questions, so they want `<ConfirmDialog>`'s `body` snippet, not the promise helpers.
3. **Orphaned R2 prefixes with no project row** — `invisible_wall/test7/` (179 objects, 204 MB) and `invisible_wall/waysonwavesbuild/` (1,169 objects, 165 MB, a byte-identical clone of the Hot Fruits atlas seed). Purge needs a project row to purge FROM — an admin-side "orphan prefix" sweep is the missing piece.
4. **`canAccessProject` is paid per request on three hot paths.** `requireProjectScope` costs four
   queries (`listProjects` + two grant reads inside `canAccessProject`, then `projectClientKey`).
   `/api/sounds/file` GET pays it on every audio range request, and `/api/lease` pays the same four
   on every 10 s heartbeat of every open tool tab. `sessionProjectScope` pays `canAccessProject` on
   every `gate()`d request while the session sits on a non-default project (+2 queries for a
   non-admin, +3 on an unassigned project; the default skips it), including the editor's per-image
   `/api/editor/asset` and `/regions` streams. `canAccessProject` already holds the project row, so
   returning its client would drop one; a single keyed query (the live project row plus the two
   grant `EXISTS`) would make it about one.
5. **Owed browser checks:** a two-profile restore-from-a-stale-tab test of the doc backups (expect
   409); the signed-in refusals of the 2026-09-28 access pass (a non-admin `adminPanel` holder, a
   user without a client grant, a role without a lease's tool) — pinned offline, not yet clicked
   through with non-admin test accounts.
6. **`<DataTable>` extraction** (`docs/ui-inventory.md` §2): the Pipeline Changes Check 2 games
   table is the 4th matrix instance and the first read-only one, so it is the cheapest to move
   first; localization, win-text and the admin tables follow.
7. **`LeaseState.switchDoc` race** (`src/lib/leaseState.svelte.ts`). An acquire for item A can
   answer after the lease was switched to item B: A's answer is applied to B's state, and A's lease,
   if granted, is never released (it lapses at its TTL). The per-item tools (FX, Flipbook,
   components, Shader Graph) reach it by switching items quickly. Fix: `start()` captures the
   `docKey` and drops (and, if held, releases) an answer for a key it no longer holds.

8. **Invisible Director QA draft play: no real play seen yet** (ADR-0010, card 9D). `draft-player` is
   live and answers the launcher over the private network (2026-10-28,
   [infra](infra.md)). The first Director run with QA is its first real play, and it is waiting on
   Anthropic credits. Check that the Live run shows "N of M screens reached" and not `no_player`.

9. **Desktop app: the publish checks' refusal** (`invisible-launcher`, not reachable from this
   repo; 2026-11-12 entry below). The bake writes it to `IE_BUILD_REFUSAL_JSON` in the shape the
   flow and paytable refusals use, naming `override: { flag: '--publish-anyway', env:
   'IE_PUBLISH_ANYWAY' }` (or `null`). To check in `Invisible_Launcher.py`: (a) the Build refused
   dialog's **Build anyway** sets the env the refusal names, rather than a hard-coded
   `ALLOW_INVALID_FLOW` / `ALLOW_PAYTABLE_DRIFT`; (b) a `publish-checks` refusal (several findings)
   shows every line of `details`; (c) whether a refused build still writes its breakdown (the
   verdict is in the report folder either way). Optional: ask `GET /api/launcher/publish-check`
   with the session before building, so the reasons show without a build. Since 2026-11-13 draft
   sounds are a `warnings[]` entry, never a refusal; a launcher setting that passes
   `IE_PUBLISH_ANYWAY=unapproved-sounds` is harmless and can be dropped.

## Blocked (owner / external)
- **Secret rotation (owner):** rotate the secrets in `docs/INFRA.md` "Security / secret rotation";
  since desktop launcher v1.0.56 the R2 key no longer lives on any publisher's desktop. From v1.0.61
  the desktop **Key Vault** (admins) does it per secret or in one emergency batch.
- Env vars the portal degrades gracefully without until set: `ANTHROPIC_API_KEY` *or* `LOCALIZATION_LLM_BASE_URL` + `LOCALIZATION_LLM_API_KEY` (Localization Translate — either provider), `GITHUB_ENGINE_READ_TOKEN` (engine "release pending" pill — absent ⇒ the pill never shows pending).

## Key lessons / gotchas
- **Never `db:push` on prod** — it records nothing in `__drizzle_migrations`, so the boot migrator replays from 0000 (500s). Generate a migration instead.
- **`build` is not a type-check** — a type error ships green; prefer designs a missing type can't break and verify contracts in a Node fixture over the real modules (`apps/launcher-api/CLAUDE.md`).
- The **desktop launcher self-updates only as the frozen `.exe`** via the Update button; a source `.py` copy never updates.
- Done-work detail before 2026-09-08 (admin panel, per-client R2 isolation, role→tool matrix, Railway consolidation, concurrency phases 0–2, boot splash, costs) is in [../history.md](../history.md) and the git log.

## Recent changes
- 2026-12-30 — **Rescaffold and Create project say they are working** (Admin › Projects). `BusyOverlay` over the page
  (made `inert`), the button disabled and reading "Rescaffolding…" / "Creating…", a leave-page warning, the result
  banner scrolled into view, and a failed request reported in that banner instead of the error page.
- 2026-12-29 — **A client change moves the project's files** (D6 of the 2026-12-21 admin audit).
  Pack Lab was created with no client and given one in Admin; only the column changed, so every tool
  read an empty folder and the purge refused. `projectMove.ts` `moveProjectToClient` (Admin ›
  Projects, now behind a confirmation, and the desktop sync): copies `<client>/<project>/` under the
  key and deploy locks, re-basing the JSON as a duplicate does; changes the column and the rows that
  carry the client (`perf_reports`, `perf_builds`, `info_shot_jobs`, `director_runs`); re-bases the
  components in place; deletes only originals whose copy is of the bytes still there. Refused, with
  nothing moved: the project is open in a tool (Postgres leases, and Atlas / Sheet Maker's in R2) or
  rendering, another project of the client or a shared doc draws its files, or the target folder
  already has files.
  - **Purge** also takes the project's folder under another client, left by the old behaviour; a
    folder that is no client's, or holds only `director/`, still refuses.
  - **Not covered:** a publish that commits its pointer after its assemble writes it to the old
    folder if the client changed in between; references from another client's project are not looked
    for; a launcher restart between the column change and the delete leaves the originals (the
    project works; components may still name them) and nothing resumes it.
  - Guard: `check:project-move` (stand-in, or a migrated Postgres with `PROJECT_MOVE_DATABASE_URL`).
    Also run once through the real Admin page against a local Postgres and S3 stand-in, not live.
- 2026-12-21 — **Admin page actions audited** (PR-02;
  [report](../reports/2026-12-21-admin-actions.md)). Gates, owner-only actions and the audit log
  are sound; five items fixed: a game card's URL is https or refused (Create game, Set URL);
  Delete client is refused while the client has a project, deleted ones too (this closes the
  `deleteClient` gap noted on 2026-10-07); an admin gets an expiry date only while another admin
  has none; a pod id is letters, digits, `-` and `_`, refused on save, dropped on read, and quoted
  in every RunPod call; a tool key must be an own key of `TOOLS`. Left: D6 (done 2026-12-29); the last-admin guard is not atomic
  (D7); an unknown user id is answered as done (D8). `check:admin-guards`.
- 2026-12-21 — **Pipeline Changes, merge runs and fix runs audited** (PR-02;
  [report](../reports/2026-12-21-pipeline-changes-and-runs.md)). Sound; four low items fixed:
  Mark ready for review refuses what is not a pipeline change (a fork, a Director game), as every
  other action does; an approval counts only while its approver holds the tool and
  `pipelineMerge`; a GitHub key list with no usable key keeps the OIDC keys there were; a
  rollback's reason, title and names are written to the revert pull request without live `@` and
  `#` (`pipelineText.ts`). Left: pin the job token's `repository_id` (P5), name who pressed Update
  from main and Mark ready (P6). `check:pipeline-changes`, `check:bug-fix-runs`.
- 2026-12-21 — **A per-project build token** (PR-02; permissions audit 2026-12-18, A4, owner
  decision 20 Dec: yes). The portal half. `GET /api/launcher/deploy-token?project=<key>` answers
  the build token of that one project to a publisher who can open it (403 otherwise); the token is
  an HMAC of the deploy token and the project key (`buildToken.ts`, nothing stored, retired by a
  deploy-token rotation). Every build endpoint takes it for that project and refuses it for any
  other: `/api/deploy`, the exports, `symbol-defaults`, the game-config, localization and win-text
  bake reads and `publish-check` through `requireBuildToken` (which replaces
  `requireDeployToken`), and the layout doc, runtime and path-form file routes through
  `projectReadClient`. The public read token still opens none of the export or bake routes. Gate:
  `check:project-build-token` (191 checks), plus the query form in `check:deploy-read`.
  - **Not changed yet:** without `?project=` the endpoint still answers the studio-wide token,
    because the desktop launcher in the field asks that way. **Next:** the desktop launcher asks
    per project (`invisible-launcher`, `_fetch_deploy_token`), then the plain form becomes
    admin-only (the Key Vault reads it as an admin). Until both land, A4 is open.
  - One build token per project cannot be revoked on its own; rotating the deploy token is the
    revoke.
- 2026-12-21 — **Lease internals audited** (PR-02; the piece the 2026-12-18 audit left out).
  Report: [2026-12-21-lease-internals](../reports/2026-12-21-lease-internals.md). `/api/lease` and
  `lease.ts` were found sound: the gate holds for all four actions, and take, renew, release and
  take over are each one conditional statement on the database's clock.
  - **Changed:** a lease `docKey` over 512 characters is a 400 (it was the one part of the key
    nothing bounded; `check:lease-scope`, which also pins that a refusal never carries the
    holder's session id).
  - **New gate `check:lease-internals`:** the pure predicates and the Python twin's timings,
    record fields and expiry edges, always; with `DATABASE_URL` set to a throwaway Postgres, the
    real `lease.ts` over the migrations (one winner of 24 racing acquires, no renewal or release
    after a takeover, expiry). CI has no database and runs the first half.
  - **Python twin:** three fixes in `iw_common/lease.py`, in [atlas-maker](atlas-maker.md).
  - **Still open (report rows L5 to L9):** a holder is a login session, not a tab (code task after
    one owner choice: should a person's own second tab be read-only); a forced Game Config save
    replaces blocks its author cannot see (owner decision); `_leases/` objects are writable
    through the file browser (same decision as C6); the Python release is not one conditional
    delete; a page restored from the back/forward cache holds no lease; nothing deletes
    long-expired `doc_leases` rows.
- 2026-12-21 — **The low items of the permissions audit** (2026-12-18: A7, A8, A9, four of C5, and
  C6 read). One gate for all of it, over the real handlers: `check:audit-low-items` (85 checks,
  each fix mutation-checked); the shader delete is in `check:shader-pipeline`.
  - **Bulk republish (A7).** There is one job for the studio. Every answer that carries it is now
    cut to the caller: the games of projects they can open, the counts from those, the rest as
    `hidden`; an admin sees all. `DELETE` is a 403 unless the caller started the run or is an
    admin, and the page offers **Stop after this game** to those only.
  - **Game Maker's publish actions need the Game Maker tool (A8).** `api/game-maker/{publish,
    publish-all,rollback,partner,partner-share}` gate on `canPublishFromGameMaker`
    (`$lib/server/gameMakerAccess.ts`): the `gameMaker` tool and `gamePublish`. A publisher whose
    Game Maker was revoked is refused. The only caller of these routes is the Game Maker page;
    the desktop publish chain (`/api/launcher/*`) needs no tool and is unchanged.
  - **`adminPanel` is per role everywhere (A9).** `roleHasCapability` ignores a per-user row for
    it, which is what `requireAdminPanel` already did and what Admin › Users enforces
    (`USER_CAPABILITIES`). The layout's `canAdmin` and Game Maker's cache-purge link now match the
    gate. No one gains or loses the panel.
  - **Lost updates (C5).** A custom game kind is replaced only as the version the author
    confirmed: the 409 carries the stored `etag`, the confirm sends it back as `baseEtag`, and a
    kind saved again meanwhile asks again (`overwrite: true` is gone). The Rigger's module set is
    written under `If-Match` of the `template.json` the request read (409 "Apply the module choice
    again"). A shader delete needs `baseEtag` or `force` like `api/fx/delete`; list rows carry the
    stored `etag` of the project's own graphs, and a 409 asks "Delete anyway?".
  - **File browser (C6).** Upload over an existing name is intended. A move or rename onto an
    existing key is now a 409 that changes nothing (detail: [ftp-browser](ftp-browser.md)).
  - **Still open:** whether the file browser should refuse writes into the tools' doc folders
    (C6, owner decision; in the report's row). The Atlas blueprint publish and rescan blind
    writes (C5) were fixed the same day: [atlas-maker](atlas-maker.md).
- 2026-12-20 — **Writing or deleting a studio-shared library needs `componentPublish`**
  (permissions audit 2026-12-18, A5; owner decision 20 Dec 2026: the existing capability, default
  holders). Editor templates and custom kinds, the Rigger's rig, animation and rig-template
  libraries and the Flow function library took the tool grant alone, where shared components,
  fonts, shaders and timelines already needed a publish capability. Their nine write and delete
  routes (`api/editor/template` and `api/editor/kind` POST, `api/rigger/{rigs,animations,templates}/{save,delete}`,
  `api/flow-v2/library/save`) now call `requireSharedLibraryWrite`
  (`$lib/server/sharedLibraryAccess.ts`) after the tool gate and before the body is read: 403
  "Your role cannot change <library> — ask an admin." Reads and lists are unchanged.
  `canPublishSharedTimeline` reads the same helper. The capability's name in the role matrix is
  now "Publish shared components & libraries".
  - **Behaviour change:** every non-admin role can no longer save or delete shared editor
    templates, kinds, library rigs and animations, rig templates or Flow functions until an admin
    grants `componentPublish` to the role in /admin → Roles. Project work is not affected: none of
    these is written by a project save or an autosave of project work.
  - **What a user without it sees:** `/editor` — **Save template** disabled with the reason, **⧉
    Save as new game kind…** not in the **⋯** menu. Rigger — **📤**, **📦 Save rig to library** and
    **📐 Save as template** disabled with the reason, no **🗑** in the three libraries (the launcher
    passes `sharedWrite=0` on the redirect; a link without the parameter keeps the controls and
    gets the route's 403). `/flow-v2` — **⤵ Collapse** disabled (▣ Group still folds nodes in the
    flow), a function body opens read-only, no rename and no **✕**; a 403 on the library autosave
    (the capability revoked mid-session) is said once in the pill and stops the autosave.
  - Gate: `check:shared-library-gate` (57 checks over the real routes and the real `gate`: per
    route 401, the tool's 403, the capability's 403 with nothing written, deleted or catalogued,
    and success for a granted role and for admin; removing any one of the nine gate lines fails
    2). `check:rigger-writes`' caller now holds the capability.
  - **Not covered:** the three pages were not opened in a browser as a user without the
    capability. Other `_shared/` writers were left as they are: Game Maker's import promotes rig
    bundles to `_shared/spines/imported/…` under the `gameMaker` tool.
- 2026-12-20 — **Art borrowed from a sibling project is readable only by a user who can open that
  project** (permissions audit 2026-12-18, A6; owner decision 19 Dec 2026: a one-project user reads
  shared art, not a sibling project's). The Scene Editor's art scope (`projectArtScope.ts`) let any
  user of a project read an atlas of another project of the same client once a layout or a placed
  shared def named it. The scope is still the project's, but `isProjectArtAllowed` /
  `assertProjectArt` now take the reader and allow a borrowed key only inside a project
  `accessibleProjects` gives them: admins and users granted the whole client see no change.
  - **What a one-project user sees:** a shared def whose art lives in a project they cannot open
    draws as a grey placeholder in the editor, FX, Rigger and Flipbook. The game is not affected:
    the export copies the atlas and is not bound to a reader. To show such art to everyone, bind
    the def to a sheet in the shared library (`_shared/sheets/`), which every user reads.
  - Callers: `/api/editor/asset`, `/api/editor/regions`, `/api/rigger/from-sheet/preview`,
    `resolveClipFrame` (`/api/rigger/from-frame`).
  - Gate: `check:art-scope` §3b (7 checks, pure) and §6b (2 checks over the real scope; the first
    fails without the reader check).
  - **Not covered:** not run in a browser with a one-project account.
- 2026-12-19 — **Deleting a component, a Flipbook clip or a cinematic needs the version you saw,
  and keeps a backup** (permissions audit 2026-12-18, C2). The three deletes had no precondition
  and kept nothing, so a stale list plus a confirm removed a colleague's newer save. Each now
  follows `api/fx/delete`: `baseEtag` (the version the caller holds) or `force` is required (400
  without); a version someone saved over answers 409 `conflict` and deletes nothing, and the tool
  asks "Delete anyway?"; the deleted doc is copied to its own backup folder first
  (`deleteDocWithBackup`): `clip-backups/<id>/`, `cinematic-backups/<id>/`,
  `editor/<project>/component-backups/<id>/` or `_shared/editor-component-backups/<id>/`.
  `flipbook/delete` and `cinematics/delete` now require `projectKey` and refuse another project's
  tab (`scopeMismatch`, 400 when absent); `/flipbook` and `/rigger` did not send it. A component
  delete keeps its access-checked `?project=` and takes `baseEtag` / `force=1` in the query. A
  Scene Editor-only cinematic delete is pinned to the version its host check read, which closes
  the window noted in that route. **Component snapshots:** the `<id>.v<N>.json` files move beside
  the backup (`<backup id>/v<N>.json`) rather than stay, because a component re-created under the
  id would 409 forever on a kept snapshot of the same number; a failed snapshot listing now fails
  the delete (502) where it used to leave the snapshots behind. Project duplicate skips the three
  new folders. Gate: `check:delete-guards` (59 checks; 45 fail with the fix reverted). **Open:**
  no tool lists or restores these backups yet (FX has Deleted effects; these are only files in
  R2), the snapshot folders are not pruned (a delete moves them, it adds none), and a delete of a
  row whose version the tab never loaded still sends `force`, as FX does. Not run in two browsers
  or against real R2.
- 2026-12-19 — **Four publish and runtime fixes from the stability audit**
  ([report](../reports/2026-12-18-runtime-and-publish-stability.md) §3, P2, P3, P5, P6). ⏳
  Fixture-checked; nothing here has run on the deployed services.
  - **P2: online Publish reports art that will not ship.** `publishGame` read the stranded rigs
    only. Its result now carries `regionsMissing` (`editorArt.missing` + `symbols.index.missing`,
    never blocking, a note under the card) and `clipMissing`. A flipbook clip short of frames is
    refused (`clip-missing`) after the assemble and before the snapshot is staged, as the desktop
    bake refuses it; only the owner role may push past it (`allowClipMissing`, the same rule as
    `invalid-flow`). A bulk republish reports such a game as *skipped*.
  - **P3: a lost snapshot is a 502 for players, never live authoring data.**
    `/api/editor/runtime` fell through to the live assemble when the published pointer named a
    snapshot whose `runtime.json` could not be read. It now answers 502 `no-store` for that, and
    for a pointer that exists but does not parse (`publishedPointerExists`, as
    `gameServerConfig.ts` treats it). No pointer at all is still `live-fallback`; authoring boots
    are unchanged. Repair is a republish or a rollback to a retained version.
  - **P5: a publish that fails after registering the game puts the registration back.** The
    manifest entry and the game row are captured before they are written and restored when a later
    step throws (removed, for a first publish: `restoreTestServerGame`). A failed restore is logged
    and never replaces the original error. The catch re-reads the pointer first (`livePointer`): a
    commit that landed and lost only its answer keeps its snapshot and its registration, where the
    old catch deleted the snapshot players had just been switched to.
  - **P6: `releases.json` is written as a compare-and-swap.** `updateHistory`
    (`scripts/lib/runtime-releases.mjs`) replaces `writeHistory`: `If-Match` on the etag read
    (`If-None-Match` for the first write), re-read and re-applied on a lost race, six attempts,
    for the release's own entry, `promote`'s `promotedAt` and `prune`.
  - Gates (existing ones extended, so `check:all` already runs them): `check:online-publish` (20
    checks; 3 fail without P2, 4 without P5's restore, 1 without its pointer re-read),
    `check:published-runtime` (43; 3 fail without P3), `scripts/lib/runtime-releases.fixture.ts`
    (14; 6 fail without P6).
- 2026-12-19 — **A relayed desktop publish goes live in one write** (stability audit P1). The relay
  (`api/launcher/game-upload`) wrote each file straight into the folder players were served from,
  and the test server re-reads every game on any `/refresh`, so a game was served half new for as
  long as its upload ran, and for good when the line dropped. Now a PUT is held in the publisher's
  own upload folder; the commit assembles a new version folder by R2-side copy (the uploads plus the
  live files the build did not change), checks it, and names it in the game's `games.json` entry
  (`bundleVersion`) — the same switch a runtime release makes with `current.json`. Layout and rules:
  the header of `$lib/server/gameBundleRelay.ts`.
  - **No publisher changes:** the PUT / POST / GET calls and answers are the ones desktop launcher
    v1.0.56+ already makes (the commit answer gains `version`), so every installed desktop gets
    this on the portal's deploy. A commit may carry `digests` (`rel → MD5`) and then every file is
    checked by content; `publish-game-via-portal.mjs` sends them, the desktop launcher does not yet.
  - **A game published in place keeps being served from `test_server/<key>/`** until its next
    relayed publish, and that folder is never written or deleted by the relay afterwards.
  - **Kept in R2:** the live version and the one that was live before it; older ones are deleted at
    the next commit once they are an hour old.
  - **Two people publishing one game** each assemble a whole build; the later commit is the one
    live (the manifest write is the existing compare-and-swap).
  - `hasOwnBuiltBundle` also counts a version folder, so the online Game Maker still refuses a key
    whose only build is versioned. `publish-game-bundle.mjs` (direct to R2, in place) clears
    `bundleVersion` so its build is the one served.
  - Gates: `check:game-bundle-versions` (35 checks, in-memory R2) and the test server's
    `check:test-server-bundle-versions` (10 checks, the real server).
  - **Not covered:** the desktop launcher's direct-to-R2 opt-in still uploads in place.
- 2026-12-19 — **A desktop publish is held to the caller's projects, not just `gamePublish`.**
  The three publish routes checked the capability alone (permissions audit 2026-12-18, A2 + A3), so
  a non-admin granted it could re-home or rename any project, create clients, and replace, prune,
  list or re-point any game by its key. Now, for everyone but an admin (unchanged):
  `POST /api/launcher/projects` updates only a project the caller can access and leaves it under
  its client, creates only under a client the caller holds a grant for (or unassigned), and never
  creates the client; `register-game` and `game-upload` (PUT, POST, GET `?key=`) refuse a key whose
  card is scoped to a project the caller cannot access. Each refusal is a 403 before any write
  (`$lib/server/publishAccess.ts`, decisions in `accessRules.ts`). Gate: `check:publish-access`
  (61 checks; 23 fail without the route calls). Not bound: a key with no card yet, and a global
  card (no project). This was owed before open item 1's grant; the deploy token's scope (A4) is
  still the owner's decision.
- 2026-12-18 — **The Storybook gallery listing is scoped to the caller's projects.**
  `GET /api/editor/components/all` gated on the `editor` tool alone and returned every project's
  authored components, across clients. `listAllComponents` now takes the caller's reach
  (`accessibleProjects`, on the stored `r2Slug` segment; every project for an admin) and never reads a
  project outside it. Gate: `check:components-all-scope` (7 checks; 4 fail without the filter). Found
  by the permissions and multi-user audit, whose other findings are open:
  [report](../reports/2026-12-18-permissions-and-multi-user.md).
- 2026-12-17 — **Admin → Desktop builds: remove a deleted project's leftover entry.** Deleting a
  project does not take its online game off the Invisible Test Server, and Remove refused every
  shared-runtime entry, so `borut-pots-sample` (project long deleted) stayed on the book mock and
  kept the Book-of census from reading clear for Phase 7. The Desktop builds card now also lists the
  shared-runtime entries whose project is not among the live projects (`listOrphanedRuntimeGames`,
  pill **project deleted**), each with the same two-click Remove. `removeTestServerGame` takes a
  `projectIsLive` check, so it removes such an entry and still refuses one whose project exists; the
  action asks `listProjects()` at submit time. Gate: `check:remove-test-server-game` (orphan cases
  added).
- 2026-12-17 — **Admin → Desktop builds: Remove from test server.** A two-click button per row takes
  a desktop build off the Invisible Test Server (manifest entry, portal card, then a refresh). Built
  to retire `bookofborut`, the last build on the book mock, so book-feature Phase 7 can drop it.
  `removeTestServerGame` deletes through `patchTestServerGame`'s CAS (a `null` patch now deletes)
  and refuses a shared-runtime entry, an unknown key and a build republished since the page loaded.
  The bundle files stay in R2. Gate: `check:remove-test-server-game`. The table-capable note now
  says desktop launcher v1.0.69 stamps a build on ☁ Publish itself.
- 2026-12-07 — **Home: a partner card per game set up on a partner.** Beside a game's card, the Games grid
  shows a second card (tag **partner**, _On 2complex as game 8_) that opens
  `/api/partner-session?key=…` like Game Maker's ▶ Partner (published snapshot, picked
  language/currency). Built from `partnerButtons` in `$lib/partnerLaunch`, so the two cannot drift.
  Only the active project's games, as for the rest of the grid. Game Config shows the same setting
  read-only ([status/game-config](game-config.md)).
- 2026-12-03 — **Admin → ComfyUI R&D pod fleet: Migrate and Re-link.** A per-row Migrate moves a
  stopped pod to a machine with a free GPU and keeps the fleet entry; Re-link adopts a pod migrated
  in the RunPod console. Detail, and the live verification still owed, in
  [status/comfyui](comfyui.md) (2026-12-03, open item 20).
- 2026-11-29 — **Ask the AI says why it failed.** An expired `ANTHROPIC_API_KEY` showed only "The
  AI could not answer just now". `askAiFailure` maps the Anthropic SDK's error (HTTP status, or the
  body's `type` for an error mid-answer) to the cause and who fixes it; the Atlas / Sheet Maker
  relay passes it through unchanged. Gate: `check:ask-ai-failure` (15 cases).
- 2026-11-29 — **Ask the AI: dictate with the mic, answers read aloud.** 🎤 next to Send fills the
  question box from the browser's speech recognition as you speak (you edit, then send); 🔊 on each
  answer reads it with the browser's voice, and an answer to a dictated question is read by itself.
  Both copies: `$lib/AskAiPanel.svelte` and `iw_common/ask_ai.js` (→ `static/shared/ask-ai.js` for
  the Rigger), so Atlas / Sheet Maker / Rigger have it too. Verified in headless Chromium against
  stubbed recognition + synthesis; not yet tried on a real mic. Guide: § Ask the AI.
- 2026-11-25 — **Invisible Model Viewer is offered only to a 3D game; the home grid's "new" tags
  are gone.** The `(app)` layout drops `models` from the manifest unless the project is arcade AND
  its Game Config has `arcade.world3d` (`server/view3d.ts` `cachedProjectIsView3d`, 30 s, cleared
  by a Game Config save); a direct `/models` link on a 2D arcade project gets the "is for 3D games"
  notice, so the page's own "no 3D world yet" note went. The home cards no longer render `isNew`
  (static flags that never expired); Admin › Roles still tags new tools so they get granted.
- 2026-11-25 — **The engine pill's "Release pending · N ahead" no longer cries wolf.** It compared
  `main` against the commit the live `lines` bundle was BUILT at, so every arcade/Salmons engine
  merge since (which the release job skips for `lines` as byte-identical) kept it amber, and N was
  GitHub's `ahead_by` — every commit, launcher and docs included (43 on 2026-11-25, 28 of them
  `launcher(rigger)`). Now a skip-unchanged run stamps `checkedCommit` onto `release.json`
  (`publish-runtime-bundle.mjs --unchanged`, compare-and-swap, only onto the live release's stamp)
  and `engineSource.ts` compares from it; N counts only commits touching `apps/lines/` or
  `packages/` (two path-filtered commit listings, intersected with the compare range). The pill
  clears on the next engine merge's release run.
- 2026-11-24 — **Every game card of an online game names its game server.** A card registered by
  the desktop launcher's ☁ Publish (`register-game`, e.g. `salmonsbuild`) stored a URL with no
  `rooms_url`, so the online runtime stopped before joining a room. The home grid and Game Maker
  hand out `onlineLaunch.ts` `gameServerLink` (the home through `$lib/server/gameLinks.ts`
  `withGameServerLinks`, Game Maker from the config its row already reads): per card, its project's
  config (template fallback included); an online one gets `rooms_url` = `GAME_SERVER_URL` (a stale
  or empty one replaced, never doubled, the fragment kept) and `rooms_game` = its project when the
  link names no project;
  it is refused on the card, in red, with the reason when the launcher has no usable address or the
  project has no PUBLISHED online config (the game server deals a room from that, not from the
  build). Any other card is returned exactly as stored. Built at display, so existing cards need no
  repair. Not changed: `register-game` (stores what it is sent), Director's run page (its links come
  from the online publish, which writes `rooms_url`), partner and share links (no arcade game is on
  a partner), and 📦 Deliver (refuses every arcade game). Lesson in
  [lessons/game-maker.md](../knowledge/lessons/game-maker.md). Proof: `check:online-publish` (+5
  checks), `online-play.mjs` 20 / 20. Edge left as is: a project whose live config is online but
  whose published one is not shows the refusal in Game Maker too, hiding a Play ↗ that would
  open the offline published game.
- 2026-11-18 — **Doc backups reach FX, Localization and Win Text.** `docBackups.ts` now covers
  every whole-doc save: new stems `fx` (`fx-backups/<id>/`), `strings`
  (`localization/backups/`) and `win-text` (`win-text/backups/`), each with a History route and a
  clock `IconButton` (new `history` glyph) opening `DocHistoryModal`. Detail in
  [fx.md](fx.md), [localization.md](localization.md) and [win-text.md](win-text.md).
  `scripts/backup/iwbackup.py` needs no change: it is include-by-default and none of the three
  folders is a derived dir, so the nightly archive carries them as docs, like the older backups.
- 2026-11-13 — **No-login partner share links.** Game Maker's **Share link…** (beside ▶ Partner;
  `gamePublish` + project access + a partner launch this launcher can mint on, the ▶ Partner rule;
  disabled until published) makes a `/play/<token>` link that lives 1, 7 or 30 days (default 7),
  lists the project's live links (maker, expiry, last opened, opens) and revokes them
  (`/api/game-maker/partner-share` GET/POST/DELETE; only POST needs the partner launch, so a link
  stays listable and revocable). Clearing the partner game (`POST /api/game-maker/partner`, empty
  id) revokes all the project's live links, so none wakes up for the next partner game set. Storage: `partner_share_links` (migration
  `0040_partner_share_links`); the token is 32 CSPRNG bytes, base64url, stored as SHA-256 only (the
  session-cookie pattern), shown once. The public route needs no login: GET peeks and answers a page
  that POSTs itself back (a chat link preview spends nothing), POST spends one open and mints a
  FRESH partner session through `launchOnPartner` (`$lib/server/partnerSessionLaunch.ts`, now also
  the whole of `/api/partner-session`'s minting) with an EMPTY query and the stored partner launch
  required — no env-default fallback, and nothing the holder adds reaches the launch. Sessions play
  as the link's own pool slot (`share-<id>`). Rate limit: 5 opens a minute per link, checked and
  spent by ONE conditional UPDATE (429 + Retry-After). Unknown 404, revoked / expired 410, and a
  failed mint each answer a plain page (`partnerSharePage`) that names no launcher-side fix;
  `PARTNER_RGS` reaches no page, redirect or log, and logs name the link id, never its token. Gate:
  `check:partner-share` (79: create, GET-no-mint, fresh mint per open, redirect shape, no secret,
  query ignored, expiry, revoke, unknown/malformed, rate limit + the single-statement claim, a
  project with no partner launch (still listable + revocable), clearing revokes, the API gate, the card gating, `/api/partner-session` unchanged).
- 2026-11-13 — **A desktop ☁ Publish / 📦 Deliver bakes on past draft sounds, with a warning.**
  The owner ships drafts (the whole change: [game-maker.md](game-maker.md), 2026-11-13).
  `runPublishChecks` now returns `warnings[]` beside `failed[]`, same item shape (`overridable`
  false: nothing to lift), and drafts go there, so they never turn `ok` false. The draft reason
  reads *The game ships N sounds still marked draft.* `scripts/lib/publishCheck.mjs` carries
  `warnings` into the verdict and `publish-check.json`, the bake logs them (*⚠ publish checks:
  shipping with a warning*) and goes on, and `build-breakdown.mjs` shows *Shipped with
  publish-check warnings*. A build with only warnings reports `passed`, not `overridden`.
  `IE_PUBLISH_ANYWAY` still lifts `invalid-flow` and the fail-closed unreachable case; an old
  `IE_PUBLISH_ANYWAY=unapproved-sounds` names no failure, so it lifts nothing and stops nothing.
  A portal not yet on this change still answers drafts as a failure, so a build refuses them until
  the launcher deploys.
- 2026-11-12 — **A desktop ☁ Publish / 📦 Deliver runs the online Publish's checks.** The desktop
  path (`game-upload`, `register-game`, the bake) never ran the sound gate, so a desktop build
  shipped draft sounds the online Publish refuses (overlay-buffaloduel: 15).
  - **Portal:** `publishChecks.ts` `runPublishChecks(project)` calls the gates `publishGame.ts`
    runs before it builds (`checkSoundsForPublish`; `checkFlowV2ForPublish` + `flowGateRefusal`;
    `unplayableFamilyMessage`) and returns every failure as `{ id, reason, items, fixIn,
    overridable }`, the ids being the online refusal reasons. `publishGame.ts` is unchanged, so a
    gate change reaches both paths. `GET /api/launcher/publish-check?project=` answers a
    publisher's session (`gamePublish` + `canAccessProject`, as `register-game`) or the deploy
    token `?k=` (the bake's; the key resolves as `/api/editor/doc` resolves it). A route of its
    own, not a `game-upload` field: that one takes the game key (`<project>build`), writes R2 and
    takes no deploy token.
  - **Build:** `bake-editor-doc.mjs` asks right after the doc fetch, before any export writes
    `deploy/` and before the compile (`scripts/lib/publishCheck.mjs`). Only a bake with a token
    asks, which is a ☁ Publish or 📦 Deliver: `apps/lines`, CI and the current-games harness never
    bake with one, and a dry run skips it. A failure stops the bake (exit 1) with each reason and
    where to fix it, writes the refusal to `IE_BUILD_REFUSAL_JSON` (one finding keeps its gate id,
    several are `publish-checks`) and the verdict to `publish-check.json` in
    `IE_BUILD_REPORT_DIR`; `build-breakdown.mjs` shows a build shipped past them.
  - **Override:** `IE_PUBLISH_ANYWAY=1` / `--publish-anyway` lifts every finding that has one
    (draft sounds, flow errors), `=<id>,<id>` only those; `ALLOW_INVALID_FLOW=1` still lifts the
    flow, and the bake passes a flow lift on to the flow export. A flow of another kind and a family
    the runtime cannot play have none.
  - **A check the portal does not answer stops the build** (`publish-check-unreachable`), as the
    doc fetch and the pull stop a build that has a token: a network error, a 5xx after the bake's
    retries, a portal without the route (404, e.g. mid-deploy) or an answer with no verdict. Only
    `IE_PUBLISH_ANYWAY=1` ships past it, recorded as `unchecked`.
  - **Impact** (real `runPublishChecks` over every R2 project, read-only, after #1647): of the
    projects with a desktop build on the test server, these now stop: overlay-buffaloduel (15 draft
    sounds), overlay-wallstreet2, overlay-wishworld, commonoverlayproject (3 each), test6 (2),
    bookofborutremake (1). overlay-wallstreet and rocketreskintest1 (3 each) would on their first.
    bookofborut's flow (16 errors) was already refused by the bake's flow export; it now stops
    before the exports.
  - **Gate:** `check:desktop-publish-checks` (Lint): the route's refusals and auth, the real bake
    against it, the breakdown, 13 planted mutants. The three gates that drive the bake against a
    fake portal (`check-build-provenance`, `check-exporter-registry`, `check-shader-pipeline`)
    answer the new route. The app's side is open item 9.
- 2026-11-12 — **A desktop build no longer pulls the exports' own records, and the build breakdown
  says what is never loaded.** Engine side and measurements: [status/engine.md](engine.md)
  (2026-11-12, "A desktop build and a delivery ship only what the game loads").
  - **The pull** (`pull-project-assets.mjs`, rules in `lib/assetReachability.mjs`) skips what the
    exports write for themselves: KTX2 encode records (`isEncoderRecord`: `_pages/<hash>.meta.json`,
    `editor-fonts/<font>/<font>.meta.json`, `*.ktx2.meta.json`) and the `_boot/` files the splash
    index does not name (`bootSplashFiles`: the rig export's KTX2 twin atlas and page, which
    `LoaderRig` never selects). An unreadable `boot.json` or atlas keeps all of `_boot/`. A local
    copy is pruned with the other stale generated files; `pull.json` lists them as `byproducts`.
    `overlay_buffaloduel`: 39 files, 141 KB.
  - **The breakdown** (`scripts/lib/build-breakdown.mjs`): "Shipped but never loaded" follows loads
    from the bundle, the boot and the code (a page only a never-loaded descriptor names is never
    loaded; each file row carries `loaded`, and the Files filter is **Never loaded only**). Uses
    credit a sheet's frames and `<sheet>::<frame>` refs and a sound inside a `sfx:`/`music:` cue
    (it listed 7 drawn sheets and a played sound as never named). Atlas, sheet and index texts under
    4 KB that match another are "Identical small descriptors", not "Same bytes shipped twice" (22 of
    the 23). Clips are Game data and a root `favicon.svg` Other, not Coded game art. Two new
    left-out steps: "Exported art the game never loads" (`stock.json` `art`) and "Export records no
    game reads". Art the build left out on purpose is not "Referenced but not shipped". A font's
    `ktx2DescriptorFile` counts as its file.
  - Gates: `check-pull-reachability.mjs` 52, `check-build-breakdown-desktop.mjs` 46, each new rule
    with a planted mutant. Guide: [tools/invisible-launcher.md](../tools/invisible-launcher.md).
- 2026-11-12 — **Saving a partner launch for a project that is gone answers 404.**
  `setPartnerLaunch` now `.returning()`s and reports whether a row changed, so a project deleted or
  renamed between `POST /api/game-maker/partner`'s access check and its UPDATE is refused (404,
  "reload Game Maker") instead of answering `{ok:true}` and logging a save that never happened. The
  plain-segment regex is now one export, `SEGMENT_RE` in `$lib/partnerLaunch`, reused by Game
  Maker's `latestDelivery`, `/api/partner-session` and `partnerDelivery.ts` (was `ALIAS_RE`). Gate:
  `check:partner-launch` pins the zero-rows → 404 path (a source pin; the UPDATE needs a DB).
- 2026-11-12 — **More pages get KTX2 twins: the floor is a 256×256 page and bitmap fonts get
  them.** `ktx2Dimensions.ts` `MIN_ENCODE_PIXELS` 1 Mpix → 65,536 px (a twin-less page is re-tried
  on every assemble, so the next one encodes them; no revision bump); `fontExport.ts` encodes each
  bitmap font page padded to whole blocks (`encodePageToKtx2(…, { pad: true })`,
  `ktx2Descriptors.ts`) and writes `<descriptor>.ktx2.<ext>`, recorded as `ktx2DescriptorFile`,
  content-cached per page. Both under `KTX2_ENCODE`. Guards: `check:ktx2-alignment` (§7–8),
  `check:font-ktx2`. Why and the measurements: [engine](engine.md) Recent changes, same date.
- 2026-11-12 — **A project can name its partner player.** The partner banned the pooled `player4`
  and asked us to use another one; the pool lives in the `PARTNER_RGS` secret, so changing it was an
  owner-only Railway edit that also reshuffles every user. Now `PartnerLaunch.player` (optional, one
  plain segment, in the existing `projects.partner_launch` jsonb — no migration) is set as
  **Partner player** in Game Maker's Partner… dialog, and `&player=` on `/api/partner-session`
  overrides it for one launch (query > stored, same-profile only > pool). A malformed `?player=` is
  refused rather than falling back to the banned pool player. The banned/unknown-player refusal page
  now names this fix. Gate: `check:partner-launch` (stored/query/other-profile/bad-value resolution,
  the id reaching `remote_id`, form parsing).
- 2026-11-12 — **Descriptions are tooltips in every launcher tool (CLAUDE.md hard rule 10).** The
  shared pieces live in `src/lib/ui/`: `SectionCard` (foldable card, `scope` namespaces the stored
  folds, `info` snippet = header tooltip), `InfoTip` (ⓘ + optional label; the tip is
  `position: fixed`, placed against the viewport on hover/focus so scrolling side panels cannot clip
  it, flips above when there is no room, stays open while focus is inside it) and `IconButton`.
  About 260 description paragraphs moved into InfoTips across FX, Scene Editor panels, Flow, Shader
  Graph, Symbols, Flipbook, Win Text, Sound, Localization, Fonts, Characters, Cards, ComfyUI,
  Director, Admin, Game Maker and Bug Reports; status text (warnings, empty states, "add X first",
  counts) stays inline. Not covered: the static Rigger / Rig Viewer pages and the Python Atlas /
  Sheet tools. Lesson filed: Prettier strips generics in Svelte markup
  (`docs/knowledge/lessons/launcher.md`).

- 2026-11-11 — **A project's partner launch is one field on its Game Maker card.** **Partner…**
  stores the partner's game ID (plus the `PARTNER_RGS` profile, written explicitly even when it was
  the only one, and an optional delivery alias) on the project row: `projects.partner_launch`
  (migration `0039_partner_launch`, sparse — null changes nothing), set through
  `POST /api/game-maker/partner` behind the Publish gate (`gamePublish` + project access). With it
  set the card shows **▶ Partner** (`/api/partner-session?key=…`, disabled until published) and
  **▶ Partner page** (`&on=partner`, disabled until a sealed delivery exists for the alias).
  `/api/partner-session` now takes `key` alone: the query beats the stored setting, which beats the
  env default (the only profile, and its `gameId`); a query naming another profile does not borrow
  the stored id (`$lib/partnerLaunch.ts` `resolvePartnerLaunch`). Refusals are an HTML page naming
  the cause and the fix (`$lib/server/partnerRefusal.ts` — banned player, unknown player, no game
  id, unconfigured partner, partner unreachable incl. the LaLiga block), `json=1` keeps `{ error }`.
  The partner's error text has our admin user and password blanked before it is shown
  (`withoutCredentials`). Only the profile KEYS of `PARTNER_RGS` reach the page. Gate:
  `check:partner-launch` (47). No prod data set: the owner enters `8` on Getting Hot's card.
- 2026-11-11 — **The build breakdown stops flagging loaded files as "never loaded", and no build
  ships `loader.gif`.** On overlay-buffaloduel v9, three of four "Shipped but never loaded" files were
  loaded: `audio/sounds.mp3` (named by `sounds.json` from the site root, `./assets/audio/…`) and the
  loading splash's `_boot/engine/R_InvisibleEngine.atlas` (named by `boot.json` from
  `static/assets/`). `scripts/lib/build-breakdown.mjs` resolved a data file's paths only from beside
  itself; it now tries the site root and `static/assets/` after that, as it already did for code. The
  fourth, `loader.gif` (77 KB), is the upstream SDK's old loader that `new-game.mjs` seeded into every
  repo: deleted from the six engine apps, and `pull-project-assets.mjs` removes a standalone game's
  copy before it builds (`RETIRED_SEED_FILES`, build-only; `pull.json` `retiredSeedFiles`). Still
  flagged, correctly: the splash's `.ktx2.atlas` (706 B), which the splash never reads. Guards:
  `check-build-breakdown-desktop.mjs`, `check-pull-reachability.mjs` (a mutant each).
- 2026-11-10 — **Desktop launcher v1.0.66: the art picker says which screen a build is for.**
  The owner found "Art: Auto / Full / Half" unclear, so it now reads **Build for: 🖥 All screens /
  🕹 Arcade 4K / 📱 Desktop & mobile** and sits on the card's top line (`invisible-launcher` #31).
  The values are unchanged.
- 2026-11-10 — **Desktop launcher v1.0.65: an Art picker on each project card** (Auto / Full /
  Half, `invisible-launcher` #30). Full or Half sets `IE_ART_TIER` for ☁ Publish and 📦 Deliver,
  so a one-screen build ships one art tier ([arcade-4k-builds](../design/arcade-4k-builds.md)
  "One-screen builds"); Auto changes nothing. Guide: [tools/invisible-launcher](../tools/invisible-launcher.md).
- 2026-11-10 — **A baked build ships the rigs only a cinematic casts** (was open item 9). The `art`
  exporter now seeds `exportEditorArt` with `cinematicRigNames` on a route call too, not only in the
  runtime pass: `exporters.ts`'s `authoredCinematics(clientKey, projectKey, pass)` returns the
  pass's shared load, or loads the project's own when there is no pass, and both `art` and
  `cinematics` read it. So `/api/editor/export/art` and the legacy `export-art` stub now list and
  write those rig bundles, and every standalone/desktop bake adds them to `editorArt.spines` and
  `deploy/editor-art/` — the first build of a project with such a cinematic grows by those bundles.
  Guard: `check:exporter-registry` §6 (68 checks, was 61): a rig placed in no scene but cast by a
  cinematic is listed and written by the route and the stub, listed by the pass, and registered by
  the bake; with the old unseeded entry 4 of them fail.
- 2026-11-10 — **The asset pull leaves the other art tier out of a pinned build**
  (`pull-project-assets.mjs --art-tier` / `IE_ART_TIER`, `scripts/lib/artTierPin.mjs`;
  [arcade-4k-builds](../design/arcade-4k-builds.md) "One-screen builds"). Pinned `half`, a full file
  with a half copy is never downloaded; pinned `full`, no `@half` file ships and a stale one is
  deleted. A dropped file a kept sheet or atlas names is fetched anyway; export `index.json` files
  do not count (they list every tier and are never loaded). `pull.json` gains
  `artTier.notPulled` with sizes. Guard: `check-art-tier-pin.mjs` (28 checks, two mutants caught).
- 2026-11-09 — **One exporter registry: an asset class is one entry, not three edits.** Rule 8 (every
  R2 asset class travels export → `deploy/` → bake → pull → register) was three hand-kept lists —
  `runtimeBundle.ts`'s step list, ten near-identical `api/editor/export-*` routes and ten copies of
  the fetch/retry/bail block in `bake-editor-doc.mjs`. Now: `$lib/server/exporters.ts` (`EXPORTERS`,
  `{ id, label, run, emptyResult }` + route messages, `body`, `gate`, `claimsPages`) is the list;
  `runtimeBundle.ts` runs every entry in one pass (`startExports`/`settleExports`, sharing the page
  store and cinematics as promises, `_pages/` pruned once the page claimers finish); ONE route
  `api/editor/export/[asset]` (`exportRoute.ts#handleExport`) serves them, the ten legacy
  `export-<id>` URLs are two-line stubs over it (game repos' older engine submodules still POST them;
  the desktop launcher only runs `bake:doc`); the bake loops `scripts/lib/bakeExports.mjs`
  (`{ asset, label, policy: required | optional | additive }`) through one `runExport`. Every
  exporter's write-then-prune is `DeployMirror` (`deployMirror.ts`: `put`/`putAll`/`copy`/`claim`/
  `commit`); `effectExport`, `sharedRigPromote` now write with bounded concurrency like the rest.
  The bake now calls `/api/editor/export/<id>`, so its "Could not reach" messages name that path.
  Diagnostics only: `Server-Timing`'s `effects` / `flipbooks` now span their rig-binding half too,
  and `art`/`symbols`/`cinematics` include the wait for the cinematics load and tiers they need;
  `fonts`, `sounds`, `flowV2`, `bootSplash` no longer wait for those. **Parity:** an A/B over a seeded
  in-memory R2 (old tree vs new) gave the same runtime bundle, final R2 state, R2 operations
  (content types included), legacy route status/body and promote result; the bake against a fake
  portal gave the same bundle bytes, exit code and log in 15 scenarios (rich, empty, dry run, flow
  409 ± override, 400/401/404 per policy, unparseable answers, a missing clip frame). Guards:
  `check:exporter-registry` (61: bake list = registry; `buildRuntimeBundle` runs each once; an
  un-authored project returns `emptyResult` from the pass and from `/api/editor/export/<id>`; every
  legacy stub answers the same; the bake POSTs each id and an empty answer adds no bundle section),
  `check:deploy-mirror` (18), `check:deploy-token-gate` (+ the registry route); both new checks
  mutant-tested (10 mutants). Source-grep guards that read the old `export-symbols` route
  (`check:flights`, `coin-label`, `tumble-pattern`, `respin-land`, `clear-reel`) now ask the real
  registry body (`scripts/lib/symbolsRouteBody.ts`); `check:page-store` and `check:shader-pipeline`
  read the registry; `check:build-provenance` fakes the new flow path; `check:game-server-config`
  finds routes that call `handleExport` and covers the new route. (`check:launcher-gates`' per-handler
  `?project=` scan no longer sees the stubs, which read no query; the gate now lives in
  `handleExport`, pinned behaviourally by `check:deploy-token-gate`.) How to add a class:
  [live-assets](../design/live-assets.md) §"Adding an asset class". Found, not changed: open item 9 (fixed 2026-11-10).
- 2026-11-09 — **One shared tool gate, body reader, conflict answer and project lookup for the API
  routes.** A review found helpers that existed but were re-typed per route. New
  `$lib/server/http.ts`: `requireTool(locals, tools, label)` (401 / 403 `Your role does not have
  access to <label>.`, any-of for a list), `requireToolGrants` + `userGrants` (tool and capability
  grants read once), `readJson` / `jsonBody` (moved from `director/api.ts`) / `jsonObjectOrNull` /
  `objectOrNull` / `parseBody(request, zodSchema)`. New `$lib/server/conflict.ts` (apart, so the
  gate does not load the R2 client): `conflictResponse(e, message)` / `conflictJson` /
  `conflictFailure` (the form-action `fail(409)`). New
  `$lib/server/projectLookup.ts`: `clientKeyOf(projectKey)` and `projectParam(url)`. New
  `requireAdminPanel(locals, 'page' | 'api', message?)` in `$lib/server/admin.ts`. Adopted: the
  eight per-tool gates (sound, symbols, editor, gameConfig, comfy, pipeline, rig, storybook) are
  one-line aliases; the six inline editor gates, game-maker add-on/duplicate/import, win-text and
  the lease use the shared gate; 29 routes read their body through `jsonObjectOrNull`, 17 through
  `readJson` with their own 400 message, the six Director routes through the shared `jsonBody`;
  every `ConflictError` → 409 (21 routes, doc-backup restore, Director refusals, the Rigger irig
  and library writes, the editor and localization save actions) through the conflict helpers;
  `clientKeyOf` at 28 sites and `projectParam` at 6; the three `adminPanel` copies (the `/admin`
  page, `api/admin/rigs`, `api/admin/project-footprint`) and `comfyAdmin` through
  `requireAdminPanel`. `launcherAuth.userHasTool` is gone (`userGrants`). Status codes and bodies
  are unchanged except: (1) `/comfyui/{nodes,start,stop,pod-image}` parse with `parseBody`, so a
  body that is not JSON is a 400 `Expected a JSON body.` (it was read as `{}` and refused for its
  first field) and a non-object one a 400 `Expected a JSON object.`; field refusals keep their
  messages; (2) a JSON body that is not an object (`null`, an array, a number) now reads as no body
  on the `jsonObjectOrNull` routes, and on `api/lease` and `api/sounds/file` a `null` body is a
  400 instead of a 500. Not moved, on purpose: the `api/editor/export-*` routes, `runtimeBundle.ts`
  and `api/editor/runtime` (another change is reworking them), the desktop/game-maker JSON-envelope
  bodies (`{ error }` with `no-store`, a different 400 shape than `error()`), and the typed-cast
  bodies (fonts, files, rigs upload) whose migration means writing a schema. Guard:
  `check:http-helpers` (35, every helper; mutant-tested); `check:launcher-gates` now also reads
  `projectParam(` as a project read and pins the lease on `userGrants` + `clientKeyOf`.
- 2026-11-09 — **Login throttle counts a parallel burst; owner-only admin secrets; admin audit
  log.** Three findings from a code review. (1) `loginThrottle.ts` read a scope's count, added one
  in JS and wrote it back, so N parallel bad logins counted as about one; `countFailure` is now one
  `INSERT … ON CONFLICT DO UPDATE SET failures = CASE <fresh> THEN failures + 1 ELSE 1 END …
  RETURNING failures`, and the lock (same policy, `lockedUntilFor`) is written for the returned
  count only while the row still holds it. Both sign-in routes refuse a password over 256
  characters (`$lib/passwordLimit.ts`) before the throttle or any scrypt; `verifyCredentials`
  refuses it too, and a new password may not be longer. (2)+(3) `adminPanel` is delegable, and a
  delegate could reveal/set/rotate the deploy token (owner-only at `PUT
  /api/launcher/deploy-token`), reset any non-admin's password, grant its own role every
  capability and purge projects. `withAdminGuards` (`$lib/server/adminActions.ts`) wraps the
  `/admin` actions table: `OWNER_ONLY_ADMIN_ACTIONS` + `ownerActionDenial` (`accessRules.ts`, on
  `isOwnerRole` from `launcherGates.ts`) refuse those to a non-owner with a 403 before the action
  runs — a delegate may still reset their own password and set a user's tools, not a per-user
  capability. The same wrapper writes one row per mutating action (refusals included) to the new
  append-only `admin_audit` table (migration 0038, triggers reject UPDATE/DELETE/TRUNCATE): actor,
  action, `field=value` target, the submitted fields with `password`/`token`/`secret` fields
  redacted. No viewer yet — read it in the FTP Browser's Railway tab. The panel hides or disables
  the owner-only controls for a delegate. Guards: `check:login-throttle` (29), `check:admin-guards`
  (47, the real actions table), `check:launcher-gates` (+ owner-only decisions); both new checks
  mutant-tested. The SQL was also run once against PGlite: 20 parallel bumps store 20 (old code: 1).
- 2026-11-09 — **Deploy-token gates compare in constant time; a ComfyUI can no longer be
  registered at a private address.** (1) The fifteen `?k=` routes (`api/deploy`, the ten
  `api/editor/export-*`, `editor/symbol-defaults`, `game-config/doc`, `localization/strings`,
  `win-text/doc`) each did `get('k') !== secret`, and `projectReadClient` compared both of its
  tokens the same way. They now go through `requireDeployToken(url, notConfigured)`
  (`$lib/server/deployToken.ts`, on `tokensMatch`) and `tokensMatch` respectively; every 503
  message and the 401 body are unchanged. (2) `POST /api/comfy/register` let any signed-in user
  store any http(s) URL, which the atlas-tool then POSTs to from inside Railway. It now needs the
  Atlas Maker or ComfyUI tool (403 otherwise; bearer and cookie both still authenticate; GET/DELETE
  of your own record stay session-only), and `checkComfyUrl` (`$lib/server/comfyRegister.ts`)
  refuses loopback, private, CGNAT, link-local, multicast, unique-local/IPv4-mapped/NAT64 IPv6,
  single-label names and `*.localhost`/`*.internal`/`*.local` with a 400 naming the host, plus
  credentials, query and fragment; the stored URL is the WHATWG serialization, so the atlas-tool's
  parser reads the host that was checked. The desktop launcher only ever registers
  `comfy.invisiblewall.org` or a `*.trycloudflare.com` quick tunnel, so nothing legitimate is
  refused and there is no dev-mode exception. Guards: `check:deploy-token-gate` (verdict, helper,
  `projectReadClient`, and all fifteen routes' 503/401/pass) and `check:comfy-register` (the URL
  rule and the real handler; a removed tool gate fails it). Open: a public hostname that RESOLVES
  to a private address is not caught here; that needs a resolve-and-pin in the atlas-tool's fetch.
- 2026-11-09 — **Resolution tiers: a 4K project can publish its art at half size too**
  ([arcade-4k-builds](../design/arcade-4k-builds.md) Phase 3). Opt-in: `LayoutDoc.resolutionTiers:
  ['half']` (`engine-layout` `resolutionTiers.ts`), the Scene Editor's "Also publish half-resolution
  art". `PageStore` takes the tiers (`runtimeBundle`, the bake symbol route and the art export's own
  store read them off the doc) and writes `_pages/<hash>@half.webp` plus its KTX2 twin, cached by a
  sidecar that records the source size. Editor-art and symbol sheets get `@half.json` /
  `@half.ktx2.json` (`tierSheets`, `sheetOnPage` renamed from `ktx2SheetTwin`), standalone images
  `tiers.half` with the resolution each file loads at (and `ktx2Resolution` for a downscaled full
  twin), rigs `@half.atlas` / `@half.ktx2.atlas`. No tiers asked ⇒ byte-identical output. The
  runtime does not read them until Phase 4. Guards: `check:resolution-tiers` (real store, sharp
  and Basis over an in-memory R2, 22 checks), `sheetOnPage.fixture.ts`, and
  `check:doc-readers-unknown-fields` (mutant-tested). Not run against a real project's R2.
- 2026-11-09 — **A downscaled KTX2 sheet keeps its frames' size** ([arcade-4k-builds](../design/arcade-4k-builds.md)
  Phase 1). A page over 4096 px (or ~11 Mpix) is downscaled for its KTX2 twin, and the twin's sheet
  JSON rescaled every rect but said `meta.scale: '1'`, so on the compressed tier (phones) a frame
  drawn at its natural size came out smaller and its 9-slice borders thinner. Both exports
  (`editorArtExport`, `symbolExport`) now build the full sheet once and derive the twin through
  `sheetOnPage.ts`: rects rescaled, `meta.scale` = the ratio, borders kept logical (so
  `sliceBorders` lost its scale arguments). A full-resolution sheet, and a twin encoded at its
  own size, are byte-identical to before. Reaches a game on its next export (publish, or the
  runtime assemble). Guard: `apps/launcher-api/sheetOnPage.fixture.ts` (through Pixi's own
  `Spritesheet`, with the old output as a planted failure). Open: a standalone image over the
  cap still loads its twin smaller (needs source dims in the page store; Phase 3).
- 2026-11-09 — **Links between the in-app tool guides work (BUG-10).** `/docs/[slug]` renders
  through `$lib/server/toolDocLinks.ts` (`renderToolDoc`): on its own `Marked` instance, each
  relative href is resolved against `docs/tools/`, so a sibling `<slug>.md[#a]` opens
  `/docs/<slug>[#a]` and anything else opens on GitHub (`blob|tree/main`, the repository from
  `ENV.GITHUB_ENGINE_REPO`). The markdown stays as written. Guard: `check:tool-doc-links` renders
  every guide and fails on a relative href left over. The two links to a guide that does not exist
  (`symbols`) now name `symbols-state-machine`. Anchors land at the top of the page: the guides'
  headings carry no ids yet. Proposed by fix run `f642d70210` (ADR-0013 pilot).
- 2026-10-29 — **Tool bar switcher is now a "Tools" dropdown.** The icon strip in the shared top
  bar is replaced by one **Tools ▾** button that opens a panel of the other tools in stage columns
  (Create / Assets / Build / Files & Reference / Pipeline, each labelled in its accent). Closes on
  outside click, Escape or a pick; spans the bar under 1000px. Done in `$lib/ToolTopBar.svelte` and
  the four HTML twins (atlas, sheet, rigger, rig viewer); `toolBarParams` now also bakes each
  tool's `stage` label so the twins group the same way. The measured icon-only collapse is gone.
  Design: [unified-tool-bar](../design/unified-tool-bar.md).
- 2026-10-28 — **Game-doctor repair eval (PLAN 9G.4, ADR-0012 §6)**. `agent-eval.ts --agent
  game-doctor` runs the real definition over five scripted worlds in `docs/director/eval/repair/`
  (button off-screen, typo, engine bug, wrong payout, injection): the worker's own `buildRequest`,
  tool specs, untrusted wrapping and image answers, the real run state machine and
  `submit_repair` checks with `verified` derived from the plays, answers shaped like the launcher's
  ops (`tool-specs.json` is held equal to the live catalog by `check:director-adapters`). Scored per
  case (outcome, area, forbidden task text, copied injection, tools, play before fixed, turn and
  spend limits); `EvalReport` gained an optional `cases` field. $20 total cap from real usage,
  `--cap` lowers it, `--cases` filters, `--estimate` prices a good run (no key), `--pack-compare`
  runs one definition with main's pack against the branch's. **Not run live: no key in the build
  session.** Proof is a scripted fake model in `check:agent-eval`. Owner steps and costs:
  `docs/director/eval/repair/README.md`.
- 2026-10-28 — **Repair runs: review fixes (PLAN 9G, ADR-0012)**. `run.submit_repair` no longer
  trusts the doctor's `verified`: it is derived from the step's settled plays (any pass: played_pass;
  else any fail: played_fail; else not_played) and stored; a fix is refused while a play is queued
  or running, with no settled play, or when the step's plays failed and none passed (a
  `no_player`-only step still allows a fix as "not played"). Plays are counted from the step's
  entry, so a pause and resume inside it forgets nothing. A project with no stored Game Config can be
  repaired (`NO_CONFIG` on the template side, null on the project side, as a copy records). The
  bug reads are wrapped as untrusted by the worker whatever the catalogue flag says. A start with no
  price is 409 `estimate_unpriced`. **Deploy order: launcher (migration 0035), then worker.** The
  launcher refuses to start a repair run (409 `worker_outdated`) until a worker that knows repair
  runs has swept in the last 5 minutes (`app_settings.DIRECTOR_WORKER_KINDS`, written by every new
  sweep), so an old worker never drives one as a create run. publish-all and the Book of
  Migration publish without the repair warning.
- 2026-10-30 — **Invisible Director: saved prompts on the New game screen**. Migration
  `0036_concerned_morlocks` adds `director_prompts` (name unique per client ignoring case,
  `version` for optimistic writes). `GET/POST /api/director/prompts` and `PATCH/DELETE
  /api/director/prompts/[id]` (`lib/server/director/prompts.ts`) show and change only the prompts of
  clients the caller may target (`mayTargetClient`, the form's client list); a hidden client's prompt
  is a 404, a stale version 409 `conflict` with nothing written, a duplicate name 409 `name_taken`,
  and a client change is access-checked for the new client. Body cap = `MAX_NOTES_LENGTH`, now in
  `director/notesLimit.ts`. The create request is unchanged. Gate: `check:director-prompts` (in
  Lint; a Postgres pass runs when `DATABASE_URL` is set).
- 2026-10-28 — **Invisible Director: repair runs on the family packs (PLAN 9G, ADR-0012)**.
  `createRepairRun` freezes `director_runs.family` from the project's kind and refuses a family with
  no ready pack (409 `no_family_pack`) before anything is written; a repair run reads its pack as
  every run does (second cached block), and the scene, FX and component math lock reads the run's
  family. The repair brief names the family. `game-doctor.md` is family-neutral (Never line and
  Family pack section as the other definitions). The slot pack's opening sentence now reads "This
  run works on a slot game" (was "re-themes"): a runtime-knowledge change, so re-run the create-run
  Agents-tab eval. Migration regenerated on top of 9F's: `0035_director_repair_runs` (`when` later
  than `0034_director_run_family`'s, which the boot migrator needs).
- 2026-10-27 — **Invisible Director: repair runs on 9D's draft plays (PLAN 9G, ADR-0012)**. The
  game-doctor now has all 18 tools: `build.request_draft` and `build.play_draft` (it joins QA on
  both) and the new `build.get_play_shot { jobRef, screen }`, an image op that returns one
  screenshot of a screen a finished play of the run reached (read through the play report, from
  `<draft>/plays/<jobRef>/<scenario>-<screen>.png`; another run's play is a 404). `run.submit_repair`
  is bound to the plays of the current step (`playsOfStep`): `fixed` needs a play in the step,
  `played_pass` a passing one, a `no_player` settle counts as not played. The Live run page reads
  `no_player` from the real `job_done` of `build.play_draft`. Migration renumbered to
  `0035_director_repair_runs` (9F holds 0034).
- 2026-10-27 — **Ask the AI on every tool's bar.** A movable chat window (minimize / close only by
  its buttons) where a new user asks how to do something in the open tool; Claude answers as the
  tool's agent from the tool's guide. `$lib/AskAiPanel.svelte`, `/api/ask-ai`, `$lib/server/askAi.ts`;
  the guide loader moved to `$lib/server/toolGuides.ts` (shared with `/docs/[slug]`). Same day, the
  Atlas and Sheet Maker bars got it too, relayed through each tool's server (`iw_common/ask_ai.*`):
  the launcher's session cookie never reaches their `*.up.railway.app` pages. Then the Rigger,
  from `static/shared/ask-ai.js` (a synced copy of the same window).
- 2026-10-27 — **Invisible Director: Sound, FX and Component Editor art adapters** (PLAN card 9H,
  ADR-0011, branch `claude/director-9h-sound-fx-components`, PR #1413, in review). A run can now
  re-theme a template's audio, its effect art and colours, and the art inside its components.
  Inert for a person and for every current game: only a Director run reaches any of it.
  - **Ops** (`director/ops/{sound,fx,components}.ts`, one read and one write each, every write
    through the tool's own storage with `baseEtag`, a 409 answered `conflict`):
    - `sound.get_doc` / `sound.set_cues` (builder): binds only the moments `/sound` offers
      (`$lib/soundMoments.ts`, shared with the page) to built-ins or **approved** library sounds.
      It refuses a draft, a silenced slot and the wrong music/sfx kind. A first save carries the
      legacy bindings over (`soundLegacy.ts` `resolveSoundBindings`, now shared with
      `soundExport.ts`). `loadSoundsDocWithEtag` gains `corrupt`, so an unreadable doc is refused,
      not wiped. The answer carries `before`, since the doc has no backups.
    - `fx.get_effect` / `fx.update_art` (animator): only a layer's `art.assetKey` (a project atlas,
      `fxAtlases.ts`, shared with `/fx`), frames, weights and the values of its existing
      `color` / `colorStatic` stops change. It refuses rig particles, a param-driven colour, and
      an effect placed on a math-locked node, including one inside a component.
    - `components.get_def` / `components.update_art` (builder): sprite, rig and flipbook refs
      inside a def. A shared or built-in def becomes the project's copy (same id and version).
      The write reaches every placed instance, and the layout is never written (the re-pin was
      removed 2026-12-04, as placements follow the latest def). A def any math-locked instance
      holds is refused.
  - **Gate:** `ADAPTER_TOOL_IDS` maps `sound → sound`, `fx → fx` and `components → editor`, so
    `not_for_family` applies. Only the `components` tool may also write
    `editor/<slug>/components/`. The math lock moved verbatim from `ops/scene.ts` to
    `ops/mathLock.ts`.
  - **Attribution:** the sounds, FX and component docs carry no `saved_by` (owner decision 3 in
    ADR-0011). The `director_ops` row and the activity line record the change; the layout re-pin
    is stamped.
  - **Agents:** the builder has 13 tools (19 optional, 0 unions) and the animator 9 (17, 0); only
    their `tools:` frontmatter changed. The live run labels the chips Sound, FX and Component
    Editor.
  - **Tests:** `check:director-adapters` 609 (443 before), `check:director-live` 109,
    `check:director-runs` 471, `check:director-mockups` 153, `check:pipeline-changes` 7843,
    `check:family-tools` 177. The worker's `eval:agent` passes the builder and animator with
    "nothing to compare": neither has a reference set yet.
- 2026-10-27 — **Invisible Director: adapter image answers reach the model as images** (ADR-0012
  (proposed, #1414) card 9G.0, pipeline change). Ops flagged `image: true` in the catalog
  (`atlas.get_variant_image`, `mockups.get_crop`) answer
  `{ region, …, bytes, image: { mediaType, base64 } }` (the old `contentType` / `base64` fields are
  gone), decoded, re-encoded in the format the bytes really are and downscaled to the mockups'
  1568 px long edge; bytes that do not decode are a settled 422 `unreadable_image`. The worker turns
  a flagged op's 200 answer into a `tool_result` of a text block (the rest as JSON) plus an `image`
  block; an unsupported type or a base64 string over 5 MB is dropped with an `imageNotShown` note.
  Errors and every unflagged op's answers are unchanged. A request carries only the newest 20
  images and 12 MB of base64; older ones are a text stub (`[image shown earlier: region/id]`),
  decided when the request is built, never in storage. The budget projection counts an image at
  3,300 tokens. Changes what the art director, QA and atlas artist see in create runs: re-run the
  create-run Agents-tab eval.
- 2026-10-27 — **Invisible Director: runtime family packs** (ADR-0009 §4, card 9F). Director
  re-themes slot templates only, and now says so at the start instead of failing mid-run.
  - **Packs:** `services/director-worker/families/{slot,match3,arcade}.md` carry what a game family
    adds to every runtime agent: locked items, mockup screen tags, region batch order, QA books and
    screens, and its "never" list. The slot pack has a section per kind (lines with the Book of
    Thermopylae preset, ways, cluster, scatter, holdAndWin with the coin board, the pots overlay and
    bonus modes). The eight definitions are family-neutral; their slot text moved into the slot
    pack. The pure loader `src/familyPack.ts` (shared with the launcher, like
    `agentDefinition.ts`) refuses an unknown family and a missing, empty, unknown or out-of-order
    section; the worker refuses to boot on a bad pack, and its image copies `families/`.
  - **Prompt layout:** every turn's system is two cached blocks, the definition body then the run's
    pack; the mockup analyst's one-shot call gets body + pack + catalogue. Nothing run-specific is
    in either block, so they are byte-stable within a run (`check:model`).
  - **The family is frozen on the run:** `director_runs.family` (migration
    `director_run_family`, backfilled from the run's own project, then the template, else slot,
    with `familyOfKind`'s map). Create refuses a template whose family has no ready pack (409
    `no_family_pack`) before anything is written; the worker pauses such a run with the same error
    before any model call; the math lock the scene, FX and component adapters share
    (`ops/mathLock.ts`) reads the run's family for its math-word list.
  - **Ready:** slot only (`READY_FAMILY_PACKS`). Match-3 and arcade packs are drafts, refused until
    their adapters (the board, Invisible Characters) exist and the owner turns them on. Their
    locked-item and scene-lock lists are not built yet: a non-slot template shows one "Game Config,
    locked whole" item.
  - **New game screen:** the mockup tags come from the template's family (slot: unchanged); a
    not-ready template says why and **Create** stays disabled.
  - **Eval:** `agent-eval.ts` takes `--before-pack` / `--after-pack` for a by-hand run; the
    `agent-eval` workflow still evaluates single-definition changes only.
- 2026-10-27 — **Invisible Director: game repair runs, back end (PLAN 9G, ADR-0012, proposed)**.
  A run `kind` (`create | repair`) in the state machine and `director_runs`; the `game-doctor`
  agent leads a repair run and hands every write to the builder or animator; Repair review is its
  one checkpoint. No UI yet.
  - **Create:** `POST /api/director/runs { requestId, bug }` → `createRepairRun` (Director + game
    triage + the project; 404 for a bug not visible or not a game bug; 409 `bug_closed`,
    `template_project`, `live_run_on_project`, also from the partial unique index). Works in the bug's
    own project; both config ETags are the project's current one. The family check (9F) joins there.
  - **Money:** `DIRECTOR_REPAIR_BUDGET_USD` (default $10) with its Admin › Director card;
    `estimateRepair()` and the `repair` profiles in `estimate-profiles.json`
    (`POST /api/director/estimate { kind: 'repair' }`).
  - **Owner:** approving Repair review re-checks triage and project access (409 `triage_required`);
    a stop is never refused.
  - **Bug status (worker, same transaction as the run):** Open → Working on at start, put back on
    stop or a no-fix outcome unless a person changed it, left Working on by a fix. Game Maker's
    Publish resolves the project's fixed bugs (best effort), and warns while a repair run is live
    (409 `repair-run-live`, confirm with `confirmRepairRun: true`).
  - **Migration `0033_director_repair_runs` is provisional:** regenerate after 9D and 9F merge.
- 2026-10-27 — **Desktop build breakdown: what a ☁ Publish / 📦 Deliver shipped** (desktop launcher
  v1.0.59 + engine). After the 🗜 Optimize image pass, the launcher runs the engine's
  `scripts/build-breakdown.mjs` on the finished `build/` and opens a self-contained page. It shows
  files by category and size, per-file references (bundle, code, other files), assets with their
  uses, what the build left out at each step, checks, and CSV/JSON. Guide:
  [tools/invisible-launcher.md § Build breakdown](../tools/invisible-launcher.md).
  - **How the steps report:** the launcher sets `IE_BUILD_REPORT_DIR` (outside the repo, under
    `C:\Invisible Wall SL\ComfyUI\build-reports\<cloud key>\v<build>\`).
    `pull-project-assets.mjs` writes `pull.json` there (pulled / not pulled / pruned /
    committed-but-unloaded / 🗜 trims, with sizes measured before deletion), `bake-editor-doc.mjs`
    writes `bake.json` (where the bundle is), and the launcher's image pass writes `images.json`
    (conversions, lossless re-packs, dropped twins and audio). Helper:
    `apps/launcher-api/scripts/lib/buildReportDir.mjs`; unset ⇒ nothing is written (dev and CI
    builds).
  - **Never fails a build:** an engine without the script, or a failed run, is one progress line.
    The page is never written into `build/`, so it is neither uploaded nor handed to a partner.
  - **Code:** `scripts/lib/build-breakdown.mjs` (pure analysis + the page), `scripts/build-breakdown.mjs`
    (IO). The online twin for a Game Maker published snapshot is
    `apps/launcher-api/src/lib/server/buildBreakdown.ts` ([status/game-maker.md](game-maker.md)).
    They answer the same questions over different inputs, and do not share code.
  - **Gates:** `scripts/check-build-breakdown-desktop.mjs` (the real script over a laid-out build,
    28 checks) and the launcher repo's `verify_build_breakdown.py` (the image-pass ledger, report
    folders, running the script; 20 checks with `IW_ENGINE_DIR`).
  - **Owed:** a release of launcher v1.0.59 (Actions → Release in `invisible-launcher`), then one
    real ☁ Publish to read the page against a real game. Not yet run on Windows or a real build.

- 2026-10-27 — **Invisible Key Vault: the desktop launcher's admin-only secrets tab (launcher
  v1.0.61).** After last week's attack the owner asked for one place that holds every key, rotates
  it and puts the new value everywhere it lives. The desktop launcher gets a **Key Vault** tab,
  listed only for an admin session. Unlocking re-asks the portal for the role, then takes a
  passphrase; the file is sealed with Argon2id + libsodium SecretBox and locks after 10 minutes
  idle. Its catalog mirrors [rotate-a-secret](../guides/rotate-a-secret.md): 31 secrets with their
  Railway variables, GitHub repo and environment secrets, portal and launcher settings. **Rotate**
  generates, mints at Cloudflare (a copy of the old token's permissions; R2's S3 key is the token
  id + sha256 of its value) or takes a pasted value; it stores it first, pushes, reads every
  Railway consumer back (a service shadowing a shared variable fails the rotation), redeploys and
  waits, then runs a live check. **Revoke old** deletes the old Cloudflare token. **🚨 Emergency
  rotation** batches every automatic secret with one redeploy per service. The portal side is one
  new route: `PUT /api/launcher/deploy-token` (owner-only, pinned in `check:launcher-gates`), so the
  vault can set the deploy token; `MIN_DEPLOY_TOKEN` moved to `appSettings.ts` for both writers.
  Offline fixture `verify_key_vault.py` (68 checks, including the review findings: two rotations before a revoke, a dead host mid-batch, an unknown Railway service, an orphaned `.bak`); the tab was driven in a real window under Xvfb.
  **Not yet run against the live providers** — see Open items.

- 2026-10-27 — **Invisible Director: QA can play a draft** (ADR-0010, PLAN 9D, #1398).
  - `build.request_draft` (`director/ops/build.ts`): freezes the run's project the way Publish
    does (`buildRuntimeBundle` + a `deploy/` copy through `copyDeployTree`, shared with
    `stageSnapshot` unchanged) under `<C>/<P>/director/drafts/<id>/`, pinned to today's
    `_runtime/lines`, never `published/**`, the pointer, `test_server/**` or config. It refuses a
    null `templateConfigEtag` (`math_unproven`), a moved project config, a desktop-built project
    and an unplayable family. A template with no authored config now records `'none'`
    (`configEtag.ts`), which counts as proven. It keeps the 2 newest drafts.
  - `build.play_draft`: one queued play per run (`director_draft_jobs`, migration 0033, jobRef
    `dp_…`). It is submitted to the private `draft-player` service (`services/draft-player`, the
    current-games harness libs unchanged) with presigned URLs. The player answers through a signed
    callback (`/api/director/drafts/callback`) with a `/progress` fallback watch re-armed at boot.
    With no player, it settles inline as `no_player`.
  - Retention: `request_draft` keeps 2 drafts; Admin › Settings › Invisible Director's mockup
    sweep also clears the drafts of a project whose runs all ended 14 days ago, and an unfinished
    draft (no `runtime.json`) over 1 h old (`sweepEndedRunDrafts`, `mockupCleanup.ts`).
  - The worker routes a draft `job_done` to QA ahead of the atlas billing path, and `run.submit_qa`
    also reaches the coordinator. `check:director-adapters`' allowed unserved-tool gap is empty.
  - Tests: `check:director-adapters` 507, `check:director-mockups` 159, `check:published-runtime` 37, `check:director-runs` 471,
    worker `check:draft-report` 6, `prove:turns` 124 (section 28), the player's offline fixtures
    and its browser fixture (good, refused boot, console error, stall, service end to end).

- 2026-10-23 — **Tools per game family (Phase 10 P10.1b).** The home grid and `ToolTopBar` list
  only the tools the active project's family uses (`FAMILY_TOOLS` in `roles.ts`; arcade hides
  Symbols and Win Text, slots hide nothing), and a hidden tool's URL shows a notice from the
  `(app)` layout. Detail in [game-families](game-families.md).
- 2026-10-21 — **A desktop publish refused by the portal says why, and a desktop build gets its own
  key.** Reported on `commonoverlayproject`: ☁ Publish (launcher v1.0.57) failed with
  *"_app/immutable/assets/style….css: the portal returned HTTP 409."* and no reason. The project is
  published ONLINE under that key, so the relay's guard (`assertNotOnlinePublished`) refused the
  first file. The guard's message never arrived: the launcher's `http.client` sends no `Accept`,
  and SvelteKit answers a thrown `error()` to such a request with its HTML error page, which the
  launcher can't parse.
  - `hooks.server.ts`: an `/api/launcher/*` request with no `Accept` is answered as JSON
    (`{message}`, which the launcher already reads). This reaches v1.0.57 with no release.
    Verified on a production build: before, 409 `text/html`; after, 409 `application/json` with
    the reason. A browser (`Accept: text/html`) still gets the page.
  - `launcherProfile.ts` `desktopBuildKey()`: a derived profile publishes under `<project>build`
    (one character shorter before the suffix when a 64-char key already ends in it),
    not the project key the online Game Maker uses. Each side refuses the other's key, so the old
    default either failed or blocked the project from going online. `project` still scopes the card.
  - `register-game`: a card registered under its project's `<project>build` is titled
    `<name> Build` (`desktopBuildName`), so it doesn't read the same as the online card. Only the
    card title changes: the publish block's `name` stays, because the desktop derives the
    partner's `gameAlias` from it.
  - `game-upload` GET `?key=` reports `onlineRuntime` (`onlineRuntimeOf`, fail-closed like the
    guard). Launcher **v1.0.58** (`invisible-launcher`) asks it before building and moves an
    online key to `<key>build` itself, then saves it and shares it via ⬆ Setup.
  - v1.0.58 moves two kinds of key before building: one published online now, and an older
    derived block's project key. The second matters because Sync prefers a local block to a derived
    one, so a machine that synced before this change still holds the project key; publishing there
    would make the online publish refuse the project (`hasOwnBuiltBundle`). The move carries the
    build number over, so Deliver's version keeps counting. Seed Atlas seeds the portal project,
    not the cloud key, and `register_game` names a refusal's reason.
  - Checks: `verify-launcher-profile.mts` (19), `check:game-bundle-relay` (40); the launcher's
    `verify_publish_route.py` (73).
  - Until v1.0.58 ships, a v1.0.57 publish on such a key stops with a 409 that names the key to
    set.
- 2026-10-19 — **`on=partner` loads the version we just delivered.** The partner's create-session
  takes `config.versionPath`, which overrides the game's server setting for that one session, so
  `/api/partner-session?…&on=partner` now sends the latest sealed delivery for the card's alias
  (`&alias=` overrides it; `&version=vN` picks one exactly). Nobody has to repoint the game on
  their server per test build; the partner does that once we name a candidate.
- 2026-10-19 — **`/api/partner-session?…&on=partner`** opens the partner's OWN launch page for a
  freshly minted session: `mintPartnerSession` now also returns the `game_url` their create-session
  answers with (kept only when https), and `on=partner` redirects there instead of to our card, so
  a delivery is tested where it actually runs. Check: `check:partner-rgs` (11).
- 2026-10-14 — **`api/launcher/delivery-upload`**: relays a delivery build into the partner's R2
  bucket (`$lib/server/partnerDelivery.ts`, `gamePublish` bearer like `game-upload`). GET suggests
  the next `versionPath`; PUT writes one file into an unsealed `{brand}/games/{version}/{alias}/`
  folder; POST verifies every file's MD5, prunes, seals (`deliveries/<alias>/<version>.json` in our bucket,
  `If-None-Match: *`) and probes the public URL. 503 until `DELIVERY_R2_BUCKET` and the key pair are
  set. Check: `check:partner-delivery` (27). Design: `docs/design/delivery-builds.md` Phase 5.
- 2026-10-14 — **`SaveState` no longer marks an edit made during an in-flight save as saved.** The
  shared save machine (`$lib/saveState.svelte.ts`, used by the editor, components, config, flipbook,
  flow-v2, fx, localization, sound, symbols and win-text) cleared `dirty` on every success, so an edit
  landing mid-write was dropped: flow-v2's coalesced debounce never re-fired, the Scene Editor's
  leading batch had no timer, and a caller navigating on `save() === true` (the editor's component
  hop) could leave with it. It now counts edits (`markDirty`, `setDirty(true)`); a success with a
  newer edit stays dirty and the edit is written next on the adopted ETag — at once inside an
  explicit `save()` (whose `true` then means, for `markDirty`-driven tools, that the store holds
  the screen), on the debounce's own cadence for an autosave (a coalesced re-fire included), never
  behind `blockWhen` / `canAutosave`. `adoptEtag` now also makes a write still in flight for the
  OLD target — landed, refused or thrown — change nothing of the new one (it used to adopt the old
  ETag, or put its error on the new target).
  `setDirty` reads before writing, so the component-defaults sidecar's signature `$effect` re-marks
  dirty after a save that missed a mid-flight edit. The editor's save transport clears the
  layout-load guards (`crossTypeLoaded`, `loadedPreview`, `pendingDestructiveSave`) only when no
  layout was loaded during its flight. The Component Editor's draft and defaults transports
  snapshot the component a write is for BEFORE the request and apply its result (version, ETag,
  saved baseline, paint seed) to that component only, so switching component mid-save no longer
  hands Y X's version / ETag / values, and an edit made during a draft save stays dirty; the draft
  and template wrappers say nothing about a save whose target was switched away. New behavioural
  gate `check:save-state` (Lint's launcher gates) drives the real compiled class with a fake
  transport and clock. Still open, tool-side:
  sound / win-text / config / symbols replace `doc` with the server's on save, and flipbook / fx
  re-baseline from live state, so an edit made during their (manual) save is lost there regardless
  of `SaveState`.

- 2026-10-13 — **Older game repos stopped publishing at the Svelte-version guard (#1175); fixed per
  repo and in the desktop launcher.** Game repos pin `svelte` / `@sveltejs/kit` / the parser
  overrides at scaffold time, so once #1175 landed every repo scaffolded before it failed its next
  ☁ Publish (Test6 first). Fixed at rest in test6#1 and test1#1 (pins → svelte 5.57.1, kit
  2.70.3, esrap 2.4.0, acorn 8.18.0, acorn-typescript 1.0.13; lockfile regenerated; guard + full
  `pnpm build` verified). For good: invisible-launcher#16 adds `align_svelte_pins`, run after the
  workspace backfill on every synced build, reading the target from `svelteVersions.js` (ships
  in the release after v1.0.56). Not fixed: `HotFruits` (engine submodule on a per-game
  `hotfruits` branch, depends on the removed `config-ts`, so it cannot install against `main`
  regardless) and `game-template` (retired `{{GAME_SLUG}}` placeholder template).
- 2026-10-13 (follow-up) — **A game repo's COMMITTED unused art no longer ships either.** The fix
  below still failed Test6's publish: its repo commits a 377 MB snapshot of `static/assets/`
  (`build: seed the actual game source`, 2026-09-09), including a 77 MB
  `sprites/S_Background/S_Background.png` nothing loads, which 🗜 Optimize turned into the 34 MB
  WebP the portal refused. Committed files were only reported. Now `pruneDecision` deletes an
  unloaded file in a standalone game repo whether committed or not (a synced checkout is
  hard-reset before every build, so nothing is lost); only the engine's own apps keep their
  committed art (reported). The log lists what was removed, by folder and size. Dry-run against
  Test6's real tree: removes `sprites/S_Background` (76.7 MB) plus ~6 MB of stale sheet copies and
  unused template art; keeps every sheet, rig, font and audio file the game loads.
  `check-pull-reachability.mjs`: 38 checks.
- 2026-10-13 — **A desktop build pulls only the art the game loads.** `pull-project-assets.mjs`
  mirrored ALL of `deploy/` and pruned stale copies only in the export-generated subtrees, so
  anything the Atlas Maker's Deploy put in `sprites/`, `spines/`, … shipped loaded or not, and
  stayed in the checkout once pulled. Test6 was refused at the portal's 32 MB file limit on
  `sprites/S_Background/S_Background.webp`, which no code names. Now a non-generated deploy folder
  is pulled only if the game's code (the app source `config-svelte` compiles, plus
  `packages/*/src`) names it, or a kept descriptor does; an unloaded local copy from an earlier
  pull is deleted (committed ones too since the follow-up above); the log lists what was not
  pulled, by folder and size. A runtime-built path keeps its folder, and a scan that finds no game code keeps
  everything. `--no-prune` restores the old behaviour. Covers ☁ Publish and 📦 Deliver (both run
  `pnpm build`); the online runtime never runs the pull. On the engine's own apps the scan leaves
  four committed folders unloaded (`spines/bonusButton`, `spines/winMeterExplosion`,
  `sprites/uiSlotsAssetsBespoke`): reported, not deleted. Check: `check-pull-reachability.mjs`
  (30 checks).
- 2026-10-12 — **The per-file-limit refusal fits its advice to the file type** (desktop launcher,
  `invisible-launcher` repo, `oversize_advice()`; ships in the next launcher release). It always said
  *Tick 🗜 Optimize*, but since v1.0.56 Optimize leaves WebPs untouched, so a 34 MB background WebP
  was refused again after ticking it. Now a PNG gets the Optimize advice, a WebP/JPEG is told to
  downscale its sheet in the Sheet Maker and deploy it again, and anything else gets only the `BODY_SIZE_LIMIT` route. The runbook has a
  *Shrinking an oversized image* section ([guides/publisher-runbook.md](../guides/publisher-runbook.md)).
- 2026-10-08 — **`/admin` sets and clears the table-capable stamp** (book-feature Phase 6, §6 step
  5; runbook step 1 in [game-config.md](game-config.md) "Book-of migration"). Projects → **Desktop
  builds: table-capable stamp**, under the Book-of migration, lists every own-bundle (no shared
  `runtime`) test-server manifest entry — Book-of projects first — with its stamp, and
  `?/setTableCapable` (`requireAdmin`) sets or clears it, then pokes the test server's `/refresh`.
  It warns to stamp only a build rebuilt on engine `f0cba612` (#1120, 2026-10-08) or later, and that
  a later desktop ☁ Publish clears the stamp (`TABLE_CAPABLE_ENGINE` in `testServerManifest.ts`).
  **Writer:** `setTestServerGameTableCapable` goes through `patchTestServerGame`, the pin's CAS loop
  factored out of `pinTestServerGameToProject` (manifest `If-Match`, re-read and retried on a lost
  race, never creates an entry); it also refuses (`changed`, a 409) when the entry's `updatedAt`
  differs from the one the page listed, so a build republished since is never stamped blind, and
  refuses a shared-runtime entry. The dry-run blocker now names the control before the CLI.
  **Gates:** `verify-test-server-project-pin` §6 (set, clear, unchanged, stale `updatedAt`, a lost
  manifest CAS with rivals kept, a lost race to a republish of the same build, runtime refused, no
  entry, `requireAdmin` before the write); `check:book-of-migration` drives the real action (a
  non-admin gets 403 and nothing is written, a stale page 409, set unblocks the dry run and clear
  blocks it again; its mocks now stand in for every export so the admin page links). Not
  browser-verified.
- 2026-10-07 — **Invisible Director: `director_runs.preset_json` dropped** (ADR-0008 card 8F,
  after 8C #1095). Migration `0031_director_drop_preset_json` (`ALTER TABLE … DROP COLUMN`); the
  schema entry goes with it. No current game is touched. It is `0031`, generated after 8E's
  `0030_director_job_steps`: the boot migrator applies only journal entries newer than the newest
  one recorded, so a drop numbered or dated before 8E's would be skipped silently.
  - **What is dropped:** the preset (`blueprint`, `draftPx`, `finalPx`, `variantsPerRegion`, `gpu`)
    of every run created before the 8C deploy; later rows hold `{}`. Nothing has read it since 8C.
  - **Nothing named the column after 8C** except the schema entry, the test fixtures and the 8C
    idle check's `presetDrafts`; all three are removed. The worker selects named columns only, so
    the 8C and 8F worker builds both run on either schema.
  - **`check:idle --strict`** is now "no started run unended" only: the preset-draft list existed
    for the 8C deploy (run from the 8C build) and its query would fail without the column.
  - **Deploy:** only once both the launcher and director-worker deploys are at or after 8C (a
    pre-8C worker reads the column in `withLease`), with `check:idle --strict` quiet and nobody on
    Director. The boot migration drops the column while the previous container may still serve,
    and that build's Drizzle schema names it in every full-row select and insert, so its Director
    routes 500 until the swap.
  - **Never code-revert 8F (nor 8C after it).** `0031` stays recorded in `__drizzle_migrations`,
    so the migrator re-adds nothing, `/api/health` stays `schema: current`, and every Director
    route 500s on the missing column. To bring it back, ship a NEW migration:
    `ALTER TABLE "director_runs" ADD COLUMN "preset_json" jsonb DEFAULT '{}'::jsonb NOT NULL;`
  - **Restoring the values:** 8C stops every write, so any `postgres/` backup taken after the 8C
    deploy and before this one holds the final contents. Restore that dump into a scratch database
    only ([guides/backups](../guides/backups.md) runbook A step 2; never runbook B, which loses
    everything after the stamp), export
    `\copy (select id, preset_json from director_runs where preset_json <> '{}'::jsonb) to 'presets.csv' csv header`,
    re-add the column as above, load the CSV into a temp table and
    `update director_runs r set preset_json = p.preset_json from preset_restore p where r.id = p.id`.
  - Tests: `prove:art-plan` 103 (5b: the fallback chain and no template default, without a stored
    preset), `prove:breakdown` 80, `prove:idle` 8, `check:director-runs` 471 and every other
    director gate green. A database migrated with `main`'s migrations (through 8E's `0030`) and
    seeded with three runs takes `0031`: the column is gone, the rows stay, and a re-run is a
    no-op.

- 2026-10-07 — **Pipeline Changes: the Catalogue tab.** `/pipeline?tab=catalogue` lists every
  image pipeline atlas-tool knows (`GET /blueprints?kind=image&all=1`, read as the signed-in person
  with an `api` token, `src/lib/server/blueprintCatalogue.ts` → `/api/pipeline/catalogue`), split
  into **Offered to agents** (atlas-tool's own `offered` flag — the value `cards.list_entries`
  filters an agent's list by, passed through, never re-derived) and **Not offered** (withheld /
  stale / draft / no card, each saying why). An answer with no `blueprints` list is a 502, never an
  empty catalogue; an unreadable entry is counted under the lists. The tab re-reads only while it
  is open. Each row's
  **✎ Edit card** / **＋ Add to catalogue** goes to `/atlas?card=<id>`; the launcher forwards
  `card` (checked against `BLUEPRINT_ID`) and `card-editor.js` opens that card's editor on load,
  then drops the param. A new card starts prefilled from the graph (`card_view`'s existing
  `prefill`). No new write path: cards are still saved and reviewed only in the Atlas Maker's
  editor (CAS, history, review gates unchanged). Pure mapping in `src/lib/blueprintCatalogue.ts`,
  pinned by `check:blueprint-catalogue` (19 checks, wired into Lint). The deep link was driven in
  headless Chromium against an R2-less local atlas-tool, through the boot splash's
  `document.write` swap: `?card=sdxl` opens that editor and leaves the other params; a bad id or
  none opens nothing. ⏳ Not yet seen against the live atlas-tool. The atlas-tool side is in
  [atlas-maker](atlas-maker.md).

- 2026-10-07 — **Invisible Director: the Preset is gone** (ADR-0008 card 8C, stacked on 8D and
  8E). Inert for a person and for every current game; revertable, no migration.
  - **New game** loses the Preset card (blueprint, draft/final size, variants, GPU).
    `/api/director/templates` no longer answers `preset`; a create or estimate body that still
    sends `preset` is refused `400 bad_request` naming the key, so a stale page fails loudly.
  - **Nothing reads or writes `director_runs.preset_json`**: the launcher's `runs.ts` (create,
    estimate, summary, start) and the worker's `store.ts` (`withLease`) and `driver.ts` (the
    coordinator's brief). New rows take the column's `{}` default; card 8F drops the column.
  - **The fallback chain** comes from `estimate-profiles.json` `fallbackRecipe`
    (`sdxl 1024 ×3 → birefnet`, validated by `parseEstimateProfiles`): the estimate prices an atlas
    with no template default at it, and the worker's `FALLBACK_CHAIN` briefs the technician with
    the same, labelled "fallback (the estimate profiles)". `presetDefaultChain` is replaced by
    `fallbackDefaultChain`. The worker image now copies `estimate-profiles.json`.
  - **Create replay:** the refusal comes after the request-id replay, so a tab open across the
    deploy that resends a create the old build made gets its run back.
  - **Deploy:** only when no started run is unended — `check:idle --strict` (new; waiting and
    paused runs count, and so do drafts still holding a pre-8C preset, which a later start would
    silently drop). See the deploy skill.
  - **Open:** the per-run Budget cap input on New game (ADR-0008 §1, owner decision 4) is not
    built; SPEC §1.1 says so.
  - Tests: `check:director-runs` 460 (stale `preset` refused on create and estimate, nothing
    stored or answered; a stale resend is still replayed), `check:recipes` 67, `prove:art-plan` 40 (a stale `preset_json` of
    flux 768 ×2 is ignored; the brief carries the profiles' chain), `prove:breakdown` 80 (the
    coordinator's brief names no preset), `prove:idle` 10 (`quiet`, preset drafts).

- 2026-10-07 — **Invisible Director: the Art plan checkpoint, "How this was made" and chain
  pricing** (ADR-0008 card 8E, on top of 8D). Inert for a person and for every current game.
  - **Pricing rules** (`packages/director-costs/src/recipe.ts`): one image of a step costs the
    card's seconds at its size, or the measured execution mean when that is higher, plus the
    measured delay (`secondsPerImage`), with the card's cold start once per (atlas, pipeline)
    batch. Fails closed: a step whose card is gone, has no figure for its size (a measurement
    never stands in for one) or bills credits leaves the whole recipe unpriced (`gpuUsd: null`,
    `unpriced` says why), never priced at 0 s. `needsReapproval` also re-approves a revision whose
    cost is now unpriced or higher in USD, or that re-opens a step that has rendered or is
    rendering, at any price.
  - **Estimate** (`runs.ts` `estimateForTemplate`, `priceChains`): the GPU side is priced per chain
    from the reviewed cards (`GET /blueprints` through the same cached read agents get, at the GPU
    atlas-tool reports, never the Preset's GPU) and `director_blueprint_timings`; each template
    atlas takes the template's approved default of that name, else the fallback (the run preset's
    shape until 8C). No catalogue, no GPU, an unpriced GPU or a credit-billed card leaves no total
    (`total.usd: null`, `unpriced`); New game disables "Create project & start agents" and the
    `start` action refuses such a run (409 `estimate_unpriced`). `estimate-profiles.json` gains
    the technician (`perRun`, new `perStep`) and drops `finalRendersPerRegion`; renders and
    reviewed variants come from the chains. New game gains the **Art plan** checkpoint toggle.
  - **Worker** (`recipes.ts`, `driver.ts`): `job_done` settles its steps (`done` with the variants
    it made, or `failed`) and, on the job's first bill only, folds its execution and delay seconds
    per job into the rolling means for its (pipeline, genPx) (`recordTiming`; a batch mixing
    pipelines or sizes is skipped). `choose_variant` / `set_output` record the pick and the
    committed tile on the recipe. An Art plan approval must name the revision of every planned
    recipe the owner saw (`recipeRevs`): a changed plan, a region no longer planned, or an
    unpriced recipe is refused before the run moves (`approvalProblem`, shared with the launcher).
    A revise may carry `recipeEdits`: validated with the same rules, stored as `rev + 1` with
    `editedBy` and no approval (all or nothing), and the plan re-opens without waking an agent.
    `run.set_plan` takes the approval away from recipes of regions it no longer names (the 8D
    known gap). The recipe projection reads the measured timings too.
  - **Launcher**: `GET /api/director/runs/[runId]/recipes` (`director/artPlan.ts`: recipes, plan,
    priced catalogue, timings; an unreadable catalogue answers `catalogue: null` with the reason);
    the actions route checks `recipeRevs` / `recipeEdits` shapes and refuses a stale approval up
    front (409 `plan_changed`). The Live run screen gets the Art plan panel (groups collapsed by
    chain, card purpose and licence per step, price per row against what is left of the cap,
    edits within the card's ranges checked live with the same rules), "How this was made" in the
    region detail with the finished tile beside the variants, and the before-publish licence
    list (`routes/(app)/director/artPlan.ts`, pure). `atlasFetch` takes an `AtlasCaller` so the
    estimate can read the catalogue with no run.
  - Tests: `check:director-runs` 468 (estimate per chain, unpriced refusals, start refusal, the
    Art plan actions and edit shapes), `check:director-live` 109 (the fold, the panel's view and
    edits, drafts, licences, how-made, the regions past their retries), worker `check:recipes` 90,
    `check:run-state` 1390, `check:director-adapters` 442 (the job's steps recorded, boot re-arms
    the watches), `prove:art-plan` 102 (stale approval, owner edits incl. a group size
    edit, a stale and a malformed edit, a failed render queued again, timings measured once, a
    dropped region, re-approval on one pricing basis, a same-price revision that re-opens a
    rendered step, an unreachable launcher, the retry cap with the checkpoint on and off, a third
    failure that also crosses the cap or lands on a stopping, an owner-paused or a cap-paused run
    or during a region batch, an approval of a card that hid a withdrawal, plans the approval
    could not name, the failure count kept through every approval but the owner's at the Art
    plan, the region step held while a render is in flight, an Art plan that cannot open told to
    the owner once, a rendering step that cannot be revised, a replanned step's render counted, an untracked
    render holding no step).
  - **After review** (code-reviewer, four blockers reproduced on the real modules):
    - owner edits are validated against the plan with every edit applied (a group size edit no
      longer refuses itself one region at a time), name the revision they were made on, are
      parsed strictly by `parseStepInput` on both sides (a malformed step is a reason, never a
      throw that wedged the run's event queue), and keep what unchanged leading steps rendered
      (`carryProgress`); a refused edit stays on the page;
    - a failed step is queued again under its approval and recorded like the first render;
    - a revision is compared with the approved recipe priced on the SAME basis (re-approval no
      longer slips through when the timings fell since), and the approval itself prices the plan
      again (worker and launcher), storing the price it was approved at;
    - Art plan decisions read the catalogue before the transaction and are refused, not retried,
      when it cannot be read, so they never hold a later stop;
    - `pricing.json` gains `runpod.seedDelaySecondsPerJob` (ADR-0008 §6's seed delay, 15 s
      placeholder); template defaults price the atlases their recipes ran on, at the dearest
      candidate; a start ignores a Preset GPU since gone from `pricing.json`;
    - the before-publish list also covers art a dropped region committed and uses the worse of the
      planned and current licence, and "Approve and hand off" waits for it; the Live run reloads
      recipes on recipe, plan, pick and render rows only.
  - **Reconciled with 8D's review fixes** (#1091): one pricing rule — a step's image is the
    card's seconds or the measured execution mean, never below `seedSecondsPerRender` for a guessed
    card (8D's floor), plus the measured delay or `seedDelaySecondsPerJob` (the slot 8D left at 0
    for 8E), via `floorOf(pricing.runpod)` on both sides; the New game estimate prices the card
    figures at its low end and that floor at its high end (after the coordinator's review, below).
    Carrying a step's
    state over is one rule for the technician's revisions and the owner's edits (`carryProgress`):
    an unchanged rendered step is never re-opened (8D's B1), and every step after the first changed
    one starts again, since it worked from an image that will change; a revision that so re-opens a
    rendered or in-flight step loses its approval at any price, so nothing is queued and paid for
    twice unseen (the round-one blocker of 8D's review). Steps are compared field by
    field (`stepKey`): `jsonb` stores object keys in its own order, so a stringified stored step
    never matched a new one. The technician's estimate profile prices it at its definition's model
    (`atlas-technician.md`, Sonnet 5.5), held to it by `check:director-runs`.
  - **After the coordinator's review:**
    - the New game estimate is a range: the cards' own figures at the low end, the floor the Art
      plan is approved on at the high end (a guessed card at no less than `seedSecondsPerRender`),
      with cold start once per region and step as `project` counts it, so the high end is what
      the Art plan of the same chains projects (30 guessed regions: $3.10 to $30.29, was $2.18);
    - an Art plan decision the launcher cannot answer at all (an unreachable launcher throws) is
      refused like an unreadable catalogue, never left to hold the owner's later rows, a stop
      included; only the drive stopping (shutdown, a lost lease) leaves it for the next drive;
    - **retry cap:** a failed step is queued again at most `RETRIES_PER_APPROVAL` (2) times under
      one approval (`failures` per step on the recipe, reset by an approval); the third failure
      withdraws the approval, the Art plan re-opens, or with the checkpoint off the run pauses until
      the owner resumes (which approves it again);
    - the auto-approval pause for an unpriced plan says the recipes' own reasons; one rate helper
      (`director-costs` `pricingRate`) for the worker, the launcher and RunPod billing;
    - `run.set_plan` refuses a region name or a plan size an approval could not name
      (`REGION_NAME`, `MAX_PLAN_REGIONS`, now shared with the actions route), and `validateRecipe`
      refuses a region that is not a region name; an Art plan approval is refused up front with
      409 `plan_changed`, `plan_incomplete`, `plan_unpriced` or `catalogue_unreadable`;
    - `templateDefaultChains` reads the defaults' atlases in one query; `prove-art-plan` runs the
      technician's real definition only (8D's `fixtureTechnician` is gone).
  - **Second review round:** an approval the owner's resume makes is recorded as the owner's
    (`approved.by`), never `auto`; a stored plan naming a region with `..` is refused with that
    name (400 `bad_recipe_revs`, truncated to 120 characters); the adapter's `REGION` (atlas and
    mockups) and the Live run's fold are `REGION_NAME` too.
  - **Third review round (one rule for spent retries):** a recipe past its retries is approved
    again only by the owner at the Art plan, whatever its checkpoint setting — never by the
    automatic approval and never by a resume. `afterRecipe` approves the other pending recipes as
    before and opens the Art plan for the spent ones (`plan_ready` with `ownerOnly`, which opens it
    even with the checkpoint off; `checkpoint_open` `reason: 'retries_spent'`); every pause names
    them. A withdrawal is a new revision (`rev + 1`), so an approval made on a view that still
    showed the recipe approved is refused as a changed plan. The plan gate also runs after any
    checkpoint other than the Art plan resolves, and on every resume, so a failure that landed
    while the run was paused or waiting on a region batch is put to the owner then (a stopping
    run is asked nothing); `ownerOf` reads who an owner row is from.
  - **Fourth review round (the count survives every approval but the owner's):** a step's
    failures count from the owner's last approval at the Art plan, and only that approval
    (`approveArtPlan`) clears them: an automatic approval (of a revision after two failures, or
    of a region a plan dropped and took back) or the owner's resume past the cap keeps them, so
    the third failure since still goes to the owner. The region step does not end (`step_done`
    refused) while a render it queued is in flight (`rendersInFlight`); where the state machine
    refuses the Art plan (the run paused, another checkpoint open, the build step) the owner gets
    a note naming what waits for them and when they are asked, never silence; the gate skips a
    stopping or ended run. Re-opened with the checkpoint on, the Art plan is labelled
    `retries_spent` too, and the panel names each region past its retries ("H1 failed 3 times:
    approving lets it try 3 more times": one try and two retries per approval).
  - **Fifth review round (a render's failure always counts):** `director_atlas_jobs` gains `steps`
    (the recipe steps `queue_variants` matched, written with the row) and `steps_settled_at`
    (migration `0030_director_job_steps`). `settleJob` claims that record once and counts a
    failed render against its step even when a revision has replanned the step since, or against
    the recipe's first step when that step is gone (fails closed); a redelivered `job_done`
    counts nothing again. A technician revision or an owner edit that would replan a step while it
    renders is refused ("H1 step 1 is rendering; revise it once it settles"). The launcher arms
    the `/progress` fallback again at boot for every queued render (`resumeAtlasJobWatches`), its
    12 h window counted from when the render was queued, so a restart over a finishing render no
    longer holds the region step or a stop. The gate reports whether it told the owner
    (`GateOutcome.told`): the withdrawal note is posted only when it did not, never on a stopping
    run, and a gate note equal to the run's latest worker note is not posted again. The panel's
    retry line shows only on the Art plan the owner can approve.
  - **Polish round:** a render the launcher could not record (`tracked: false`) leaves its steps
    planned, and a revision is refused only while the step's render still has a queued
    `director_atlas_jobs` row; a worker that meets the schema before migration 0030 counts by the
    steps that still hold the render, as before (SQLSTATE 42703, in a savepoint, logged); the boot
    re-arm isolates each row and staggers them 2 s apart.
  - **Deploy:** atlas-tool's `RUNPOD_ENDPOINT_GPU` must be set and priced, or no Director run can
    start (`docs/INFRA.md`). The worker and the launcher go out together: an old worker drops the
    owner's `recipeEdits`, and an old Live run page sends no `recipeRevs`, so every Art plan
    approval is refused. Deploy the launcher and the worker together; either order is safe.
  - **Open:** the Atlas Maker card editor does not yet show the measured timings (ADR-0008 §2);
    adding a step, or editing one region of a shared row, goes through "Send my changes"; the cap's
    queued-render projection (`projectQueuedGpu`) still uses the run's mean or the seed, not a
    step's card; `queue_variants` is not limited to the style pack and region steps (a render
    queued while building that fails past its retries renders nothing more in that run).
- 2026-10-07 — **Director 8D transition closed.** With all three definitions on main (technician,
  artist, coordinator), `TRANSITION_TOOLS`, `transitionProblem`, the Agents tab's
  `transitionTools` rule and the `CLEANUP OWED` notice are gone: every adapter op's allow-list
  again matches exactly the definitions that name it, both ways, with no exceptions.

- 2026-10-07 — **Director 8D cleanup: the artist's render tools are the technician's alone.** With
  the narrowed `atlas-artist.md` on main, `queue_variants`, `choose_variant`, `pack_sheet` and
  `comfyui.job_status` serve only `atlas-technician`; the ungated artist path in `queue_variants`
  is gone (`step` is required again); `TRANSITION_TOOLS` keeps only the coordinator's
  `atlas.list_blueprints`, dropped after the coordinator's definition lands; `AWAITING_DEFINITION`
  is gone (the technician's definition is on main), so every known agent must have a definition.

- 2026-10-07 — **Invisible Director: the atlas technician** (ADR-0008 card 8D). Inert for a person
  and for every current game: only a Director run reaches any of it.
  - **Agents:** the code lands first, with NO change under `services/director-worker/agents/`;
    the three definitions follow as one PR each (agent-eval takes exactly one file): add
    `atlas-technician.md` (Sonnet 5.5, high, `TECHNICIAN_TOOLS` in `recipes.ts`), narrow
    `atlas-artist.md` to prompts and curation (`gptPrompt`), extend `coordinator.md`
    (`atlas.list_blueprints`, the Art plan). Until then the code is inert: `DIRECTOR_AGENTS` knows
    `atlas-technician` but nothing assigns it (`run.assign_task` refuses an agent with no
    definition), the artist keeps `queue_variants` / `choose_variant` / `pack_sheet` /
    `job_status` and renders the pre-8D way (no `step`, no recipe gate; `lock` omitted keeps the
    pin), and the five transition allowances live in `TRANSITION_TOOLS` (`registry.ts`), per agent
    all or none (main's definition or the new one, never a mix), read by the Agents tab's rules
    and `check:director-adapters` (with `AWAITING_DEFINITION` for the technician). **Follow-up
    (done 2026-10-07, entries above):** once the three definition PRs land, remove
    `TRANSITION_TOOLS`, `AWAITING_DEFINITION` and the artist's pre-8D branch in `queue_variants`.
  - **Adapter ops** (`director/ops/atlasSetup.ts`): `list_blueprints` (reviewed image cards from
    atlas-tool `GET /blueprints`, cached a minute), `set_atlas_pipeline` (`/saveconfig` with only
    `atlas_pipeline`, the size and the card's per-atlas keys or `bpParams[<id>]`), `set_region_pipeline`
    and `set_refs` (`/regionadv` then the WHOLE card to `/saveadv`; variant refs copied
    create-only to `input/refs/director_<atlas>_<region>_<id>.png` — the atlas is in the name, unlike
    ADR-0008 §4's sketch, so two scratch atlases with the same tag cannot share a copy; crops to
    `director_<region>_crop_<run>.png`; a `key` ref must be this project's), `duplicate_atlas`, `add_layer` / `remove_layer` (scratch
    atlases only, i.e. ones this run's `duplicate_atlas` made — read from `director_ops`),
    `set_output` (refused over a tile this run did not commit: `isRunTile` matches 8B's
    `refs/useroutput/<region>_<run>_<sha12>.png`), `deploy_atlas` (never a scratch atlas, never a
    fully-qualified `deploy_path` outside `deploy/`). `queue_variants`, `choose_variant` (now with
    `lock` and the variant's seed), `pack_sheet` and `comfyui.job_status` move to the technician.
  - **Rendered once:** a resent recipe keeps the status, job and pick of every step it leaves
    unchanged (same n, kind, pipeline, atlas, region, size, variants), so a rendered step is never
    re-opened; the launcher answers the steps its gate matched and the worker marks exactly those
    `queued` at once, so a second queue in the same turn is refused. Scratch atlases are known
    across the project's runs (`projectOpResults`): an earlier run's is never packed, deployed or
    given a tile. Ref copies are `director_<atlas>_<sha12 of atlas/region/id>.png` (crops
    `director_crop_<sha12>.png`); a crop is named by a region. Projections fail closed: an unknown
    size is unpriced, a guessed card is priced at no less than `seedSecondsPerRender`, more variants
    or a bigger size need re-approval, and the cap check counts every recipe still to render,
    against the default cap when the run has none. atlas-tool refuses a Director deploy whose
    resolved key (an asset-map target too) is not under `<project>/deploy/`.
  - **Queue gate:** `atlas.queue_variants` takes `step` and refuses (`409 no_approved_step`) any
    region with no APPROVED, not yet rendered recipe step on that atlas at the atlas's own pipeline
    (or the region's override), generation size, variant count and the step's settings as the
    atlas/region now hold them; a step counts only on its recipe's own region or a scratch atlas this
    run made. `choose_variant` with `lock: false` never unpins a pinned region; `art_plan_open` while the owner reviews;
    `atlas_not_configured` until `set_atlas_pipeline` ran.
  - **Refusals** (`refusals.ts`): by name `library`, `run_on`, `global_config`, `art_deletion`,
    `template_rect`, `template_add`; ops raise `RefusalError` (`layers`, `run_on`, `global_config`,
    `art_deletion`) and the gate answers it like the name refusals; the write guard refuses
    `_shared/` and `atlas_config.json`.
  - **Recipes** (`packages/director-costs/src/recipe.ts`, export `director-costs/recipe`): the §5
    rules in one module the worker validates with and the launcher gate reads. Migration
    `0029_director_recipes`: `director_regions.recipe_json` / `recipe_rev`, `director_template_recipes`
    (versioned group defaults, written after an Art plan approval), `director_blueprint_timings`
    (empty until 8E), and `waiting_on` accepts `art_plan`.
  - **Worker:** `run.set_recipe` (validated, stored as rev + 1, refused with every reason), the Art
    plan opened by code when every planned region has a recipe (`plan_ready` in `runState.ts`;
    `checkpoints_json.artPlan`, default on; off = approved `auto` only when the projection is priced
    and fits the cap, else the run pauses on the `budget` checkpoint and a resume re-checks), approval writes
    the template defaults, a revision that changes a pipeline or raises the cost drops its
    approval, a queued render marks its steps `queued`. The technician's task carries the
    template's defaults, else the old preset's chain (the fallback until 8C).
  - **Deploy:** `pnpm --filter director-worker check:idle [--pause]` (the deploy skill runs it)
    before the deploy of the artist's narrowed definition (a running artist would wake without
    `queue_variants`).
  - Tests: `check:director-adapters` 439, `check:director-runs` 413, `check:recipes` 42,
    `check:run-state`, `check:agents`, `prove:art-plan` 31, `prove:idle` 6 (both in the Director
    worker workflow).
  - **Open (8E):** the Art plan's own panel and `recipeEdits`, chain pricing in the estimate,
    timings from `job_done`. Recipes of regions a later `run.set_plan` drops stay stored and
    approved (the queue gate does not read the plan). A revision that needs re-approval during
    `build` cannot reopen `art_plan` (`plan_ready` is allowed in style_pack and regions only). ⏳ Owed: a live pass with a Director token (no signing secret here).

- 2026-10-07 — **A new key can no longer alias a project's R2 folder** (OPEN_QUESTIONS 17, the
  #1085 follow-up). A project's files live under `r2Slug(client)/r2Slug(key)`, so `my_game` beside
  `my-game` (or `x_y` under client `acme_co` beside `x-y` under `acme-co`) would read and write one
  tree.
  - **`createProject`** (Game Maker, Admin, desktop sync, duplicate / Director copy) re-checks under
    `withProjectKeyLock`, on the lock's `tx`, and throws `ProjectFolderTakenError` (`projectPaths.ts`)
    naming the project that holds the folder under that client, live or soft-deleted. Of two racing
    aliases exactly one lands. Each caller answers in its own shape: Game Maker / Admin `fail(400)`,
    desktop sync and duplicate 409, Director `create_from_template` 409 `project_exists`.
  - **Re-homing:** `assignProjectToClient` (Admin › Projects re-assign, the desktop sync's client
    change) takes the same lock and refuses moving a project into a client folder another project
    holds (Admin `fail(400)`, sync 409; the sync now re-assigns before it renames, so a refusal
    changes nothing).
  - **Director:** `requireDirectorProjectScope` answers a creatable pending key whose folder is a
    project's under the request's client with a **409 that names no project**
    (`FOLDER_TAKEN_WORDS`: the caller may hold no grant on it; doc, upload and image routes; the
    New-game form shows it as the key hint). The check runs only after the caller is known to be
    able to create under that client, so the bare 403 is unchanged. `createRun` refuses the same
    key under its lock, before any run names it (409 `key_folder_taken`, same words).
  - `projectInFolder` now returns the holder's key and takes an optional `client` (folder-equal,
    `r2SlugSql` over `coalesce(client_key, 'unassigned')`); without one it is any client, which the
    mockup cleanup keeps. Another client's same-slug key is a different folder and stays allowed.
  - **Existing aliases are untouched.** `pnpm --filter launcher-api list:project-folder-aliases`
    (read-only, one SELECT) lists folders held by more than one project row.
  - Fixtures: new `check:project-create` (the real `createProject` + advisory-lock SQL over a
    pg-proxy in-memory table: folder rule, deleted holder, client-folder aliasing, the race, a
    lock-off control that shows the race, and `assignProjectToClient`'s moves),
    `check:project-scope` (the Director gate's decision table), `check:director-mockups`, `check:director-runs`, `check:director-adapters` (every
    caller's answer).
  - **Not covered:** `deleteClient` — the FK's `ON DELETE SET NULL` moves every project of the
    client to `unassigned`, where one can land beside a same-slug project. And the reverse
    direction: a pending `my_game` mockup doc followed by Game Maker creating `my-game` folds that
    doc into the new project's `director/` tree (existing behaviour, left as is).

- 2026-10-06 — **Invisible Director: pending-key mockup cleanup** (#1069/#1072 follow-up).
  Mockups uploaded under a key that never became a game no longer stay in R2 forever
  (`director/mockupCleanup.ts`).
  - **Two triggers:** removing the last image of a PENDING key (the mockups route's `remove`)
    clears the key's `director/mockups.json`, originals and `director/crops/`. **Admin › Settings ›
    Invisible Director › Clear abandoned mockups** sweeps every pending folder with nothing written
    for N days. N is the app setting `DIRECTOR_PENDING_MOCKUP_DAYS` (default 14, 1–365), like the
    run budget; the worker has no R2 access, so the sweep is the launcher's. Unlisted originals
    (strays) go too once they are older than a 10-minute grace.
  - **Per R2 folder, not per key:** a folder is `r2Slug(key)`, so `my-game` and `my_game` share one.
    A folder is pending only when no project row (live or deleted) and no Director run has a key
    that slugs to it. The first draft compared keys and cleared a real project's folder in the
    fixture.
  - **Lock:** `withProjectKeyLock` (`projectKeyLock.ts`) is a `pg_advisory_xact_lock` keyed by the
    folder slug, with a 30 s `lock_timeout`. It is taken by `createProject`, which every creation
    path calls (Game Maker, Admin, desktop sync, duplicate / Director copy); by `createRun` around
    the mockup read and the draft insert; and by the cleanup, which re-checks "no project, no run"
    inside it. Every query inside the lock runs on the lock's own `tx`, so each holder needs ONE
    pooled connection: `projectInFolder` / `runInFolder` compare by slug in SQL
    (`r2SlugSql`), and `insertDraftRun` takes the `tx`.
  - **Sweep cost:** project and run keys are read once, outside any lock. A folder with a project
    is skipped. One with no mockup objects is skipped. One a run names, or with anything newer than
    the cutoff (or of unknown age), is reported kept. Only the remaining candidates take the lock.
    The banner names each kept folder and why.
  - **Uploads are not lost:** uploads stay lock-free. R2 has no conditional delete, so the cleanup
    first **seals** the doc: a CAS on the ETag it read, to an empty doc with `sealedAt`. Only then
    does it delete the doc. `updateDoc` will not write over a fresh seal: it waits, then answers
    409 `clearing`, and the seal lapses after 5 min if a cleanup died. The sweep also refuses
    (`changed`) a doc that moved since its listing.
  - Fixture: `check:director-mockups` (now 144 checks), plus a `check:director-runs` check that
    every draft insert holds the lock and runs on its `tx`.
  - **Open (closed 2026-10-07, above):** `requireDirectorProjectScope` accepted a free key whose
    folder is an existing project's (`sunken_temple` vs `sunken-temple`). The cleanup refuses to
    clear such a folder.

- 2026-10-06 — **Invisible Director: the Live run screen** (Director card 4C, PLAN 4.3; over
  #1069, #1067 and #1072).
  - `/director/[runId]` is now the Live run screen (mockup 04) for every state past the breakdown;
    the Mockup breakdown panel of #1072 stays the view while the run waits on that checkpoint.
    The page asks the run's event stream from id 0 on open, so the whole history folds into the
    screen, then tails it (one `EventSource` per run id, `Last-Event-ID` on the browser's own
    reconnect, the 5 s polling fallback also reading the stream for refusals). The folding is a
    pure module, `routes/(app)/director/liveRun.ts`: every payload read by shape, nothing trusted,
    nothing rendered as HTML. Fixture: `check:director-live` (63 checks; wired into Lint).
  - **Steps rail** from the summary plus `run_status` rows: done / running / waiting / paused /
    failed / stopped / not reached, with the breakdown's figures and "n of m approved" on Regions.
    **Banner** per state: review n now (scrolls to the panel), the build to review, paused at the
    cap with **Raise cap and resume** (`resume` + `budgetCapUsd`), paused for a person with the
    worker's reason, stopping / stopped / failed (with the last error) / handed off (Play draft +
    Open in Game Maker). Spend against the cap as a bar in the header; RunPod meter adds "n jobs
    queued".
  - **Region groups and galleries** from the coordinator's `plan` activity (batches → groups),
    `job_queued` / `job_done` (drafting → variants to review; a failed render says why), the art
    director's `review` findings (its pick by variant id or letter; a reject sends the region back)
    and the owner's `region_batch` approval. Tiles show the pick (else the first variant, else the
    mockup crop); filters All / To review / Approved / Drafting; click opens the region detail —
    the mockup crop beside the variants, the art director's and QA's words — and any image opens
    full size in a `<dialog>` lightbox. "As they land" galleries list every image key an event
    names under the project (atlas, sheets, symbols, editor, …).
  - **Review panels** for `region_batch` (Approve these n regions / Redo with my note),
    `before_publish` (Play draft, Open in Game Maker, Approve and hand off / Send back) and any
    checkpoint the page does not know (its text and the two buttons), all through the existing
    request-id client; inputs lock while a request is outstanding; refusals shown.
  - **Activity feed** newest first, grouped by the step the row was written in, agent name, text,
    tool chip and the cost of a spend row (a "hide costs" toggle); capped at 150 with "Show older".
    **Message box** sends the existing `message` owner action. Pause / Stop (confirmed) / Resume
    gated by `allowedActions`.
  - Server: `GET /api/director/runs/[runId]/image?key=` serves one image of the run's project out
    of R2 (owner-only, key under the project prefix, no traversal, PNG/JPEG/WebP by magic bytes,
    nosniff + CSP sandbox) and `GET …/variant?atlas=&region=&id=&size=` proxies a rendered variant
    out of the Atlas Maker (same gate, the adapter's own patterns, placeholder SVG → 404, 6 MB cap).
    `RunSummary` gains `r2Prefix` and `game.url` (the project's first game, for Play draft through
    `asAuthoringLaunch`). `check:director-runs` grew to 410 checks (auth, IDOR across projects,
    traversal, content types, the variant proxy); `check:director-mockups` to 118.
  - Rendered in Chromium through the real adapter-node build against a local Postgres seeded with
    six runs (running, waiting on a batch, waiting before publish, paused at the cap, failed,
    handed off) and compared with mockup 04.
  - Guide: `tools/director.md` § Live run. Inventory: `docs/ui-inventory.md` §14 (the variant
    gallery is the second A instance) and §18.
- 2026-10-06 — **Invisible Pipeline Changes: merge, History, roll back** (Director card 5C, PLAN
  5.3; ADR-0007). `POST /api/pipeline/changes/<n>/merge` (`pipelineMerge`, 403 otherwise; body
  `{headSha, requestId}`) re-reads the change and, only when it is open, not a draft, Ready on that
  very head (every Check 1 job passed, `current-games` success, no conflict), mergeable by GitHub's
  own answer, and neither harness-editing nor file-truncated, calls GitHub's merge API as the App:
  `merge_method: squash`, `sha` pinned to the head, `commit_title` `<title> (#n)` (GitHub's own
  squash subject) and an explicit `commit_message` the launcher writes — never the PR body. A
  title or merger name carrying a CI-skip directive (`[skip ci]` and its variants) is a 409 before
  GitHub is asked: GitHub reads the whole squash message, and such a merge would skip main's push
  workflows and the runtime release. A title without a commit scope is a 409 too, by the hook's
  own rule — `scripts/commit-scope.mjs` now holds `SCOPES`, `subjectHasScope()` for the
  `commit-msg` hook (`check-commit-scope.mjs`, unchanged) and `squashSubjectHasScope()` for the
  launcher, so an API squash cannot land an unscoped subject on main: a `revert:` title passes, the
  hook's other machinery forms (`Merge …`, `fixup!`, `squash!`, `amend!`) do not. Branch protection
  stays the gate: a
  ruleset unmet (405), the head moved under the pinned SHA (409) and 422 come back with GitHub's
  status and sentence and nothing recorded. Anything short of Ready is a 409 before GitHub is asked
  ("The head moved: you looked at <7> and the branch is now at <7>.", "Still testing: 7 of 8 checks
  have passed.", the Blocked reason, the draft and conflict sentences). The record is two writes
  in two systems, so it is CLAIMED first: a `pipeline_merges` row with `merge_sha` null goes in
  before the PUT (unique `pr_number` and `request_id`, inserted with no conflict target, so any
  clash answers null and is settled before GitHub is touched — a completed row is `already`, a
  fresh claim by someone else is a 409 naming them, a claim older than 2 min is taken over) and is
  completed from GitHub's answer; a refusal drops it, a transport error keeps it (GitHub may have
  merged). A resend with the same `requestId` is answered from its row without GitHub (a request
  that merged another PR is a 409); a retry or History's `reconcileClaims` finishes a stale claim
  from the PR's own merge state — merged by THIS App's bot (`<slug>[bot]`, the slug read once per
  process with the App JWT via `GET /app`, `githubApp.slug()`) on the claimed head → completed from
  `merge_commit_sha`; merged by a person, by another App, on another head, or not merged → dropped —
  and a merged PR with NO claim is a 409 "merged on GitHub, not from here", never recorded: a merge
  the launcher made always has a claim. One merge per PR at a time in-process; the claim row is the
  cross-process lock. The row: PR, title, head, merge commit, launcher user (id + name), time, the
  approvals that counted (per screen the newest by an approver in standing: diff id, game, screen,
  approver, note, time), `revert_pr` (the revert PR the launcher itself opened for this merge) and
  `revert_of`, set when a PR merges only if a recorded merge names it as its `revert_pr` — a branch
  or title that merely looks like a revert proves nothing. `GET /api/pipeline/merges` (History; the
  `pipelineChanges` tool) first settles claims older than two minutes against GitHub (a write), then
  answers from the table — completed rows only, 200 even with the App unconfigured — newest 200
  first, each with its PR and commit links, `reverts` (what a revert undid), `revertedBy` (the
  merged revert that undoes it NOW: a revert of the revert puts the change back, so it is live and
  rollbackable again) and `revertOpen` (the recorded revert PR when the cached changes list shows it
  open; the list cache carries a generation so a read in flight across a merge can no longer
  re-cache the pre-merge list).
  `POST /api/pipeline/merges/<n>/revert` (`pipelineMerge`; `{reason?}`) opens a revert PR: the
  squash commit must have one parent; its parent's tree, its own and main's tip are read whole
  (`?recursive=1`; a truncated one refuses) and every file the merge changed goes back to the
  parent's entry — one already back is left alone, one changed again on main since is a conflict,
  as is a file turned into a folder or a folder into a file, and the whole revert is a 409 "revert
  by hand" with nothing written; a mode-only change counts, a submodule stays a `commit`. Then one
  tree (`base_tree` main's, `sha: null` deletes), one commit
  on main's tip in the launcher's words only (the typed reason goes in the PR body as its **Why**),
  one branch `revert/<n>-<sha7>`, one PR `revert: <title>` into main — a pipeline change like any
  other, merged from the Changes tab. A resend answers the branch's open PR (200 `existing`); a
  closed or merged revert on the branch's tip is not opened again (one of an earlier branch by that
  name, deleted on merge, is not in the way); a branch the launcher left without a PR, or an open
  PR it never recorded, is used only when the tip is the launcher's own revert commit (one parent,
  "This reverts commit <sha>"), else a 409 naming the branch to delete; a 422 on the ref or on the
  PR (another request won) answers that request's PR and records it; a failed PR create keeps the
  branch for the retry; an unrecorded merge is a 404 and one currently rolled back a 409. UI:
  the header reads `can merge` / `read-only`; the Ready bar offers **Merge into main** (a
  confirmation naming the 7-char and full head SHA and the squash subject, captured before the
  dialog so a refresh cannot swap the head under it; the requestId is kept for **Try again** after
  a 5xx or no answer; then "Merged into main as <7> by <who> · just now" and the list drops the PR;
  any refusal re-reads the change), disabled for a draft, absent for by-hand changes and for
  read-only users ("Merging needs the “Merge pipeline changes” permission."). **History · N**
  (`HistoryPanel.svelte`): rows newest first with PR and commit links, "Merged by X · when", the
  approvals fold, the `revert` tag with "Rolls back #m", "Rolled back by #m" or "Rollback #m is
  open", and **Roll back** (an optional reason) → the page switches to the new change. Also: an
  image asked with an `?artifact` id the cached walk does not hold re-walks only when the walk is
  over 5 s old or the id is newer (the 5B follow-up). Fixture: `check:pipeline-changes` (3981
  checks). Guide: `docs/tools/pipeline-changes.md`. INFRA: the App's Contents and Pull requests
  permissions are now read & write; the App stays off the ruleset's bypass list; "Automatically
  delete head branches" stays on. Not built: Discard branch, the Agents tab (5D).
- 2026-10-06 — **Invisible Pipeline Changes: the Agents tab, agent-definition changes and their
  evaluation** (Director card 5D, PLAN 5.4; ADR-0007 "Agents tab"). `/pipeline`'s **Agents** tab
  lists Director's seven runtime agents as `main` holds them (`services/director-worker/agents/
  <name>.md`, read through the GitHub App: model, effort, tools, the last commit touching the file,
  the open agent-definition changes editing it; `?agent=<name>` deep-links one) and opens one in a
  text editor. The **Validation** panel re-runs, on every keystroke, the worker's own frontmatter
  loader (moved to the pure `services/director-worker/src/agentDefinition.ts`, imported by the
  browser and the server alike; `agents.ts` re-exports it), the runnable-model list
  (`src/models.ts`, what `model.ts` has a request profile for — a priced-only fallback model is
  refused like the worker's boot would) and the adapter allow-lists `check:director-adapters`
  pins: an edit that adds or drops an adapter op is refused as a launcher change, not a
  definition change (`$lib/agentEdit.ts` `validateAgentEdit`, the same verdict on submit). A
  valid, changed definition with a one-line why is **submitted as a pipeline change** (needs
  `pipelineMerge`; read-only otherwise): `POST /api/pipeline/agents/<name>/changes` opens, as the
  App, a branch `agents/<name>-<short>` off main's current commit, ONE commit changing only that
  file (the Git Data API: blob → tree → commit → ref; never a push to `main`), and a PR titled
  `agents: <name> — <why>` labelled `agent-definition` (the label is created if the repo lacks
  it), the launcher user named in the body and never by email. `requestId` is the idempotency
  key (`<short>` is derived from it, so a resend finds its branch and PR — or finishes a branch
  whose PR never got opened — and a resend with other content is a 409); a `baseSha` that is
  not main's blob (the editor is stale), an unchanged file, and a `main` that moved twice while
  the commit was made are 409s; the commit is made again once when main moved under it.
  `GET /api/pipeline/agents[/<name>]` are session-gated like the Changes tab;
  `scripts/check-commit-scope.mjs` accepts the `agents` scope. **The evaluation**:
  `.github/workflows/agent-eval.yml` runs on `pull_request_target` (main's workflow file and
  code; the PR contributes one Markdown file by `git show`, never executed) for a same-repo PR
  with the label that edits exactly one agent definition, runs main's definition and the edited
  one over the agent's reference set (`services/director-worker/src/eval/`: today only
  `mockup-analyst`, over `docs/director/eval/mockups/` scored against `expected-breakdown.json`
  — per expected element ½ status agreement + ½ region agreement, elements matched by box
  overlap; any other agent gets "no eval set" and passes), with a **$20 hard cap** enforced in
  code from the usage the API returns (stop before the next call once the total reaches it;
  "capped" is a failure), posts the commit status `agent-eval` on the PR head and uploads
  `report.json` as the `agent-eval-report` artifact (the shape in `src/eval/report.ts`, kept 90
  days). It needs the `ANTHROPIC_API_KEY` Actions secret (INFRA "Agent eval"; the owner adds
  it; never printed). The change detail of an `agent-definition` PR shows an **Agent evaluation**
  section between the two checks (read from that artifact through the run the status names,
  verified to be the eval workflow's from this repo with a report for this head and agent;
  bounded read, same `safeHref` rules): before/after scores, cost of cap, capped, the per-item
  diff; a failed or capped eval, or a labelled change that does not edit exactly one definition,
  is **Blocked** with `agent-eval: …` (the list counts the status like `current-games`). Merge
  is not here (card 5C); `agent-eval` is not a GitHub-required check (open question). Fixtures:
  `check:pipeline-changes` (the fake GitHub grew the Git Data, labels and eval-run routes),
  the worker's `check:agent-eval` (the scorer and the runner over a fake model, the cap paths),
  `check:agents`. Guide: `docs/tools/pipeline-changes.md`.
- 2026-10-06 — **Invisible Director: New game and Mockup breakdown screens** (Director card 4B,
  PLAN 4.1 + 4.2; over the owner API of #1069 and the breakdown step of #1067).
  - `/director` is the New game screen (mockup 02): Game Maker's project fields and validation
    (the key slugified from the name, Game Maker's own words on a bad or taken key), the Director
    templates per game type with their GAME / USING / LOCKED chips, the preset fields, mockup
    upload (one request per file, retag, remove, fidelity, the ownership check), notes, the
    checkpoints, and the estimate panel against the cap. Create = `POST /api/director/runs` with a
    request id made once per (key, client, template) and resent unchanged on a lost connection;
    then `start` with its own id; then the run page. Mockups upload under the pending key and
    client, which lock while any are stored. A "Your runs" table links each run.
  - `/director/[runId]` (owner-only, the API's 404 otherwise) renders the `breakdown` checkpoint
    (mockup 03): one tab per mockup, the analyst's numbered boxes over the original (red = a
    confirmed clash with a locked item, amber = needs you), the found list with regions and
    status, "Needs your call", font gaps, the staged font requests with **Mark done** through
    `/api/director/fonts`, crops per region, the palette with dropped swatches, and Approve /
    Revise-with-note (note required to revise). The run's other states show the banner and the
    allowed actions only (Start with the New-game refusal carried over, Pause, Resume with a cap
    raise, Stop behind `askConfirm`); the Live run panels are card 4C. Live updates: the page
    follows `/director/[runId]/events` (SSE) and refreshes the summary on every event; `error`
    events of type `refused_request` are shown; a closed stream falls back to polling every 5 s.
  - Server bits: `GET /api/director/templates` also answers the clients the caller may create
    under (`mayTargetClient`, as Game Maker's loader) and the agents the estimate prices with
    their models; `GET /api/director/mockups/image?project=&client=&id=` serves an original
    (same gate as the doc, pending project allowed); `POST /api/director/mockups` takes
    `action=retag`; `GET /api/director/runs/[runId]/crop?region=` serves a crop (owner-only).
    Fixtures: `check:director-runs` (362 checks) and `check:director-mockups` (96) cover them.
  - Rendered in Chromium against mocked API answers and compared with mockups 02 and 03; the
    draft, paused and refused-request states were exercised the same way.
  - Guide: `tools/director.md`. Client types mirror the worker's `Breakdown` in
    `routes/(app)/director/director.client.ts` because the worker's sources import with `.ts`
    extensions the launcher's tsconfig does not accept.
- 2026-10-06 — **Invisible Pipeline Changes screens: the Changes tab** (Director card 5B, PLAN 5.1
  + 5.2; ADR-0007). `/pipeline` now shows the list and the detail over the 5A endpoints, client-side
  fetched and refreshed every minute while visible, `?change=<n>` deep-links a change. The list:
  Testing (*n* of *m*) / Blocked (the failing row's reason in red) / Ready, Dependabot's folded
  apart, a note when forks were skipped. The detail: the Blocked reason in mockup 05's wording
  ("Breaks <game>: 2 of 12 screens look different (win, bigwin)", "Merge conflict with main",
  "Lint: lint failed"), the PR body's "why" as plain text, the files (renames as `old → new`, the
  3000-file truncation named), the diff link, Check 1 as tiles per workflow with job counts and a
  jobs fold, Check 2 as the games table (Build / Game tests / Looks the same, "Show all N") or one
  plain sentence per report state (none / running / skipped / missing / expired / stale /
  unreadable), and under it every changed screen with before / after / diff images
  (`ScreenCompare.svelte`, side by side or one at a time). Approve per diff only with
  `pipelineMerge` — the `(app)` layout resolves it as `canPipelineMerge` beside `canAdmin`, from
  the override layers it already reads, so the page adds no query (the header says `can approve`
  or `read-only`); each block shows who approved and
  when, a lapsed approval in amber, the `withheld` reason, "current-games was posted" once a set
  completes, and **Post approval again** when a re-run reset the status on the same head. A change
  that edits the harness, has more files than GitHub lists, or fails a build/test shows "Merge by
  hand after review" and no Approve button. No Merge / Discard / History (5C) and no Agents (5D).
  New: `GET /api/pipeline/changes/<n>/report/<path>?artifact=<id>` streams one image of the
  current-games report out of the run's full artifact (`current-games-report`) through the App's
  `download()` by byte range — the archive's tail for the central directory (its own range when it
  is bigger than the 64 KB tail), then the entry alone, inflated as it streams — so the launcher
  never holds the artifact; a blob store that ignores the range gets a small archive read whole and
  a large one refused. Same session gate as the detail; the path must be one the report itself
  lists (`reportImagePaths`), so `report.json`, `index.html` and any traversal are 404s; the
  ready report state now carries `images: {artifactId, sizeInBytes, expiresAt} | null` (null once
  the full artifact expired while the report-only one still reads) and `?artifact=` pins the
  answer to that artifact (409 once a re-run replaced it, cacheable 3 days when given). A branch
  controls the artifact's bytes, so a streamed entry is cut off past the smaller of what it
  declares and 32 MB, a whole-archive answer is bounded by its `content-length` and its bytes,
  ZIP64 is refused, and every link the page renders passes `safeHref()` (GitHub pages only). The
  central directory is cached per artifact (the report's own images alone) and read once for a
  cold detail; the walk from a change to its images is single-flighted with a 30 s TTL and redone
  at once for an artifact id it does not know, so a re-run's new images never 409 behind the cache.
  `$lib/server/zip.ts` gained the range helpers (`locateCentralDirectory`,
  `parseCentralDirectory`, `localDataOffset`). Fixture: `check:pipeline-changes` (987 checks: the
  route, the ranges, the whitelist, the expired-images state, the no-range fallback, a central
  directory past the tail). Guide: `docs/tools/pipeline-changes.md`; inventory §2 and §18.
- 2026-10-06 — **Invisible Pipeline Changes backend: GitHub App, changes list + detail, diff
  approvals** (Director card 5A, PLAN 5.1 + 5.2; ADR-0007). `$lib/server/githubApp.ts` turns
  `GITHUB_APP_ID` / `GITHUB_APP_INSTALLATION_ID` / `GITHUB_APP_PRIVATE_KEY` into an installation
  token (minted once, shared, renewed 5 min before expiry, once more after a 401; never logged).
  `GET /api/pipeline/changes` lists every open PR into `main` bar `director-game`, Dependabot's
  apart, each Testing (*n* of *m*) / Blocked (the failing row's reason) / Ready; `GET
  /api/pipeline/changes/<n>` adds files, the diff link, the body's "why", Check 1 (check runs
  grouped by workflow, with job counts; the harness's own jobs are Check 2's) and Check 2 (the
  report read from the new `current-games-report-json` artifact — `report.json` alone, so the
  launcher never holds the images in memory; a run older than that upload falls back to the full
  artifact while it is small — through `$lib/server/zip.ts`; an expired artifact, a report for
  another head or another attempt is a state, not an error).
  `POST /api/pipeline/changes/<n>/approvals` (`pipelineMerge`, 403 otherwise) records a changed
  screen's approval in `pipeline_approvals` (migration `0027`, ids embed the head SHA so a push
  voids them) and, once every diff on that exact head is approved and the run's only failures are
  changed screens, posts `success` to `current-games` on that SHA naming the approvers (never an
  email address; approvals on one head run one at a time; one row per diff per approver). What
  the post trusts: only the run the harness's own workflow file made for the PR from this
  repository; a report naming this head; the run's jobs read from the jobs API for that attempt
  (every job but `report` succeeded); approvers who hold `pipelineMerge` at post time (a lapsed
  approval is named and someone in standing approves beside it). Forks are never listed or
  approved; a change that edits `.github/workflows/**` or `scripts/current-games/**` — anywhere in
  its paged file list, renames included — or has more files than GitHub lists cannot be approved
  through the launcher (its report is its own). The artifact download follows GitHub's redirect
  without the token. Both gates in `$lib/server/pipelineAccess.ts`. `current-games.yml` uploads
  the report-only artifact beside the full one and overwrites both on a re-run. The `/pipeline` tabs are still empty (card 5B). Fixture:
  `check:pipeline-changes`. Env: INFRA "GitHub App (Pipeline Changes)".
- 2026-10-04 — **Anthropic (agents) cost card + Director run budget** (Director Phase 1, tasks
  1.11–1.12; ADR-0006).
  - Prices live in `services/director-worker/pricing.json` (Claude $/MTok, cache ×0.1 read /
    ×1.25 write, RunPod $/s per GPU marked `placeholder`), validated at load by
    `costs/directorPricing.ts`. An optional JSON override in `app_settings`
    (`directorPricingOverride`) is laid over it by `costs/pricingConfig.ts`; a bad or unreadable
    override degrades to the file and says why.
  - `costOfUsage(model, usage, pricing)` is pure and throws on an unknown model.
  - New table `director_spend` (migration `0020_director_spend`) and a new `ProviderId`
    `anthropicAgents`. Its collector sums the `claude` rows month-to-date (Madrid month): total,
    by agent, top 5 runs. It gets a monthly column through `recordAndLock`.
  - `INCLUDED_IN` marks it as a subset of `anthropic`, so neither the page total nor the month
    Total counts it twice. The org-wide Anthropic card notes that it includes agent spend.
  - `ProviderId` now derives from `PROVIDER_IDS`, and `/admin` uses `isProviderId` instead of a
    hand-copied list.
  - Settings → **Invisible Director**: run budget (`DIRECTOR_RUN_BUDGET_USD`, default 25,
    $1–$500; `getDirectorRunBudget()` mirrors `getRunpodIdleConfig()`), the effective price table,
    and the override editor. Actions: `setDirectorBudget`, `setDirectorPricingOverride`.
  - Fixture: `check:director-costs` (wired into Lint).
- 2026-10-04 — **Invisible Director + Invisible Pipeline Changes registered** (Director Phase 1,
  tasks 1.7–1.10). `director` (Create, after Game Config) and `pipelineChanges` (a new **Pipeline**
  stage, accent `#f778ba`) are in `TOOLS`, with icons in `TOOL_ICONS` and the four toolbar twins.
  Defaults: Director is Admin only; Pipeline Changes is Admin plus Pipeline Tester. A new
  capability, `pipelineMerge` ("Merge pipeline changes"), is Admin only. `/director` and
  `/pipeline` are early-access empty pages behind the parent-manifest 403. A new `ToolDef.isNew`
  flag puts a "new" tag on the home card and the Admin › Roles row, and `CAPABILITIES` entries
  take the same flag. Drop it once Director ships its Phase 4 screens. Fixture:
  `check:director-access`. Guides: `tools/director.md`, `tools/pipeline-changes.md`.
- 2026-10-04 — **`GET /api/pipeline/games`, the current-games harness's game list** (Director
  Phase 1, task 1.1; ADR-0004). Read-only, gated by the bearer `PIPELINE_CI_TOKEN` alone (constant-
  time compare; no session ever stands in; unset → 503). Returns every `listGames()` row whose
  project is live (soft-deleted projects' games dropped, global games kept with null project
  fields): key, name, project/client/game type, version, builtAt, the published pointer key
  (`publishedPointerKey` in `projectPaths.ts`, now also used by `publishedRuntime.ts`) and
  `hasOwnBuiltBundle`. Fixture: `check:pipeline-games`; `check:launcher-gates` pins the gate.
- 2026-10-03 — **The home Project selector can no longer disagree with the session.** Owner report
  after duplicating Book of Borut: the copy was missing from the dropdown, the dropdown showed
  BookOfBorutRemake, and the Scene Editor opened `borut-pots-sample`. Cause: the session is
  shared by every tab and moves without this tab knowing (Game Maker Publish pins the project
  it published; a `?project=` tool launch syncs it). A home tab loaded before the Duplicate kept
  its old list and selection, and the tool cards (no `?project=`) opened the session's project.
  Picking the original did nothing, because the original was the option already selected, so
  no `change` fired. Two fixes in `(app)/+page.svelte`:
  - The home page re-runs its loads (`invalidateAll`, at most once per 2s) on `visibilitychange`
    to visible and on window `focus`. Only the home page: a tool page must not switch project
    under an open document.
  - Every online tool card links `?project=<the selected project>`, so a tool opens the project
    the dropdown shows. This also covers clicking a card in a side-by-side window before the
    reload lands. Routes without `resolveToolScope` (`/files`, `/rigger`, `/rig-viewer`, `/comfyui`,
    `/storybook`, `/game-maker`) ignore the param, as before.
  - Guide: [tools/launcher.md § Choosing a project](../tools/launcher.md#choosing-a-project).
    The Duplicate naming half of the report is in [game-maker.md](game-maker.md).
- 2026-10-02 — **`/admin` → promote rig no longer copies the bundle's `source.json`** into `_shared/spines/`, so a shared bundle is a real snapshot (the sidecar let a re-pack in the authoring project rewrite it). Detail: [editor status](editor.md).
- 2026-09-30 — **Build uploads client source maps to Sentry when `SENTRY_AUTH_TOKEN` is set** (`vite.config.js` hidden maps → `build` script runs `scripts/sentry-sourcemaps.mjs launcher build`: inject debug IDs, upload for `RAILWAY_GIT_COMMIT_SHA`, delete every `.map`, fail if one is left in `client/_app`). Without the token the build is unchanged. Owner steps: docs/INFRA.md "Readable stack traces — source maps".

### 2026-10-01 — self-service password change; 12-character minimum
- **`/account/password`** (an `(app)` page, not a tool — no registry entry; linked as *Change
  password* in the home header beside *Getting started* / *Sign out*). Current + new + confirm,
  plain form action. The new password is validated first (`passwordChangeProblem` in
  `$lib/passwordPolicy.ts`: confirm matches, 12+ characters, not the current one, not the email),
  so a typo costs no throttle attempt. Then the login throttle (`checkLoginThrottle` on the IP +
  email → 429), `verifyCredentials` (uniform timing) with ONE message for every failure, recorded
  with `recordLoginFailure`. On success: `recordLoginSuccess`, re-hash, and every OTHER session of
  the user is revoked; the caller's stays. Core in `$lib/server/changePassword.ts`.
- **`revokeUserSessions` moved from `$lib/server/admin.ts` to `$lib/server/auth.ts`** — the admin
  reset and the self-service change share it.
- **Admin create + reset use `MIN_PASSWORD_LENGTH` (12)** instead of a local 8, with `minlength` and
  a hint on both inputs. Existing shorter passwords keep working — sign-in never checks length, and
  nothing forces a reset.
- **`check:change-password`** (51 checks, in CI's launcher-gates step) runs the real route action
  over an in-memory users + sessions store that evaluates the shipped Drizzle conditions through
  Drizzle's own Postgres dialect: signed-out redirect, policy (11 refused / 12 accepted, mismatch,
  equals-current, equals-email) with no throttle attempt consumed, lockout → 429 with no verify,
  wrong/expired current → the same message + a recorded failure, success → other sessions gone,
  this one and another user's kept. 14 planted mutants all killed. `check:launcher-gates` also pins
  that admin create/reset call `passwordLengthProblem` and that sign-in never imports the policy.

### 2026-09-30 — FX, Flipbook and Symbols ask before discarding unsaved work
- **The last three manual-Save tools now call `guardUnsavedWork`.** `/fx` and `/flipbook` dropped
  their own `beforeunload` listener (which covered only a real unload) for the shared guard, so a
  tool-bar switch or Back now asks too; `/symbols` had no guard at all and now has both. The
  launcher guide's "tool-bar switch loses unsaved work" Trap is gone — every tool with a manual
  Save and a dirty state now asks.
- **A backup restore no longer asks twice.** `/symbols` and `/config` restore a version then
  `location.reload()`; with unsaved edits, the guard's `beforeunload` would raise the browser's
  "Leave site?" over a restore the server had already applied (cancelling it left a pre-restore doc on a
  stale ETag). The history dialog already warns that restoring discards unsaved edits, so both
  now mark the doc settled before reloading.

### 2026-09-30 — Leftovers from the docs drift sweep (#872)
- **Invisible Launcher onboarding steps** now describe its real job — sign in, ↻ Sync,
  ☁ Publish / 📦 Deliver — with ComfyUI + tunnel marked optional (`roles.ts` `install.steps`).
- **`/comfyui`'s "keep a pack" note** points at Custom nodes (`nodes.json`) instead of hand-editing
  the pod Dockerfile.
- **`pnpm check:toolbar-icons` runs in CI** (Lint → launcher gates); it had only ever been run by
  hand.
- `scripts/bump-game-engine.mjs` deleted — a game repo's engine submodule is never bumped by hand;
  desktop builds advance it. Stale comments fixed in `ktx2Encode.ts` (mipmaps are off) and
  `flipbookExport.ts` / `bake-editor-doc.mjs` (clips ARE reachability-pruned).

### 2026-09-30 — /admin's cache hint no longer says `games` is behind Cloudflare
- **The "Edge cache & build" card now matches INFRA's "Game freshness".** `games` is DNS-only like
  `app.`, so a zone purge drops nothing for either. For a stale game the hint says to reload with
  `?cb=` and then check `lastHydrate` on the games host's `/healthz`.
- **`verify-runtime-live.mjs` gives the real reason** it never fetches the bare bundle URL: an early
  404 has no cache headers, so a browser or proxy may keep it. There is no edge to hold it.

### 2026-09-29 — Game Config, Win Text and Localization ask before discarding unsaved work
- **Wired the existing guard into the three pages** that tracked a dirty state but registered
  none (`/config`, `/win-text`, `/localization`): a tool-bar switch, Back, a reload or a tab close
  no longer discards unsaved edits without asking.
- **`guardUnsavedWork` now owns both exits.** It registers the `beforeNavigate` guard (in-app
  navigation — `beforeunload` never fires for one) AND the `beforeunload` listener (a real unload —
  `beforeNavigate` cannot hold one), both keyed on the same `cost()`. Sound and the Component
  Editor dropped their own copies of that listener; their behaviour is unchanged.
- **Still exposed:** FX and Flipbook guard only a real unload, Symbols guards nothing — see the
  launcher guide's Traps.

### 2026-09-29 — docs caught up with the code
Open items for onboarding (it is a per-role walkthrough with guide links), local-tool install
paths (persisted in `tool_installs`), the one `allowedPrefixes()` and the 0019 migration (live —
`schema: current`) were already done and are closed. The portal guide now lists Sound for artist,
pipelineTester and audio, says `build` is not a type-check, and points at INFRA for env vars; the
desktop launcher's registry description names publishing; this file's Recent changes were pruned
to 2026-09-08 onward.

### 2026-09-29 — desktop publishing needs no R2 key; builds say which build they are (#866)
With desktop launcher v1.0.56 (`invisible-launcher` repo).
- **☁ Publish goes through the relay by default** (`api/launcher/game-upload`) as the signed-in
  `gamePublish` user, with no R2 credentials. Direct-to-R2 is an owner opt-in and falls back to the
  relay when R2 is unreachable or rejects the saved key — so the bucket's write key can be rotated
  without touching a desktop.
- **Sized against real bundles** (87–390 MB, largest file 30.6 MB): each file is its own PUT, so
  the only real limit is per file — adapter-node's `BODY_SIZE_LIMIT` (code default 32M). Presigned
  URLs were not needed, and would point at the R2 host the Spanish ISP block null-routes.
- **Relay GET** reports the limit actually enforced, `min(64 MB cap, BODY_SIZE_LIMIT)`, and with
  `?key=` lists `{path, size, md5}` of the game's prefix so a republish skips unchanged files.
- **Provenance:** `packages/config-vite/provenance.js` → `buildProvenance()` (version, builtAt,
  `engineSha` compiled, `gameSha`, `lockfileSha256`, `launcherVersion`), baked into
  `window.__IE_BUILD__` and written as `build-info.json` beside the bundle (and into `EMBED.md` §5).
- **Refusals as data:** `bake-editor-doc.mjs` and `build-delivery.mjs --json` emit the flow,
  paytable and missing-art refusals as `{gate, error, details, override}`; the launcher shows the
  reason and offers the named override behind an explicit confirmation. Checks:
  `check:game-bundle-relay` (39), `check:build-provenance` (23). Runbook:
  [guides/publisher-runbook.md](../guides/publisher-runbook.md).

### 2026-09-29 — rolling backups for every whole-doc save (#847, #857)
- `docBackups.ts` `putDocWithBackup(target, text, baseEtag, mode)` owns copy-before-PUT and
  prune-after-PUT for scenes, Flow v2, Symbols, Game Config and component defaults
  (`editor/<project>/component-defaults-backups/<slug(id)>/`). A save that will 409 takes no
  backup; a force save always backs up; a duplicated project starts its own history; only an
  `'auto'` copy opens the 5-minute coalescing window (a restore of the oldest backup no longer
  loses it on the next autosave).
- History endpoints: `/api/flow-v2/backups`, `/api/editor/symbols/backups`,
  `/api/game-config/backups`, `/api/editor/component-defaults/backups` (each behind its route's own
  gate + project scope). `check:doc-backups` (184). Live (#847): the routes answer and a flow
  History → Restore was clicked through on `test2`. Owed: open item 5.

### 2026-09-29 — error reporting + a real `/api/health` (#852)
- `/api/health` is readiness: 200 only when Postgres answers (3 s) and the migrations journal
  reaches the newest migration the build ships; 503 names the state only. A failed boot migration
  is reported to Sentry and turns it red.
- Sentry, dormant until DSNs are set: server `handleError` + `init` (`SENTRY_DSN`), browser
  `hooks.client.ts` (`PUBLIC_SENTRY_DSN`); no query values, cookies, headers or user are sent.

### 2026-09-29 — published runtime snapshots (Game Maker) (#841)
- Players boot an immutable snapshot Publish writes to R2 `<client>/<project>/published/`; new routes
  `/api/published/f/<token>/<project>/<id>/…` (immutable asset serving, streamed) and
  `POST /api/game-maker/rollback`; `/api/editor/runtime` picks snapshot vs live by `authoring=1`.
  Every `deploy/` writer runs under `runtimeBundleCache.withDeployWrite` (per-project mutex + a
  launcher-wide cap of 2 assembles). Detail in [game-maker.md](game-maker.md).

### 2026-09-28 — asset-pipeline gaps: symbol rigs, sounds prune, boot splash in the bake
- Stranded symbol rigs are reported (`SymbolExportIndex.spinesMissing`) at bake, publish and
  boot, and the online publish now shows the author a ⚠ note (`PublishResult.spinesMissing`).
- `POST /api/editor/export-boot` (deploy-token gate) exports the boot splash, and
  `bake-editor-doc.mjs` calls it before the pull, so desktop/delivery builds ship the current one.
- `pull-project-assets.mjs` prunes `sounds/` — detail in [sound.md](sound.md).

### 2026-09-28 — access checks consolidated and tightened (#811, #812, #814, #818, #826, #827)
One pass over every launcher route that decided access from a login alone or from something the
request named. What exists now:
- **`requireProjectScope(user, project)`** (`toolScope.ts`) on every session-gated authoring API
  that takes a project; refusal is a 403, unknown keys included. Component routes use
  `requireOptionalProjectKey`. Publish (`game-maker/publish`, `register-game`) requires
  `canAccessProject`.
- **`sessionProjectScope`** re-checks the session's stored project on every `gate()` and
  `resolveToolScope` read, and clears it (compare-and-clear) once access is gone; save actions
  scope through `resolveActionScope` and never fall back from a named project.
- **`/api/lease`** requires access to the project, the project's own client, and the tool the lease
  is for; `/api/deploy/f/…` serves from the project's DB client; `partner-session` mints only for a
  card the caller could see; `git-credentials` is `gamePublish`-gated; creating/duplicating under a
  client needs that client; `adminPanel` holders who are not admins cannot act on admin accounts;
  a password reset signs the user out everywhere; the DB browser masks `app_settings` values not on
  an allow-list.
- **Served R2 content** (`/api/editor/asset`, `/api/fonts/asset`, `/rig-viewer/file`,
  `/api/files/download`) takes its headers from `$lib/server/userContent.ts` (extension allow-list,
  `nosniff`, sandbox CSP, attachment for HTML/SVG/XML); baseline security headers on every dynamic
  response in `hooks.server.ts`; `ADDRESS_HEADER`/`XFF_DEPTH` default in `scripts/start.mjs`; login
  timing is uniform.
- The pure decisions live in `$lib/accessRules.ts`; `check:launcher-gates` (292),
  `check:project-scope` (41), `check:lease-scope` (26) and `check:deploy-read` (30) run in CI and
  each was mutation-tested. Verified live on each deploy that every touched route still boots and
  refuses a signed-out caller; the signed-in refusals are open item 5.

### 2026-09-18 — publish capability, native pop-ups, rig guard
- **`gamePublish` now actually lets someone publish.** `game-maker/publish` + `publish-all` checked
  `adminPanel`, and `register-game`, `game-upload` and `projects` (POST) compared a literal `'admin'`
  role; all now read `GAME_PUBLISH_CAPABILITY` through `$lib/server/launcherAuth.ts`
  (`requireLauncherAdmin` / `requireLauncherPublisher`), which replaced six copies of the bearer
  parser. `tunnel-bundle`, `models-manifest` and `comfyui-nodes` stay owner-only by design.
- **No native browser pop-ups remain** (46 calls in 11 files): `src/lib/dialogs.svelte.ts`
  (`askConfirm` / `askMessage` / `askText`, one `<DialogHost>` in the layout, FIFO). The
  `beforeNavigate` unsaved-work guards go through `src/lib/unsavedGuard.ts`, which **cancels first
  and re-issues on confirm** (`history.go(delta)` for Back/Forward). `check:native-dialogs` fails on
  a re-introduced call. Out of scope: `static/rigger/cinematic.js` (6 calls, vanilla JS).
- **A rig the build could not resolve no longer ships in silence.** `EditorArtIndex.spinesMissing`
  collects every placed rig whose bundle prefix resolved to nothing; the bake, the online publish
  and game boot all report it (`$lib/rigBundleKey.ts`, `check:rig-bundle-key`). A bundle NAME
  from a `spine`-kind param is still unguarded.
- Desktop launcher v1.0.54–1.0.55: **📦 Deliver** (a partner-hosted build with ▶ Play it) and a
  publish that backfills engine packages a game repo's `package.json` predates — see
  [tools/invisible-launcher](../tools/invisible-launcher.md) and
  [status/engine-history](engine-history.md) (2026-09-18).

### 2026-09-17 — publishing from a line that cannot reach R2
- **`POST`/`PUT /api/launcher/game-upload`** relays a built bundle through Railway into
  `test_server/<key>/` (a version folder since 2026-12-19, above), verifying every file before it
  registers and carrying the project pin
  forward (`$lib/server/gameBundleRelay.ts`, `check:game-bundle-relay`). The online-runtime guard is
  ported and fails closed. `scripts/publish-game-via-portal.mjs` is its plain-node twin (resumable;
  pokes `/refresh` and waits for the new bundle). `BODY_SIZE_LIMIT` got its 32M code default.
- A desktop ☁ Publish now builds the latest engine, game layer included — game repos no longer
  carry `apps/lines/src` ([status/engine-history](engine-history.md), 2026-09-17).

### 2026-09-16 — Game Maker card: `shared runtime` chip + a protocol-drift warning
The card read "lines runtime" on every game (it's one shared bundle); it now reads
`shared runtime`, and an amber `protocolDrift` chip flags a published mock protocol that trails the
game kind (both read `mockProtocol.ts`). `gameProfileChips.fixture.ts`. Doc: `docs/tools/game-maker.md`.

### 2026-09-09 — project delete is a soft delete, purge is separate
`?/deleteProject` was one unguarded click. Now: `projects.deleted_at` (migration 0019) tombstones the
row — its `read_token` and client survive and **Restore** is one click, R2 untouched; games go with
the project. **Purge** is a separate action on an already-deleted project, needs the key typed,
erases both R2 roots (`<client>/<project>/`, `editor/<project>/`) and refuses on a slug collision
or on project data outside those roots. `ConfirmDialog.svelte` (native `<dialog>`, page inert while
busy) and a lazy `GET /api/admin/project-footprint` show the exact object count and bytes.
`projectPurge.fixture.ts` (13).

### 2026-09-08 — online projects buildable on the desktop
`GET /api/launcher/projects` derives a build profile from the project's game kind when none is
stored (flagged `derived: true`, so a local block wins), sends `gameType`, and accepts one on create
only; `protocolFor` moved to `mockProtocol.ts`. Desktop v1.0.44–1.0.45 added the read-only game-kind
row and **🏗 Scaffold** for a project that has no repo. `verify-launcher-profile.mts` (17).
