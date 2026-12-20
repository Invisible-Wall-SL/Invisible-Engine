# Permissions and multi-user audit — 2026-12-18

> **Snapshot of `main` `92bafdf`.** A dated report, not a living doc: current state stays in
> `docs/status/<tool>.md`. Tracker item: Road to Gold Master **PR-02** ("make sure the permission
> system is solid, so multiple people can use the pipeline without overwriting their work and that
> permissions only allow people to manage what they see").
>
> **How it was made:** two read-only audits of the code (`pipeline-concurrency` for lost updates,
> `launcher-studio` for authorization), then every finding rated high was re-read by hand at the
> cited lines. Nothing was deployed and no live URL was probed.
>
> **What it could not see:** live R2 contents, the database's grant rows, the GitHub ruleset, and a
> real two-browser run. Items that depend on them are marked **(unverified)**.
>
> **What this change fixes:** A1 only (with a new gate). Everything else is listed for the owner to
> queue; each row is small enough to be one pull request.

## 1. Verdict

- **Authorization.** The model is sound and consistent: one entitlement source (`roles.ts`
  `effectiveToolIds`) feeds both the tool list and the API gates; project scope is re-checked on
  every request; machine endpoints compare secrets in constant time and fail closed. Of 249
  endpoint files, 4 are public by design and none was found without a gate. The gaps are places
  where **the tool grant was treated as a project grant**: one listing (A1, fixed here) and the
  desktop publish endpoints (A2, A3), which today only an admin can call.
- **Overwrites.** The conditional-write floor of `docs/design/multi-user-concurrency.md` holds for
  every document **save** that was traced, and `baseEtag` is no longer optional anywhere. What
  skipped the floor is what is not a "save": a file upload that precedes its catalog commit (C1),
  three deletes (C2), a bulk import (C3) and the Sheet Maker's working session (C4).

## 2. Authorization findings

| # | Severity | Finding | Where | Fix |
|---|---|---|---|---|
| A1 | High — **fixed in this change** | `GET /api/editor/components/all` returned every project's authored components, with their project keys, to any holder of the `editor` tool, across clients. | `routes/api/editor/components/all/+server.ts`, `lib/server/componentStorage.ts` `listAllComponents` | The listing now takes the caller's reach (`accessibleProjects`, compared on `r2Slug`), and a project outside it is never read. An admin still gets every project. Gate: `check:components-all-scope`. |
| A2 | High, conditional | `POST /api/launcher/projects` checks the `gamePublish` capability and nothing else: for an existing project key it accepts any client key, a rename and a new launcher profile, and it creates a client row that does not exist. Re-homing a project changes which R2 tree its tools read. | `routes/api/launcher/projects/+server.ts:96`, `:143-177` | For an existing key require `canAccessProject`; always require `mayCreateUnderClient`; create clients only for an owner role. |
| A3 | High, conditional | Desktop publish does not bind the game key to a project the caller can access: `register-game` checks the target project but overwrites an existing card's URL, name and project without checking the card's current project; `game-upload` writes, prunes and lists a game's bundle by `?key=` alone. | `routes/api/launcher/register-game/+server.ts:224-245`, `routes/api/launcher/game-upload/+server.ts:34-100` | When a card exists for the key with a project, require `canAccessProject` on that project in both routes. |
| A4 | Medium | The deploy token is studio-wide and is handed to every `gamePublish` holder; it reads or re-exports any project. By design, but the token carries no project scope. | `routes/api/launcher/deploy-token/+server.ts:26-29`, `routes/api/deploy/+server.ts:37-41` | Give desktop builds the per-project read token (`getOrMintReadToken`), or record it as an accepted limit. **Owner decision.** |
| A5 | Medium — **fixed 2026-12-20** | Studio-shared libraries could be written or deleted with the tool alone, where components, fonts and shaders already require a publish capability: editor templates and kinds, shared rigs and animations (save and delete), rig templates (delete), the Flow library (save). | `routes/api/editor/{template,kind}/+server.ts`, `routes/api/rigger/{rigs,animations,templates}/…`, `routes/api/flow-v2/library/save/+server.ts` | Owner decision (20 Dec 2026): the existing `componentPublish` capability, default holders (admin only). Every write and delete of these libraries now calls `requireSharedLibraryWrite` (`lib/server/sharedLibraryAccess.ts`) after its tool gate, rig-template save included; reads and lists are unchanged. The pages offer the controls to holders only. Gate: `check:shared-library-gate`. |
| A6 | Medium | A user granted one project of a client can read sibling projects' atlas art once a layout references it. Documented as deliberate; it never crosses clients. | `lib/server/projectArtScope.ts` | If unwanted, intersect `candidateAtlases` with the caller's accessible projects. **Owner decision.** |
| A7 | Low | Publish-all's single global job can be read or cancelled by any publisher, and its item names may be projects the caller cannot access. | `routes/api/game-maker/publish-all/+server.ts:62-65`, `:130-136` | Filter items by `canAccessProject`; cancel only for the starter or an admin. |
| A8 | Low | `game-maker/publish`, `rollback`, `partner` and `partner-share` check `gamePublish` and the project but not the `gameMaker` tool, so a user whose tool was revoked can still call them. | those four routes | Add the tool to the gate. |
| A9 | Low | `canAdmin` is computed with user overrides for the UI and with role overrides only on the server. The server is the stricter side. | `(app)/+layout.server.ts`, `lib/server/admin.ts` | Compute both the same way. |

"Conditional" on A2 and A3: `gamePublish` is admin-only by default, so nobody outside the owner
role can reach them today. `docs/status/launcher.md` records granting it to non-admin publishers
as owed — **close A2 and A3 before that grant is made.**

## 3. Overwrite findings

| # | Severity | Finding | Where | Fix |
|---|---|---|---|---|
| C1 | High | **Font Maker writes the font's files before the name-collision check.** The folder defaults to the family's slug and the list of taken names is read once when the page opens. Two authors baking the same family: the second one's descriptor, pages, source and recipe land over the first one's, then the second is told "already exists". The first author's catalog entry now points at the other's files, with no backup. With the `shared` target this crosses projects, where no lease applies. | `routes/(app)/fonts/fonts.client.ts:127`, `routes/api/fonts/upload-urls/+server.ts` (presigns with no existence check), `routes/api/fonts/save/+server.ts` (`applyEntry` holds the 409) | Claim before writing, as `rigger/new` does (`claimNewIrig`), or stage and commit as `modelStorage.registerModelUpload` does. At the least, `upload-urls` re-reads the catalog and answers 409 unless `overwrite`. |
| C2 | Medium | **Three deletes with no precondition and no backup:** a component (pointer and every version snapshot; triggered from a list row, so the deleter need not hold its lease; `scope=shared` is global), a Flipbook clip, a cinematic. A stale list plus a type-confirm removes a colleague's ten-minute-old save, with no history. The Flipbook and Rigger callers also send no `projectKey`, so a session project switch can delete in the wrong project. | `routes/api/editor/component/+server.ts:177` → `componentStorage.ts:602`; `routes/api/flipbook/delete/+server.ts`; `routes/api/cinematics/delete/+server.ts` | Copy `routes/api/fx/delete/+server.ts`: `projectKey` scope check, `writeBaseEtagJson`, `deleteDocWithBackup`. |
| C3 | Medium | **Flipbook `.plist` import force-writes every clip.** Its "will be REPLACED" confirm is built from the page's list, so a clip a colleague created or edited after page load is replaced without being named. | `routes/(app)/flipbook/+page.svelte:510` | Send `baseEtag: null` for new ids and the listed etag for clashes; show 409s per clip. |
| C4 | Medium | **Sheet Maker keeps one working session per project,** written blind. A second user opening the tool is shown the first user's unsaved canvas, and the first edit replaces the stored session. Saved sheets are safe (Save is conditional). `docs/status/sheet-maker.md` already lists per-user sessions as planned. | `services/sheet-tool/sheet_server.py:193`, `:246-286` | Key the session per user (`Identity.uid`). |
| C5 | Low | Kind `overwrite` is a blind write on a global key; `rigger/modules` updates `template.json` by an unguarded read-modify-write; Atlas `shared_taxonomy.py` treats an empty etag as unconditional; Atlas blueprint publish and rescan write blind after a cache existence check; shader delete sends no `baseEtag` (but is backed up). | `lib/server/kindStorage.ts:104`, `routes/api/rigger/modules/+server.ts:128`, `services/atlas-tool/shared_taxonomy.py`, `services/atlas-tool/ui_server.py` | The `If-Match` / `if_none_match` each neighbour already uses. |
| C6 | **Unverified** | The file browser's upload and move write over an existing key with no existence check. The client and `assertWritable` were not read. | `routes/api/files/{upload,move}` | Read both, then decide. |

## 4. Checked and found sound

- **Gates:** session-bound routes (`toolScope.gate()` → `assertAllowed` against
  `<client>/<project>/`), request-named routes (`requireProjectScope`, which answers 403 and never
  falls back), every tool page loader, the FTP browser's prefix and `..` refusals, presigned
  uploads (server-built keys), Bug Reports (`canSee` on every read and action), Director (run owner
  plus project), leases, Game Maker's add-on / import / duplicate (source and target both checked),
  `partner-session`, and the token, HMAC and OIDC endpoints.
- **Conditional writes:** Editor docs, Localization, Flow and its library, Symbols, Win Text, Game
  Config, Sounds, FX, Flipbook save, Shaders, Cinematics save, Components save, component defaults,
  templates, art bounds and slices, Models, the Rigger's `.irig` / text / library / templates, the
  fonts catalog, the test-server manifest, info shots, Director operations, the server-side merges
  (add-on, bonus import, scaffold, font swap), and the row-versioned Director prompts and bug
  reports. `force: true` is the only unconditional path left.

## 5. Not covered — the next pieces

1. About 100 of the 138 `gate()`-family handlers were confirmed by script only (they call the
   gate); each one that takes a key, path or prefix was hand-read, but their storage helpers were
   not all traced.
2. Lease internals (`lease.ts`, `/api/lease`) and the two open questions in the concurrency design
   doc (a lease is held by a session, not a tab; a forced Game Config save overwrites other blocks).
3. Pipeline Changes, merge runs and fix runs (including the GitHub OIDC verification), the
   profiler, Director runs and mockups, the individual actions of the admin page, and
   delivery-upload alias ownership (aliases are not bound to a project).
4. The Python tools' authorization, the Atlas image mirror writes, and the R2 bucket policy.
5. A live two-browser run per tool. The design doc itself still lists one as owed for Phase 3
   (Atlas / Sheet).
