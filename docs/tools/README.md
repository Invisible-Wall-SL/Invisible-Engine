# Tool docs

User-facing documentation, one page per tool in the Invisible Wall pipeline.

Our tools are branded **"Invisible …"**; third-party products keep their real
names. Every online tool is reached through **the launcher** at
`app.invisiblewall.org` after you sign in (it gates by role and opens the tool
full-page — never in an iframe). Local tools you install on your own machine.

> These guides are also readable inside the launcher: each tool's onboarding
> card links to `/docs/<slug>` (rendered from the matching file here). The
> source of truth stays in this folder — edit the markdown here, not in the app.

> **In every tool, hover the ⓘ** (or a section's title) for what a panel or control does — the
> explanations live in those tooltips, not on the page. Sections fold with their chevron.

## Online tools (run in the launcher)

| Tool                                          | Opens at                                                                                 | Default roles                                                        | Doc                                                   |
| --------------------------------------------- | ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | ----------------------------------------------------- |
| **The Launcher** (the portal itself)          | `app.invisiblewall.org`                                                                  | all                                                                  | [launcher.md](launcher.md)                            |
| **Invisible Game Maker**                      | `/game-maker`                                                                            | admin · developer · pipeline tester                                  | [game-maker.md](game-maker.md)                        |
| **Invisible Director**                        | `/director`, `/director/repaint`                                                         | admin                                                                | [director.md](director.md)                            |
| **Invisible Scene Editor**                    | `/editor` (screens + the Components side)                                                | admin · developer · artist · pipeline tester                         | [invisible-editor.md](invisible-editor.md)            |
| **Invisible Flow**                            | `/flow-v2`                                                                               | admin · developer · artist · pipeline tester                         | [flow.md](flow.md)                                    |
| **Invisible FX**                              | `/fx`                                                                                    | admin · developer · artist · pipeline tester                         | [fx.md](fx.md)                                        |
| **Invisible Shader Graph**                    | `/shaders`                                                                               | admin · developer · artist · pipeline tester                         | [shader-graph.md](shader-graph.md)                    |
| **Invisible Flipbook**                        | `/flipbook`                                                                              | admin · developer · artist · pipeline tester                         | [flipbook.md](flipbook.md)                            |
| **Invisible Symbols State Machine**           | `/symbols`                                                                               | admin · developer · artist · pipeline tester                         | [symbols-state-machine.md](symbols-state-machine.md)  |
| **Invisible Sheet Maker**                     | `/sheet`                                                                                 | admin · artist · pipeline tester                                     | [sheet-maker.md](sheet-maker.md)                      |
| **Invisible Atlas Maker**                     | `/atlas`                                                                                 | admin · developer · artist · pipeline tester                         | [atlas-maker.md](atlas-maker.md)                      |
| **ComfyUI** (third-party)                     | `/comfyui`                                                                               | admin · developer · artist                                           | [comfyui.md](comfyui.md)                              |
| **Invisible Component Editor**                | `/editor?view=components` (the Scene Editor's Components side; props and their colliders) | admin · developer · artist · pipeline tester                         | [component-editor.md](component-editor.md)            |
| **Invisible Storybook**                       | `/storybook`                                                                             | admin · developer · pipeline tester · music/SFX                      | [storybook.md](storybook.md)                          |
| **Invisible Rig Viewer**                      | `/rig-viewer`                                                                            | admin · developer · animator · pipeline tester                       | [rig-viewer.md](rig-viewer.md)                        |
| **Invisible Rigger**                          | `/rigger`                                                                                | admin · developer · animator                                         | [rigger.md](rigger.md)                                |
| **Invisible Cinematic**                       | `/rigger` → 🎬 Cinematic (a mode, not a separate tool — so no registry entry of its own) | admin · developer · animator                                         | [rigger.md §Cinematic mode](rigger.md#cinematic-mode) |
| **Invisible Font Maker**                      | `/fonts`                                                                                 | admin · developer · artist · pipeline tester                         | [font-maker.md](font-maker.md)                        |
| **Invisible Sound**                           | `/sound`                                                                                 | admin · music/SFX · developer · artist · pipeline tester             | [sound.md](sound.md)                                  |
| **Invisible Win Text**                        | `/win-text`                                                                              | admin · developer · artist · pipeline tester · localization reviewer | [win-text.md](win-text.md)                            |
| **Invisible Game Config**                     | `/config`                                                                                | admin · developer · artist · pipeline tester                         | [game-config.md](game-config.md)                      |
| **Invisible Characters**                      | `/characters` (arcade projects only)                                                     | admin · developer · artist · pipeline tester                         | [invisible-characters.md](invisible-characters.md)    |
| **Invisible Poser**                           | `/poser`                                                                                 | admin · developer · artist · animator · pipeline tester              | [poser.md](poser.md)                                  |
| **Invisible Concept Board**                   | `/board`                                                                                 | every role                                                           | [concept-board.md](concept-board.md)                  |
| **Invisible Model Viewer**                    | `/models` (arcade projects only)                                                         | admin · developer · artist · animator · pipeline tester              | [models.md](models.md)                                |
| **Invisible Card Library**                    | `/cards` (card projects only)                                                            | admin · developer · artist · pipeline tester                         | [invisible-card-library.md](invisible-card-library.md) |
| **Invisible Localization**                    | `/localization`                                                                          | admin · developer · artist · pipeline tester · localization reviewer | [localization.md](localization.md)                    |
| **Invisible Game Bug Reports**                | `/game-bugs` (the active project; `?project=<key>`)                                      | all roles (triage: admin · developer · pipeline tester)              | [game-bugs.md](game-bugs.md)                          |
| **Invisible Profiler**                        | `/profiler` (the active project; `?project=<key>`)                                       | all roles                                                            | [profiler.md](profiler.md)                            |
| **Invisible FTP Browser**                     | `/files`                                                                                 | admin · developer · pipeline tester · music/SFX                      | [ftp-browser.md](ftp-browser.md)                      |
| **Invisible Pipeline Changes** (early access) | `/pipeline`                                                                              | admin · pipeline tester (merging, rolling back: admin)               | [pipeline-changes.md](pipeline-changes.md)            |
| **Invisible Pipeline Bug Reports**            | `/bugs`                                                                                  | all roles (triage: admin · developer · pipeline tester)              | [pipeline-bugs.md](pipeline-bugs.md)                  |

## Local tools (install on your machine)

| Tool                                                                                                 | Where it runs           | Default roles                                            | Doc                                            |
| ---------------------------------------------------------------------------------------------------- | ----------------------- | -------------------------------------------------------- | ---------------------------------------------- |
| **Invisible Launcher** (desktop ComfyUI + tunnel manager; also builds, publishes and delivers games) | your machine            | admin · developer · artist · pipeline tester · music/SFX | [invisible-launcher.md](invisible-launcher.md) |

## Services behind the tools (no launcher card)

| Service                                                              | Where it runs                     | Used by                                  | Doc                              |
| -------------------------------------------------------------------- | --------------------------------- | ---------------------------------------- | -------------------------------- |
| **Invisible Test Server** (hosts published game builds + a mock RGS) | cloud (`games.invisiblewall.org`) | Game Maker publish, the desktop launcher | [test-server.md](test-server.md) |

> The full role list (admin · developer · artist · animator · pipeline tester ·
> localization reviewer · music/SFX) and what each one gets is in
> [launcher.md](launcher.md#roles-and-the-tool-manifest).
>
> Roles are the **defaults** from `ROLE_TOOLS` in
> `apps/launcher-api/src/lib/roles.ts`; admins can grant/revoke any tool per role
> or per user from the admin panel. The launcher is the single registry — add a
> tool there (`TOOLS`, `ROLE_TOOLS`, `TOOL_BAR_ORDER`, `TOOL_DOC_SLUG`) **and add
> its doc here in the same change** (see the docs rule in the root `CLAUDE.md`).

For the authoritative live state, deploy details and env vars see
[`../STATUS.md`](../STATUS.md) and [`../INFRA.md`](../INFRA.md). New-starter
setup is in [`../ONBOARDING.md`](../ONBOARDING.md). Cross-cutting naming rules
(e.g. [symbol naming](../conventions/symbol-naming.md)) live in
[`../conventions/`](../conventions/).
