# atlas-tool — Claude guide

The LOCAL `Invisible Atlas Maker` Python tool, **re-hosted on Railway** (project `atlas-tools`, `atlas-tool-production.up.railway.app`). The owner explicitly wanted the existing tool online — this is a re-host, NOT a rewrite. Do not turn it into a SvelteKit app.

## How the port works
- **`cloud_paths.py`** — drop-in for the original `project_paths.py`. Same `resolve()` dict shape, but `input_dir/batch_dir/atlas_dir/manifest_dir` point at a **local staging dir** (`ATLAS_STAGING`, default `/data/atlas-tool`) that mirrors an R2 prefix `atlas_maker/<client>/<project>` 1:1 (Option B client isolation; `unassigned` is the reserved default client). So the original `ui_server.py`/`batch_atlas.py` pathlib+PIL code runs unchanged. Adds `comfy_url`, `cf_headers`, `r2_project_prefix`. The output sub-prefix is ALWAYS `<project>` (the legacy `ATLAS_OUTPUT_PREFIX` env is gone). Active (client, project) is **request-local**: held in a `threading.local()` so each request thread (ThreadingHTTPServer = one thread per request) has its own context — `set_context` / `switch_context` mutate only the calling thread. This is what makes concurrent different-project requests safe (no cross-tenant write). In `ui_server.py`/`batch_atlas.py` the path names (`INPUT_DIR`, `BATCH_DIR`, `R2_PREFIX`, …) are thin proxy objects that re-resolve per access, so the ~130 call sites stay unchanged but become thread-local. **Never reintroduce module-global path state** (the old race). Env defaults: `ATLAS_CLIENT` (default `unassigned`) + `ATLAS_PROJECT` (default `cloud`), each overridden by `IW_CLIENT_NAME` / `IW_PROJECT_NAME` from the launcher.
- **`storage.py`** — R2 via boto3: `get/put/exists/delete/list_keys` + `pull_prefix`/`push_dir`/`push_file`. Staging hydrates from R2 at startup (`hydrate()`); writes mirror back (`_mirror()` in ui_server, `_persist_variant()` in batch_atlas).
- **`batch_atlas.py`** — generation engine. ComfyUI is remote (tunnel): `COMFY_BASE`+`CF_HEADERS` on every call; `comfy_upload_image()` + `_upload_workflow_refs()` upload each `LoadImage` ref via `/upload/image`; results fetched via `/view` and persisted to staging+R2.
- **`ui_server.py`** — the web UI (one big embedded HTML string, stdlib `http.server`). Config + manifests live in staging (R2-backed). Access + scope: `_authenticate()` → `iw_common/launch.py` — a launcher-signed launch token (`ATLAS_TOOL_SIGNING_SECRET`) becomes a signed session cookie, and `(client, project, user)` come from it ONLY; unset = open for local dev, closed on Railway. Blueprint publishing is the token's `blueprintPublish` capability. `/healthz` is the one gate-exempt path. `/fsbrowse` lists R2 manifests; `/deployatlas` copies to R2.

## Don't regress
- **Cloudflare blocks `Python-urllib` UA → 403.** Every ComfyUI call needs `User-Agent: InvisibleAtlas/1.0`. A call to **our tunnel** also needs the CF Access headers (`CF_HEADERS`, from `cloud_paths.cf_headers()`); a **RunPod pod or any other third-party host gets the UA only** (`comfy_catalog.probe_headers("pod")`) — the tunnel's Access token never leaves for another origin.
- ComfyUI can't see our filesystem — upload refs, fetch outputs via `/view`. Never assume shared disk.
- Staging hydrates from R2 **only at startup** (and ↻ Refresh) → after seeding/changing R2 assets, **restart the service**. Exception: the authored docs (`manifests/*.json`, `atlas_config.json`) are re-read from R2 on every write-intent load.
- **Never write a manifest or `atlas_config.json` except through `_store_doc`** (`save_manifest` = an author's edit, `_write_manifest_at` = a machine write, `save_config(user=)`) — `doc_sync.py` compare-and-swaps it in R2 and the page's `doc-guard.js` turns a refusal into the reload / overwrite prompt. A raw `write_text` + `_mirror` is a blind overwrite of whoever saved last (multi-user-concurrency.md Phase 3b).
- No secrets in code (`atlas_config.json` with the comfy.org key is gitignored / not copied). Env only.

## Validate / ship
- `py -m py_compile *.py` before committing.
- Deploy = push to `main` (auto-deploy). Use the `/deploy` skill.
- Seed R2 with local data: `py seed_r2.py` (R2 creds in env), then restart the service.

See `docs/INFRA.md` (envs/URLs) and `docs/STATUS.md` (remaining: `.atlas` geometry in R2, FLUX/gpt_image pipelines, access gate).
