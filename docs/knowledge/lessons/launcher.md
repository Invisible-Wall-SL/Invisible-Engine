# Launcher — lessons

What has bitten launcher work before, newest first. Format and rules: [README](../README.md).
Current state lives in [status/launcher.md](../../status/launcher.md); this file only keeps the
traps. Localization, FTP Browser, Font Maker and Bug Reports have their own status files under
`docs/status/`. Publish and runtime traps are in [game-maker.md](game-maker.md).

### A desktop publisher of one project held a token for every project

- **Symptom:** none seen live; found by the permissions audit (2026-12-18, A4). The token
  `GET /api/launcher/deploy-token` hands a `gamePublish` holder reads and re-exports any project.
- **Cause:** the build endpoints knew one credential, the studio-wide deploy token. The obvious
  per-project one, the project's read token, is public (it is in every game URL), and a build
  also writes (the exports, `symbol-defaults`), so it could not be reused.
- **Fix:** a build token per project, an HMAC of the deploy token and the project key
  (`buildToken.ts`), taken by every build endpoint for that project only (`requireBuildToken`,
  `projectReadClient`) and handed out by `deploy-token?project=` after `canAccessProject`.
- **Guard:** `check:project-build-token`; the query form in `check:deploy-read`. Keep
  `buildToken.ts` free of `appSettings`: `projects.ts` imports it, and several gates load the real
  `projects.ts` before they replace `appSettings`.
- **PR:** (this PR, 2026-12-21) · source: `docs/reports/2026-12-18-permissions-and-multi-user.md`

### A Game Config save deleted a 3D game's level

- **Symptom:** a hand-written 3D config played its `arcade.world3d` level online until someone
  saved in `/config`; then the game server refused the game and the view showed the placeholder
  arena. No published bundle ever carried the level, nor the `models` tier overrides.
- **Cause:** `game-config`'s normaliser does not know `arcade.world3d` or `models` (it ships in every
  runtime, so it must not), and every launcher save AND load runs it: `prepareGameConfigDoc` stored
  the doc without them, `loadGameConfigDocWithEtag` read them away, and the runtime bundle builds
  `config` from that load.
- **Fix:** `gameConfig3d.ts` reads both blocks off the raw doc and puts them back on the normalized
  one in save and load (`world3d` as authored, refused by path when `world3dOf` refuses it; `models`
  as `modelConfig.ts` reads it). A doc with neither is returned unchanged.
- **Guard:** `check:game-config-3d` (real save → load → second save → `buildRuntimeBundle`; the 2D
  seed stores exactly what the normaliser makes; 8 checks fail with the passthrough removed).
- **PR:** #1763 (2026-11-18) · source: `docs/status/3d.md`

### `quarter` turned textured non-metals fully metallic

- **Symptom:** on the mobile tier, ORM-textured props rendered near black.
- **Cause:** dropping the ORM map kept the material factors, but Blender writes no roughness /
  metallic factor when a texture drives them, so glTF's defaults (1.0, fully metallic) applied.
- **Fix:** a dropped ORM map's mean roughness (G) and metalness (B), times the factors, become the
  material constants.
- **Guard:** `check:model-optimize` "quarter ORM constants" (a master with no factors written).
- **PR:** (this PR, 2026-11-18) · source: `docs/status/3d.md`

### A model id in the conventions' spelling exported nothing

- **Symptom:** models registered as `CH_testhero` / `WP_testsword` shipped nothing; the export only
  warned "named by the game but has no model". The same masters as `testhero` shipped.
- **Cause:** the id rule (lower snake case) lived in the route; a script calling
  `registerModelUpload` stored the uppercase id, and `listModelIds` dropped it silently.
