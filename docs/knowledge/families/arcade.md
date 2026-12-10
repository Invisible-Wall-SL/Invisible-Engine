# Arcade — family knowledge

What is always true about arcade games, where their code lives, what went wrong. Owner: `arcade-games`.

## What it is and must stay

An arcade game is a **real-time play field** on the shared runtime (`apps/lines`), not reels. Bodies
spawned on a spawn layer move on a fixed-step loop, collide by tag pair and raise Flow signals. Flow
keeps the score and lives. On top of that (Phase 10, `docs/design/game-families.md` §4.2–§4.5):

- **A1, P10.8:** `motion.js`, the fixed-step loop, a salmon dodger kind. **A2, P10.11:** characters
  (look, body, movement, controller, brain), authored in **Invisible Characters** (`/characters`).
- **A3, P10.12–P10.13, P11.4:** a world bigger than the screen with a camera and parallax; gravity,
  jumps, one-way platforms and the `tilemap` node; an isometric projection per screen.
- **A4, P10.14–P10.16, P11.3, P11.5:** online rooms on `services/game-server` (Colyseus 0.18):
  netcode, rules, bots, the load test, Salmons as data; abilities and zone forces offline too.

Arcade is **rules-decided (free play) only**. An RGS-decided arcade config is `unplayable`: it does
not boot or publish (P10.10 undecided). It never reaches a wallet, a partner RGS or a delivery.

**Salmons** (`docs/status/salmons.md`) is the target: a 100-player online game, live in the separate
`GuiltyForever/Salmon-` repo (Colyseus 0.15), rebuilt here **as data** (P10.16), never ported in:
`engine-mechanics` `salmons.js` (river, config), `salmonsRules.js` (its rules module, P11.3),
`engine-layout` `referenceLayouts/salmons.ts`. Moving it into the `salmons` project is an owner step.

Must never change: slot and match-3 games render and step exactly as before. Every arcade path is
keyed on an arcade-only switch. A stored config without the new fields comes back byte for byte.
A seed and the same keys replay the same game.

## Invariants

- **One mechanic decides the branch.** `mechanicFor` returns `ARCADE_RULES_MECHANIC` (`playField`,
  `rgsSession: false`) or `ARCADE_ONLINE_MECHANIC` (also `room`). An RGS arcade config is
  `unplayable`. Enforced in `packages/engine-game/src/game/mechanic.ts`; `check:arcade-rules`.
- **Publishing follows playability, not family.** `apps/launcher-api/src/lib/server/familyGate.ts`
  refuses only `unplayable` configs. A rules game is dealt the refusing `freePlay` mock.
  `scripts/delivery-family-gate.mjs` refuses every arcade game for delivery.
- **Fixed step.** `createFixedStep` runs at most 5 steps a frame and drops a larger backlog. Same
  state at 30, 60 and 144 fps (`packages/engine-mechanics/src/motion.js`; `check:arcade-motion`).
- **Flow is never inside a step.** Signals (`collide`, `leaveBounds`, `enterZone`, `enterView`, …)
  are edges, queued and raised after the frame in order (`packages/engine-game/src/game/arcadeLoop.ts`).
- **Seeded randomness.** `?arseed=` seeds the loop; without it `Math.random`, which is seeded under
  `?ie_determinism=` (`apps/lines/src/game/arcade.ts`). The camera shake has its own stream
  (`<seed>:camera`), so `$engine.random` replays as before.
- **New mechanics are new exports.** P10.11 and P10.13 added functions to `motion.js`; old
  functions and committed replays (`packages/engine-mechanics/fixtures/arcade-*-replay.json`) do not
  change. A level with no tiles and no falling character still steps with `stepSolid`.
- **`engine-mechanics` is dependency-free plain ESM** with `.d.ts` beside it. The game server and
  the device import the same file (`packages/engine-mechanics/src/online.js`).
- **Online is inputs only.** A device sends `{seq, moveX, moveY, buttons, aimX, aimY}` (pointer too:
  `check:arcade-pointer`; a class's touch scheme, `arcade.online.touch`, played by `touchControl.js` and read off the raw config with `game-config` `touchScheme.ts`, carried not normalized: `check:arcade-touch`, `docs/design/arcade-touch-controls.md`) and what its screen shows (`shown.js`: it only adds to the `nearby` box,
  never the step). The room's body is the device's `stepPlayer` fold (`check:room-sim`). Others' places uint16 to a `positions: 'u16'` join, own float32, fields only appended (`check:room-wire`).
