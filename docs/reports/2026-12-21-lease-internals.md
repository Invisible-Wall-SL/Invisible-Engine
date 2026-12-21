# Lease internals audit — 2026-12-21

> **Snapshot of `main` `1c4bcce`.** A dated report, not a living doc: current state stays in
> `docs/status/<tool>.md`. Tracker item: Road to Gold Master **PR-02**. This is the piece the
> [2026-12-18 permissions and multi-user audit](2026-12-18-permissions-and-multi-user.md) listed as
> not covered (§5 item 2): the lease itself, and the two lease questions the concurrency design doc
> leaves open.
>
> **How it was made:** one read of `lib/server/lease.ts`, `routes/api/lease/+server.ts`,
> `lib/leaseState.svelte.ts`, every `new LeaseState(…)`, the three server-side writers that read a
> lease before writing (`liveLeases`), and the Python twin `services/_shared/iw_common/lease.py`
> with `presence.py` and its callers in `atlas-tool` and `sheet-tool`. Every finding was re-read at
> the cited lines. The real `lease.ts` was then run against a local PostgreSQL 16 over the committed
> migrations (`check:lease-internals`, 35 checks, including 24 sessions acquiring one doc at once),
> and the real `lease.py` against a bucket with R2's precondition semantics (`test_iw_lease.py`, 41
> checks). Nothing was deployed and no live URL was probed.
>
> **What it could not see:** a real two-browser run; live R2 (whether its 409
> `ConditionalRequestConflict` and `If-Match` on a delete behave as the code assumes); the
> production `doc_leases` rows; clock agreement between Railway containers. Items that depend on
> them are marked **(unverified)**.
>
> **What this change fixes:** L1 to L4, each with a guard that was run failing without the fix. L5
> to L9 are listed for the owner to queue.

## 1. Verdict

- **Authorization: sound.** A lease can be taken, renewed, read, taken over or released only by a
  signed-in user who holds the tool the lease is for and can open the project, and only keyed on
  that project's own client (`+server.ts:116-124`, pinned by `check:lease-scope`). The key never
  becomes a path on the launcher side (it is four columns of a primary key), so there is nothing to
  traverse. The holder's name and email go only to callers who passed that same gate; the holder's
  session id never leaves the server.
- **Correctness, launcher (Postgres): sound.** Take, renew, release and take over are one statement
  each, conditional on the holder, and every timestamp is the database's `now()`. No race was found
  and none could be produced against a real Postgres.
- **Correctness, Python tools (R2): three small defects, fixed here** (L1 to L3). The claim itself
  is conditional as designed (`If-None-Match: *` to create, `If-Match` to replace what was read).
- **The lease is still only a hint.** No authored save checks it on the server; every one of them
  is held by its own ETag precondition, which is why none of the findings below loses work.

## 2. Findings

