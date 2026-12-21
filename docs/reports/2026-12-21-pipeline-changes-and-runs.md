# Pipeline Changes, merge runs and fix runs audit — 2026-12-21

> **Snapshot of `main` `5e3e4d5`.** A dated report, not a living doc: current state stays in
> `docs/status/<tool>.md` and `docs/director/`. Tracker item: Road to Gold Master **PR-02**. This is
> the first part of the piece the
> [2026-12-18 permissions and multi-user audit](2026-12-18-permissions-and-multi-user.md) listed as
> not covered (§5 item 3): Pipeline Changes, merge runs and fix runs, with the GitHub OIDC
> verification.
>
> **How it was made:** one read, by hand, of every route under `routes/api/pipeline/` and
> `routes/api/bugs/[number]/fix-runs/`; `lib/server/githubOidc.ts` whole; the job gate
> (`verifiedJobClaims`, both `jobRun`s, the result body reader, `pipelineRunResultUpload.ts`, the
> spend writers); `pipelineAccess.ts`; approvals (`approveDiff`, `standingOf`, `harnessJobsBlocker`,
> the report image route); `mergeChange`, `markReadyForReview`, `revertMerge`, hold and resume, the
> start of a merge run and its Accept; and both workflow files, `bug-fix.yml` and `merge-main.yml`.
> Every finding was re-read at the cited lines. The four fixes were then run against the real route
> handlers in the existing fixtures, and each new check was run failing with its fix taken out.
> Nothing was deployed and no live URL or GitHub setting was probed.
>
> **What it did not read:** how a job's result is judged once it is in
> (`bugFixRunsChange.ts`, `pipelineMergeRunsResult.ts`, `pipelineMergeRunsDiff.ts`,
> `pipelineMergeRunsBuild.ts`), the jobs' own scripts (`scripts/bug-fix/`, `scripts/merge-main/`),
> the Agents tab's edit rules, the Catalogue tab, the re-record of runtime bytes past its header,
> and Update from main past its gate. Those have their own gates (`check:bug-fix-runs`,
> `check:merge-main-runs`, `check:bug-fix-workflow`, `check:merge-main-workflow`,
> `bug-fix-proof.yml`), which pass, but this audit did not re-derive them. Items that depend on
> GitHub's or R2's live behaviour are marked **(unverified)**.

## 1. Verdict

- **Session routes: sound, with one gap, fixed here (P1).** Every read under `/api/pipeline/`
  needs a session holding the `pipelineChanges` tool; every write also needs `pipelineMerge`
  (default: admin only). Fix runs need the bug to be visible to the caller and both
  "Start fix runs on pipeline bugs" and "Triage pipeline bugs", for Start, Build and Stop alike.
  The two CI routes (`games`, `profiler-lab`) take the CI bearer token alone, compared in constant
  time. Every write goes through `readPull`, which refuses a fork, a Director game and a pull
  request not on `main` — except Mark ready for review, which did not.
- **GitHub OIDC verification: sound.** RS256 only, a published `kid` only, issuer, audience and
  time claims, the signature checked before a claim is read. On top of it the caller pins the
  repository, both workflow refs to the file on `main`, the ref, `workflow_dispatch`, the
  environment, first attempt, a GitHub-hosted runner and the App's own bot as the actor, and then
  binds the token's `run_id` to one run in the database, once, after reading that Actions run back
  through the App. A person dispatching the workflow by hand, a re-run, the workflow on a branch,
  and another run's token are each refused. One small robustness defect, fixed here (P3).
- **The jobs: sound as designed.** In both workflows the model runs under `env -i` with no OIDC
  request variables, no Actions token and no key in its environment; the step that mints the token
  runs main's pristine copy after every sandbox is killed. `merge-main.yml` installs main's
  dependencies before any of the change's files are laid out. Not re-proved here.
- **Multi-user: sound.** A merge is claimed in a database row before GitHub is asked and pinned to
  the head the person saw; an Accept is a lease on the run's row; a result is taken once; Start is
  idempotent by request id. The per-key locks in the process are a convenience on top of these.

## 2. Findings