- **What moves a player is predicted; what decides is the server's (P11.3).** Currents, pulls and
  solids (`true` or one-way, per character) live in `onlineLevel` / `stepPlayer`, run by the device
  too. A rules module runs on the server only: what it moves (climb, reel), holds or lets through
  (`level`) is a correction; a move it carries (`steer`) is synced, schema-defaulted, and folded by
  both predictors. Its choices hash the seed; a change re-records `salmons-traces.json`.
- **Online, device Flow is presentation (P11.2).** The room's events reach Flow as online events
  (`onlineFlow.js` `flowSignalsOf`; Salmons' rule events too); its scores and round only as `server`
  variables (`variable-server-owned`), written per state; the own reconcile takes the newest once a
  frame (`check:netcode`). Own `ability` is raised on the press (`createAbilityPredictor`); the
  room's echo is dropped per button, an unexpected echo raised (`predicted: false`), a refused press
  expires a state after its ack; a round start or own join clears cooldowns of taken inputs, not of
  an echo still due. The `mark`ed players and `hook` lines are drawn from the state
  (`arcadeMarks.svelte.ts`).
- **One ability module (P11.5).** Abilities (reach, cooldown, stun / catch / hook, grace) and zone
  forces are `engine-mechanics` `abilities.js`: the room (`onlineRules.js`, `online.js`) and the
  offline loop (`engine-game` `arcadeAbilities.ts`; `arcade.abilities` / `arcade.forces`) both call
  it, and one trace gives both the same hits (`check:online-rules`). None configured, no stage.
- **A `hook` with a `carry` holds, then throws** (any game on a line module): the landed target is `held` in its user's hands, `thrown` by the next press, and out, scored and stained only where it lands or is dropped. `held` / `thrown` are not `hittable`. A status a module sets must be freed at round end (`onlineRules.js`: `status >= STATUS.hooked`). No `carry`, the old catch. `check:salmons-throw`.
- **A bot is a player whose input comes from a brain.** `botInput` turns a P10.11 brain's velocity
  into a clamped input; the room steps and rules it as a device's (`onlineBots.js`, `roomSim.ts`).
  Its limits are a person's, from the rules module: sight (`sees`), a reaction time, a short cast
  (`botAim`, `BOT_*`); what a brain cannot say the module plays (`botPlay`; `check:salmon-bots`);
  it wins at a goal only if `bots.canWin`; named from `names`, unique, a person's kept
  (`check:bot-names`). By shares a room is full; a test size is its own room type; no `bots`, none.
- **A generated field is one function on both sides, on the ROOM's levels (P11.2 e).** A config
  naming `arcade.online.generator` plays, per room, the field `generatedOnlineGame` makes from the
  room's `seed`: `createRoomSim` on the server; the device through `roomLevelGame` only, on the
  `levels` and `levelHash` the state carries, never its own config's levels (`check:room-levels`).
  `FIELD_DRAWINGS` draws it in place of the layout node of its id (`setRoomDocChange`). A level the
  device cannot make refuses the boot. One seed drives bots and field. Change generator, geometry
  and drawing together (`check:room-bots`). **The layout must keep that node id** (`river` for
  Salmons; S0 art may restyle, never rename or delete it): without it the boot is refused.
- **Built-in art only for its generator:** `salmonsArt/`, lazily via `online.ts` `FIELD_ART`; clip >
  code look > placeholder, and canvas screens' nodes (`arcadeArt.svelte.ts`, `check:salmons-art`); S0
  clips online only. A module's `stains()` (bloodstains) are room state sent to all, not events.
  A line's hand and style and the rising catch text are the player's, not its look's (`standOf`).
- **Clip facings are per character**, 4 or 8 (`characterClips.ts`; absent = 4). Salmons' clip names are built in (`SALMONS_CHARACTER_CLIPS`): a room falls back to them, the launcher ships them.
- **A character sheet and zone art are carried, not normalized** (C2a; `arcade.zoneArt`, [zone-art](../../design/zone-art.md)): `normalizeGameConfigDoc` drops them (slot bundles keep that code); read them off the raw config (`characterSheet.ts`, `zoneArt.ts` `zoneArtOf`). Zone art is cosmetic, in no room or fingerprint; a family with no entry draws as before. Its `@`-keys (`ZONE_ART_SCENERY`: `@trees`) are scenery a generator's art places, never a zone's family, and never a rig (`zoneArtTakesRig`: ~430 rigs are too heavy for a phone); Salmons' river keeps every seeded draw with or without them (`check:salmons-art` mounts the river in Node and compares). The river is drawn in ordered chunks, the ground one render group (`salmonsArt/river.ts`): tiles that overlap keep the order they were laid in, the riverbed's ripple is measured over the tiles in view as when each was culled on its own, what animates moves only while in view, and the pieces among the players come and go exactly with the view; the art fingerprint hashes what is drawn in which order, not the containers, and `scripts/salmons/river-pixels.mjs --base <checkout>` compares the pixels with another checkout's. The projected spawn layer sorts only when a depth changes the order (`depthOrder.ts`). A prop's deck pieces (`<SpawnProps>`) stand in that same container with a fixed zIndex, which the order check reads like a depth, so a body passing one is sorted past it; a search down a spawn layer for its instance container stops at an instance `depthOrder` keeps (`hasDepth`), since a lone instance's zIndex is not set until a sort. A rig picture is drawn by `engine-layout/zone-art-rig`, loaded only for a config whose zone art names a rig: a plain game's stamp node binds `ZoneArtRig.svelte`, Salmons' art loads it beside its textures. `check:character-sheet`, `check:zone-art`. A prop's collider (`arcade.online.props`, `onlineProps.ts`, [arcade-prop-components](../../design/arcade-prop-components.md) §3) is carried too, but is the LEVEL's: `shapedOnlineGame` puts it on `online.props` for room and device, the generator lays it into zones and rules, so it moves `levelHash` (no props: main's hash, pinned in `check:room-levels`); the room's state says them (`props`, only when it has some) and a device plays the room's, none when unset. A prop's **footprints** (design §10) are opt-in solid boxes at the foot of its pieces, compiled only when present (a bridge without them compiles to `{ from, zoneKind }` as before) and laid as `<zone>Foot<k>` solid zones by `propFootprintBoxes`; their rule's `feet` (px, half a cell) makes them stop only a character's FOOT, that square at its place (`online.js` `feetBlocker`, shared by room, bots and prediction), never its body: a body-sized stop against a small trunk walls off a whole bank (lessons: "The riverside trunks walled off the forest"). A stored rule's `feet` is not normalized (slot bytes); only a generator writes it. Salmons' riverside trees are the first: a level grows `tree<i>` zones only when its props name a `tree#` prop (`salmonsMap.js` `riverTrees`, stream `<seed>_trees`, never on a bear's or fisherman's start, a bridge's ramps or the prop's `forestClear` last grass cells before the forest wall), and then the art draws them among the players at their foot instead of its own scattered ones, still making every `random()` draw it made, so the rocks keep their pictures; with no tree prop the river is pixel-identical (`check:salmons-trees`, `check:salmons-art`). A frozen top-level object in `engine-mechanics` that reads a property (`SALMONS_MAP.X`) survives tree-shaking into the slot runtime (measured twice: +71 B, +54 B gzip); write the literal and pin it in a gate.
- **`<SpawnLayer>` and `arcadeClips` know nothing of a lean** (C9, `view.turn`): a character that turns smoothly has no published clip; `engine-layout/sheet-clip` draws it through the code-look channel (arcade runtimes only). `check:character-turn`.
- **Publish names the game server.** An online game's launch URL carries `rooms_url` (the
  launcher's `GAME_SERVER_URL`; `onlineLaunch.ts`); an empty address refuses it
  (`no-game-server`, `check:online-publish`).
