# Admin page actions audit — 2026-12-21

> **Snapshot of `main` `67aa93a`.** A dated report, not a living doc: current state stays in
> `docs/status/launcher.md`. Tracker item: Road to Gold Master **PR-02**. This is the piece the
> [2026-12-18 permissions and multi-user audit](2026-12-18-permissions-and-multi-user.md) listed as
> not covered (§5 item 3): the individual actions of the admin page.
>
> **How it was made:** one read, by hand, of `routes/(app)/admin/+page.server.ts` whole (the loader
> and all 60 form actions), the guard around them (`lib/server/adminActions.ts`), the rules they
> apply (`lib/accessRules.ts`, `lib/launcherGates.ts`, `lib/server/admin.ts`), the two routes under
> `routes/api/admin/`, and the helpers an action hands a typed value to: `clients.ts`, `games.ts`,
> the delete, restore and purge half of `projects.ts` and `projectPurge.ts`, `sharedRigPromote.ts`,
> `userToolAccess.ts`, the settings writers in `appSettings.ts`, the session half of `auth.ts`, the
> RunPod calls that take a pod id (`runpod.ts`, `podMigrate.ts`) and the test-server manifest
> patch. Every finding was re-read at the cited lines. The five fixes were run against the real
> actions table in `check:admin-guards`, and each new check was run failing with its fix taken out
> (16 of 71).
>
> **What it did not read:** the page itself (`+page.svelte`, 3,754 lines) past the forms cited
> below; the costs collectors and the cost import parser; the Director mockup sweep; the project
> scaffold; the boot mark and layout profile validators; the pod migrate steps past their id
> handling; the Book-of census. The database browser and the audit log's reader are not on this
> page (`/api/db/*`, gated by the file browser's full-bucket rule) and were not read. Nothing was
> deployed and no live URL, browser or RunPod call was tried; what depends on a browser's
> behaviour is marked **(unverified)**.

## 1. Verdict

- **Who may call what: sound.** The loader, every action and both API routes call
  `requireAdminPanel` (the `admin` role, or a role the matrix grants `adminPanel`; a per-user row
  never opens it). SvelteKit's origin check on form posts is on (not disabled in
  `svelte.config.js`). The seven owner-only actions are refused to a delegate before they run, and
  a table missing one fails at load. A delegate cannot grant the admin role or touch an admin's
  account (role, password, sessions, activation, expiry, deletion, per-user tools, session list).
- **The audit log: sound.** Every changing action writes one row, refused and thrown ones too,
  with password and token fields redacted and long values cut. The deploy token reaches the page
  only on reveal, set or rotate, and its masked preview only for the owner.
- **Accounts: sound, with one gap, fixed here (D3).** Sessions are checked against the user's row
  on every request, so a role change, a disable and an expiry apply at once; a disable and a
  password reset also delete the sessions. A session's id on the page is the hash of its token,
  not the token.
- **Typed values: four gaps, fixed here (D1, D2, D4, D5).** A game card's URL, a client's
  deletion, a pod id and a tool key were each taken as sent.
- **One hazard left for the owner (D6):** moving a project to another client changes where every
  tool looks for its files and moves none.

## 2. Findings