- **Fix:** ids are exact, case included (the Blender export's `<id>`); the rule and a case-only-twin
  refusal run inside `registerModelUpload`; a wrong-case reference warns "did you mean".
- **Guard:** `check:model-export` §10 (fails 5 checks under the old rule).
- **PR:** (this PR, 2026-11-18) · source: `docs/status/3d.md`

### A prop named `derived` or `state` breaks the component at mount

- **Symptom:** `Uncaught TypeError: $derived(...) is not a function` the first time a new Svelte
  component renders; the page stays on its loading line. Build, ESLint and `check:undefined-names`
  are all green.
- **Cause:** a variable named like a rune without its `$` (`derived`, `state`, `effect`, `props`)
  makes `$derived` a store read of that variable. `/models`' tier card took its derive as a prop
  called `derived`.
- **Fix:** never name a prop or a top-level variable after a rune (`index`, `status` there).
- **Guard:** none in CI; a browser run shows it on mount.
- **PR:** see git log (2026-11-18) · source: `docs/status/3d.md` Phase 4

### A pruning mirror on a prefix another writer uses deletes their files

- **Symptom:** caught in review, before it shipped: the Model Viewer's derive wrote tier files to
  `models/<id>/derived/` through a `DeployMirror`, and the export's derived-tier cache lives under
  the same folder, so every Viewer derive would have deleted that cache.
- **Cause:** `DeployMirror.commit()` deletes every key under its prefix that this pass did not write.
- **Fix:** the Viewer keeps numbers only, in one JSON beside the folder (`viewer-tiers.json`). A
  `DeployMirror` goes on a prefix one writer owns whole, never on a model's own folder.
- **Guard:** `check:model-viewer` §6 plants a file in `derived/` and expects it left as it was.
- **PR:** see git log (2026-11-18) · source: `docs/status/3d.md` Phase 4

### A route's gate counted in its source text passes when the refusal is swallowed

- **Symptom:** none yet: a gate check that greps `await requireModelAccess(locals)` in each
  `+server.ts` still passes for `await requireModelAccess(locals).catch(...)`, or for a gate placed
  after the R2 work.
- **Cause:** the text says the call is there, not that a refusal stops the handler.
- **Fix:** call every real handler with the gate mocked to refuse, and with a bad id, and expect its
  status with no storage call made at all (a counter around the fake R2).
- **Guard:** `check:model-viewer` §7; two planted mutants (a swallowed tool gate, a swallowed
  project scope) fail only there.
- **PR:** see git log (2026-11-18) · source: `docs/status/3d.md` Phase 4

### An editor save dropped a 3D project's model tiers

- **Symptom:** a 3D project's `resolutionTiers: ['half', 'quarter', 'ultra']` exported `@quarter` /
  `@ultra` models until someone saved in the Scene Editor; after that only `full` and `half` shipped.
- **Cause:** two readers kept only `RESOLUTION_TIERS` ids: the doc normaliser (`editorStorage.ts`,
  on every save AND every `loadDoc`) and the editor page's own tier state, which it saved back.
  The model export read the raw doc, so it worked only on a never-saved one.
- **Fix:** the stored doc keeps the 2D ids plus the model-only tiers (`$lib/resolutionTierIds`
  `storedResolutionTiers`; the page saves back the ids it shows no box for). Every 2D reader still
  re-normalises to `half`; `RESOLUTION_TIERS` unchanged.
- **Guard:** `check:model-export` §8 (the real `saveDoc` → `loadDoc` → export keeps `quarter`, the 2D
  readers still get `["half"]`; fails with the old normaliser), `check:doc-readers-unknown-fields` §4.
- **PR:** (this PR, 2026-11-18) · source: `docs/status/3d.md`

### Publish lets out draft sounds the build ships

- **Symptom:** 27 draft sounds on 7 projects shipped with no publish block: picked on `/sound`, or
  played only by a cinematic cue (measured 2026-11-12).
- **Cause:** the gate (`soundPublishCheck.ts`) kept its own list of what plays (config, symbols,
  flow) apart from what the export ships (`soundReachability.ts`); new homes reached only one.
- **Fix:** the gate asks the export's question (same calls, same resolved choices); `/sound` lists it.
- **Guard:** `check:sound-reachability` §6: gate == export == page over 5 scenarios, 9 mutants.
- **PR:** see git log (2026-11-12) · source: this lesson

### Invisible Sound lists no Flow cue, and Publish lets a Flow-only draft through

- **Symptom:** `/sound` showed no Flow cues on any of the 20 projects with a flow, and Publish
  never blocked a draft sound only the Flow plays (found by the sound-reachability work, 2026-11-12).
- **Cause:** `flowSoundBindings` (`soundUsage.ts`) read `flow.nodes`, which no FlowDoc has (nodes
  sit in `graph`, mode graphs, groups); its fixture fed the same wrong `{ nodes }` shape.
- **Fix:** one walk and one sound-pin rule, `$lib/flowSoundCues.ts`, for usage, gate and export.
- **Guard:** `check:sounds-doc` §15 over a real FlowDoc (9 planted mutants);
  `check:sound-reachability` §6 runs the real gate. Feed a fixture the real doc shape.
- **PR:** see git log (2026-11-12) · source: this lesson

### Prettier strips TypeScript generics from Svelte markup expressions

- **Symptom:** after `prettier --write` on a `.svelte` file, svelte-check reports "Generic type
  'Record' requires 2 type argument(s)" — `{#snippet f(bag: Record<string, number>)}` became
  `Record`, and `value as NonNullable<T['x']>` in an `onchange` became `as NonNullable`
  (2026-11-12, the tooltip pass).
- **Cause:** the pinned `prettier` 3.9.10 + `prettier-plugin-svelte` 3.3.3 with `svelte` 5.57.3
  (bumped in #1613) drop type arguments inside template expressions; `<script>` generics are kept.
  Reproduced on a 10-line file. A generic that is merely widened can type-check and slip through.
- **Fix:** restore the type arguments by hand and do not re-run Prettier over those lines.
- **Guard:** none yet — after formatting a `.svelte` file, diff it for lost `<…>` type arguments
  (`git diff -U0 | grep '^-.*[A-Za-z]<'`) and run svelte-check; never format a whole directory.
- **PR:** the tooltip pass (see git log, 2026-11-12) · source: this lesson

### Two PRs each add a launcher migration; merged out of order, one is silently skipped

- **Symptom:** two open PRs each generated a migration (9F's 0034, 9G's 0035, 2026-10-27). Had
  the later-generated one merged first, production would have skipped the other; fresh-DB tests
  apply everything in one pass and cannot see it.
- **Cause:** drizzle's postgres-js migrator applies a migration only when its journal `when` is
  later than the newest applied `created_at` (`src/lib/server/db/migrate.ts`), not by index.
- **Fix:** the PR that merges second regenerates its migration on top of the merged main.
- **Guard:** `check:migration-order` in Lint (`scripts/check-migration-order.mjs`).
- **PR:** #1436

### A desktop publish sits on "Writing the build breakdown…" for an hour

- **Symptom:** after the build finished, ☁ Publish stayed on "Writing the build breakdown…" far
  longer than the build itself (a 30 MB game); ending `node.exe` let the upload carry on.
- **Cause:** `scripts/lib/build-breakdown.mjs` matched its path pattern (`[…]+\.(png|…)\b`) across
  whole bundles; on a long base64 data URI with no extension it backtracks from every start
  position, so time grows with the square of the run (80 KB ≈ 4 s, a few MB ≈ an hour). The
  launcher runs the script with no time limit.
- **Fix:** match one path-character run at a time and skip runs over 1 KB (no path is that long).
- **Guard:** `node scripts/check-build-breakdown-desktop.mjs` (a 2 MB data URI must scan in < 2 s).
- **PR:** see git log (2026-10-28) · source: this lesson

### A desktop request gets an HTML error instead of the reason

- **Symptom:** the desktop launcher shows "the portal returned HTTP 409" and nothing else.
- **Cause:** its `http.client` sends no `Accept`, and SvelteKit answers a thrown `error()` to such a
  request with its HTML error page, which the launcher cannot parse.
- **Fix:** `hooks.server.ts` answers an `/api/launcher/*` request with no `Accept` as JSON
  (`{message}`); a browser still gets the page.
- **Guard:** `check:game-bundle-relay`.
- **PR:** not recorded (2026-10-21) · source: `docs/status/launcher.md`

### An edit made during a save is lost

- **Symptom:** an edit typed during an in-flight save never reached R2, though the tool said saved.
- **Cause:** `$lib/saveState.svelte.ts` cleared `dirty` on every success, and a write still in
  flight for the old doc could adopt its ETag onto the new one.
- **Fix:** edits are counted (`markDirty`); a success with a newer edit stays dirty and writes it on
  the adopted ETag. Sound, win-text, config, symbols, flipbook and fx still lose one (manual save).
- **Guard:** `check:save-state`.
- **PR:** not recorded (2026-10-14) · source: `docs/status/launcher.md`

### The project dropdown disagrees with the tool that opens

- **Symptom:** after a Duplicate, the copy was missing from the home dropdown and a tool card opened
  a third project.
- **Cause:** the session's project is shared by every tab and moves without the tab knowing
  (Publish pins it, a `?project=` launch syncs it); tool cards opened the session's project.
- **Fix:** the home page reloads on focus/visibility; every online tool card links `?project=`.
- **Guard:** none.
- **PR:** not recorded (2026-10-03) · source: `docs/status/launcher.md`

### Unsaved work discarded on a tool switch

- **Symptom:** a tool-bar switch, Back or reload threw away unsaved edits with no question.
- **Cause:** pages guarded only `beforeunload` (never fires for in-app navigation), or nothing.
  Autosaving tools were missed too (`/flow-v2`, `/editor`, 2026-11-09): an edit inside the
  debounce, or held by an error/conflict/lease, lives only in the tab.
- **Fix:** every tool with unsaved state, autosaving or not, calls `guardUnsavedWork`
  (`src/lib/unsavedGuard.ts`), which owns both exits; native pop-ups replaced by
  `dialogs.svelte.ts`. Several guards on one page share one question and one re-issue ticket
  (`unsavedGuardCore.ts`) — a ticket per guard made two dirty guards cancel each other forever.
- **Guard:** `check:native-dialogs`; `check:unsaved-guard` (the multi-guard coordinator).
- **PR:** not recorded (2026-09-29, 2026-09-30, 2026-11-09) · source: `docs/status/launcher.md`,
  `docs/status/editor.md`

### A manual Save overwrote a colleague's newer save

- **Symptom:** Save in `/localization`, `/symbols` and `/fx` never raised a conflict.
- **Cause:** `onclick={save}` with `save(force = false)`: the click event arrived as a truthy
  `force`, so the write skipped its ETag check.
- **Fix:** `onclick={() => save()}`.
- **Guard:** `check:event-bound-flags` (a boolean first parameter bound to an `on…` handler).
- **PR:** #821 (2026-09-28) · source: `docs/status/localization.md`

### A publisher could reach another client's project

- **Symptom:** a crafted publish body for an unshared project worked and pinned the session to it.
- **Cause:** publish and `register-game` checked only that the project existed; other routes
  decided access from a login alone.
- **Fix:** `requireProjectScope` / `canAccessProject` on every route naming a project
  (`toolScope.ts`); `sessionProjectScope` re-checks the stored project on each request.
- **Guard:** the `check:` gates launcher-gates, project-scope, lease-scope and deploy-read.
- **PR:** #811, #812, #814, #818, #826, #827 (2026-09-28) · source: `docs/status/launcher.md`

### A role with gamePublish still could not publish

- **Symptom:** a non-admin granted `gamePublish` was refused by publish endpoints.
- **Cause:** routes checked `adminPanel` or a literal `'admin'` role, through six bearer parsers.
- **Fix:** every publish path reads `GAME_PUBLISH_CAPABILITY` via `$lib/server/launcherAuth.ts`.
- **Guard:** `check:launcher-gates`.
- **PR:** not recorded (2026-09-18) · source: `docs/status/launcher.md`

### Translations reach the game but show in English

- **Symptom:** a translated build still showed English HUD captions, buy cards and menus.
- **Cause:** the merged Lingui catalog was built at module-eval, before the runtime bundle; `label`
  params and engine chrome were never resolved; bet-mode copy was never harvested.
- **Fix:** lazy `getMessagesMap()` (`apps/lines/src/i18n/messagesMap`), label resolution, and
  `harvestBetModeText` (`localizationHarvest.ts`).
- **Guard:** `localizationHarvest.fixture.ts`.
- **PR:** not recorded (2026-08-17, 2026-08-18) · source: `docs/status/localization.md`

### Translate says done but applies nothing

- **Symptom:** "Translated." while every cell stayed empty; the server had answered correctly.
- **Cause:** action results are devalue-encoded at every depth; a hand decoder resolved only the
  top level, so `translations` read `{ <id>: 2 }`.
- **Fix:** use SvelteKit's `deserialize` (`$app/forms`) in the localization page.
- **Guard:** none.
- **PR:** not recorded (2026-08-15) · source: `docs/status/localization.md`

### Two fonts with one face collapse into one

- **Symptom:** picking a gradient variant of a font changed nothing; the last-loaded face won.
- **Cause:** fonts were keyed on the shared BMFont `<info face>`, not the catalog `id`.
- **Fix:** `findFont` / `fontFamilyForRef` (engine-layout `fontCatalog.ts`) resolve `id` first; a
  same-id save is a 409 unless `overwrite`; `fonts.json` writes are CAS'd.
- **Guard:** none named.
- **PR:** not recorded (2026-07-28, 2026-08-04) · source: `docs/status/font-maker.md`

### A missing bitmap glyph blacks out the game

- **Symptom:** a translated or currency string blacks out the whole game.
- **Cause:** pixi 8 dereferences `charData.kerning` for a char a static bitmap font was not baked
  with (and no space glyph), which kills the render loop.
- **Fix:** `packages/pixi-svelte/src/lib/sanitizeBitmapText.ts` drops unbaked chars before layout.
  The letters still vanish: re-bake the font with the glyphs the locale needs.
- **Guard:** the sanitiser in `<BitmapText>`; no tool warning yet (win-text open item 2).
- **PR:** not recorded · source: `docs/status/font-maker.md`, `docs/status/win-text.md`

### A type error ships green

- **Symptom:** author component params were silently stripped, twice, with a green build.
- **Cause:** `pnpm --filter launcher-api build` is a bare `vite build` (strips types, checks
  nothing); a hand-copied allowlist drifted from its type.
- **Fix:** derive runtime lists from one exported value (`COMPONENT_PARAM_KINDS`); prove contracts
  in a Node fixture over the real modules.
- **Guard:** `check:undefined-names`, `pnpm lint`, the `check:svelte` ratchet: part of it, not all.
- **PR:** not recorded (2026-07-17) · source: `apps/launcher-api/CLAUDE.md`

### A real 404 or 401 reads as a CORS error

- **Symptom:** the browser reports "No Access-Control-Allow-Origin" for a game asset.
- **Cause:** `/api/deploy` set CORS only on its 200, so an `error()` (404, 401) had none and hid
  its real status.
- **Fix:** `hooks.server.ts` sets `DEPLOY_CORS_HEADERS` on every `/api/deploy` response.
- **Guard:** none.
- **PR:** not recorded (2026-07-09) · source: `docs/history.md`

### Rigger or Rig Viewer runs old code after a change

- **Symptom:** an FX change shipped everywhere except the Rigger.
- **Cause:** the static pages load COMMITTED vendored bundles (`static/rigger/vendor/*.js`,
  `static/rig-viewer/vendor/invisible-rig.js`), not source.
- **Fix:** run `pnpm --filter launcher-api build:<name>` and commit the bundle in the same change.
- **Guard:** `check:vendored-bundles`.
- **PR:** not recorded · source: `apps/launcher-api/CLAUDE.md`

### A tool 404s on a chunk right after a deploy

- **Symptom:** a missing `_app/immutable/nodes/*.js` chunk, odd errors, a feature not showing.
- **Cause:** the open tab holds the previous build; its chunks are gone after the deploy.
- **Fix:** hard reload once the deploy settles; check `/_app/version.json` for the live build.
- **Guard:** none.
- **PR:** not recorded (2026-07-08) · source: `docs/history.md`

A schema change that 500s every signed-in route (`db:push` on prod) lives in
[infra.md](infra.md#prod-500s-after-a-migration-because-of-db-push).