| # | Severity | Finding | Where | Fix |
|---|---|---|---|---|
| P1 | Low — **fixed in this change** | **Mark ready for review took any pull request of the repository.** It read the pull request raw, so a holder of `pipelineMerge` could take a fork's draft, a Director game's draft or a draft not aimed at `main` out of draft by calling the route with its number. Every other action refuses those as "not a pipeline change" (404). The page never offers it, so it took a hand-made request. Whether GitHub lets the App do this to a fork's pull request is **(unverified)**; a Director game's is the App's own repository and is allowed. | `lib/server/pipelineMerge.ts` (`markReadyForReview`), route `changes/[number]/ready` | It reads the pull request with `readPull`, as the other actions do. Guard: `check:pipeline-changes` ("ready: a draft that is not a pipeline change …"), which answered 200 and made the GraphQL call before the fix. |
| P2 | Low — **fixed in this change** | **An approval kept counting after its approver lost the tool.** Approvals are re-counted against who holds the right today. That count looked at `pipelineMerge` only, while the approval's own gate needs the `pipelineChanges` tool as well. An account whose tool was revoked but whose capability row was left on could no longer approve, yet its earlier approvals still completed a set. | `lib/server/pipelineChanges.ts` (`standingOf`) | Standing is the gate: the tool and the capability. Guard: `check:pipeline-changes` ("an approver who kept pipelineMerge but lost the tool itself …"). |
| P3 | Low — **fixed in this change** | **A key list with no usable key emptied the OIDC key cache.** A refresh that failed kept the keys there were; a refresh answered 200 with an empty or unreadable `keys` list replaced them with nothing, so every job call was a 503 until the next allowed refetch (a minute). It fails closed, so no token was ever accepted wrongly; a run's result post retries. | `lib/server/githubOidc.ts` (`load`) | An answer with no RSA signing key is a failed read. Guard: `check:bug-fix-runs` ("OIDC: an answer that lists no usable key …"). |
| P4 | Low — **fixed in this change** | **A rollback's reason went into a public pull request as written.** The Agents tab already neutralises `@name` and `#123` in the text a person types (a word joiner after the mark); the revert pull request's body did not, for the reason, the reverted change's title or the two names. `@someone` paged them, and `fixes #12` in the reason would close #12 when the revert merged. Only a `pipelineMerge` holder can write it. | `lib/server/pipelineMerge.ts` (`revertMerge`) | The same `unlinked`, now in `lib/server/pipelineText.ts` (a name the fix-run rules already protect), on those four texts. The "Reverts #n" link itself stays. Guard: `check:pipeline-changes` ("…its body naming #40 … whose @ and # page and link nothing"). |
| P5 | Low — **left** | **The job token is matched to the repository by name, not by id.** `repository` is compared with `GITHUB_ENGINE_REPO`; `repository_id` and `repository_owner_id` are not pinned. GitHub's own guidance prefers the ids, because a name can be re-registered after a rename or a deletion. Here that cannot be used: the token's `run_id` must also be an Actions run the launcher reads back through its App in its own repository, and the actor must be the App's bot. | `lib/server/bugFixRuns.ts` (`jobClaims`) | Code task, defence in depth: pin `repository_id` (read once through the App). |
| P6 | Low — **left** | **Update from main and Mark ready for review leave no record of who pressed.** Merge, approve, hold, resume, rollback, Start, Accept and Discard name the person in a row or a comment. These two are done as the App and say nothing, so GitHub shows only the bot. | routes `changes/[number]/update`, `changes/[number]/ready` | Code task: a one-line comment on the pull request naming the person, as hold does. |
| P7 | Info | **The per-key locks are per process.** `merging`, `accepting`, `approving`, `holding`, `reverting` serialise inside one launcher. During a deploy two launchers overlap for a moment. Merge, Accept, the result and Start are held by database rows, so nothing doubles. Two approvals completing a set at once could post the same `success` twice, and a hold pressed twice could comment twice. | `lib/server/concurrency.ts` users | None needed. |
| P8 | Info | **A run's spend is the first report per model.** A second result for the same run and model is not added, by design (a replay bills once), so a job that reported low and then high keeps the low figure. Only that run's own job can report at all. | `bugFixRunsStore.ts`, `pipelineMergeRunsStore.ts` | None needed. |
| P9 | Info **(unverified)** | **A large result is uploaded with a signed address that carries no size limit.** The launcher reads it bounded, checks size and sha256 against what the job said, and deletes it. An oversized object that is never pointed at stays until the bucket's lifecycle rule for `_runs/` removes it; that rule was not checked on the bucket. | `lib/server/pipelineRunResultUpload.ts` | Confirm the lifecycle rule in `docs/INFRA.md` against the bucket. |

## 3. Checked and found sound

- **Who may call what.** Reads: `changes`, a change, its merge runs, a report image, `merges`,
  `agents`, an agent, `catalogue`, `bugs` — the tool. Writes: approve, merge, rollback, hold,
  resume, update, re-record runtime bytes, mark ready, resolve, accept, discard, read a resolved
  file, open an agent change — the tool and `pipelineMerge`. The page's loader checks the same
  entitlement as the routes.
- **A person acts on what they saw.** Merge, Accept, Update and the re-record each take the head
  SHA the page showed and refuse a head that moved (409). An approval names its head in its id and
  is void on a new one. A merge's `requestId` replays to the same merge and is refused for another
  pull request.
- **Approvals cannot turn a broken run green.** The status is posted only when the report is the
  current head's, the change does not edit the harness, every changed screen has an approval from
  someone in standing, and every job of that run but `report` succeeded.
- **Report images.** A path is served only when the head's own report lists it; the `artifact`
  parameter is compared, never fetched; the answer is sandboxed and `nosniff`.
- **A resolved file** is read from the run's own row, only for a run of that change with a
  proposal waiting, only for a path the proposal lists.
- **What the launcher sends to GitHub.** The squash message is the launcher's own, never the pull
  request's body; a CI-skip directive in the title or the merger's name refuses the merge; hold
  notes lose `@` and backticks.
- **The job gate.** No token: 401. A token that does not verify: 401, naming the claim and never a
  value. A wrong claim: 403. An unknown run: 404. An unbound run is bound only while `dispatched`,
  only after GitHub confirms the Actions run's title carries that run's id and its workflow file,
  and a unique index refuses one Actions run for two runs. The fix and merge audiences and workflow
  paths differ, so one kind's token opens nothing of the other's.
- **Answers to a job carry no text of the run**, because the job's log is public.

## 4. Not covered — the next pieces

1. How a result is judged: `bugFixRunsChange.ts` (what a fix run may change) and the merge run's
   result, diff and build modules. Their fixtures pass; a hand read is owed.
2. The jobs' scripts (`scripts/bug-fix/collect.mjs`, `scripts/merge-main/{merge,collect}.mjs`) and
   the sandbox proof, read against the workflows.
3. The Agents tab's edit rules, the Catalogue tab, and the re-record of runtime bytes.
4. On GitHub itself: the `bug-fix` environment's deployment branches and secret, the App's
   permissions, branch protection on `main`. These are settings, not code.
5. P5 and P6 above.