| # | Severity | Finding | Where | Fix |
|---|---|---|---|---|
| L1 | Medium — **fixed in this change** | **A video session's own Stop could make its dispatcher stand down as "taken over".** Stop takes the lease over as the container's own holder. When that write landed between the dispatcher's read and its compare-and-swap renewal, the renewal lost the swap and `acquire` answered "somebody else has it". A dispatcher with nothing in flight then dropped the session and wrote no terminal status, so the stored session went on reading `running` until someone opened it. The same answer met two presence beats of one tab that overlapped. | `services/_shared/iw_common/lease.py:207` (was `return False`); callers `services/atlas-tool/video_runner.py:1096-1101`, `:2243` | A write that loses its swap re-reads the row: held by this same holder, it is still held. Another holder, a row that is gone, or a store that will not answer is still "not ours". Guard: `services/_shared/test_iw_lease.py` (`test_losing_the_swap_to_ourselves_is_still_holding`). |
| L2 | Low — **fixed in this change** | **A lease row with a timestamp that is not a number raised out of `acquire`, `heartbeat` and `held_by`.** The row is an object in the project's tree; `int()` on a string, a list or `Infinity` threw `ValueError` / `TypeError` / `OverflowError` through a module whose contract is to fail open, into the render dispatcher or as a 500 on `/presence`. Such a row can be written by hand through the file browser (L8). | `lease.py:119-133`, `:193`, `:294`; `presence.py:67` | `lease.ms()` reads anything that is not a finite number as 0, so a malformed row is an expired one, as a body that is not JSON already was. Guard: `test_iw_lease.py` (`test_a_malformed_row_is_an_expired_one`). |
| L3 | Low — **fixed in this change** | **At the millisecond a lease expired, Python called it neither held nor takeable.** `held_by` used `expiresAt > now`, `is_takeable` uses `expiresAt < now`; the launcher's `liveLeases` uses `>=`. | `lease.py:294` | `held_by` uses `>=`. Guards: `test_iw_lease.py`, and `check:lease-internals` pins both edges in both halves. |
| L4 | Low — **cap fixed in this change; sweep left** | **`docKey` was any string of any length.** The other three parts of the key are checked against the tool registry and the database; `docKey` is the caller's own word, and each new value inserts a row. Nothing ever deletes an expired row: a crashed tab's row stays until that doc is next leased. Bounded by the number of docs in normal use. | `routes/api/lease/+server.ts:67-75`; `lib/server/lease.ts` (no sweep) | A `docKey` over 512 characters is a 400 before the lease is touched. Guard: `check:lease-scope`. **Left:** deleting rows long past expiry. Code task, low value. |
| L5 | Medium — open question, **left** | **A lease holder is a login session, not a tab.** See §4.1. | `lease.ts:74-79`, `:134`, `:175-185` | Code task, with one product choice for the owner. |
| L6 | Medium — open question, **left** | **A forced Game Config save replaces blocks its author cannot see.** See §4.2. | `lib/server/writeGuard.ts:26`, `routes/api/game-config/+server.ts:64`, `lib/server/gameConfigStorage.ts:317` | **Owner decision.** |
| L7 | Low — **left (unverified)** | **The Python release is a read, then an unconditional delete.** A takeover that lands between the two is deleted with it: the new holder's next heartbeat finds no row and re-creates it, and for those milliseconds the lease is free. The launcher's release is one conditional `DELETE` and has no such window. Already described in the function's own docstring. | `lease.py:254-271`; `storage.delete` takes no precondition | Code task: delete under `If-Match` of the row just read, if R2 honours it on `DeleteObject` (not checked here). |
| L8 | Low — **left; accepted by the owner 2026-12-21** | **Lease objects are ordinary files in the project tree.** Any holder of the file browser can upload or delete `<client>/<project>/_leases/…`: a far-future row under another holder's name makes the video dispatcher leave that session alone until someone presses Stop (the takeover), and shows a made-up name in the Atlas / Sheet banner. It stays inside the project the user can already write, and loses no work. | `lib/server/ftpScope.ts:65-73` (`assertWritable` refuses storybook and shader trees only) | **Owner decision**, the same one as C6 of the 2026-12-18 report: refuse file-browser writes into folders the tools own; add `_leases/` to that list. **Decided 2026-12-21: leave as is** (C6), so `_leases/` stays writable from the file browser. |
| L9 | Low — **left (unverified in a browser)** | **Client edges where a tab edits with no lease.** (a) Opening item A, then B, then A again quickly on a per-item tool sends release(A) as a beacon and acquire(A) as a fetch; if they arrive in the other order the row is deleted under the tab, which re-acquires on its next 10 s tick. (b) A page restored from the back/forward cache released on `pagehide` and never re-acquires (already in the design doc). In both, the ETag still guards the save. | `lib/leaseState.svelte.ts:209-222`, `:265-284` | Code task: send release through the same ordered queue as acquire (as `presence.js` does), and re-acquire on `pageshow`. |

## 3. Parity, launcher (TypeScript) and Python tools

| | Launcher `lease.ts` | Python `lease.py` | Verdict |
|---|---|---|---|
| Store | Postgres `doc_leases`, primary key `(tool_id, client_key, project_key, doc_key)` | One R2 object `<client>/<project>/_leases/<tool>/<doc>.json` | Same four parts, same order. Deliberate (design doc, Phase 3a). |
| Timings | heartbeat 10 s, expiry 45 s | the same | Pinned by `check:lease-internals`. |
| Record | the nine columns | the same nine fields, plus `holderName` (no `users` table to join) | Pinned by `check:lease-internals`. |
| Take | one conditional upsert | read, then `If-None-Match: *` or `If-Match` | Same rule: free, expired or already ours. |
| Expiry edge | takeable at `expires_at < now()`, live at `>=` | the same after L3 | Pinned. |
| Take over | unconditional upsert | unconditional put | Same. |
| Renew | never takes a row it does not hold; the client re-acquires on its next tick | also takes a free or expired row | Different by design, stated in `heartbeat`'s docstring: a dispatcher has no "next tick". |
| Release | one conditional delete | read, then delete | L7. |
| Clock | the database's `now()` for every claimant | each container's own clock | Different, stated in `_now_ms`. Relies on NTP **(unverified)**. |
| Holder | `(user, login session)` | presence: `(user, tab)`; renders: `(service, container)` | **Different.** The Python half already has the per-tab holder that §4.1 asks about. |
| When the store is down | the request fails; the page treats that as "not read-only" | every call answers "proceed" | Both fail open. |

## 4. The two open questions

### 4.1 A lease is held by a session, not a tab (L5)

**Today.** The holder is `(userId, sha256 of the session cookie)`. Every tab of one browser login is
the same holder. So, as `check:lease-internals` now pins against Postgres:

- a second tab on the same doc is **granted** the lease; neither tab is read-only, and the banner's
  "You have this open in another tab" branch (`PresenceBanner.svelte`, `heldBy.mine`) cannot be
  reached from the same login, since the server never refuses a holder to itself;