- **The Colyseus SDK is reached only through `packages/engine-rooms`**, imported dynamically from
  `apps/lines/src/game/online.ts`. `apps/lines` declares no new third-party package: a game repo
  installs from its own root, so the SDK there failed every Publish (`check:game-app-deps`, #1397).
- **Who a person plays is picked before the join.** A game whose art has a start menu (`online.ts`
  `START_MENU`) shows it to a launch carrying no character and joins with its answer (`launchJoin`):
  in no room meanwhile. A carried join or `?rooms_character=` joins at once (`check:room-lobby`).
- **A lobby's `endsAt` is round 1's start from its first person** (the wait plus the countdown; the countdown's end once it runs; 0 with nobody in), so `secondsLeft` is the whole wait. A room older than 2026-11-26 sends 0 until the countdown, and a device must show then what it showed before. Salmons' clock is drawn in place of the published `sm-countdown-seconds` text node (`check:room-lobby`).
- **After the join a class changes only in place, through the room**, by an input's `respawn`: a caught person's Respawn, or a pick while a lobby waits and the state says `picking` (an older server never does: no buttons). The device reads either answer off the state that acknowledges the ask (`createRespawnAsk`), not off events; the room answers a run of inputs asking the same once and does not test it again, so a device makes every press a run of its own. A class change despawns the instance (a pick never hides the player). A press Pixi gives to a screen's button over a game in play must not begin a press at the pointer (`screens.takes`).
- **A device changes rooms without loading the page (`online.ts` `switchRoom`; only Salmons' win screen asks), in arcade code alone: `Game.svelte` keeps its layout and flow handle, so the other runtimes' bytes do not move.** Join first; the old picture stands; then ONE task lets the old session go (`closeSession`) and brings the flow back to its start (`roomFlow.ts` `restartFlow`: hide all, mode stack and variables reset, the event that ends a boot's start-up screen; `check:room-flow`). The new field is drawn only by the room's art in the layout node's place. EVERY failure of a switch goes through `failSwitch` (keep the join, load the page again): never the error screen, which only a `?runtime=1` boot draws; a join answering after it is left. Before its session is made a room's `onLeave` only records the code. A published flow must keep a top-level start-up event that holds its whole start (`roomFlow.ts` header); a chain waiting on a Delay is not cancelled. A new per-session thing must be let go in `closeSession`; nothing made in `enterRoom` may capture the replaced session. Salmons' win screen switches by itself after 10 s ONLY for a device that played the round (`Session.played`) on a page in view: hidden once, or the screen gone, the count stops for good and the button waits (no idle tab hops rooms). `salmons-rejoin-play.mjs` (`--baked` for a boot without `runtime=1`).
- **Isometric is drawing only (P11.4).** No place moves; `IsoWorld` projects top-level layers and
  tilemaps; the view is `isoViewRect`. `Scene.mirrored` / camera `zoom`: arcade-only (`worldDrawing`);
  `arcade.online.keys: 'screen'` turns keys by `screenToWorldDirection` (`keysOf`).
- **Sparse config.** Every arcade field is optional and defaults are dropped
  (`packages/game-config/src/family.ts`, `arcadeCharacters.ts`, `arcadeOnline.ts`; `check:game-config-family`).
- **Rule 8.** A character's look and `shootAt` shots ship even when no scene places them; painted
  tileset regions ship through the art export (`apps/launcher-api/src/lib/server/runtimeBundle.ts`,
  `editorArtExport.ts`; `check:art-scope` cases 8 and 9).
- **Characters live in the game config.** `/characters` saves through `PUT /api/game-config` under Game Config's lease and needs the Game Config grant too.
- **Arcade-only tool.** `FAMILY_TOOLS` in `apps/launcher-api/src/lib/roles.ts` hides Characters
  from slot and match-3, and Symbols and Win Text from arcade (`check:family-tools`).

## Where the code lives

| Area                  | Paths                                                                                                                                                                                                                                 |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Mechanics (plain ESM) | `packages/engine-mechanics/src/{motion,behaviours,camera,jumps,abilities,online,shown,netcode,pointerControl,touchControl,onlineRules,onlineFlow,onlineBots,salmons,salmonsRules}.js` + `.d.ts`; fixtures in `packages/engine-mechanics/fixtures/` |
| Loop                  | `packages/engine-game/src/game/arcadeLoop.ts`, `arcadeCharacters.ts`, `arcadeAbilities.ts`, `mechanic.ts`                                                                                                                             |
| Runtime               | `apps/lines/src/components/ArcadeStage.svelte`, `apps/lines/src/game/arcade.ts`, `online.ts`, `flowKeys.ts`, `flowBoardEffects.ts`                                                                                                    |
| Layout                | `packages/engine-layout/src/lib/SpawnLayer.svelte`, `worldCamera.ts`, `worldCameraView.svelte.ts`, `tilemapNodes.ts`, `Tilemap.svelte`, `projection.ts`, `IsoWorld.svelte`, `IsoTilemap.svelte`, `pathNodes.ts`, `arcadeLifts.svelte.ts`, `arcadeMarks.svelte.ts`, `arcadeClips.svelte.ts`, `arcadeArt.svelte.ts`, `MountedArt.svelte`, `characterClips.ts`, `salmonsArt/` (lazy), `templates/arcade.ts`, `referenceLayouts/arcade*.ts` |
| Flow                  | `packages/engine-flow-v2/src/reference/arcade.ts` (`ARCADE_VOCAB`), `arcadeSeed.ts` (starter), the sample seeds, `salmonsSeed.ts`                                                                                                     |
| Config                | `packages/game-config/src/family.ts`, `familyValidate.ts`, `arcadeCharacters.ts`, `arcadeOnline.ts`, `touchScheme.ts`; seed `apps/launcher-api/src/lib/data/gameConfig/arcade.rules.json`                                                               |
| Characters tool       | `apps/launcher-api/src/routes/(app)/characters/`, `apps/launcher-api/src/lib/characters/characterEdit.ts`                                                                                                                             |
| Editor                | `EditorWorldCamera.svelte`, `EditorParallax.svelte`, `EditorSpawnLayer.svelte`, `EditorTilemap.svelte`, `tilemapPaint.client.svelte.ts` in `apps/launcher-api/src/routes/(app)/editor/`                                               |
| Game server           | `services/game-server/src/` (`arcadeRoom.ts`, `roomSim.ts`, 3D: `arcadeRoom3d.ts`, `roomSim3d.ts`; `socketGuard.ts`, `addresses.ts`, `configSource.ts`); `packages/engine-rooms`; load test `scripts/room-load.mjs` (`--3d`); 3D mechanics `packages/engine-mechanics/src/{motion3d,online3d}.js` |

## Known failure modes

- **Symptom:** after switching `salmons` to arcade and re-scaffolding, the published game was an
  arcade runtime driven by a slot flow and was broken. **Cause:** re-scaffold only creates missing
  files, so the old Book-of `editor/flow-v2.json` survived
  (`apps/launcher-api/src/lib/server/projectScaffold.ts`). **Guard:** `replaceOtherKindDocs`, and
  the `flow-wrong-kind` publish refusal (`flowTemplateMismatch` in
  `packages/engine-flow-v2/src/reference/flowKind.ts`) (PR #1369).
- **Symptom:** the loading screen stays up after the tap. **Cause:** an edit deleted the starter's
  `complete:loading` chain, which starts the round (`arcadeSeed.ts`). **Guard:** none.
- **Symptom:** the current-games check failed every PR on the arcade row. **Cause:** the harness
  played arcade games with the slot `lines` script. **Guard:** `scripts/current-games/screens/arcade.json`
  and `scriptFor` in `scripts/current-games/lib/plan.mjs`, pinned by `play.fixture.mjs` (PR #1374).
- **Symptom:** three bytes could stop every room. **Cause:** `@colyseus/schema` 5.0.42's decoder
  for unreliable inputs loops for ever on a negative slot length. **Guard:**
  `services/game-server/src/socketGuard.ts` allows only four frame types; `check:room-sim` live
  cases (PR #1375). Not yet reported upstream.
- **Symptom:** one bad request could end the game-server process. **Cause:** Colyseus' router
  (better-call) builds a `Request` unguarded; a bad `x-forwarded-proto`, `Host` or `TRACE` threw.
  **Guard:** the server refuses them before the router; `check:room-sim` (PR #1375).
- **Symptom:** a fast body passes through a thin wall. **Cause:** `stepSolid` moves in one step.
  **Guard:** falling and hopping characters use `stepPlatform` sub-steps (`MAX_SUB_STEPS` 64);
  `check:arcade-platformer` gates no tunnelling at 6000 px/s. A plain character can still tunnel.
- **Symptom:** an online game's characters (other than bots' brains) and Flow board effects do
  nothing. **Cause:** a `room` game never starts the local loop that owns them. **Guard:**
  `validateArcadeOnline` warns at a character no bot plays. (Its world camera follows the own
  player since P10.16: `useOnlineCamera`.)
- **Symptom:** a 100-player room sent every device 27 KB/s. **Cause:** every player and its `ack`
  went to every device. **Guard:** `arcade.online.nearby`, the own-only `ack` tag (`room-load.mjs`).
  The box must cover what the camera shows (or players pop in) and whoever can act on a player; a
  declared view only adds to it, to `nearby.max`, or a salmon is hooked unseen: `check:room-bots`.
- **Symptom:** a keyboard character does not move. **Cause:** controllers read the Flow input map's `left` / `right` / `up` / `down` actions (`flowKeys.ts`). **Guard:** none (guide trap).
- **Symptom:** a Flow graph stops affecting a renamed character. **Cause:** renaming does not follow references. **Guard:** none.
- **Symptom:** a new reader of the published clips map does not see a smoothly turning character, or its gold differs. **Cause:** it is drawn by `sheetClipLook.ts`, not published. **Guard:** a gold-tint change in `SpawnLayer.svelte` is mirrored in `SHEET_CLIP_GOLD` (`check:character-turn` holds them equal); the map: none.
- **Symptom:** bodies vanish or despawn early on a world screen. **Cause:** a spawn layer placed
  off the world's origin is culled by its offset (`arcadeLoop.ts`). **Guard:** none.
- **Symptom:** a filter on a character a rig draws does nothing, with no error. **Cause:** Pixi sizes a filter by a measure that finds nothing in a `RigView`, and skips the pass. **Guard:** give the container a `filterArea` refitted each frame (`salmonsArt/wade.ts`, `salmons-play.mjs --rig`; `sheetRigLook.ts`'s cross-fade, `check:character-turn` reads the pass as Pixi does).
- **Symptom:** an edited layout, camera or tilemap does not change a running game. **Cause:** they
  are read once when the loop first sees them. **Guard:** none; reload.

## How to test

- **Root gates:** `pnpm check:arcade-motion`, `pnpm check:arcade-characters`,
  `pnpm check:arcade-platformer`, `pnpm check:character-clips`, `pnpm check:room-sim` (starts a
  real Colyseus server, ~30 s), `check:room-levels`, `check:arcade-3d`, `check:room-sim-3d`,
  `check:game-app-deps`. Each mechanics gate compares a committed replay (`--update` rewrites it; only when the change is meant to move it).
- **Launcher gates** (`pnpm --filter launcher-api <name>`): `check:arcade-rules`,
  `check:character-clips`, `check:arcade-camera`, `check:arcade-characters`,
  `check:arcade-platformer`, `check:characters-tool`, `check:editor-tilemap`,
  `check:editor-world-camera`, `check:layout-path`, `check:game-config-family`,
  `check:family-tools`, `check:art-scope`, `check:component-state-machine`, `check:zone-art`.
- **Playbooks** (headless browser, branch runtime): `docs/playtest/arcade-sample.md`
  (`scripts/playtest/arcade-play.mjs`), `docs/playtest/arcade-characters.md`,
  `docs/playtest/arcade-platformer.md`, `docs/playtest/online-sample.md` (two pages, local game
  server). P10.12's river: `scripts/playtest/arcade-camera-play.mjs`. Run all of them after a loop
  change: each later step re-proves the earlier samples.
- **Current games:** `scripts/current-games/screens/arcade.json` plays the `cg-arcade` fixture
  (boot, falling, a held ← steer, round over, again). No fixture yet for the camera, characters,
  platformer or online samples (open item 9).
- **A reviewer looks at:** slot parity (every new path behind `playField`, `room`, characters, a
  world or a tilemap), byte-identical normalizing of old docs, unchanged replays, the bundle-size
  delta (every game downloads arcade code), and the rule-8 chain for any new asset.

## Read more

- `services/director-worker/families/arcade.md`: Director's runtime agents' pack (edit it there).
- `docs/status/game-families.md`: P10.8, P10.11–P10.14 and open items 0, 9–14; `docs/status/salmons.md` (the `salmons` project); `docs/guides/salmons-character-sprites.md`.
- `docs/knowledge/lessons/arcade.md` (clips, the S0 approval) and `lessons/components.md`.
- `docs/design/game-families.md` §1 (Salmons), §4.2–§4.5, §8; `docs/design/realtime-multiplayer.md`.
- `docs/tools/invisible-characters.md`, `docs/tools/invisible-editor.md`, `docs/tools/game-config.md`.
- `docs/INFRA.md` "Invisible Game Server" (env, local run, the owner's deploy steps).