| # | Severity | Finding | Where | Fix |
|---|---|---|---|---|
| D1 | Medium, conditional — **fixed in this change** | **A game card's URL was stored as typed.** The launcher home renders it as the card's link for every user who sees the game (a global card: everyone). `isValidGameUrl` (https only) exists for exactly this and the desktop's `register-game` applies it; the admin's Create game and Set URL did not. A `javascript:` URL would run in the launcher for whoever clicked the card, the owner included, which is a way for a delegated admin to act as the owner past the owner-only actions. Whether a browser runs such a link opened in a new tab with `noopener` is **(unverified)**. Conditional: only `admin` holds the panel by default. | `+page.server.ts` `createGame`, `setGameUrl`; `routes/(app)/+page.svelte` (`gameUrl`) | Both refuse a URL that is not https (400). An empty URL still means the default on create and "no Launch link" on set. Guard: `check:admin-guards`. |
| D2 | Medium — **fixed in this change** | **Delete client unassigned every project of the client, deleted ones too, without moving a file.** A project's files live under `<client>/<project>`; the foreign key set `client_key` to null, so each project then read an empty `unassigned/<project>`, or a folder another project already holds (the alias `assignProjectToClient` refuses; `docs/status/launcher.md` 2026-10-07 listed this as not covered). One click, no confirmation. Nothing was erased, and the purge refuses a project in that state, but getting back meant re-creating the client under the same key and re-assigning each project. | `+page.server.ts` `deleteClient`, `lib/server/clients.ts` | Refused (400) while the client has any project, naming them. Guard: `check:admin-guards`. A client with no project deletes as before. |
| D3 | Low — **fixed in this change** | **The last admin could be given an expiry date in the future.** The last-admin guard ran only for a date already past. A date still to come is the same lockout later: once it passes there is no admin left to clear it, and the fix is a database edit. One mis-click on the wrong row of the Users table is enough for a studio with one admin. | `+page.server.ts` `setExpiry`, `lib/server/admin.ts` | An active admin gets a date only while another active admin has none (`wouldLeaveNoPermanentAdmin`). Clearing a date is always allowed. Guard: `check:admin-guards`. |
| D4 | Medium, conditional — **fixed in this change** | **A pod id was saved as typed, and used raw.** The fleet's ids go into the RunPod API calls and the pod's proxy host name. Stop, resume and the specs query built their GraphQL by pasting the id between quotes, so an id carrying a quote and a line break could add its own operation to a call made with the studio's RunPod key (create or terminate pods). An id carrying a dot or a slash made the launcher probe, and hand to the tools as ComfyUI, a host that is not RunPod's. Saving the fleet is delegable. Not tried against RunPod **(unverified)**. | `+page.server.ts` `setRunpodPods`; `lib/server/runpod.ts` (`podStop`, `podResume`, `podSpecs`, `podUrl`); `lib/server/appSettings.ts` | An id is letters, digits, `-` and `_` (`isValidRunpodPodId`): anything else is refused on save (400) and dropped on read. The three calls now quote the id with `JSON.stringify`, as the probe and the migrate already did. Guard: `check:admin-guards`. The legacy `RUNPOD_POD_ID` env value is not checked: it is the deployer's own. |
| D5 | Low — **fixed in this change** | **`constructor` passed as a tool.** Both grant actions tested `TOOLS[toolKey]`, and `TOOLS` is a plain object, so `constructor`, `toString` and the like were truthy and a grant row was written under that key. No gate reads such a key, so nothing was opened; the test-server manifest had the same trap and documents it. | `+page.server.ts` `setToolAccess`, `setRoleToolAccess` | `Object.hasOwn(TOOLS, toolKey)`. Guard: `check:admin-guards`. |
| D6 | Medium — **fixed 2026-12-29, option (b)** | **Moving a project to another client moves no file.** Admin › Projects has a client dropdown per project that submits on change, with no confirmation. `assignProjectToClient` changes the column only, so every tool then reads `<new client>/<project>`, which is empty: the project opens blank until it is moved back. The purge refuses a project in that state (`findStrayProjectPrefixes`), so nothing is lost. The desktop sync's client change does the same. | `+page.server.ts` `assignProjectClient`, `lib/server/clients.ts`, `routes/api/launcher/projects/+server.ts` | Owner decision: (a) refuse the move while the project has files under its current client; (b) move the files with it (a copy in R2, then the column, then the delete); (c) ask for confirmation and say what will happen. |
| D7 | Low — **left** | **The last-admin guard reads, then writes, and counts dated admins.** Two admins demoting, disabling or deleting each other in the same instant each see two admins and both go through. And an admin with a future expiry counts as an admin, so the only admin without a date can still be demoted, disabled or deleted while a dated one exists (D3 closed the expiry form of this, not these three). | `lib/server/admin.ts` (`wouldRemoveLastAdmin`), `setRole`, `setActive`, `deleteUser` | Code task: do the check and the write in one transaction under a lock, and require that an admin without a date remains. |
| D8 | Low — **left** | **An unknown id is answered as done, or as a 500.** Set role, enable/disable, expiry, password and tools report success for a user id that names nobody (the update matches no row). Project and client grants for such an id fail on the foreign key with a 500. Only a hand-made request sends one. | `+page.server.ts` user actions, `setProjectAccess`, `setClientAccess` | Code task: answer 400 "Unknown user" (one helper). |
| D9 | Info | **What a delegated admin can still do.** By design everything but the seven owner-only actions: create, re-role, disable and delete non-admin users; grant any user, itself included, any tool (not a capability), any project and any client; create, delete and re-home projects and clients; edit game cards; set the engine boot mark and the layout default; purge the Cloudflare cache; save the pod fleet, stop and migrate pods (a migrate creates and deletes a pod); and set every budget up to its coded maximum, the month's fix-run ceiling included. The owner-only list was drawn around "a way past the panel"; budgets and pods are inside the panel but they are the ones that spend. | `lib/accessRules.ts` (`OWNER_ONLY_ADMIN_ACTIONS`) | None needed while only `admin` holds the panel. Worth a decision before the panel is granted to another role. |
| D10 | Info | **Two admins saving the same setting: the last one wins.** The pod fleet and the layout default are written whole; budgets are single values. The pod migrate and re-link do compare before they swap. The test-server stamp and remove are pinned to the entry the page showed. | `lib/server/appSettings.ts` (`setAppSetting`) | None needed at today's number of admins. |

## 3. Checked and found sound

- **Owner-only actions.** Reveal, set and rotate the deploy token, reset another user's password,
  change a role's grants, grant a per-user capability and purge a project are refused to a
  delegate by `withAdminGuards` before the action body runs, from the same form fields the action
  reads. A delegate may still reset its own password and set a non-admin's tools.
- **Self-lockout.** An admin cannot demote, disable, expire (in the past) or delete its own
  account; the admin role cannot lose `adminPanel`; a per-user row cannot grant or revoke it.
- **Delete, restore, purge.** Delete is a tombstone and touches no file; restore only takes a
  tombstoned key; purge needs the key typed, a tombstoned project, and re-runs both refusals (a
  shared folder, files under another client's folder) against the roots it is about to delete. The
  default project can be neither deleted nor purged. A new key cannot take a tombstoned one.
- **The footprint and rig lists** (`/api/admin/*`) answer 401/403, not a redirect, and build no
  path from an unchecked value: a bundle name is checked per segment, a project key that names
  nothing yields an empty list.
- **Promote rig** copies only a bundle the project's own index lists, under a checked name, never
  into the namespace bonus imports own, and merges the shared index with a conditional write.
- **Test-server stamp and remove** patch one existing entry under the manifest's ETag, pinned to
  the `updatedAt` the page showed, and never create an entry.
- **Numbers.** Budgets, the monthly ceiling, live-run count, idle minutes and mockup days are
  parsed, bounded and rounded on the server. The price override is validated against the file
  before it is stored.

## 4. Not covered — the next pieces

1. D6 (owner decision), D7 and D8 above.
2. The page's own code past its forms, the costs collectors and import, the Director mockup
   sweep, the scaffold, and the pod migrate steps.
3. The database browser and the reading side of the audit log (`/api/db/*`).
4. A browser run of D1 and a RunPod run of D4, to turn "(unverified)" into a result.
