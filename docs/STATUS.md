# Project status — global index

> **This file is now a slim index, not a changelog.** Each tool's living state lives in its
> own file under [`docs/status/`](status/) (see [`docs/status/README.md`](status/README.md)
> for the model). This page carries only the **cross-cutting roadmap**, the **owner/external
> blockers**, and the **map of where every tool's docs live**. When you finish work on a tool,
> update *that tool's* `docs/status/<tool>.md` — not this file.
>
> The old reconciled block + the dated 2026-07-xx changelog + the Track 1/Track 2 historical
> log were moved verbatim into [`docs/history.md`](history.md) (snapshot 2026-07-15). Nothing
> was lost. That file is now a **frozen archive** — see [History](#history) at the bottom.

## The one rule that keeps these docs from drifting

A fact lives in **exactly one** surface. Design doc = the *plan*. Status file = *current
state*. Tool guide = *how to use the UI*. Agent prompt = *pointers*. The global index and the
agent prompts **link**, they never restate. (This split exists because STATUS.md kept
re-growing into a 3,000-line changelog — with no per-tool home for "current state", every
change piled back into one file. See [`docs/status/README.md`](status/README.md).)

## Tool & area map

| Area | Current state | Plan (design) | User guide | Agent |
|---|---|---|---|---|
| **Invisible FX** | [status/fx](status/fx.md) | [design/invisible-fx](design/invisible-fx.md) | [tools/fx](tools/fx.md) | `invisible-fx` |
| **Invisible Flipbook** | [status/flipbook](status/flipbook.md) | [design/invisible-flipbook](design/invisible-flipbook.md) | [tools/flipbook](tools/flipbook.md) | `invisible-flipbook` |
| **Invisible Flow** (v2) | [status/flow](status/flow.md) | [design/invisible-flow-v2](design/invisible-flow-v2.md) | [tools/flow](tools/flow.md) | `invisible-flow` |
| **Invisible Editor** (Scene Editor) | [status/editor](status/editor.md) | [design/invisible-editor](design/invisible-editor.md) | [tools/invisible-editor](tools/invisible-editor.md) | `invisible-components` |
| **Component Editor** (`/editor?view=components`, the Scene Editor's Components side) | [status/component-editor](status/component-editor.md) | [design/invisible-editor](design/invisible-editor.md) | [tools/component-editor](tools/component-editor.md) | `invisible-components` |
| **Invisible Rigger** | [status/rigger](status/rigger.md) | [design/invisible-rigger](design/invisible-rigger.md) | [tools/rigger](tools/rigger.md) | `invisible-rigger` |
| **Invisible Cinematic** (a mode inside `/rigger`) | [status/cinematic](status/cinematic.md) | [design/invisible-cinematic](design/invisible-cinematic.md) | [tools/rigger §Cinematic mode](tools/rigger.md#cinematic-mode) | `invisible-rigger` |
| **Symbols State Machine** | [status/symbols](status/symbols.md) | [design/…-symbols-state-machine](design/invisible-symbols-state-machine.md) | [tools/symbols-state-machine](tools/symbols-state-machine.md) | `invisible-symbols` |
| **Atlas Maker** | [status/atlas-maker](status/atlas-maker.md) | [design/atlas-per-user-session](design/atlas-per-user-session.md) | [tools/atlas-maker](tools/atlas-maker.md) | `atlas-python-tools` |
| **Sheet Maker** | [status/sheet-maker](status/sheet-maker.md) | — | [tools/sheet-maker](tools/sheet-maker.md) | `atlas-python-tools` |
| **Font Maker** | [status/font-maker](status/font-maker.md) | [design/invisible-font-maker](design/invisible-font-maker.md) | [tools/font-maker](tools/font-maker.md) | `atlas-python-tools` |
| **ComfyUI** (our RunPod hosting of it) | [status/comfyui](status/comfyui.md) | [design/runpod-comfyui-backend](design/runpod-comfyui-backend.md) | [tools/comfyui](tools/comfyui.md) | `atlas-python-tools` |
| **Game Maker** | [status/game-maker](status/game-maker.md) | [design/invisible-game-maker](design/invisible-game-maker.md) | [tools/game-maker](tools/game-maker.md) | `invisible-game-maker` |
| **Game Config** | [status/game-config](status/game-config.md) | [design/invisible-game-config](design/invisible-game-config.md), [design/game-info-pages](design/game-info-pages.md) (info pages: generated rules, `/config` Game info, Scene Editor info screens — built 2026-12-01, in review) | [tools/game-config](tools/game-config.md) | `invisible-game-config` |
| **Game families** (Phase 10: match-3, arcade, card games; P10.1 family + outcome in Game Config and P10.1b tools per family and P10.2 the board module built 2026-10-23; P10.3 Flow variables, timers and tick and P10.4 pointer drag / swipe + Align Target merged; P10.5 match-3 rules-decided, end to end, built 2026-10-24 — free play; P10.6 match-3 RGS-decided built 2026-10-25 — on the test server's match-3 mock, our own wire; live real money waits on the partner; a playable match-3 game publishes to the test server since 2026-10-25 (delivery stays slot-only); P10.7 spawning built 2026-10-25 — spawn layers, Spawn / Despawn / Instance ref, `$live`; P10.8 arcade rules-decided merged — `motion.js`, the fixed-step loop, a catcher / dodger sample in Game Maker, free play, publishable to the test server; P10.12 the arcade world and camera built 2026-10-26 — follow / dead zone / auto-scroll / shake, parallax, despawn outside view, culling, `/editor` fields, a scrolling river sample; P10.11 arcade characters built 2026-10-26 — `behaviours.js` brains, controllers, solid response, paths, 1D blend states, the new **Invisible Characters** tool; P10.14 the game server built 2026-10-26 — `services/game-server` on Colyseus 0.18, inputs only, `arcade.online`, the runtime's online branch; live on Railway at `rooms.invisiblewall.org` since 2026-10-27, its config credential set 2026-11-02, see INFRA; P10.13 gravity, jumps and levels built 2026-10-27 — gravity / one-way / sub-steps, the `gravity` and `hop` jumps and `flap`, the `tilemap` node with an `/editor` paint mode, its tileset shipped by the art export; P10.15 netcode and the online rules built 2026-10-27 — own-player prediction, interpolation of everyone else, the rules as data on the server; its online Flow events and server-owned variables are follow-ups; **P10.16, the last step, built 2026-10-27 — server bots on the P10.11 brains, nearby-only state, the 100-device load test (`scripts/room-load.mjs`) and Salmons rebuilt as data, in review; Salmons in its project and live since 2026-11-02**) | [status/game-families](status/game-families.md) | [design/game-families](design/game-families.md) | [tools/game-config §Game family](tools/game-config.md#game-family-match-3-and-arcade) | `match3-games`, `arcade-games` (`invisible-game-config` for `/config`) |
| **Invisible Model Viewer** (arcade only; 3D Phase 4 — the model list, master upload, validator report, tier table and per-model overrides built 2026-11-18; its three.js preview waits on the `engine-3d` loader) | [status/3d](status/3d.md) (Phase 4) | [design/3d-games §3, §6](design/3d-games.md#3-assets-from-blender-to-the-game) | [tools/models](tools/models.md) | `launcher-studio`, `games-3d` |
| **Invisible Poser** (P1 built 2026-12-23: pose a 3D dummy and save the pose picture an image model redraws a character in; the Atlas Maker does not take the picture yet) | [status/poser](status/poser.md) | [design/invisible-poser](design/invisible-poser.md) | [tools/poser](tools/poser.md) | `launcher-studio`, `games-3d` |
| **Invisible Concept Board** (B1 built 2026-12-28: a per-project board of pictures, notes and sections every role can edit, and a button that sends a picture to the Atlas Maker's references; not opened on the deployed launcher yet) | [status/concept-board](status/concept-board.md) | [design/invisible-concept-board](design/invisible-concept-board.md) | [tools/concept-board](tools/concept-board.md) | `launcher-studio` |
| **Invisible Characters** (arcade only; part of Phase 10) | [status/game-families](status/game-families.md) (P10.11) | [design/game-families §4.3](design/game-families.md#43-characters-controllers-and-paths-tier-a2-p1011) · [design/character-pipeline](design/character-pipeline.md) (the character sheet: C0–C2b and C6a merged, C6b in review) | [tools/invisible-characters](tools/invisible-characters.md) | `arcade-games` |
| **Localization** | [status/localization](status/localization.md) | — | [tools/localization](tools/localization.md) | `invisible-localization` |
| **Win Text** | [status/win-text](status/win-text.md) | [design/invisible-win-text](design/invisible-win-text.md) | [tools/win-text](tools/win-text.md) | — |
| **Invisible Sound** | [status/sound](status/sound.md) | [design/invisible-sound](design/invisible-sound.md) | [tools/sound](tools/sound.md) | — |
| **FTP Browser** | [status/ftp-browser](status/ftp-browser.md) | — | [tools/ftp-browser](tools/ftp-browser.md) | `invisible-ftp-browser` |
| **Rig Viewer** | [status/rig-viewer](status/rig-viewer.md) | — | [tools/rig-viewer](tools/rig-viewer.md) | `launcher-studio` |
| **Launcher / platform** | [status/launcher](status/launcher.md) | [design/unified-project-repo](design/unified-project-repo.md) | [tools/launcher](tools/launcher.md) | `launcher-studio` |
| **Engine & games** (runtime) | [status/engine](status/engine.md) | [design/flow-driven-game](design/flow-driven-game.md) | — | `engine-pixi-svelte`; per kind `lines-games`, `ways-games`, `cluster-games`, `scatter-games` |
| **Hold and Win** (game kind — engine runtime, game modes, Scene Editor template, flow vocab + starter flow, Symbols, Win Text, Game Maker presets built; the **coin board** variant (no line game, Phase 13) built end to end on #1200, mock-only; live Classic/Collector samples (9, owner login) and partner wire (10) open — session hub) | [status/hold-and-win](status/hold-and-win.md) | [design/hold-and-win](design/hold-and-win.md) | — | `hold-and-win-games` |
| **Pots overlay** (an add-on on any kind: the 3 Pots pots over the host game's symbols, a pot-cued bonus — Hold and Win, the host's free spins, or an imported bonus; Phases 0–6 merged: authorable in `/config`, `/editor`, `/flow-v2`, `/symbols`, one-click from Game Maker, dealt by the lines mock, drawn by the runtime; 7 (import a Hold and Win bonus from another project, re-sync) in review #1022; owner makes `borut-pots-sample` and `hw-classic-sample` next; 8 blocked on partner — session hub) | [status/pots-overlay](status/pots-overlay.md) | [design/pots-overlay](design/pots-overlay.md) | — | `bonus-games` |
| **Bonus games** (Hold and Win as a game of its own, any project adds it as one of several bonus modes; the coin overlay — classic / 3 Pots / Collector — is the option that triggers them; planned 2026-10-08, Phase 0 — session hub) | [status/bonus-games](status/bonus-games.md) | [design/bonus-games](design/bonus-games.md) | — | `bonus-games` |
| **Invisible Shader Graph** (planned 2026-10-23; steps 1–7 merged: the shared GLSL library #1320, the graph package #1322, the runtime (custom Element FX kinds) #1328, the pipeline (storage, Publish and the bake, the game's boot, the pickers) #1329, the `/shaders` editor #1330, the templates (graph twins of 30 built-ins under a parity gate, "Start from a built-in") #1333, editor v2 (subgraphs, node thumbnails, cost chips, publishing to the studio library) #1340; step 8 split into 8a–8e: 8a (the motion graph: a CPU-evaluated graph driving the element's motion and room; every twin now matches its built-in exactly) merged #1342; 8b (Break as an output node: an effect ends by breaking the element with one of the six breaks, from what the graph draws) merged #1347; 8c (the admin-only Custom GLSL node, behind the `shaderCustomGlsl` capability) merged #1349; 8d (particle materials: a graph as the material an `/fx` emitter layer's particles draw with, [design](design/shader-graph-particles.md)) decided and built as 8d.1–8d.8: 8d.1 (the particle shell and the Particle node) merged #1354, 8d.2 (the material renderer) merged #1366, 8d.3 (the material in the game: a game plays a material) merged #1378, 8d.4 (the ship chain, proven) merged #1384, 8d.5 (`/fx` authoring: an author picks, tunes and saves a material) merged #1392, 8d.6 (the other previews: materials in the Scene Editor, Rigger and Symbols) merged #1407, 8d.7 (`/shaders`: Made for particles and the Particles preview) merged #1423, 8d.8 (play-QA and calibration: the play, the on-page `?fxdebug=1` readout, the phone-check playbook) merged #1425 — 8d complete, the owner's phone check sets the caps; 8e (screen transitions and post FX: a graph over two screens, and post FX on the whole stage, [design](design/shader-graph-screens.md)) decided, 8e.1 (the screen shell and the Screens node) merged #1440; 8e.2 (the stage filter owner and the transition runtime) merged #1454; 8e.3 (post FX on the stage) merged #1459; 8e.4 (transitions in the game: the Flow actions and the transition cue) merged #1461; 8e.6 (authoring in the Scene Editor and the Flow) merged #1468; 8e.5, 8e.7 and 8e.8 in progress) | [status/shader-graph](status/shader-graph.md) | [design/invisible-shader-graph](design/invisible-shader-graph.md) | [tools/shader-graph](tools/shader-graph.md) | `invisible-shader-graph` |
| **Bug Reports** — Invisible Pipeline Bug Reports (`/bugs`) + Invisible Game Bug Reports (`/game-bugs`, per project), one set of modules (built 2026-10-26; clicked through on the live launcher 2026-11-09 and 2026-11-10, as admin and as a non-admin) | [status/bug-reports](status/bug-reports.md) | — | [tools/pipeline-bugs](tools/pipeline-bugs.md) · [tools/game-bugs](tools/game-bugs.md) | `launcher-studio` |
| **Invisible Profiler** (`/profiler`; planned 2026-11-16, steps P1–P7; P1 "Capture and keep" — capture sessions, the probe's Send, readings kept 15 days unless kept — built 2026-11-16; P2 "Builds" — desktop build records, previous-build diff, readings joined to their build — built 2026-11-17 (#1697); P3 "Devices and budgets" — per-project budgets over studio defaults, Devices and Budgets tabs, pass / warn / fail per device and build — built 2026-11-17; P6 "Lab runs" — a nightly / on-demand headless run of every live online game, compared on per-frame counts — built 2026-11-17; P4 "Findings" — eight rules ranking what to cut with a measured saving and its owner, a Findings tab and Compare — built 2026-11-18; P5 "File as bug" — a finding filed through Bug Reports, once, its evidence kept while the bug exists — built 2026-11-18; P7 "Cloud phones" — an Autoplay capture link plays the lab run on a BrowserStack Live phone by itself — built 2026-12-08 (Automate-driven nightly runs still parked); P8 "Arcade phases" — an arcade reading in menu and play — built 2026-11-26 (#1933); P9 "Network" — what a reading downloaded, file by file, the transfer budgets and five network rules — built 2026-11-26) | [status/profiler](status/profiler.md) | [design/invisible-profiler](design/invisible-profiler.md) | [tools/profiler](tools/profiler.md) | `launcher-studio` |
| **Pack reveal** (a card-pack opening in 2D Pixi with a 3D look, for slot games; R1–R3 built 2026-12-09, in review: the card, the pack and tear, the sequence, the built-in component and its Flow actions) | [status/pack-reveal](status/pack-reveal.md) | [design/pack-reveal](design/pack-reveal.md) | — | `engine-pixi-svelte` |
| **Invisible Playtester** (automated QA) | [status/playtester](status/playtester.md) | [design/invisible-playtester](design/invisible-playtester.md) | [playtest/](playtest/README.md) | `game-playtester` |
| **Salmons** (the arcade reference project: the art pass S0, then the P10.16 rebuild — built 2026-10-27 as data with placeholder looks; in its project and playing live on `rooms.invisiblewall.org` since 2026-11-02) | [status/salmons](status/salmons.md) | [design/game-families §1](design/game-families.md#reference-project-salmons-owner-2026-10-22) | — | `arcade-games` (art pass: `atlas-python-tools`, `invisible-flipbook`) |
| **Invisible Director** + **Invisible Pipeline Changes** (planned; Phase 0 approved 2026-10-04, Phase 1 in progress) | [director/PLAN](director/PLAN.md) | [director/SPEC](director/SPEC.md) · [ADRs](director/DECISIONS/) | [tools/director](tools/director.md) · [tools/pipeline-changes](tools/pipeline-changes.md) | `director-*`, `platform-integrator`, `regression-guardian` |
| **Infra** (Railway/CF/R2) | [status/infra](status/infra.md) | — | [INFRA.md](INFRA.md) | `infra-railway` |

**Not tracked here (by design):** the third-party **Storybook** keeps its own
upstream docs (we only ship a `docs/tools/` guide for how we host/launch them); **ComfyUI** is
listed above only for our hosting of it. The **desktop Invisible Launcher** (publish-only) is
covered inside [status/launcher](status/launcher.md). **Invisible Blueprints** is an **Atlas Maker
feature**, not a separate tool (no registry entry) — shareable ComfyUI workflows the Atlas Maker
picks from, tracked in [status/atlas-maker](status/atlas-maker.md). **Flow-driven game** is an
initiative on top of Invisible Flow, tracked in [status/flow](status/flow.md) — see
[its design doc](design/flow-driven-game.md).

Cross-cutting design docs (not tools — platform/pipeline plans):
- [rive-style-editor](design/rive-style-editor.md) — **approved 2026-10-13, Phases 0–7 built: 0–2, Phase 3 (Animate a screen in `/editor`, played by Flow), Phase 4a (components edited in place on `/editor`'s Components side; `/components` folded in — [status/component-editor](status/component-editor.md)), 4b (component timelines, played per placed instance), Phase 5 (component state machine: 5a format + runtime, 5b the State Machine panel), Phase 6 (listeners + events: 6a format + runtime, 6b the editor) and Phase 7a (Flow instance nodes: format, validator, runtime) and 7b (the `/flow-v2` palette, node and the editor jumps) merged; the owner browser checks passed 2026-10-17 (Phases 3–7) ([status/flow.md](status/flow.md), [status/engine](status/engine.md)); §12 decisions 1–5 made, 7 answered with the Rive references ([rive-reference.md](design/rive-reference.md), Phase 9 re-scoped into 9a–9d); **Phase 9 (shared library + UX pass) built 2026-10-20: 9a hierarchy and stage basics (#1263) and 9b keying and easing (#1264) merged, 9c Animations list, state-machine options and Console (#1265) merged, 9d shared timeline library (`_shared/cinematics/`, starters, link / update / detach, the ship chain), Data tab, Library search and the cue / text / visibility rows (#1266) in review; all ⏳ not browser-verified ([status/editor](status/editor.md) Open items 0–0d)**; 6 decided 2026-10-20 (the outcome source is a per-game option: RGS-decided or rules-decided, Phase 10 supports both):** Rive-style Scene + Component Editor — the Timeline (file format still `.icin`) as the one reusable timeline system, per-component state machines, the component ↔ Flow interface, one text stack, every pipeline connection kept, and the path to non-slot games (arcade, match-3).
- [element-fx](design/element-fx.md) — **built 2026-10-21; ⏳ not clicked in the editor or seen in a published game:** effects that play ON an element (any node, a whole screen, the reels, a symbol's state): 50 kinds in five families (motion, 3D, distort, light, break), authored in the Scene Editor's Element FX section, fired by cue or by the Flow's `elementEffect`, and posed by a timeline or a state-machine state (✦ Animate rows). State in [status/fx](status/fx.md).
- [multi-user-concurrency](design/multi-user-concurrency.md) — **lost-update prevention**: doc leases + R2 conditional writes, so two users stop overwriting each other. Agent: `pipeline-concurrency`.
- [game-families](design/game-families.md) — **Phase 10 of rive-style-editor, plan approved 2026-10-20 (§9 #1–#9 accepted); started 2026-10-23 on the owner's go, P10.1–P10.8 and P10.11–P10.16 built ([status/game-families](status/game-families.md)):** non-slot games, match-3 first then arcade; the outcome source (RGS or the game's own rules) is a per-game Game Config option; Flow variables / tick / timers / spawning, a shared board mechanic, one shared runtime. **Amended 2026-10-22 (owner's questions):** each family sees only its own tools and `/config` sections; arcade grows past one screen (characters in a new Invisible Characters tool, then a scrolling camera, jumps and tile levels: P10.11–P10.13); Salmons (100-player real-time multiplayer) is the arcade target, so online rooms join as tier A4 (P10.14–P10.16, its own design doc first); Colyseus is the game server; Salmons is isometric and its art gets a pass (S0) before the rebuild; card games are a fourth family with a plan of their own (confirmed); §9 #18 decided 2026-10-25 with the A4 design (rules on the server as `engine-mechanics` data).
- [phase-11](design/phase-11.md) — **Phase 11 plan, approved 2026-10-28 (§4 #1–#9 accepted); P11.1–P11.5 done once #1474 merges:** a runtime per family (P11.1), online arcade completion, Salmons' rules, isometric and offline abilities (P11.2–P11.5); left S0 (art) and Cards C5 (the mixed turn order, `allFriendly`, `gainResource`; built 2026-11-09, in review).
- [realtime-multiplayer](design/realtime-multiplayer.md) — **plan approved by the owner 2026-10-25:** online arcade rooms (tier A4 of game-families, P10.14–P10.16): the server owns the game, devices send inputs and predict their own player, Colyseus in `services/game-server`; Salmons first. Rules run on the server as `engine-mechanics` data (game-families §9 #18); Colyseus 0.18; decisions in its §14.
- [invisible-blueprints](design/invisible-blueprints.md) — shareable ComfyUI workflows for the Atlas Maker (feature, not a tool).
- [character-facings-network](design/character-facings-network.md) — **planned 2026-11-19, first experiment owed:** the ComfyUI network for 8-direction character clips (Salmons' bear and fisherman): Qwen-Image-Edit stills per facing, Wan 2.2 motion per state, named Flipbook clips. One draft blueprint; the first experiment and the owner's decisions are in its §8 and §11. State in [status/flipbook](status/flipbook.md).
- [character-pipeline](design/character-pipeline.md) — **planned 2026-11-20; steps C0–C2b and C6a merged, C6b (the tool chooses what draws a character: frame clips, a rig or still images) built and in review; decisions #5 and #7–#9 open (its §7):** Invisible Characters as the one place a character is assembled (view, animation source, an action table, timing against the rules), one resolver for offline, online and 3D characters, Salmons moved first. State in [status/game-families](status/game-families.md).
- [unified-project-repo](design/unified-project-repo.md) — **the live R2 folder layout**: one `<client>/<project>/` tree (by asset type) shared by all tools.
- [r2-client-isolation-and-scaffold](design/r2-client-isolation-and-scaffold.md) — the earlier per-tool R2 layout the unified repo superseded + project scaffolding.
- [live-assets](design/live-assets.md) — the `deploy/` asset contract + export→bake→pull→register chain every authored doc travels.
- [games-deploy](design/games-deploy.md) — one engine repo, shipped games as submodules.
- [delivery-builds](design/delivery-builds.md) — **a build we hand over, hosted by someone else**: the delivery profile, the embeddable `game.js`, the `build-delivery.mjs` handover and the upload to the partner's CDN. Phases 1, 3, 4 and 5 built; Phase 2 (protocol deltas) partly.
- [salmons-levels](design/salmons-levels.md) — **built 2026-11-17, in review ([status/salmons](status/salmons.md)):** Salmons' levels from the original game's seeded generator, the same function in the room, the device and `/editor` (a seed picker), with a per-seed authored overlay that survives a reseed.
- [salmons-performance](design/salmons-performance.md) — **planned 2026-11-27 ([status/salmons](status/salmons.md)):** why Salmons is slow (readings + code review) and six tracks to fix it.
- [zone-art](design/zone-art.md) — **phase 1 built 2026-11-25, in review ([status/salmons](status/salmons.md)):** what each arcade zone family is drawn with (a sheet frame or a Flipbook clip, stamped per zone, variants by seed), chosen in `/config` → Zone art, shipped with the game and drawn by the runtime; Salmons' river swaps its rocks and whirlpools. Cosmetic, carried past the normalizer. Next: a rig source, `fill` / `edge`.
- [arcade-prop-components](design/arcade-prop-components.md) — **planned 2026-11-26 (owner ask), no code yet:** a component that carries its own collision (deck, ramps, height as authored shapes compiled into the zone rules the server plays), a state machine fed by the room (`occupied`, `stepOn` / `stepOff`) and a depth band per part (behind / sorted with / over the characters); Salmons' bridge first. Agents: `invisible-components`, `arcade-games`.
- [arcade-touch-controls](design/arcade-touch-controls.md) — **built 2026-11-21, in review ([status/salmons](status/salmons.md)):** what a finger's hold, tap and drag do for an online arcade character, as named touch schemes in the Game Config, one per online class; and the fix for a held finger the browser cancelled on a phone. Builds on [arcade-pointer-controller](design/arcade-pointer-controller.md) (mouse and touch in online rooms, 2026-11-17).
- [arcade-4k-builds](design/arcade-4k-builds.md) — **one 4K master, smaller tiers** (planned 2026-11-09): a game authored on a 3840×2160 canvas, published at full resolution for a cabinet and as lower-resolution tiers for desktop and mobile that lay out identically (Pixi texture resolution). Phases 1–4 built (KTX2 twin sheets keep their logical size; the editor's Rescale canvas…; opt-in half-resolution art at publish; the game loads the tier its screen needs); Phase 5 (video, FX) closed — they ride the sheet tiers; a one-screen build ships one tier (`IE_ART_TIER`).
- [3d-games](design/3d-games.md) — **planned 2026-11-17; Phase 0a (size isolation) done — the four runtimes stay byte-identical, `arcade3d` boots a toon cube under the HUD; state in [status/3d](status/3d.md):** 3D games as an arcade game with a three.js view in a fifth runtime `arcade3d`, so the four released runtimes stay byte-identical (`runtime-bytes`, a required check on `main`); assets from Blender as glTF with web/desktop quality tiers derived from one master; clip libraries on a shared skeleton driven by the component state machine; a home-grown deterministic 3D sim on the game server. BattleOTtheYear (Unity) is the first target, rebuilt as data. Four evaluations in [design/3d/](design/3d/).
- [native-mobile-runtime](design/native-mobile-runtime.md) — **planned 2026-12-18, nothing built:** fully native iPhone and Android apps (no web view) from our own C++ runtime (SDL3, Metal/Vulkan) reading the same baked game data; the authoring tools are unchanged. First game Pack Lab, so the pack family gets a Game Config / Game Maker template first; the partner runs the server, we build the front end. Open owner questions in §9.
- [pack-template](design/pack-template.md) — **plan rewritten 2026-12-23 on the owner's direction; the `pack` block and kind are built, S1 is next ([status/pack-rip](status/pack-rip.md)):** a pack-opening game on the shared runtime, its pages screens, its packs and cards components with timelines and state machines, its opening a Flow graph; no tool of its own. Six steps, S1 (foil card and pack nodes) to S6 (the partner's server, after a version is chosen).
- [3d/battle-of-the-year](design/3d/battle-of-the-year.md) — **planned 2026-11-19:** BOTY redesigned as Devils vs Defenders (flying Devils throw the stage into a Hell Gate, Defenders stun them with weapons found on the stage and throw them back), three authored stages (Library, Dance Club, Casino), cinematic sequences authored in Blender; the build passes with each session's agent, model and effort, run by a coordinator session.
- [invisible-profiler](design/invisible-profiler.md) — **how a published game performs, per device, and what to cut** (planned 2026-11-16; P1–P9 built — [status/profiler](status/profiler.md)): keeps every `?perf=1` reading (phones send by a capture-session QR) and every build breakdown, budgets per project and device class, ranked findings filed as bugs, lab runs per publish, cloud phones on BrowserStack Live through a self-playing Autoplay link (P7), arcade phases and what each reading downloaded; readings kept 15 days unless marked Keep. Build plan P1–P9.
- [project-explicit-tool-scoping](design/project-explicit-tool-scoping.md) — how tool capabilities/scopes are gated.
- [unified-tool-bar](design/unified-tool-bar.md) — the shared `ToolTopBar` chrome every tool renders.
- [invisible-debug-framework](design/invisible-debug-framework.md) — the shipped in-game `__IE_DEBUG__` menu framework.
- [play4fun-protocol](reference/play4fun-protocol.md) — **the RGS wire contract** (transport, actions, events, the boot `config`), read off the partner's own reference client. Read it before touching `rgs-translator-eagaming`.
- [model-licences](reference/model-licences.md) — the licence status of every built-in generation model and what a render is stamped with.

## Guides & runbooks

Cross-tool walkthroughs and operations runbooks live in [`docs/guides/`](guides/); each links the
tool guides rather than restating them.

| Guide | Use it when |
|---|---|
| [Build your first game](guides/build-your-first-game.md) | Making a lines / Book-of / ways reskin, Game Maker → Deliver |
| [Add a pots overlay](guides/add-pots-overlay.md) | Laying the 3 Pots (or coins-only) add-on over a game you already have, duplicate → playtest |
| [Salmons: sprites for the bear and the fisherman](guides/salmons-character-sprites.md) | Giving Salmons' bear and fisherman animated sprites in eight directions (clip names, size, feet, the three sources of frames) |
| [Publish and deliver](guides/publish-and-deliver.md) | Getting a game's authored content to players, or cutting a delivery build |
| [Publisher runbook](guides/publisher-runbook.md) | Shipping a standalone build from the desktop launcher (☁ Publish / 📦 Deliver) |
| [Release and rollback](guides/release-and-rollback.md) | An engine merge is going out, or a release or a game's content needs rolling back |
| [Rotate a secret](guides/rotate-a-secret.md) | A key or token is due, leaked or lost |
| [Incident first response](guides/incident-first-response.md) | A game is blank or stale, the launcher is down, generation fails, the RGS errors |
| [Backups and restores](guides/backups.md) | Restoring the database or authored files, or running the restore drill |
| [3D assets in Blender](conventions/blender-3d-assets.md) | Modelling, rigging or animating a 3D asset, or migrating an FBX (scripts: `tools/blender/`) |



Per-tool "next" lives in each `docs/status/<tool>.md`; this is the pipeline-wide priority order.

0. **Phase 11 — a runtime per family first** ([design/phase-11](design/phase-11.md), approved
   2026-10-28, every §4 recommendation accepted): **P11.1–P11.5 done once #1474 merges** — P11.1 a
   runtime per family (#1437, #1442, #1449, #1450; slot games −8.2 % gz), P11.2 online arcade
   completion (#1464, #1466), P11.3 Salmons' rules (#1469), P11.4 isometric (#1472), P11.5 offline
   abilities and zone forces (#1474). Left: S0 (the Salmons art; the original art built 2026-11-09, in review) and Cards C5 (built 2026-11-09, in review). State
   in [status/game-families](status/game-families.md).
1. **Rigger auto-weights quality** — geodesic/heat skinner + character-mesh validation gate
   ([status/rigger](status/rigger.md)).
2. **Blueprint models reach the rendering machine by themselves.** Resolving a declared model
   against the `comfyui-models/` R2 mirror is built (#604): a missing model is reported with where
   its bytes are. Nothing yet copies it onto the pod or desktop that renders, so a private or trained
   model still travels by a manual **Sync models** / `pull-models.py` run
   ([status/comfyui](status/comfyui.md) open item 9, [status/atlas-maker](status/atlas-maker.md)).
3. **Delivery builds — the rest of Phase 2** ([design](design/delivery-builds.md)). Built: the
   profile + `config.json`, the embeddable `game.js`, server-supplied bet levels + jurisdiction
   locks, every declared operator host setting (2026-09-30 — neutral when absent; field table in
   [the protocol reference](reference/play4fun-protocol.md#host-settings--gamesettingsconfig-2026-09-30)),
   the handover (`EMBED.md`, `--zip`) in `build-delivery.mjs`, and the upload to the partner's
   CDN bucket (`upload-delivery.mjs`, 2026-10-14). Open: the line/way bet
   encoding, the host-setting meanings only the partner can confirm (`minNormalBet` units,
   `errorPanel`, `historyClient` — the reference's owed list), and the cascade vocabulary (waits on
   a real capture).
4. **4K arcade builds** ([design](design/arcade-4k-builds.md)). Built: KTX2 twin sheets keep
   their logical size (Phase 1); a 3840×2160 canvas, measured end to end, and the editor's
   Rescale canvas… (Phase 2); opt-in half-resolution art written at publish (Phase 3); the game
   loads the tier its screen needs (Phase 4); video and FX ride the sheet tiers (Phase 5, closed).
   A one-screen build ships one tier (`IE_ART_TIER=full|half`, the desktop launcher's *Build for* picker
   from v1.0.65). Open: a one-click scale reset after art is re-made at 4K, a run on a real
   cabinet and phone.
5. Smaller: **Rigger Phase 3.6d** (hull-loop reordering — the 3.6c permutation primitive exists,
   no UI yet).
6. **Character pipeline** ([design](design/character-pipeline.md), planned 2026-11-20): one place
   to author a character, for every project. C0–C2b and C6a are merged and C6b (choosing frame
   clips, a rig or still images in Invisible Characters, and adding a character by name) is in
   review; next is C3, Salmons moved onto the sheet by a person in the tool ([status/game-families](status/game-families.md) open item 16).
   Where it sits in this order is the owner's call.
7. **Rig controls** ([design](design/rig-controls.md), planned 2026-11-20): IK and constraints
   finished in the Rigger (solve order, FK / IK switch, poles, spline IK, spaces) and a control
   layer of shapes, layers, mirror and a picker, all on plain 4.2 data; ten phases (K0–K4, C1–C3,
   T12a–b) interleaved with the 2.5D rig's. **Built 2026-11-20:** K0 (＋ Add IK / transform no longer
   silently switch another constraint off, 🩹 Repair, ◆ Key keys what the panel shows), C1 (the
   `controls.json` sidecar), K1 (constraints you can see, the solve order, presets) and C2
   (control shapes, locks and limits, layers, sets). Left: K2 (in progress), C3, K3–K4, T12a–b. ([status/rigger](status/rigger.md) open
   item 22)

**Recently closed** (2026-10-06): **no third-party licence needed to run a rig** — our own runtime,
`packages/engine-rig`, replaces every third-party rig runtime package and vendored runtime in the games
and tools, parity-gated against the 4.2 reference runtime (`tools/rig-parity`).
([status/rigger](status/rigger.md))

**Recently closed** (2026-09-28 → 09-29, #811–#870):

- **Players boot a frozen published snapshot**, with rollback and an honest boot-failure screen
  (#841, #843, #845, #849); the mock RGS deals players the same published math and Live ↗ the
  saved draft (#870). ([status/game-maker](status/game-maker.md))
- **Versioned engine runtime releases** with a one-click rollback workflow, gated on
  undefined-names/engine/RGS checks and verified by the served bundle (#831, #844, #848, #850).
  ([status/engine](status/engine.md))
- **Resilient RGS transport** — a lost request is resent at the same seq, never double-staked, with
  a reconnecting overlay (#858). ([status/engine](status/engine.md))
- **Version history + undo** — rolling backups with a shared History modal for scenes, flow,
  symbols, config and component defaults; flow-v2 undo/redo; conditional `.irig` saves with rig
  backups; a manual Save checks for a newer save again (#821, #832, #847, #857, #859).
  ([status/flow](status/flow.md), [status/editor](status/editor.md), [status/rigger](status/rigger.md))
- **Publish gates** — an invalid flow, paytable drift, or missing art/rigs now refuse a publish or
  delivery unless overridden (#833, #839, #855). ([status/flow](status/flow.md),
  [status/game-config](status/game-config.md), [status/game-maker](status/game-maker.md))
- **Launcher authorization hardening + security headers** (#811, #812, #814, #818, #826, #827)
  and **secret scanning in CI** (#838). ([status/launcher](status/launcher.md),
  [status/infra](status/infra.md))
- **Signed tool launch tokens** — Atlas and Sheet Maker take their scope from a launcher-signed
  token; live 2026-09-29 (#863, #865). ([status/atlas-maker](status/atlas-maker.md))
- **Desktop publishing goes through the portal**, needs no R2 key, and every build records which
  build it is (#866, desktop launcher v1.0.56). ([status/launcher](status/launcher.md))
- **Play fixes** — hold-Space continuous play, buys priced by the server's bet table on the mocks and
  the facade, a demo session per tab (#813, #820, #824, #829, #840, #846, #853, #854).
  ([status/engine](status/engine.md))
- **Operability** — error tracking, a readiness `/api/health` (reports all migrations, through
  `0019`, current) and nightly encrypted backups with a tested restore, the last two dormant until
  owner setup (#852, #860, #864). ([status/infra](status/infra.md))

**Earlier milestones** (detail in each status file): `ways` as a first-class authoring kind and the
cascade + multiplier-collect mechanics in the shared runtime (2026-08-20,
[status/engine](status/engine.md)); **Invisible Cinematic** Phases 0–3 + Tweak Mode (2026-08-18 —
⏳ its engine half has not yet run in a real game, [status/cinematic](status/cinematic.md));
ComfyUI generation on RunPod (2026-08-18, [status/comfyui](status/comfyui.md)); localization reaching
the game ([status/localization](status/localization.md)); concurrency Phases 0–3 — the Atlas + Sheet Makers' saves compare-and-swapped with a who-saved
conflict prompt and an "X is editing this atlas" banner, 2026-09-30, two-browser live run owed
([design](design/multi-user-concurrency.md)).

## Blocked on owner / external (not code)

- **Secret rotation** — rotate the secrets listed in [INFRA § Security / secret
  rotation](INFRA.md#security--secret-rotation); since launcher v1.0.56 no publisher's desktop holds
  the R2 key. From desktop launcher v1.0.61 the admin-only **Key Vault** tab rotates them per
  secret or in one emergency batch; its first live run is owed
  ([status/launcher](status/launcher.md) Open item 0). ([status/infra](status/infra.md))
- **Monitoring setup** — Sentry DSNs, the launcher healthcheck path `/api/health`, and the uptime
  monitors ([INFRA § Monitoring](INFRA.md#monitoring--error-tracking-2026-09-29)); dormant until done.
  ([status/infra](status/infra.md))
- **Nightly backups setup** — the owner steps in [guides/backups](guides/backups.md); dormant until
  done. ([status/infra](status/infra.md))
- **`GAME_SERVER_MAX_ROOMS` before Salmons' room of 100 is published** — once the branch
  `claude/salmons-room-size-bots` merges: confirm the game server runs it (`/healthz`), set
  `GAME_SERVER_MAX_ROOMS` to about 4 on the `game-server` service, then export, upload and publish.
  A room kept full by bots has 100 bodies with one person in it, and the default of 50 rooms no
  longer fits one process. ([status/salmons](status/salmons.md) Owner steps; [INFRA § Invisible
  Game Server](INFRA.md#invisible-game-server-p1014--live-2026-10-27))
- **Grant `gamePublish`** to `developer` and `pipelineTester` in /admin → Roles.
  ([status/launcher](status/launcher.md))
- **Game Maker → Republish all** so the games published before snapshots stop booting live data.
  ([status/game-maker](status/game-maker.md))
- **Approve the test2–test6 free-spin data migration** (their free-spin intro/outro broke when the
  coded screens were retired). ([status/flow](status/flow.md))
- **Confirm the license-free rig runtime** — have counsel confirm `engine-rig`'s clean-room
  position, and live-look at the Rigger, `/rig-viewer`, the editor, `/fx` and a published game on it.
  ([status/rigger](status/rigger.md))
- **Model licences for shipped art** — decide the switches in the recommendation table; every
  built-in image default is non-commercial as wired today. ([reference/model-licences](reference/model-licences.md))
- **Partner replay check** — run [the checks owed on the live
  node](reference/play4fun-protocol.md#checks-owed-on-the-live-node). ([status/engine](status/engine.md))
- **Delete the old flat `_runtime/lines/**`** once satisfied the versioned pointer is permanent.
  ([status/engine](status/engine.md))
- **Re-publish the imported video blueprint with a pod running** — ＋ Blueprint on the same API
  export bakes in the bounds and lists it lacks. ([status/flipbook](status/flipbook.md))
- **Particle materials phone check** — run the playbook in
  [playtest/particle-material](playtest/particle-material.md) on a phone or two and send back the
  `?fxdebug=1` readouts; they set the §10 caps of the particle-materials design.
  ([status/shader-graph](status/shader-graph.md))

## History

[`docs/history.md`](history.md) is a **frozen archive** (newest-first) of done work up to
2026-07-29 — the old STATUS changelog plus the done-work narrative of that era. It is **read-only:
nothing gets appended to it any more.** Done-work detail now lives in each tool's
`docs/status/<tool>.md` "Recent changes", which is where it was already being written; the archive
was frozen on 2026-08-18 once it had fallen 270 commits behind and become a stale surface that
looked authoritative. The `([detail in history](history.md))` links in the older status entries
still resolve correctly — leave them.