- closing either tab, or pressing Done on the Model Viewer's defaults card, **deletes the row under
  the other tab**. That tab's next heartbeat answers `held: false` with no holder, it stays
  editable, and it re-acquires one tick later. In that gap of up to about 20 s another user's poll
  takes the lease, and the first tab turns read-only with its unsaved edits kept;
- the server-side writers (pots add-on, bonus import, font swap) skip "the caller's own tabs" by
  session id, so they write under the caller's own open editor in another tab.

**Risk.** No lost work: every save is still compared against its ETag, so the second of two tabs
gets a conflict, not a silent overwrite. The cost is that one person is never warned about their
own second tab, and a lease can change hands while a tab still shows as editable. The same person
in two browsers is two sessions and is handled correctly.

**What closing it takes.** A tab id (kept in `sessionStorage`, as `presence.js` does) sent with
every lease call and made part of `holder_session_id`; the server-side writers then compare the
session part only. No migration. **A code task, with one product choice the owner should make
first:** a person's own second tab becomes read-only with a Take over button, which is a visible
change for anyone who works in two tabs today.

### 4.2 A forced Game Config save overwrites other blocks (L6)

**Today.** `/config` and `/characters` load the whole Game Config and send the whole doc back. On a conflict the author may choose "Overwrite with mine": the request carries `force: true`,
`writeBaseEtagJson` returns no precondition (`writeGuard.ts:26`), and `saveGameConfigDoc` writes the
doc unconditionally (`gameConfigStorage.ts:317`). The stored doc becomes the page's copy from when
it loaded, including the `models` and `arcade.world3d` blocks those pages do not show (design doc,
"Open questions"; the page side was not re-traced here). An edit a colleague made to those blocks
from the Model Viewer in between is reverted without being named. The replaced bytes are kept by
the save's backup (`/api/game-config/backups`) and can be restored.

**Risk.** A real but narrow loss: it needs a conflict, an explicit overwrite, and a colleague's
edit to a block the overwriting author cannot see. It is recoverable, but nobody is told to look.
A normal (not forced) save is unaffected: it is refused by the ETag.

**Code fix or decision.** **Owner decision**, as the design doc already records. The fix is small
once decided: a forced `PUT /api/game-config` reads the stored doc, keeps its `models` and
`arcade.world3d`, and writes under `If-Match` of what it just read. The decision is whether "mine"
should mean "everything on my page" or "everything I can see".

## 5. Checked and found sound

- **Who may use `/api/lease`:** login, the tool (`leaseEntitlingTool` plus the caller's grants,
  role and per-user), the project (`canAccessProject`), and the client the project really belongs
  to, for all four actions and before any row is touched. Every page's lease `toolId` is one its
  save route also requires, so no page's lease is refused to a user who can save there
  (`gameConfig` from `/characters`, `/cards` and the Model Viewer card; `componentEditor` → `editor`).
- **What a refusal reveals:** the holder's name, email and timings, to callers who passed the gate
  above; an unknown project answers exactly as a forbidden one. The session cookie is `SameSite=Lax`,
  so another site cannot post a takeover.
- **Take:** of 24 sessions acquiring one free doc at once, exactly one holds it and every other is
  told that same holder.
- **Renew:** only by the holder. After a takeover, or after expiry and someone else's acquire, the
  old holder's heartbeat answers not-held and changes nothing: a renewal cannot resurrect a lease
  that has moved. A holder may renew past expiry only while nobody has taken it.
- **Release:** deletes only the caller's own row; after a takeover the old holder's release leaves
  the new lease alone.
- **Take over:** always granted, reachable from the banner on every leased tool, and from Stop on a
  video session.
- **Check-then-write:** the three writers that read `liveLeases` and then write (pots add-on, bonus
  import, font swap) write each doc under `If-Match` (the add-on's was re-read here; the other two
  are as the 2026-12-18 report traced them), so a lease taken between the check and the
  write costs a refused write, not a lost one. They key the lease as the pages do.
- **Python claim:** create-only when nothing was read, compare-and-swap otherwise; a claim that
  raced another loses; R2's transient 409 is retried, never read as success; a renewal that raced
  a takeover reports the lease lost; a renewal that raced the holder's own release does not
  re-create the row.
- **Python presence:** the holder is the signed launch identity plus a tab id, never the request
  body; the doc key cannot contain `/`; the project prefix comes from the signed session.
- **Notes, not findings:** `lease.ts:143` retries by recursion where its comment says "once"
  (it ends as soon as the row exists or the acquire wins); `activeAgoMs` (`:147`) subtracts a
  database time from the launcher's clock, which only skews the banner's "active N ago".

## 6. What remains

1. **L5:** owner choice on a person's own second tab, then the per-tab holder.
2. **L6:** owner decision on what a forced Game Config save keeps.
3. ~~**L8:** fold `_leases/` into the C6 decision on the file browser.~~ Decided 2026-12-21: left as is, with C6.
4. **L7, L9, the L4 sweep:** small code tasks.
5. A live two-browser run of take, take over and release on one leased tool, and a Stop pressed on
   a running video session with nothing in flight (L1's case), on the deployed services.
