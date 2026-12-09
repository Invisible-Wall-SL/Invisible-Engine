import { env } from '$env/dynamic/private';

function required(name: string): string {
	const value = env[name];
	if (!value) throw new Error(`Missing required env var: ${name}`);
	return value;
}

export const ENV = {
	get DATABASE_URL() {
		return required('DATABASE_URL');
	},
	get ORIGIN() {
		return env.ORIGIN ?? 'http://localhost:3010';
	},
	/** Session lifetime when "remember me" is checked (persistent cookie). */
	get REMEMBER_TTL_DAYS() {
		return Number(env.REMEMBER_TTL_DAYS ?? '30');
	},
	/** adapter-node's request-body cap, as it reads it (its own default is 512K; `scripts/start.mjs`
	 *  sets 32M). Read here only to REPORT it — the adapter enforces it before any route runs. */
	get BODY_SIZE_LIMIT() {
		return env.BODY_SIZE_LIMIT ?? '512K';
	},
	/** Session lifetime when "remember me" is unchecked (browser-session cookie). */
	get SESSION_TTL_HOURS() {
		return Number(env.SESSION_TTL_HOURS ?? '12');
	},
	// Cloudflare R2 (S3-compatible) — shared asset/model repository.
	get R2_ENDPOINT() {
		return required('R2_ENDPOINT');
	},
	get R2_BUCKET() {
		return required('R2_BUCKET');
	},
	get R2_ACCESS_KEY_ID() {
		return required('R2_ACCESS_KEY_ID');
	},
	get R2_SECRET_ACCESS_KEY() {
		return required('R2_SECRET_ACCESS_KEY');
	},
	/** Opt-in: encode a GPU-compressed KTX2 twin for each large atlas page during the
	 *  editor-art export (`editorArtExport.ts`), so the game can load compressed textures
	 *  that cut iOS VRAM 4–8× (`docs/design/gpu-compressed-textures.md`). OFF by default:
	 *  encoding is CPU-heavy (~9 s/page) and memory-heavy (~345 MB peak) and blocks the
	 *  event loop, so enable it deliberately for a project's bake and verify launcher RAM
	 *  headroom first (`gotcha_bake_export_502_launcher_oom`). Set `KTX2_ENCODE=1` to enable. */
	/** The model derive worker bundle (`build/model-derive-worker.mjs`), set by `scripts/start.mjs`;
	 *  unset ⇒ model derives run in-process (`vite dev`, scripts). See `modelDeriveRunner.ts`. */
	get MODEL_DERIVE_WORKER() {
		return env.MODEL_DERIVE_WORKER ?? '';
	},
	/** Overrides a model derive's timeout (ms; `modelDeriveRunner.ts`); unset ⇒ its default. */
	get MODEL_DERIVE_TIMEOUT_MS() {
		return Number(env.MODEL_DERIVE_TIMEOUT_MS) || 0;
	},
	get KTX2_ENCODE() {
		return env.KTX2_ENCODE === '1' || env.KTX2_ENCODE === 'true';
	},
	/** Re-encode non-WebP atlas pages (PNG/JPEG) to near-lossless WebP as they enter the shared
	 *  `_pages/` store. ON by default — a page's format is whatever the packer happened to emit,
	 *  and a PNG page costs ~3× the download of the same art as WebP for a worst-case error of
	 *  4/255 (measured on the Book of Borut remake: 10 PNG pages = 20.3 MB of a 59.6 MB texture
	 *  payload). See `WEBP_OPTS` in `pageStore.ts` for why it is near-lossless and not lossy.
	 *  Unlike `KTX2_ENCODE` this changes no pixel dimensions, so no atlas/sheet coordinate
	 *  rescale is involved — but it is NOT free (~1–7 s/page, once per content hash), so a
	 *  project's first assemble after enabling it pays for every page at once. Run the bake
	 *  before serving if that matters (`gotcha_runtime_assemble_outruns_client_timeout`). Set
	 *  `PAGE_WEBP=0` to ship pages byte-verbatim again. */
	get PAGE_WEBP() {
		return env.PAGE_WEBP !== '0' && env.PAGE_WEBP !== 'false';
	},
	/** Cap the bitrate of exported audio (`audioTranscode.ts`). ON by default — nothing else in
	 *  the sound pipeline looks at how an upload was encoded, so a 256 kbps music bed shipped to
	 *  every player until this existed. Re-encodes the exported COPY only; the upload in
	 *  `sounds/files/` is never touched, so `SOUND_TRANSCODE=0` + a re-export restores the
	 *  original bytes exactly. */
	get SOUND_TRANSCODE() {
		return env.SOUND_TRANSCODE !== '0' && env.SOUND_TRANSCODE !== 'false';
	},
	/** The ceiling {@link SOUND_TRANSCODE} encodes down to. 128 kbps is transparent for a looping
	 *  game bed; a file already at or under it is left alone (the exporter keeps a re-encode only
	 *  when it is actually smaller, so this can be raised without stranding anything). */
	get SOUND_MAX_KBPS() {
		const n = Number(env.SOUND_MAX_KBPS);
		return Number.isFinite(n) && n > 0 ? n : 128;
	},
	// Atlas Maker (cloud Python tool) — the re-hosted ui_server, opened full-page
	// from /atlas behind the launcher. URL of the atlas-tool Railway service.
	get ATLAS_TOOL_URL() {
		// Defaults to the known atlas-tool Railway service so /atlas works
		// without depending on a Railway env var being applied. Override via
		// the ATLAS_TOOL_URL env when the tool moves.
		return env.ATLAS_TOOL_URL ?? 'https://atlas-tool-production.up.railway.app';
	},
	// Signs the short-lived launch token handed to the atlas tool (`$lib/server/toolLaunch`).
	// Must equal the var of the same name on the atlas-tool service. A random value of its own —
	// not the R2 key.
	get ATLAS_TOOL_SIGNING_SECRET() {
		// Trimmed on both ends (the tools strip too): a stray pasted newline would fail every signature.
		return (env.ATLAS_TOOL_SIGNING_SECRET ?? '').trim();
	},
	/** Signs Invisible Profiler capture-session tokens (`profiler/captureToken.ts`). Optional: unset ⇒
	 *  a key derived from `R2_SECRET_ACCESS_KEY` under a label of its own. Secret; trimmed. */
	get PROFILER_SIGNING_SECRET() {
		return (env.PROFILER_SIGNING_SECRET ?? '').trim();
	},
	// ComfyUI R&D pod (RunPod) — the INTERACTIVE ComfyUI web UI an artist opens to
	// build/test generation networks, then exports as blueprints for the Atlas Maker.
	// This is the artist-facing pod at `https://<podId>-8188.proxy.runpod.net`, DISTINCT
	// from the atlas-tool's headless generation backend (`COMFY_URL` on the atlas-tool
	// service). Secret-less RunPod proxy URL → no code default: EMPTY means "no pod
	// configured", and the /comfyui page shows a set-me landing instead of redirecting.
	// Update this when a new pod is deployed (the id changes on recreate). See
	// docs/design/runpod-comfyui-backend.md.
	get COMFY_RND_URL() {
		return env.COMFY_RND_URL ?? '';
	},
	// RunPod pod lifecycle control for the ComfyUI R&D pod (`COMFY_RND_URL`). When BOTH are set
	// the launcher can RESUME the pod on demand (an artist clicks Start) and STOP it after idle,
	// so the GPU only bills while work is happening. Secrets: no code default — EMPTY means "pod
	// control not configured" and the /comfyui card falls back to a plain "open the URL" landing
	// (`podControlConfigured()` gates every control path). The API key is a RunPod GraphQL key
	// (`Authorization: Bearer …`); the pod id is the RunPod pod's id (changes on recreate).
	get RUNPOD_API_KEY() {
		return env.RUNPOD_API_KEY ?? '';
	},
	get RUNPOD_POD_ID() {
		return env.RUNPOD_POD_ID ?? '';
	},
	// OPTIONAL: the data centre the fleet lives in (e.g. `EU-RO-1`), used ONLY to scope the
	// per-card GPU stock reading. Stock is reported per GPU TYPE, but a stopped pod can only
	// resume where its disk already is — so an unfiltered figure answers a different question
	// than the one the artist is asking. `podSpecs` tries to read the pod's own data centre
	// first and this is the fallback for when RunPod's schema doesn't hand it over; the whole
	// fleet shares one region anyway (the Network Volume pins it). Empty = ask globally and
	// SAY SO on the card, rather than quietly implying a local answer.
	get RUNPOD_DATA_CENTER_ID() {
		return env.RUNPOD_DATA_CENTER_ID ?? '';
	},
	// OPTIONAL: an always-on pod used ONLY to read what is installed, for the /comfyui
	// "What's installed" panel. Models live on the shared Network Volume, so any pod that
	// mounts it can list them — point this at a cheap always-on CPU pod serving ComfyUI
	// (`python main.py --cpu` is enough; it never generates) and the panel answers with no
	// GPU billed and no pod started. `COMFY_VOLUME_POD_ID` is a RunPod pod id (its ComfyUI
	// URL is derived like every other pod); `COMFY_VOLUME_URL` overrides with an explicit
	// base URL. Both EMPTY = fall back to any ready pod in the R&D fleet. Read-only: no
	// code path here can resume, stop or bill a pod.
	get COMFY_VOLUME_POD_ID() {
		return env.COMFY_VOLUME_POD_ID ?? '';
	},
	get COMFY_VOLUME_URL() {
		return env.COMFY_VOLUME_URL ?? '';
	},
	// The /comfyui "Volume models" section reaches the Network Volume through RunPod's
	// S3-compatible API — no pod, no GPU. The id doubles as the S3 bucket; the data centre picks
	// the endpoint (`https://s3api-<dc>.runpod.io`). Both are public facts with code defaults.
	// The key pair is an S3 API key (RunPod → Settings → S3 API Keys: the access key is the
	// `user_…` id, the secret `rps_…`), NOT `RUNPOD_API_KEY`; unset = the section says so and
	// reads nothing.
	get RUNPOD_VOLUME_ID() {
		return env.RUNPOD_VOLUME_ID || 'wvi855bwh8';
	},
	get RUNPOD_VOLUME_DATA_CENTER() {
		return env.RUNPOD_VOLUME_DATA_CENTER || env.RUNPOD_DATA_CENTER_ID || 'EU-RO-1';
	},
	// OPTIONAL: id of the RunPod Container Registry Credential (GHCR PAT with `read:packages`)
	// that pulls our private pod image. Migrate copies the old pod's own login when RunPod
	// reports it; this is the fallback, and the account's only credential is used when unset.
	get RUNPOD_REGISTRY_AUTH_ID() {
		return env.RUNPOD_REGISTRY_AUTH_ID ?? '';
	},
	get RUNPOD_S3_ACCESS_KEY_ID() {
		return env.RUNPOD_S3_ACCESS_KEY_ID ?? '';
	},
	get RUNPOD_S3_SECRET_ACCESS_KEY() {
		return env.RUNPOD_S3_SECRET_ACCESS_KEY ?? '';
	},
	// OPTIONAL: the serverless endpoint the Atlas Maker / Flipbook render on (the same id
	// atlas-tool reads). Set, a volume delete is refused while that endpoint has a job queued or
	// running; unset, the section warns that it cannot tell.
	get RUNPOD_ENDPOINT_ID() {
		return env.RUNPOD_ENDPOINT_ID ?? '';
	},
	// Sheet Maker (cloud Python tool) — the re-hosted sheet_server, opened
	// full-page from /sheet behind the launcher (same pattern as the Atlas tool).
	// Code default to the current Railway service; env overrides.
	get SHEET_TOOL_URL() {
		return env.SHEET_TOOL_URL ?? 'https://sheet-tool-production.up.railway.app';
	},
	// Signs the short-lived launch token handed to the sheet tool (`$lib/server/toolLaunch`).
	// Must equal the var of the same name on the sheet-tool service. A random value of its own —
	// not the R2 key.
	get SHEET_TOOL_SIGNING_SECRET() {
		return (env.SHEET_TOOL_SIGNING_SECRET ?? '').trim();
	},
	// Invisible Editor — shared read token for the public layout-doc endpoint
	// (`GET /api/editor/doc`). Standalone games (own origin, no launcher session)
	// pass it as `?k=`. Secret: no code default. When EMPTY the endpoint refuses
	// to serve (503) so the layout docs are never exposed unauthenticated.
	// NOTE: this is now the BOOTSTRAP/fallback for the deploy token — the effective
	// value is resolved by `$lib/server/appSettings.ts#getDeployToken()`, which
	// prefers the admin-managed DB value (`app_settings.deployToken`). Don't read
	// this directly for the deploy/editor/localization endpoints; call getDeployToken().
	get EDITOR_DOC_SECRET() {
		return env.EDITOR_DOC_SECRET ?? '';
	},
	// Invisible Localization — Claude (Anthropic) API key for auto-translation.
	// Secret: no code default. When empty the tool still loads; the `translate`
	// action returns a clear error instead of calling the API.
	get ANTHROPIC_API_KEY() {
		return env.ANTHROPIC_API_KEY ?? '';
	},
	// Invisible Localization — OPTIONAL OpenAI-compatible provider used INSTEAD of
	// Anthropic when both the base URL and key are set. Exists because an Anthropic
	// API key is a separate paid account from a Claude subscription, so this lets the
	// tool run on a provider's free tier meanwhile — e.g. Google AI Studio:
	// LOCALIZATION_LLM_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai
	// Same prompt, same strict-JSON contract, same human-review gate either way; the
	// Anthropic path additionally prompt-caches the system prompt. Secret: no code
	// default for the key → unset means "fall back to Anthropic".
	get LOCALIZATION_LLM_BASE_URL() {
		return env.LOCALIZATION_LLM_BASE_URL ?? '';
	},
	get LOCALIZATION_LLM_API_KEY() {
		return env.LOCALIZATION_LLM_API_KEY ?? '';
	},
	// Model id for that endpoint. Deliberately NO code default: a hardcoded model id
	// is the one piece of this config that reliably goes stale — `gemini-2.5-flash`
	// shipped as the default and was already retired for new Google accounts, which
	// surfaced as a confusing 404 on the first real use. Unset ⇒ a clear error naming
	// this var, which can't rot; list your provider's models and pick a current one.
	get LOCALIZATION_LLM_MODEL() {
		return env.LOCALIZATION_LLM_MODEL ?? '';
	},
	// Cloudflare cache purge — auto-purges the edge cache for a game after it's
	// (re)published so a republish is immediately visible (game filenames are
	// stable). Token needs Zone → Cache Purge on the `invisiblewall.org` zone.
	// Secret: no code default. When EITHER is empty, purgeGameCache() is a no-op.
	get CF_API_TOKEN() {
		return env.CF_API_TOKEN ?? '';
	},
	get CF_ZONE_ID() {
		return env.CF_ZONE_ID ?? '';
	},
	// --- Admin → Costs: per-provider read-only credentials -------------------------
	// Every one is OPTIONAL and read ONLY by `$lib/server/costs/*`, behind the admin
	// panel. Each collector degrades to a "not configured" card when its vars are
	// empty, so the page is useful with none of them set (RunPod already works off
	// RUNPOD_API_KEY above). Grant each token the LEAST privilege that reads usage —
	// none of these needs write access to anything.
	//
	// Railway: an account or team token (Account Settings → Tokens). Used against
	// https://backboard.railway.com/graphql/v2 to read the current cycle's estimated
	// usage. `RAILWAY_PROJECT_ID` scopes the query to this project (the id in the
	// Railway project URL); without it the collector reports "not configured".
	get RAILWAY_API_TOKEN() {
		return env.RAILWAY_API_TOKEN ?? '';
	},
	get RAILWAY_PROJECT_ID() {
		return env.RAILWAY_PROJECT_ID ?? '';
	},
	// Cloudflare R2 usage: the ACCOUNT id plus a token with Account → Account
	// Analytics: Read. Deliberately separate from CF_API_TOKEN above, which is
	// ZONE-scoped (cache purge) and cannot read account analytics. R2 exposes no
	// billing API, so `costs/r2.ts` reads stored bytes + class A/B operation counts
	// and multiplies by the published rates — an ESTIMATE, not the invoice.
	get CF_ACCOUNT_ID() {
		return env.CF_ACCOUNT_ID ?? '';
	},
	get CF_ANALYTICS_TOKEN() {
		return env.CF_ANALYTICS_TOKEN ?? '';
	},
	// Anthropic ADMIN API key (`sk-ant-admin…`) — a DIFFERENT credential from
	// ANTHROPIC_API_KEY above (which spends; this one only reports). Needed for
	// /v1/organizations/cost_report. Note Anthropic exposes no credit-BALANCE
	// endpoint, so remaining prepaid credit is derived from the top-up ledger.
	get ANTHROPIC_ADMIN_API_KEY() {
		return env.ANTHROPIC_ADMIN_API_KEY ?? '';
	},
	// OpenAI ADMIN key (`sk-admin-…`), created by an organization OWNER at
	// platform.openai.com → Settings → Organization → Admin keys. A different
	// credential from the project key Localization translates with (`sk-proj-…`),
	// which cannot read /v1/organization/costs. Like Anthropic, OpenAI exposes
	// spend but NO credit-balance endpoint — remaining credit comes from the ledger.
	get OPENAI_ADMIN_API_KEY() {
		return env.OPENAI_ADMIN_API_KEY ?? '';
	},
	// Public origin where published games are served (R2 `test_server/<key>/`
	// behind Cloudflare). Non-secret → code default; env overrides.
	/** Partner RGS admin credentials, a JSON map keyed by delivery-profile id — see
	 *  `partnerRgs.ts`. Holds SECRETS: it is the reason session minting is server-side at all, so it
	 *  must never be echoed into a response, a redirect or a log line. Unset ⇒ no partner launches. */
	get PARTNER_RGS() {
		return env.PARTNER_RGS ?? '';
	},
	get GAMES_BASE_URL() {
		return env.GAMES_BASE_URL ?? 'https://games.invisiblewall.org';
	},
	/** The PARTNER's R2 bucket that delivery builds are uploaded to — see `partnerDelivery.ts`.
	 *  Their Cloudflare account, not ours: the key pair is the only credential we hold for it, so it
	 *  lives here and nowhere else. Bucket or key pair unset ⇒ the delivery upload answers 503. */
	get DELIVERY_R2_ENDPOINT() {
		return (
			(env.DELIVERY_R2_ENDPOINT ?? '').trim() ||
			'https://5554d502e51ea2bd854c09aed87c4c08.eu.r2.cloudflarestorage.com'
		);
	},
	get DELIVERY_R2_BUCKET() {
		return (env.DELIVERY_R2_BUCKET ?? '').trim();
	},
	get DELIVERY_R2_ACCESS_KEY_ID() {
		return (env.DELIVERY_R2_ACCESS_KEY_ID ?? '').trim();
	},
	get DELIVERY_R2_SECRET_ACCESS_KEY() {
		return (env.DELIVERY_R2_SECRET_ACCESS_KEY ?? '').trim();
	},
	/** The public origin that serves that bucket — the `cdnUrl` their page composes `baseUrl` from.
	 *  Non-secret; used to report and smoke-test the URL a delivery is served at. */
	get DELIVERY_CDN_URL() {
		return ((env.DELIVERY_CDN_URL ?? '').trim() || 'https://devr2.2-complex.science').replace(
			/\/+$/,
			'',
		);
	},
	/** The `brand` segment of `{cdnUrl}/{brand}/games/{versionPath}/{gameAlias}/`. */
	get DELIVERY_BRAND() {
		return (env.DELIVERY_BRAND ?? '').trim() || 'eanew';
	},
	/** The test server's `/refresh` gate (its own `TEST_SERVER_SECRET`); unset ⇒ an ungated server.
	 *  Sent only as a header by `testServerRefresh.ts`, never in a URL or a log line. */
	get TEST_SERVER_SECRET() {
		return env.TEST_SERVER_SECRET ?? '';
	},
	/** Bearer token for the read-only `GET /api/pipeline/games` the current-games CI harness lists
	 *  games from (`docs/director/DECISIONS/0004-current-games-regression-harness.md`). Secret: no
	 *  code default; trimmed, so a pasted trailing newline cannot 401 every run. Unset ⇒ the
	 *  endpoint answers 503, never an open list. */
	get PIPELINE_CI_TOKEN() {
		return (env.PIPELINE_CI_TOKEN ?? '').trim();
	},
	/** Bearer token the Invisible Game Server reads a game's published config with, from
	 *  `GET /api/game-server/config` and nowhere else (it never opens `/api/deploy` or an export).
	 *  Secret: no code default; trimmed like {@link PIPELINE_CI_TOKEN}. Unset ⇒ every read is a 401. */
	get GAME_SERVER_CONFIG_SECRET() {
		return (env.GAME_SERVER_CONFIG_SECRET ?? '').trim();
	},
	/** The Invisible Game Server's public address, which Publish writes into an online arcade game's
	 *  launch URL as `rooms_url` (`onlineLaunch.ts`). Defaults to the live service; set to an empty
	 *  value, online games are refused at publish rather than shipped with no server to play on. */
	get GAME_SERVER_URL() {
		return (env.GAME_SERVER_URL ?? 'wss://rooms.invisiblewall.org').trim();
	},
	/** Bearer token the Director worker calls `/api/director/adapter/*` with
	 *  (`docs/director/DECISIONS/0002-tool-adapters.md`). Secret: no code default; trimmed like
	 *  {@link PIPELINE_CI_TOKEN}. Unset ⇒ every adapter call answers 503, never an open gate. */
	get DIRECTOR_SERVICE_TOKEN() {
		return (env.DIRECTOR_SERVICE_TOKEN ?? '').trim();
	},
	/** Shared with atlas-tool (`ATLAS_CALLBACK_SECRET` there): mints the token that lets a Director
	 *  render call back into `/api/director/atlas/callback`, and verifies that call's
	 *  `X-Atlas-Signature`. Secret: no code default; trimmed. Unset ⇒ renders are queued without a
	 *  callback (the `/progress` fallback still settles them) and the callback route answers 503. */
	get ATLAS_CALLBACK_SECRET() {
		return (env.ATLAS_CALLBACK_SECRET ?? '').trim();
	},
	/** The private `draft-player` service QA's plays run on (ADR-0010). No code default: unset ⇒ no
	 *  player is deployed, and `build.play_draft` settles `no_player` at once. */
	get DRAFT_PLAYER_URL() {
		return (env.DRAFT_PLAYER_URL ?? '').trim().replace(/\/+$/, '');
	},
	/** Shared with `draft-player`: signs the launcher's submit and verifies the player's callback.
	 *  Secret: no code default; trimmed; never logged. Needs {@link DRAFT_PLAYER_URL} too. */
	get DRAFT_PLAYER_SECRET() {
		return (env.DRAFT_PLAYER_SECRET ?? '').trim();
	},
	/** Publish queues a capture of a game's feature pictures and gives them to the published game
	 *  when they land (`docs/design/game-info-pages.md` §8.3). OFF by default: a callback nobody
	 *  watches then moves a game's published pointer, so it is turned on only once one real project
	 *  has been captured and re-staged on this deployment. `/config`'s capture button does not
	 *  depend on it. Set `INFO_SHOT_PUBLISH_CAPTURE=1` to enable. */
	get INFO_SHOT_PUBLISH_CAPTURE() {
		return env.INFO_SHOT_PUBLISH_CAPTURE === '1' || env.INFO_SHOT_PUBLISH_CAPTURE === 'true';
	},
	// GitHub read-only token the desktop launcher uses to clone PRIVATE game repos
	// (and their submodules) on any machine with no per-user GitHub login. Served by
	// GET /api/launcher/git-credentials to launchers signed in with `gamePublish`. Use a fine-grained
	// PAT (read-only "Contents" on the org's game repos) or a GitHub App installation
	// token. Secret: no code default. Empty → the endpoint 404s and the launcher falls
	// back to interactive git auth. Treat it as a shared, rotatable deploy secret.
	get GIT_CLONE_TOKEN() {
		return env.GIT_CLONE_TOKEN ?? '';
	},
	// Username paired with GIT_CLONE_TOKEN in the clone URL. For a PAT or App token the
	// username is ignored by GitHub, so the conventional `x-access-token` is the default.
	get GIT_CLONE_USERNAME() {
		return env.GIT_CLONE_USERNAME ?? 'x-access-token';
	},
	// GitHub read-only token used ONLY to compare the deployed runtime bundle's commit against
	// the engine repo's `main` HEAD (the "release pending" pill — see `engineSource.ts`). Use a
	// fine-grained PAT with read-only "Contents" on `Invisible-Wall-SL/Invisible-Engine`.
	// Secret: no code default. Absent → the compare is skipped and the pill never shows
	// "release pending" (it degrades to exactly the pre-C2 behaviour). NOT a substitute for
	// GIT_CLONE_TOKEN, which is scoped to the game repos; engineSource.ts falls back to it only
	// as a best-effort convenience and any read failure just disables the feature.
	get GITHUB_ENGINE_READ_TOKEN() {
		return env.GITHUB_ENGINE_READ_TOKEN ?? '';
	},
	// The engine repo the pending-compare runs against. Non-secret → code default; env overrides.
	// OPTIONAL: a GitHub token with **`actions: write`** on GITHUB_ENGINE_REPO, used ONLY to
	// press "Rebuild image" on `/comfyui` (workflow_dispatch on atlas-comfy-pod.yml) and to read
	// that workflow's runs. Deliberately NOT reusing GITHUB_ENGINE_READ_TOKEN: that one is
	// read-only by design and should stay that way — dispatching a workflow is a write, and a
	// token that can do it is a different blast radius. FALLS BACK to GIT_CLONE_TOKEN, which may
	// or may not work: cloning is GitHub's `contents` permission and dispatching is `actions`, so
	// a CLASSIC PAT (`repo` covers both) dispatches while a FINE-GRAINED one needs "Actions: Read
	// and write" ticked separately. Tried rather than assumed — a 403 says so in the panel. Unset
	// entirely = the Rebuild button explains it is unconfigured instead of failing.
	get GITHUB_ACTIONS_TOKEN() {
		return env.GITHUB_ACTIONS_TOKEN ?? '';
	},
	get GITHUB_ENGINE_REPO() {
		return env.GITHUB_ENGINE_REPO ?? 'Invisible-Wall-SL/Invisible-Engine';
	},
	// The GitHub App Invisible Pipeline Changes acts as (ADR-0007): the App's numeric id, the id of
	// its installation on GITHUB_ENGINE_REPO, and its private key (PEM). All three are secrets with
	// no code default, held by the LAUNCHER ONLY: `githubApp.ts` mints a short-lived installation
	// token from the key and never sends either to the browser or a log. Unset ⇒ the pipeline-change
	// endpoints answer 503 naming the variable; GITHUB_ACTIONS_TOKEN and the other token paths above
	// are untouched. Railway keeps a multi-line value, but a key pasted as ONE line with its newlines
	// written as `\n` is unescaped here, so either form signs. Where to find each: docs/INFRA.md
	// "GitHub App (Pipeline Changes)".
	get GITHUB_APP_ID() {
		return (env.GITHUB_APP_ID ?? '').trim();
	},
	get GITHUB_APP_INSTALLATION_ID() {
		return (env.GITHUB_APP_INSTALLATION_ID ?? '').trim();
	},
	get GITHUB_APP_PRIVATE_KEY() {
		return (env.GITHUB_APP_PRIVATE_KEY ?? '').replace(/\\n/g, '\n').trim();
	},
	// Invisible Test Server origin the Game Config tool hits to read a game's REAL paylines from its
	// mock RGS (`rgsConfig.ts`). Our own infra (not the Cloudflare-blocked production Play4Fun), so a
	// best-effort server-side fetch is safe. Non-secret → code default; env overrides. Same host as
	// GAMES_BASE_URL today, but kept separate so the RGS probe can be pointed elsewhere without moving
	// where games are served.
	get TEST_SERVER_URL() {
		return env.TEST_SERVER_URL ?? 'https://games.invisiblewall.org';
	},
};
