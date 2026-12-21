# Python tools' authorization audit — 2026-12-21

> **Snapshot of `main` `17d2069`.** A dated report, not a living doc: current state stays in
> `docs/status/atlas-maker.md` and `docs/status/sheet-maker.md`. Tracker item: Road to Gold Master
> **PR-02**. This is the piece the
> [2026-12-18 permissions and multi-user audit](2026-12-18-permissions-and-multi-user.md) listed as
> not covered (§5 item 4, first part): the Python tools' authorization.
>
> **How it was made:** one read, by hand, of the shared gate whole (`iw_common/launch.py`,
> `http.py`, `context.py`, the relay half of `ask_ai.py`), the Atlas Maker's request handler
> (`ui_server.py`: `_dispatch`, `_get`, `_post`, every route they name, and the handlers a route
> hands a typed value to), the path resolvers in `batch_atlas.py`, the by-id lookups of
> `video_runner.py` and `still_jobs.py`, and the Sheet Maker's handler and load path
> (`sheet_server.py`). Every finding was re-read at the cited lines. T1, T2, T3 and T4 were run
> against the real handlers before the fix (a file outside the project was served, another
> project's sheet was loaded): `test_project_confinement.py` in each tool fails 32 and 5 checks
> with the fixes taken out.
>
> **What it did not read:** the launcher half of the token (`toolLaunch.ts`, read in the 2026-12-18
> audit) and of the relay (`/api/ask-ai`); the rig-from-frame, lip-sync and video generation code
> past their entry points; the blueprint card rules (`cards.py`) past their gates; `storage.py`;
> the Atlas image mirror writes and the R2 bucket policy (the rest of §5 item 4);
> `atlas-serverless` and `atlas-comfy-pod` (no user reaches them directly). Nothing was deployed
> and no live URL was tried, so "any file the container can read" (T1) was shown on a test
> server on this machine, not on Railway: **(unverified live)**.

## 1. Verdict

- **Who may call the tools: sound.** Every route but `/healthz` goes through `LaunchGate`. A
  launch token is HMAC-signed, bound to its tool (`aud`), lives five minutes at most, works once,
  and is taken out of the URL by a redirect; a token from a URL is never accepted as an api token
  and the other way round. The session cookie is `HttpOnly; Secure; SameSite=Lax` and carries the
  same signed claims. With no signing secret the tools refuse everything on Railway.
- **Which project a call acts on: sound at the gate.** Client and project come from the signed
  claims only, are checked against the slug rule, and are held per request thread. A `?client=` or
  `?project=` in the URL is ignored behind the gate.
- **The shared library: sound.** Publishing, deleting and rescanning a blueprint, saving a card
  and saving the taxonomy need the token's `blueprintPublish`; reviewing a card needs
  `pipelineMerge`; a Director run is refused all of them, whatever it holds.
- **Cross-site requests: sound, one note (T6).** Both tools sit on `*.up.railway.app`, a public
  suffix, so no other site of ours is "same site": a cross-site POST carries no session.
- **Paths inside a project: not sound, fixed here (T1 to T4).** The gate decides the project, but
  the tools then honoured a path that an author types, or that a manifest stores, wherever it
  pointed. That let any signed-in author of any project read outside it.

## 2. Findings

| # | Severity | Finding | Where | Fix |
|---|---|---|---|---|
| T1 | **High — fixed in this change** | **Any signed-in Atlas Maker user could read any file the container can read.** A region's `style_ref` / `shape_ref` is free text (`/saveadv`), and `_resolve_region_ref` returned an absolute path as written; `GET /fullref/<region>` then answered with that file's bytes. `/proc/self/environ` holds the service's secrets: the R2 keys (the whole bucket, every client), `ATLAS_TOOL_SIGNING_SECRET` (a launch token for any client, project, role and capability, and an Ask-the-AI relay token for any user id), the RunPod and comfy.org keys, the tunnel's Access token. A relative ref with `..` reached every other client's staged art the same way. Needs only the Atlas Maker tool on one project. | `ui_server.py` `_resolve_region_ref`, `_serve_img`, `_saveadv`; `/ref`, `/fullref` | Behind the gate a ref resolves inside the caller's project staging tree or not at all (`batch_atlas.in_project`: symlinks and `..` resolved first). Guard: `test_project_confinement.py`. |
| T2 | **High — fixed in this change** | **The same paths fed generation and compose.** `output_override`, `atlas.atlas_file`, `atlas.source_image` (also set from ⚙ Settings) and every `LoadImage` ref were resolved the same way in `batch_atlas`, so another project's image could be uploaded to ComfyUI as a reference, sliced, or composed into the caller's atlas and read back from there. A by-key hydrate wrote to `STAGING_ROOT / <key>` unchecked. | `batch_atlas.py` `_locate_ref_in_staging`, `override_image_path`, `atlas_file_path`, `source_image_candidates`, `gpt_reference_image`, `_gpt_ref_dims`, `_hydrate_from_r2_by_name` | Each goes through `in_project`. The bare-name fallback beside the tool (`SELF / name`) is kept: it is a basename, not a path. Guard: same test. |
| T3 | Low — **fixed in this change** | **A ref route built a file name from the region name before looking the region up.** `/setref` and `/setoutput` wrote `refs/userref_<name>.png` / `refs/useroutput_<name>.png` and mirrored it to R2 with `name` as sent. A name with `..` only lands outside when a folder named `userref_..` exists, so this was not shown to escape; it did leave junk for an unknown region. | `ui_server.py` `_post` (`_REF_MUTATING_ROUTES`) | A name with a `..` segment is answered 400 before any handler runs (`_climbs`). A `/` alone stays legal: rig regions are named `symbols/h1`. |
| T4 | **Medium — fixed in this change** | **The Sheet Maker loaded any path that exists.** `/api/load` took `path` as sent when the file existed, so another project's manifest (by its absolute staging path) was parsed, its sheet sliced into the caller's uploads and served back by `/api/sprite`. A manifest's page image and a region's `output_override` were honoured the same way. A file that is not a manifest answered with a parse error, not its contents. | `sheet_server.py` `api_load`, `_resolve_image`, `_override_image_path` | The same rule (`_in_project`): outside the project is "File not found". Guard: `services/sheet-tool/test_project_confinement.py`. |
| T5 | Low to medium — **fixed in this change** | **A live video session was looked up by its id alone.** `_SESSIONS` is one dict for every project the container serves, and an id is a timestamp plus 16 bits. A caller of another project who had or guessed the id of a session held in memory could read its state (prompt, blueprint, progress) with `/video/status`, stop it, re-run it or drop it from memory. Its files were never reachable: those are read under the caller's own prefix. | `video_runner.py` `get_session`, `_load_for_edit`, `cancel_session`, `delete_session`, `_adopt` | Request lookups go through `_live_here`, which answers only for the calling thread's client and project, as the listing already did. Guard: same Atlas test. |
| T6 | Low — **left** | **Opening a crafted link changes the selected atlas.** `GET /?atlas=<sheet>` (the editor's "Open in Atlas Maker") selects that atlas in the project's config and may import a sheet into a new manifest. `SameSite=Lax` sends the session on a top-level link from any site, so a link in a mail or chat does that for a signed-in user. It names only sheets of the user's own project and deletes nothing. | `ui_server.py` `_handle_deeplink` | Code task: make the deep link a view parameter (open that atlas in this tab) instead of a save of the project's selection, or require a launcher-signed parameter. |
| T7 | Low — **left** | **Any signed-in user can clear every project's staging cache.** `/clearcache` in both tools removes the local staging tree of all projects on the container, not only the caller's. R2 is the source of truth and nothing is lost, but another project's next open re-downloads, and a ref it wrote that had not reached R2 is gone. | `ui_server.py` `_clearcache`, `sheet_server.py` `api_clearcache` | Code task: clear the caller's project only; keep the all-projects sweep for an admin. |
| T8 | Info | **A session keeps its launch's role and capabilities for 12 hours.** A user removed from a project, or who lost `blueprintPublish`, keeps both in an open tab until the cookie expires (documented in `launch.py`). Rotating the tool's signing secret ends every session at once. | `iw_common/launch.py` (`SESSION_TTL`) | None needed today. If it matters: shorten the session, or have the tool re-ask the launcher. |
| T9 | Info | **The once-only list of launch tokens is in memory.** After a restart a launch token copied from a URL works a second time within its five minutes; with two containers of one tool it would work once on each. | `iw_common/launch.py` (`_used`) | None needed with one container per tool. |
| T10 | Info | **The Sheet Maker's `/api/set-project`** writes a `project` field into the project's own `sheet_config.json`. Nothing behind the gate reads it: the project comes from the token. | `sheet_server.py` `api_set_project` | Dead route; remove with the next Sheet Maker change. |

## 3. What T1 means for the secrets

T1 was open since the Atlas Maker was hosted, to every account that could open it. Whether anyone
used it cannot be told from here: the tool keeps no request log, and a `/saveadv` leaves only the
manifest's `saved_by` and the stored ref (a manifest whose `style_ref` or `shape_ref` starts with
`/` or contains `..` is the trace to look for). While every account is a trusted member of the
studio this is a hardening fix. Before an outside client's users are given the Atlas Maker, the
owner should decide whether to rotate what the container held: the R2 keys,
`ATLAS_TOOL_SIGNING_SECRET`, `ATLAS_CALLBACK_SECRET`, the RunPod key, the comfy.org key and the
Cloudflare Access service token.

## 4. Checked and found sound

- **Tokens.** Signature compared in constant time; payload type, audience, version and times
  checked; a launch or api token longer than five minutes refused; an `act` claim accepted only on
  an api token and only for the Director, and a malformed one refuses the token.
- **Redirect after launch** is always a local path, never `//host`.
- **Render control.** Stop is the owner's or an admin's; a job with a signed owner only matches a
  signed caller. A render callback needs a token only the launcher can mint, bound to the URL.
- **By-id reads.** A job reference and a video session id are checked against a strict pattern and
  read under the caller's project prefix; variant and thumbnail routes only return files found by
  a glob inside the project's batch folder; a manifest name is taken as a basename or checked
  against `atlas_manifest_<name>.json`.
- **The file picker** (`/fsbrowse`, the Sheet Maker's browse) resolves the path and keeps it under
  the project's staging tree. The Sheet Maker's sheet and file names go through `safe_name`.
- **Deploy.** `deploy_path` is nested under the project's `deploy/` prefix; a drive or absolute
  path is dropped. R2 keys are literal, so `..` in one is not a way out.
- **Ask the AI** forwards as the signed user id only, with a short-lived relay token.

## 5. Not covered — the next pieces

1. T6 and T7 above.
2. The Atlas image mirror writes and the R2 bucket policy (the rest of the 2026-12-18 §5 item 4).
3. The rig-from-frame, lip-sync and video generation code past their gates, `cards.py` and
   `storage.py`.
4. A run of T1 against the deployed tool after the fix, to turn "(unverified live)" into a result.
