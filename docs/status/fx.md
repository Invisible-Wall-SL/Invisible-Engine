# Invisible FX — status

> Design: [docs/design/invisible-fx.md](../design/invisible-fx.md) · Guide: [docs/tools/fx.md](../tools/fx.md) · Agent: `.claude/agents/invisible-fx.md`

**One-line state:** **Element FX** (effects that play ON a node, a screen, the reels or a symbol's state — 50 kinds; editor section with an on-stage preview, ✦ Animate rows so a timeline or a state-machine state poses them; Flow `elementEffect`) built 2026-10-21, ⏳ not yet clicked in a browser. Particles: shipped on `main` — all three particle tiers, the event trigger, a pro emitter inspector and rig-timeline binding are live, and a rig plays its bound FX wherever it is mounted. **Exposed parameters (Steps 1 and 2 of the 2026-10-15 direction) are on `main` — gated headlessly, not yet driven in a browser:** a placed effect node sets them per placement (any kind, colour included) or takes them from its component's params, and its value bindings and timeline channels drive them (Step 2); state-machine inputs and the game clocks (Steps 3–4) are next. Open: the Tier-C perf ceiling, an owner pass over the Min / Max rows, and a pixel check on a rig FX mounted outside a layout rig node.

## Current state
Live on `main`, owner-verified in the 2026-06-29 pass except the ⏳ items called out below.

- **Element FX** (2026-10-21, [design/element-fx](../design/element-fx.md)) — effects that play ON
  an element rather than beside it: any node (image, rig / `.irig`, flipbook, particle effect,
  text, group, component placement), a whole screen, or the reels. 50 kinds in five families:
  motion (shake, wobble, pulse, heartbeat, jelly, bounce, spin, swing, float, pop in / out, slam
  in, fade in / out), 3D (flip sideways / over, bounce 3D, tilt 3D, sphericon), distort (wave X / Y, flag,
  twist, curl, ripple, bulge, melt), light (glow, outline, shine, flash, rainbow, chromatic, glitch,
  blur, pixelate, freeze, burn to ashes, poison, electrocute, petrify, turn to gold, dissolve out / in) and break (crash, crumble, shatter, crystallize, dissolve to / assemble from particles). Authored in the Scene Editor's
  **Element FX** section (node Properties and the Screen panel; ▶ previews on the stage on a still
  of the element) with an *Always* / *When shown* / *On cue* / *Keyed* trigger and a stop cue;
  fired from the Flow by `fireCue` or by `elementEffect` / `stopElementEffect`. A *Keyed* entry
  gets two ✦ rows in Animate (progress, strength): a timeline poses it, so a component
  state-machine state does too and a transition blends it, and scrubbing poses it on the stage.
  ⏳ Seen rendering in a headless WebGL1 and WebGL2 browser harness (every kind, mid-play and at
  the end); the editor's section, preview and posing were exercised in standalone harnesses only;
  not yet clicked in `/editor` or watched in a published game.

- **Baked effects (optional, off by default)** (2026-11-02, [design](../design/invisible-fx.md)
  §"Baked effects") — a looping ambient effect can be baked in `/fx` (the **Bake** bar under the
  preview) to one sprite sheet that the game plays as a single animated sprite instead of its
  emitters. `EffectDoc.bake` (`engine-fx` `bake.ts`); the sheet lives at
  `<client>/<project>/fx-bakes/<id>/` and ships through the editor-art road; `<EffectPlayer>` plays
  `<BakedEffect>` only when the bake is on, current, bakeable, undriven and its whole sheet is
  loaded — otherwise the live path, untouched. A **rig keyframe** (`rigFx` → `<RiggedEffect>`) is
  not a drive: a baked effect it fires plays the loop from each beat on the bone, at the binding's
  speed, and fades out over its longest particle life when the beat ends (2026-11-02). A flight
  trail or live parameter values still play live. An effect that mixes blend modes bakes as
  layered **blend groups**, one sprite each with its own blend (2026-11-02), so additive layers stay
  light. Frames are **trimmed** to what they draw and packed tight (2026-11-03), so a sheet is no
  longer mostly empty; a bake from before keeps its grid sheet until baked again. ⏳ Gated headlessly (Node, the real page, the real player and a baked-vs-live pixel
  comparison in headless Chromium); not yet clicked in an authed `/fx` or watched in a published
  game.
- **All three tiers ship** (`/fx`, `fx` tool scope): **A** sprite/flipbook particles from project atlas regions, **B** an emitter pinned onto a bone of a playing rig backdrop (`RigBoneAttach`), and **C** whole rig clips *as* the particles (pooled `RigParticleBehavior`). The `skeletonKey` key-stability seam for Tier-C shipping is closed.
- **Event trigger end-to-end.** A `trigger.on:'event'` layer fires when a matching cue crosses the runtime event bus (a Flow v1 Broadcast / v2 `fireCue`), with an optional **Stop event** and **Duration**. The full author→ship→fire chain (export → `deploy/effects/` → bake → pull → `bakedEffects()` register) is wired.
- **Pro `/fx` inspector knobs:** emission **direction (centre °) + spread (±°)**, particle **spin min/max + accel**, a **rotation lock** (`noRotation` — travel along the arc without facing it), and a **Sprite** section — a fixed art **rotation offset** + a **pivot** (anchor) grid (see the 2026-10-14 entry); a **movement** toggle (eased `moveSpeed` vs **acceleration** — up-direction + a downward pull = a fountain); a stackable **Forces** section (gravity at any angle, wind with gusts, vortex with swirl + centrifugal/centripetal radial, attractor/repulsor with an absorb sink, turbulence, drag — see the 2026-10-13 entry); **colour** start/end tint **plus a colour overlay with a per-particle intensity min/max**; **blend mode** (Normal/Add/Screen/Multiply); five **spawn kinds** — point / circle / ring / rectangle / **burst** (`fxBurst`: random within Direction ± Spread, its own count, burst count and interval, spin per burst, a radius band and a squash — see the 2026-12-04 entries). Alpha, Scale and the eased Speed each carry an **On** switch (a config with no such behavior can grow one instead of the section silently vanishing) and a **Min / Max** switch that splits each end into a per-particle range — four INDEPENDENT bounds (see the 2026-08-28 fix entry). All are live sliders + number boxes that re-tune the preview verbatim.
- **Layer stack ops** — ▲/▼ reorder (list order IS draw order; `FxStage` re-appends the emitter containers in doc order each rebuild so the preview restacks), ⧉ duplicate, and a `localStorage`-backed **⧉ Copy / 📋 Paste** that survives navigation, so a layer moves **between effects**.
- **Flipbook playback is authorable** — an `animated` layer chooses **Match particle lifetime** (`framerate: -1`, the long-standing default) or an explicit **fps + loop**, carried on `art.framerate`/`art.loop` through `bindArt` at all four render sites.
- **Preset library** — per-layer "Apply preset…" (Fountain, Fire, Smoke, Sparks, Explosion-burst, Rain, Snow, Confetti, Magic glow) preserving art/placement/trigger.
- **Rig-timeline direct binding** — on a Rigger event keyframe you pick the effect, its host bone, the SLOT it draws at, and per-binding opacity / size / delay / duration / speed, and a **Continuous** flag that stops a looping clip restarting an ambient burst every lap (`evtObj.fx`), baked to a `rigFx` manifest and played by `RiggedEffect` on the beat (`forceEmit`); the cue-broadcast path stays as the advanced mode. A *persistent* rig FX slot (an always-on, keyable emitter — the other half of invisible-cinematic §12.4a) is still NOT built.
- **…and it plays on ANY rig, mounted by anything** (2026-09-04). `<RigProvider>` resolves and mounts a rig's bound effects + clips itself, through the `pixi-svelte` `rigBoundContent` seam `engine-layout` fills in — so a binding works on a rig reached by a coded component (the big-win `WinAnimation`, backdrops, transitions, cinematic actors) exactly as on a placed `spine` node. Authoring is unchanged; the binding was always baked, it just had two readers. See the 2026-09-04 entry.
- **Turbo speeds up the particles** (2026-10-15) — one particle clock in `pixi-svelte`, set by the
  game from its turbo scalar, multiplies every `<ParticleEmitter>`'s step, and the FX emission timers
  divide by it, so an effect plays twice as fast in turbo with the same particles. The tools preview
  at normal speed. See the 2026-10-15 "particle clock" entry.
- **Live particle previews everywhere** — the effect plays not just in `/fx` (`FxStage`) but in the **Rigger** and **Symbols state machine** via the shared `fxOverlay` on their raw-WebGL stages, all now riding the bone's **full transform** (position + rotation + per-axis scale) to match the game.
- **Effect atlases auto-ship** — `exportEditorArt` walks the project's effects and ships every layer's `art.assetKey`, so a placed/bound effect's particles have textures with no extra step.
- **Exposed parameters (Step 1, 2026-10-15)** — any value of an effect can be a named parameter (`EffectDoc.params`): ⚡ on every inspector row or in the raw **All parameters** tree, an **Exposed parameters** panel with a live preview slider, and one shared applier in all four renderers that changes a value with no reset. The stored config is the effect at its defaults, so every existing renderer draws it unchanged. See the 2026-10-15 entry.
- **Driven from the node (Step 2, 2026-10-15)** — on a placed `effect` node, a **value binding**
  (`target: 'fxParam'`, `fxParam: <id>`) and a **timeline channel** (`fx:<id>`) set the effect's
  number and on/off parameters, through the node's one fold (its own bindings, then the timeline's,
  the last value winning). So a component state machine's state drives the effect, a transition
  blend mixes it, and a binding drives it from a component param or an engine source. A colour
  parameter is neither bound nor keyed yet. The Scene / Component Editor lists the placed effect's
  parameters in **Bind to value** and in Animate, and previews them live on the stage. See the
  2026-10-15 "Step 2" entry.
- **Set per placement** (2026-10-16) — the placed effect's Properties list every exposed parameter
  under **Effect → Parameters** with a value for that node (`EffectNode.params`: a number, an
  on/off or a `#rrggbb` colour). Inside a component, **⇡** takes one from a param of the component
  (`paramBindings['params.<id>']`, the nested-instance forward), so each placement of the component
  sets it. Precedence: the parameter's default ◁ the node's own value ◁ the component's param ◁ a
  binding ◁ a timeline. See the 2026-10-16 entry.

⏳ **Still open (live-verify):** Tier-C rig-particle **GPU/perf ceiling** in a published game (expect tens, not hundreds); owner pixel-verify of the rig-bound FX size/rotation on live WebGL across `/symbols`, `/rigger`, and the game. The rotation was wrong in the game until the 2026-10-15 fix. The best check is a bone keyed through 90°, where the old code drew the FX upside down.

## Open items / next
- **`fx-bake-page`'s seam check cannot fail on group 0** (2026-12-23) — on the fixture's slow
  normal puff, a bake with the crossfade turned off measures seam 3.29 against a median step of 2.51,
  inside the 1.5× bound, so only group 1 (the additive sparks: 22.95 against 12.08 with it off)
  proves the crossfade. Group 0's check passes or fails on rendering differences alone; a sharper
  measure (or a faster-changing normal layer in the fixture) would make it mean something.
- **Owner pass over the Burst controls** (2026-12-04) — in `/fx`: Spawn → Burst (ring) on a fresh
  layer, move Particles per burst, Bursts, Interval, Spin per burst, Inner radius and Squash; open
  a saved burst effect (Buffalo Duel's `explosion`) and confirm it looks as before until a burst
  field is touched. Gated headlessly (the behavior on the real library, the real page); not yet
  clicked in an authed `/fx` or watched in a published game.
- **Owner pass over particles on paths** (2026-11-16) — in `/fx`: Spawn → Path on a layer, drag
  its points and handles on the stage, try Even / Random / Sweep; Movement → Follow path with
  Orient; a Circle spawn with *Move the emitter along a path*; a material layer (a 3D coin) on a
  path. Save → reopen, then place it in a game and watch it with Turbo. Gated headlessly (the
  runtime and the real page); not yet clicked in an authed `/fx` or watched in a published game.
  Next (design §6, not built): a path made of rig bones, a Flow-supplied end point, editing the
  path per placement in the Scene Editor.
  One path per layer: `/fx` only ever writes one `fxPath` entry (`setPath` edits the first), so
  the shared clock never advances twice; a hand-edited doc with two still runs its pass 2× fast.
- **Re-bake Overlay Buffalo Duel's mixed effects** (2026-11-02) — `s_sparks_small` and
  `s_sparks_big` mix Normal and Add, so their stored bakes now read **Stale** and play live (in a
  game, once this runtime ships, even before a re-publish). In `/fx`: open each, **Bake again**,
  Save, publish; then judge by eye that the dark outline is gone. The re-bake also gets the
  trimmed page (2026-11-03): the same frames re-packed measure ~0.25× and ~0.4× the old pages
  (see that entry); check the published page sizes in the texture inventory. `s_smoke` (all Add) and
  `smokeclouds` (all Normal) keep their bakes. Unverified: the UASTC-compressed KTX2 page of a
  layered sheet (the pixel gate runs the PNG and the premultiplied twin's bytes, not the encoder).
- **Owner look at rig-fired bakes** (2026-11-02) — in Overlay Buffalo Duel once this runtime
  ships: the firecracker sparks (`s_sparks_small`) and the roof (`s_sparks_big`, `s_smoke`,
  `smokeclouds`) should draw as baked loops on their bones, appear over 0.1 s, and fade out over
  their particle life (~1.9 s for `s_sparks_small`) when the clip stops. Judge whether the faded
  tail reads well against the old live die-off.
- **Owner pass over baked effects** (2026-11-02) — open the `overlay-wishworld` firecracker in
  `/fx`, Save, open **Bake**, turn it on, **Bake now** (24 fps × 2 s at 50 %), Save; check the
  preview loops with no pop, then publish and watch the pots: 11 firecrackers should each be one
  sprite, out of step with each other, and the frame time should drop (profile on the phone-sized
  page with CPU ×4 as before). Then edit the effect and confirm the bar reads **Stale** and the
  publish log names it (it plays live until re-baked). Unverified in a real browser session: the
  presigned PUT to R2 (CORS), the KTX2 page of a baked sheet, and a bake of a material layer.
- **Shader Graph materials** (decided 2026-10-25, being built) — a compiled Shader Graph effect as
  the material a sprite layer's particles draw with, picked in `/fx` (the Material section, from
  8d.5; guide: [tools/fx](../tools/fx.md)). Since 8d.5, editing a layer no longer restarts the
  others, and Pause / Play stop and re-arm every layer. The plan, its eight PRs and
  their state live in [design/shader-graph-particles.md](../design/shader-graph-particles.md) and
  [status/shader-graph](shader-graph.md) (step 8d).
- **The Scene Editor's overlay ignores layer triggers** (`EditorEffectLayer`): every free layer
  emits while playing, so an `on: 'event'` layer emits continuously where the game keeps it
  dormant until its event, and `trigger.duration` / `stopEventType` are not applied (the game's
  `EffectLayer.svelte` does). Bone layers are skipped (by design, in its header). Its speed matches
  the game since 2026-10-27.
- **Owner browser-pass over Element FX** (2026-10-21) — in `/editor` add a few effects to a rig,
  a flipbook, a particle effect node, the reel grid and a screen (Screen panel), ▶ preview each,
  and Save → reopen. Then in a published game: an *Always* float / glow / flag on a node, a *When
  shown* pop in / slam in on a screen, an *On cue* crash fired by a Flow `fireCue`, and a Flow
  `elementEffect` on `reels` (shake, wave Y) and on `screen:<id>`; turbo should speed them up.
  Then the state machine: a *Keyed* entry on a node of a component, ✦ rows keyed in two states'
  timelines, and a transition between them — scrub in Animate and run the state machine in the
  editor, then watch it in the game. And a Sphericon on a symbol-sized element, and Dissolve to
  particles on a big one (a character rig) with each Wind, then Assemble from particles on its
  stop cue to bring it back. And Shatter (glass) on a framed panel, from each Impact point, and Melt on a gold symbol with
  some Heat, and Freeze on a symbol from each side, then keyed and held frozen, and Burn to ashes on a
  paper-like panel from the bottom and the edges.
  Worth an eye: a crash / crumble on an animating rig (it breaks a still), an exit (pop out, fade
  out, dissolve out, crash, crumble) staying hidden until its stop cue, and the base-game screen,
  whose two parts around the reels each play the screen's FX. In the editor: a posed node can be
  clicked and dragged mid-effect, Esc during ▶ keeps the selection, a cut never blinks the stage,
  and panning or zooming a posed still cuts it again once you stop.
- **Element FX preview, known limits** (editor only; the game plays on the live element): a
  screen's ▶ (and a timeline cue's) is live since 2026-10-24, but a node's still holds its content
  (an animating rig freezes; the still follows the node's moves), and a HUD screen's is a still; a
  still copies its canvases with plain compositing, so an additive or screen-blended element previews as
  a normal one (and a rig layer's dimming scrim, when up, is copied with it); each posed node keeps
  a stage-sized overlay canvas while its timeline previews; a still that cannot be read back (a
  cross-origin image) ends ▶ without a message.
- **Owner browser-pass over symbol-state Element FX** (2026-10-21) — in `/symbols` add Shake on a
  symbol's Land, Glow on its Win and Melt on its Explosion; ▶ each over the panel's Preview, check the
  ✦ badges and the "✦ on <symbol>" row, Save → reopen; then spin a published game and watch a land, a
  win and an explosion.
- **Element FX next** (design §9): HUD instances (`LayoutEditable` renders them outside
  `<LayoutNodeView>`), rotated elements (the passes assume an axis-aligned box), and binding /
  keying an entry's params.
- **Owner browser-pass over per-placement values** (2026-10-16) — the reported case: open the Pot
  Meter copy → **Edit inside Pot ›**, select `BackgroundBeam2`, and under **Effect → Parameters**
  drag `BeamAlpha` and pick a `Color`: the beam on the stage follows with no reset, and **×** puts
  each back. **⇡ → Expose on Pot Meter** on `Color`: it shows under Component variables; on the
  Pots screen give two pots different colours and check both the canvas (each pot now previews its
  own beam, see the 2026-10-16 "every placement" entry) and a published game. Also worth a look: a
  screen-placed effect (no ⇡ there), Inspect (controls disabled), and Save → reopen. `/editor` is
  auth + Postgres + R2 gated, so none of this has been clicked.
- **Owner browser-pass over exposed parameters** (2026-10-15) — ⚡ a few rows (Frequency, an Alpha end, a tint colour, a force's Strength and its On switch), drag each preview slider and check the preview changes with no reset (particles in flight carry on), that a mapped row (Direction) goes read-only with the ⚡ name, that editing an as-is driven row (Frequency) moves the parameter's default, and that Save → reopen shows the same panel. `/fx` is auth + Postgres + R2 gated, so none of this has been clicked yet.
- **`effect.*` drives cannot be authored in `/fx` yet.** The schema, the normalizer, the applier
  and the runtime wrapper (`EffectParamGroup`) all handle `effect.alpha | scale | tint | timeScale`,
  but no inspector row or "All parameters" leaf writes them, so only a hand-written doc reaches
  that wrapper today. An effect-level section (or effect rows in the panel) is owed.
- **Owner browser-pass over Step 2** (2026-10-15) — on a component with a placed effect that exposes
  `intensity` (number) and an on/off parameter: **Bind to value → + drive… → ⚡ intensity** from a
  param and drag the test value (the stage's particles should follow with no reset); in Animate key
  `⚡ intensity` at two times and scrub; tick the on/off row (it keys stepped); build a state machine
  whose two states key different intensities with a 300 ms blend and ▶ Run it; then place the
  component in a game and check the same. `/editor` is auth + Postgres + R2 gated, so none of
  this has been clicked.
- **Next per the design: Steps 3–4** (`invisible-fx.md` §"Direction (2026-10-15)") — `{ input }`
  binding refs from the component state machine, then the `time.*` clocks and `wave` shaping. Both
  plug into Step 2's fold: a new `BindingInputRef` kind and a clock-fed binding reach
  `boundFxParamValues` unchanged. A colour parameter as a binding or channel target is not planned
  in any step yet.
- **The Rigger / Symbols overlay** (`fxOverlay`, `FxPlayOptions.params`) still draws every effect at
  its defaults: a rig timeline has no node actors, so nothing there sets a value.
- **Owner browser-pass over the Sprite section** (2026-10-14) — rotate a directional sprite (an arrow or a streak) and check it turns by the slider amount without changing its flight, and that Top / Bottom / Left / Right pivots put that edge on the spawn point (easiest with a big sprite and a single slow particle).
0. **Owner browser-pass over the Forces section** (2026-10-13) — the math and the real-`Emitter` coupling are gated headlessly, but no slider has been dragged in a browser. Worth checking while there: a Fire / Smoke / Fountain / Sparks / Rain preset now goes the way its name says (see the entry), and an existing effect's Direction reads the way its particles actually fly.
1. **Owner browser-pass over the Min / Max rows.** Two passes have now happened and each found a real defect (see the two 2026-08-28 fix entries) — the model is heavily covered headlessly, but every symptom so far has been a CLICK, and `/fx` is auth + Postgres + R2 gated so those sliders still cannot be driven from a session. A third pass on the corrected rows is owed.
2. **Tier-C perf ceiling live-verify** — confirm a published game renders a rig-particle effect at 60fps and find the pool-size ceiling; flipbook-bake stays the per-effect fallback.
3. **Owner pixel-check on a rig FX mounted OUTSIDE a layout rig node** (the 2026-09-04 change) — the reported case is the best one: play a big win in `invisible_wall/test6` and confirm `v_winripple` fires on `R_Wins`'s tier animations at `bone114`/`slot12`. `?fxdebug=1` on the game URL prints how every baked effect is routed. While there: that rig keys the SAME effect `continuous` on all ten tier animations, and a binding is one keyframe — so `Big_Intro → Big_Idle → Super_Intro` stacks three independent never-stopping emitters. `continuous` should be keyed ONCE, on the animation that starts it. **Also worth an eye on the BACKGROUND rigs:** `engine-game`'s `Background.svelte` mounts `foregroundAnimation` (and `foregroundFeatureAnimation`) TWICE concurrently — one instance driving `idle`, one driving `dust` — and each instance now mounts the rig's whole binding set independently. A binding that carries its `animation` is self-limiting (it only fires in the instance playing that animation), but a LEGACY manifest entry baked before beats existed has no `animation` and matches any, so such a binding on a background rig would fire twice, at double density. Nothing baked today is in that shape; re-bake rather than patch if it shows up.
4. Consolidation candidate: **three FX renderers** (engine `RigBoneAttach`, `/fx` `FxStage`, tool `fxOverlay`) are kept in sync by hand — a future unify. The 2026-08-28 change added a FIFTH thing they must each do (`registerFxBehaviors`), mitigated by routing all three launcher stages through `effectEmitter.client.ts`.

## Blocked (owner / external)
- **Owner live-verify** of the WebGL pixels / Tier-C perf is the gate on marking those items done.

## Recent changes
- 2026-12-30 — **A bone-placed effect no longer brings the stock background into a game with its
  own.** `Effects.svelte` hosted every bone-placed effect no rig binds on the stock background rig
  (`foregroundAnimation`), which paints: it covered the authored background with the sample mine
  (Getting Hot's live link, effect `squareglow` on bone `Cube`). It now hosts them only where the
  coded background is drawn, and skips an effect placed as a node, which `LayoutNodeView` mounts
  already. In a game with its own background an unplaced, unbound bone effect does not play; place
  it, or bind it to a rig event in the Rigger. `stockAssets.ts` no longer loads the rig for one.
- 2026-12-23 — **`fx-bake-page` seeds only after the last live frame has run.** The test holds the
  stage's frames and seeds `Math.random` before Bake now, but waited a fixed 200 ms for the frame
  already scheduled; when that frame came later it drew seeded numbers and the bake captured a
  different loop (group 0 seam 3.37 against a median step of 2.17), failing every PR's
  `check-all` the same way on 2026-12-23. The seed now waits for a marker frame queued after it.
  FX code is unchanged.
- 2026-12-04 — **One burst pattern: random within Direction ± Spread** (owner: Ring and Arc
  "gain nothing" and feel buggy). `/fx` drops the Pattern select, Ring rotation and Jitter (which
  only widened the spread once every angle is random); a burst is Particles per burst / Bursts /
  Interval, Direction + Spread, Spin per burst, Radius / Inner radius, Squash. `authoredBurst`
  always writes `pattern: 'random'` and no `spacing` / `jitter`; new bursts and the Explosion preset
  fire all round (Spread 180°). An older burst (stock `spawnBurst`, or `fxBurst` ring / arc /
  spacing) is never rewritten on load and still plays its pattern in games (the runtime keeps every
  pattern); `/fx` notes it, and its first burst-field edit converts it to random with the same
  start, arc and radius. The "buggy" Ring / Arc report was not chased: they leave the editor.
  Guards: `check:fx-burst` (older ring / arc / spacing convert to random, spacing + jitter
  dropped) and `fx-burst-page` (no Pattern / Spacing / Ring rotation / Jitter rows; 270° ± 30°
  keeps all 40 of a wave inside 240°…300°).
- 2026-12-04 — **Burst aimed like every other spawn: Direction + Spread** (owner: "I can't see
  Spread in the burst"; Spacing was hard to read). Arc / Random now show **Direction (°)** and
  **Spread (±°)** — the Emission section's controls and meaning — stored as `start = direction −
  spread`, `arc = 2 × spread` (`setBurstAim`; `BurstModel.direction` / `.spread`). Ring shows **Ring
  rotation (°)**. **Fixed spacing is gone from the editor** (owner's call, accepting that older
  bursts change once edited): no Spacing / Start angle rows, no Classic pattern; `authoredBurst`
  never writes `spacing`. An older burst (stock `spawnBurst`, or `fxBurst` pattern `spacing`) is
  never rewritten on load and still plays its old fan in games (the runtime keeps both); `/fx` shows
  it as the Ring it becomes, with a note, and its first burst-field edit converts it to an `fxBurst`
  ring with the same start and radius. Guards: `check:fx-burst` (the aim maps and wraps, Spread
  caps at ±180°, a converted burst drops its spacing) and `fx-burst-page` (Direction 270° ± 30° fires 7 particles 240°…300°; no Spacing row or Classic
  pattern; an older burst opens unrewritten, shown as a Ring).
- 2026-12-04 — **Real burst controls: the `fxBurst` behavior** (owner report: with Spawn = Burst,
  moving Spacing "broke" the burst into a plain emitter).
  - **Cause:** the stock `spawnBurst` gives particle *i* of a wave the angle `start + spacing·i`
    (0 = random) and the fan only closes when `particlesPerWave × spacing = 360`. The per-wave
    count, the frequency and the lifetime lived in other sections (the count nowhere at all), so a
    Spacing change opened, overlapped or (at 0) randomised the ring.
  - **Fix:** `engine-fx` `burst.ts` — `fxBurst` (order Spawn, registered by `registerFxBehaviors`,
    in `FX_BEHAVIOR_TYPES`) counts the wave it is handed and lays a pattern over it: **ring** (even
    over 360°), **arc** (even over Arc°, both ends), **spacing** (the stock maths), **random** (in
    the arc); **jitter** (± °), **spin** (° per successive burst; the counter lives on the emitter,
    restarts with emission / `init` / `rewindFxBurst`, survives a parameter rebuild); spawn
    **radius** with an **inner radius** band and an ellipse **squash** (`scaleX` / `scaleY`).
  - **Timing** is the emitter's: Particles per burst = `particlesPerWave`, Interval = `frequency`,
    Bursts N = `emitterLifetime = (N + ½) × interval` (`fxBurstLifetime`; 0 = endless, -1). The
    library subtracts `frequency` before each wave and stops at ≤ 0, so N waves need
    `N·f < L ≤ (N+1)·f`; the midpoint keeps float drift from adding or dropping one.
    `fxBurstCount` reads any lifetime back by stepping the library's loop.
  - **Back-compat:** a saved `spawnBurst` is never rewritten on load. The first burst-field edit in
    `/fx` swaps it in place for `fxBurstFromStock` (`spacing` pattern, same start / spacing, radius =
    inner = distance), which renders bit-identical particles; the timing rows only touch emitter
    fields, so they keep it stock. New bursts write `fxBurst` and turn a single-particle stream into
    12 a wave, once a second.
  - **Explosion (burst) preset** (owner's call): was a stream — no `particlesPerWave` (so 1) at
    0.001 s, so the stock `spawnBurst` put ~119 particles in a line to the right. Now a real ring:
    `fxBurst` ring, 24 per burst, 1 burst (interval 0.1 s), radius 4. Effects already made from the
    old preset keep their saved config and their look.
  - `/fx`: the Burst panel has Pattern, Particles per burst, Bursts (0 = ∞), Interval, Start angle,
    Arc / Spacing (per pattern), Jitter, Spin per burst, Radius, Inner radius, Squash X / Y; the
    Emitter section hides Frequency for a burst and gained **Particles per wave** otherwise. The
    Rigger overlay bundle (`rigger-fx.js`) is rebuilt.
  - **Guards:** `check:fx-burst` (`tools/fx-spike/burst.ts`: N waves exactly for 10 counts × 10
    intervals × 4 frame steps on the real `Emitter`; stock vs converted bit-identical for 8 combos
    incl. spacing 0; every pattern; the model) and `fx-spike` `fx-burst-page` (the real page: a
    stock layer opens unchanged; Ring at 12 then 7 per burst stays a closed ring — red before).
  - Not yet seen in an authed `/fx` or a game.
- 2026-11-26 — **Banknotes and Embers presets** for the styled payline's trail (`winLine.line.trailFx`,
  #1946). Both run continuously (`emitterLifetime -1`), so they emit for as long as the tip moves.
  `FlightView` leaves each particle where it was born.
  - **Banknotes:** pop up in a 220°–320° fan, fall at 420 px/s², tumble ±200°/s, and fade over
    their last 30%. No tint and no additive blend, so the art keeps its own colours. ~17 per second
    at most 60. Needs banknote art bound to the layer.
  - **Embers:** rise in a ±40° cone under −120 px/s² gravity, shrink, run gold → red, and blend
    additively. ~83 per second at most 150.
  - Covered by `fx-spike` `params` (every preset feeds the real library, with no conflicting
    behaviors) and `forces` (Embers rise; Banknotes fall and tumble both ways).
  - Not yet seen in a browser. The look is tuned from the numbers alone.
- 2026-11-22 — **`fx-playback-page` is deterministic under load** (gate only; no product change).
  It failed on loaded `check-all` shards with no FX change (PRs #1864, #1869). Its reads came after
  wall-clock sleeps, but a burst lives only ~340 ms of ticker time (0.8 emitter s at
  `DEFAULT_EMIT_SPEED`), so the Replay and edit reads landed after the bursts died, or before the
  first frame (`0/0`). Every check now runs on the stage's own ticker (`playDrive.onTicks`). An
  action fires inside a tick, time is the summed `deltaMS` (what `loopBurstTick` counts), and the
  census is read right after the stage's update. The edit is made mid-burst (every burst ≥ 0.25
  emitter s old), in the same tick as the reading before it. "Re-fired" means every burst reads
  < 0.25 s, within `BURST_GAP_MS` of ticker time, so a loop re-fire can't pass for the edit's.
  Before: 0 of 24 runs clean (6 in parallel plus 4 CPU burners). After: 36 of 36. It is still red
  when the edit doesn't re-fire the others (the loop's own re-fire came at 983 ticker ms), when
  Replay skips a layer, and when bursts don't loop.
- 2026-11-19 — **Delete is conditional; deleted effects stay reachable** ([#1784](https://github.com/Invisible-Wall-SL/Invisible-Engine/pull/1784),
  `2dcb2029`; follow-ups from the concurrency review of #1783). `deleteDocWithBackup`
  (`docBackups.ts`) takes a `baseEtag`: it reads the doc with its ETag, refuses a stale one before
  writing, backs up the exact bytes read, then fences with an `If-Match` re-PUT (trailing newline
  toggled — R2's single-part ETag is the body's MD5) before deleting, so a save after the read is
  a `ConflictError` and nothing is deleted. `/api/fx/delete` takes `{ id, baseEtag: string }` or
  `{ id, force: true }` (+ the `projectKey` guard); a stale version is a 409 `conflict` and the page
  asks **Delete anyway?**. Shader deletes are fenced but not conditional. `fx-backups/<id>/` is KEPT
  after a delete: `GET /api/fx/backups?deleted=1` lists deleted effects, and the **Deleted effects**
  icon (beside Version history, `DeletedDocsModal`) opens one's history and restores it with
  `baseEtag: null`. Residual: an unconditional "overwrite theirs" landing between the fence and
  the delete is lost without a backup; `?deleted=1` costs one HEAD per backup folder. Gates:
  `check:doc-backups` (315 → 332, mutant-checked), `check:fx-bake`, `check:shader-pipeline`. Not
  yet clicked through in a signed-in browser.
- 2026-11-18 — **Version history** (branch `launcher/doc-history-fx-l10n-wintext`). Every effect
  save now goes through `putDocWithBackup` (`docBackups.ts`): the EffectDoc it replaces is copied
  to `<client>/<project>/fx-backups/<id>/fx-*.json` (coalesced to one per 5 min, newest 20 per
  effect; an overwrite and a Delete always copy). The `.fx.meta.json` sidecar is view state and is
  not backed up. The ETag CAS is unchanged — a stale save still 409s, now before any copy.
  `/api/fx/backups?effect=<id>` lists and restores (session-scoped like `/api/fx/save`, stale-tab
  `projectKey` guard); `restoreEffect` keeps the live sidecar and drops a bake whose sheet is gone
  (every save prunes all bakes but the current one), so the effect re-bakes rather than ship a
  pointer to nothing. A project duplicate skips `fx-backups/`. UI: a clock `IconButton` (new
  `history` glyph) beside the effect picker opens `DocHistoryModal`; the overwrite and delete
  confirms no longer say effects have no history. Gates: `check:doc-backups` (stem `fx`, the route,
  delete-then-history, bake drop, sidecar kept), `check:launcher-gates` (`fx/backups` stale-tab
  guard), `check:fx-bake`.
- 2026-11-17 — **Path editor fixes after review** (branch `fix/fx-path-editor`, follow-up of
  #1695). `FxStage`: a drag now ends through one `endPathDrag` on `pointerup`, `pointercancel`,
  `lostpointercapture`, a layer switch, the path going away (an undo mid-drag) and unmount; it
  carries the layer it started on, so a stale drag can no longer show one layer's points on
  another or save them into it, and a cancel puts the live emitter's own `fxPath` back instead of
  leaving the preview. The preview finds the behaviour by `constructor.type` (as the tick hook
  does), not `instanceof`. A click on a point without a move writes nothing. The cap: at
  `FX_PATH_MAX_POINTS` (256) **+** is disabled and double-click adds nothing, and
  `setPathPoints` / `insertPathPointAt` return the config unchanged past it (before, `readFxPath`
  silently dropped the last point). Jitter / Travel time / Speed sliders widen to a saved value
  past their range (the runtime allows 10000 / 600 / 100000), so touching one no longer clamps
  it. A blank points-table cell writes nothing (it was `Number('')` = 0). Gate: `fx-path-page`
  26/26 (pointercancel mid-drag, layer switch mid-drag, the cap, the slider, a blank cell — 11 of
  the new checks fail on the old code); `fx-spike model` gained the model's cap cases.
- 2026-11-16 — **Particles on paths: authoring in `/fx`** (branch `claude/fx-paths-authoring`,
  design [fx-paths](../design/fx-paths.md) step 3). Spawn kind **Path** (distribution, jitter,
  direction relative to the path), **Move the emitter along a path** for every other kind, a
  **Path** section (curve kind, closed, tension, travel time / repeat / easing, a points table)
  and Movement **Follow path** (pace, speed, slowest, end, orient). `fxModel.client.ts`: `pathOf`,
  `setPath` (re-clamped through `readFxPath`; a path nothing uses is removed), `setPathTravel`,
  the point helpers, and `setSpawnKind('path')` / `setMovementModel('follow')` keeping one spawn
  and one movement behaviour. `FxStage` draws the selected layer's path as an SVG over the canvas
  (points, Bézier handles), drags them with a live preview (the behaviour swapped, no reset) and
  writes the doc on release; double-click adds a point, Alt-click removes, Shift snaps 15°.
  Gate: `fx-spike` `fx-path-page` (in `check:all`) — the real page with real pointer input,
  14/14 (26 after the 2026-11-17 fixes). Guide: [tools/fx](../tools/fx.md).
- 2026-11-16 — **Particles on paths: hardening before authoring** (branch `fx/path-hardening`,
  the review follow-ups of the runtime PR). `engine-fx/src/path.ts`: `readFxPath` keeps at most
  `FX_PATH_MAX_POINTS` (256) anchors — `init` rebuilds the arc-length table on every re-fire, and
  200k points took ~1 s each time; a non-finite or negative `dt` no longer advances the path clock
  (one `Infinity` used to leave `spawnPos` NaN for good) nor moves a follower; an `autoUpdate`
  emitter (called by the shared Ticker with the Ticker itself, whose `deltaTime` is in frames) now
  ticks the clock by `elapsedMS / 1000` as the library's own update does — it travelled ~60× too
  fast; and an `fxPath` taken out of the behaviour arrays without `init` hands back its travel
  offset (the tick hook releases the clock when no path behaviour ran — matched by the class's
  `type`, so a second copy of the module still counts, and skipped on a destroyed emitter). No
  layer carries `fxPath`, so no effect or game changes. Gate: `check:fx-path` gained a hardening
  section (cap + build time, Infinity / NaN dt on the clock and a follower, `autoUpdate` on the
  library's own `Ticker.shared`, removal without `init` under a turn, a module-copy path class, a
  destroyed emitter); every case fails against the code it guards.
- 2026-11-16 — **Particles on paths: the runtime** (branch `claude/fx-paths-runtime`, design
  [fx-paths](../design/fx-paths.md) step 2). `engine-fx/src/path.ts`: a polyline / Catmull-Rom /
  cubic Bézier curve flattened to an arc-length table, and the `fxPath` behaviour (order 1, after
  placement) that uses it three ways — **along** (born on the curve: even waves at equal arc
  lengths, an even single-particle stream by a golden-ratio step, random, or a sweep over the
  travel time; normal jitter; Direction relative to the tangent / normal), **travel** (the
  emitter's `spawnPos` moves along the curve, keeping the authored `pos` and turning with the
  emitter) and **follow** (each particle moves by the difference of two curve points — by life or
  at a px/s speed, stop / loop / die at the end, optional orient to the tangent — so forces stack
  on top). `registerFxBehaviors` registers it and installs a tick hook around
  `Emitter.prototype.update` that advances the path clock, stored on the emitter (a parameter
  rebuild keeps the pass), by the renderer's dt (so Turbo speeds it up) and restarts it when
  emission switches back on or the emitter is re-initialised (an event layer re-firing); a looping
  travel's wrap from the end to the start resets the spawn lerp so no streak crosses the gap, and
  `rewindFxPath` lets a Replay restart the pass. No layer carries `fxPath` yet, so no effect
  changes. Gate: `check:fx-path` (fx-spike `path.ts`, in `check:all`), with mutants planted for
  the travel rotation, the even stream and the behaviour order. Not yet authorable in `/fx`
  (step 3).
- 2026-11-03 — **One-shot effects loop in the `/fx` preview; ⟲ Replay** (branch
  `claude/fx-stage-playback-fix`). Owner report: a burst effect played once on load and then never
  again; editing a layer re-fired only that layer, so the whole effect could not be seen. Not a
  regression: the same at `08e01df` (proven by running the new gate against that commit's `/fx`
  route): the stage never re-fired a spent emitter, only Pause → Play did. Looping effects were
  checked with the owner's own docs (`v_coins`, `s_sparks_small`, `backgroundbeam2`) and keep
  playing through edits. What changed:
  - **`FxStage`** `loopBursts` (default off, `/fx` turns it on): when every one-shot layer
    (`emitterLifetime > 0`) has stopped and its last particle died, they all re-fire together after
    600 ms; a rebuild that re-inits a one-shot layer re-fires every one-shot layer with it; nothing
    re-fires while paused. `replay()` clears and restarts every layer together.
  - **`/fx` sub-bar:** **⟲ Replay** next to Play / Pause. Guide updated (`docs/tools/fx.md`).
  - **Gate:** `fx-spike` `fx-playback-page` (in `check:all`) — the real page, particles counted per
    emitter on the stage: two looping layers through open / long run / edit / pause-play, and three
    bursts over a continuous layer: re-fire together, re-fire on an edit, Replay from zero, no
    re-fire paused. Red on `main` before the fix (no re-fire, on the loop or on an edit), 10/10 after. The entry exposes `fxPage.apps` and
    `fxPage.emitters`. The in-game runtime is untouched (a game fires a burst through its trigger).
  - ⏳ Owner-verify live: open `explosion` in `/fx` and watch it loop; press ⟲ Replay.
- 2026-11-03 — **Baked sheets pack trimmed frames** (branch `claude/fx-bake-trimmed-frames`). Why:
  desktop keeps every page resident uncompressed, and a bake's page was mostly empty — every frame
  an equal cell of the loop's whole box (Overlay Buffalo Duel: `fxbake_s_sparks_small` 1941×1748,
  9% drawn; `fxbake_s_sparks_big` 1565×1424, 15%).
  - **`engine-fx` `bake.ts`**: `effectBakeTrim` (a composed cell's box of pixels that change what is
    below — not transparent, in a multiply group not white — grown by one transparent pixel, so the
    edge texel's outward filtering stays inside the frame), `packEffectBakeFrames` (deterministic
    shelf packer, tallest first, frames on 4-px blocks with a 2 px gap; the squarest page within 5%
    of the smallest; always fits where the grid fit), `effectBakeSheetJson(layout, …)` (TexturePacker
    `sourceSize` = the full cell, `spriteSourceSize` = the trim, `trimmed` per frame).
    `planEffectBakeSheet` still settles the scale and the cell; `effectBakeCellOrigin` is gone.
  - **/fx capture** (`fxBake.client.ts`): composes each cell as before, trims it, packs, writes the
    page; `BakeCapture.layout` carries the packing; the Bake bar preview draws trimmed frames at
    their offset (fresh and stored sheets). **`/api/fx/bake`** now takes
    `sheet: { cellW, cellH, width, height, trims }`, re-packs the trims itself and refuses a page
    size that is not the packer's (a stale tab gets a 400; reload and bake).
  - **Runtime: unchanged.** `<BakedEffect>` sizes its sprites to the captured box, which Pixi
    measures from the texture's `orig` (= the cell), and places the quad from its `trim`. No bake
    version bump: an old bake's JSON is still a grid sheet and plays as before; a re-bake gets the
    small page.
  - **Measured** on the shipped Buffalo Duel pages (their 48 cells read back and re-packed with the
    new trim + packer; MB = w×h×4): `s_sparks_small` 1941×1748 (13.6 MB) → 927×879 (3.3 MB), 9% →
    37% drawn; `s_sparks_big` 1565×1424 (8.9 MB) → 933×943 (3.5 MB), 15% → 39%. Those bakes are
    flattened single-group bakes (already Stale); their re-bake has two groups, so expect more
    cells per page than measured here.
  - **Gates:** `check:fx-bake` (fx-spike `effectBake.ts`): trims (margin, edge clamp, empty cell,
    multiply white), packing (on the page, no overlap, ≥2 px apart, 4-px blocks, no KTX2 block
    shared by two frames, deterministic, a flat set packs as a block), every cell rebuilt from the
    JSON the way Pixi builds a trimmed texture is pixel-identical to the composed cell (96 cells),
    malformed trims refused. Launcher `check:fx-bake`: the route re-packs real trims, refuses a
    wrong page size and a trim outside its cell, and `loadRegionSet` reads the trim back
    (`offX/offY/origW/origH`). `baked-runtime` pixel page: the real capture is cut by Pixi's own
    `Spritesheet` from the JSON; trimmed frames draw what full cells draw through the real
    `<EffectPlayer>` (0 channels differ for mixed and smoke, ≤1/255 for blends, ≤2/255 at scale 0.5
    — the sampler's sub-texel rounding, which the same cells moved on another page also show), and
    a mutant trim one pixel off fails it at 17–86/255. `fx-bake-page` (the real `/fx` page, faked
    routes): Bake now writes 96 trimmed cells on one ~363×354 page, seams ordinary, the preview
    plays, Save stores it; its fake `/api/editor/regions` now carries the trim as the real one does,
    and it resolves `/api/…` on a Windows `file://` page (it never reached the bake there before).
    Not run: a real `/fx` bake in an authed browser, and the UASTC encoder on a trimmed page. A KTX2 twin the editor-art export downscales
    rounds each trim offset on its own (`toTexturePackerJson`), at most half a texel of that
    smaller page — as for any trimmed atlas.
- 2026-11-02 — **Mixed blend modes bake as layered groups: no more dark outline** (branch
  `claude/fx-bake-blend-groups`). Why: Overlay Buffalo Duel's baked `s_sparks_small` (Clouds, Fire
  Normal; four spark layers Add) and `s_sparks_big` (Clouds Normal; Fire, Sparks1, Sparks2 Add)
  showed a strong dark outline. `effectBakeBlend` returned `normal` unless every layer was additive,
  so the additive layers were captured with their accumulated alpha into the one sheet and drawn
  source-over: they hid the background by `1 − A` instead of adding light, and the black surround of
  the spark art (invisible under Add) became a dark ring. Confirmed in pixels (below). What changed:
  - **`engine-fx` `bake.ts`**: `effectBakeGroups` (consecutive drawn layers sharing a blend, draw
    order; `normal`/`add`/`screen`/`multiply`) replaces `effectBakeBlend`. `EffectBakeResult` holds
    `groups: { blendMode, frames }[]` instead of `frames` + `blendMode`; a stored pre-group result
    reads as one group. `effectBakeGroupsMatch` — a result whose groups are not the layers' blend
    runs is **stale** (export strips it) and `effectBakeChoice` plays it live (`stale-blend`), so an
    already-shipped flattened bake stops drawing its outline as soon as the runtime updates. Cells
    start on a 4-px block with ≥ 2 px of transparent gutter (`effectBakePitch`,
    `effectBakeCellOrigin`, `effectBakeSheetSize`): no bilinear or UASTC-block bleed between cells.
    More than 8 groups is a blocker.
  - **Capture (`fxBake.client.ts`)**: `mountEffectForBake` (shared with the pixel gate); each frame
    is extracted once per group over the same box (other groups hidden), a `multiply` run cleared to
    white; `add`/`screen` alpha is raised to the brightest channel before the straight-alpha PNG.
    Cells are laid out group by group on the one page.
  - **`/api/fx/bake`**: takes `groups` (1–8, default 1), validates the aligned layout, answers each
    group's frame names.
  - **Runtime (`<BakedEffect>`)**: one sprite per group, in order, each with its blend, all on the
    same frame, same start frame, same beat fades and rate. `<EffectPlayer>` re-mounts it per sheet.
  - **/fx Bake bar**: a line when the layers mix blends ("bakes as N layered groups (Normal → Add)");
    the preview draws every group with its blend over the stage background; the stale test is
    `effectBakeStale`. The old "Mixed blend modes bake as Normal" warning is gone.
  - **Premultiply round trip**: checked, no bug — capture reads premultiplied, the PNG is straight
    (`rgb·255/a`, a transparent pixel stays 0,0,0,0), Pixi premultiplies a PNG on upload and the
    encoder premultiplies the `.pm.ktx2` twin, which `ktx2AlphaMode` marks premultiplied. The pixel
    gate measures it: a normal-only cloud has no pixel darker than live by more than 6/255.
  - **Pixel evidence** (`baked-runtime`, new `bakedRuntime/pixels.ts`: the real capture at scale 1,
    cut seam, and the real `<EffectPlayer>`, against the same seeded particles run live; 12 frames
    each, over mid grey and the dark stage background). Normal cloud under Add sparks whose art is a
    glow on an opaque black square — the old flattened bake: over grey MAE 11.09/255, 14,698 dark-ring
    pixels (baked darker than the background where live is not); over dark 1.47/255, 1,738. The
    grouped bake: MAE 0.29 / 0.26, 0 dark-ring, 0 darker than live, for both the PNG and the
    premultiplied KTX2 bytes. Normal-only smoke: 0.34 / 0.29, 0 / 0 / 0. Normal + multiply + screen:
    0.41 / 0.35, 0 / 0 / 0.
  - Gates: `effect-bake` 108 (19 new), `baked-runtime` 83 (53 new pixel checks), `fx-bake-page` 15
    (now a Normal + Add effect: 96 cells, each group's seam), `launcher-api` `check:fx-bake` 33 (4
    new). `rigger-fx.js` rebuilt. `pnpm check:all` 610/610, `check:svelte` at baseline, lint clean.
  - **Existing bakes**: a mixed-blend bake must be baked again (it reads Stale and plays live until
    then); an all-Add or all-Normal bake keeps working unchanged.
- 2026-11-02 — **A baked effect fired by a rig keyframe plays its bake** (branch
  `claude/fx-bake-rig-beats`). Why: in `borut/overlay_buffaloduel` the rig-fired firecracker
  effects (`s_sparks_small` on `R_FireCrackerRed/Blue/Green`, `s_sparks_big`, `s_smoke`,
  `smokeclouds` on `R_Roof`/`R_RoofBlue`) were baked, current and shipped — the game downloaded the
  sheets — but every `<RiggedEffect>` mount passes `forceEmit` + `emitFor`, which `<EffectPlayer>`
  counted as a drive, so all of them drew live particles. What changed:
  - **`<EffectPlayer>`**: only a trail owner (`ownerPos` / `ownerRotation`) or live parameter
    values keep a baked effect live; `forceEmit` / `emitFor` / `emitSpeed` no longer do. A forced
    baked mount passes `<BakedEffect beat>` (the fades) + `emitFor` + `emitSpeed`.
  - **`<BakedEffect beat>`**: the loop starts on the beat (the mount is re-keyed per beat; same
    deterministic start frame, no `Math.random`), plays at `emitSpeed / DEFAULT_EMIT_SPEED`, ends
    emission `emitFor` ms after it is set on the particle clock (`released` → 0 → now), fades in over
    `min(0.1 s, life)` and out over the longest particle life at the beat speed, then hides and
    leaves the ticker. It already sat inside `<RigBoneAttach>`, so it follows the bone as the live
    emitters do. Ambient bakes are unchanged (full opacity, rate 1).
  - **`engine-fx` `bake.ts`**: `effectBakeLongestLife`, `effectBakeBeatFades`, `effectBakeBeatRate`,
    `effectBakeBeatAlpha`, `EFFECT_BAKE_BEAT_FADE_IN_SECONDS` (the design doc's "On a rig beat").
  - **/fx Bake bar**: a line saying a keyframe-fired bake follows its bone and fades out over N s;
    `docs/tools/fx.md` no longer lists rig keyframes as playing live.
  - **Visible differences vs live** (by design): the beat shows the full warmed-up loop after 0.1 s
    instead of particles building up from the emitter; the tail is a uniform fade of the whole loop
    rather than individual particles dying; a beat shorter than the loop shows only its first part;
    re-fired beats start on the same frame each time (deterministic per bone position).
  - Gates: `effect-bake` 89 (18 new: fades, rate, envelope), `baked-runtime` 30 (18 new: rig-beat
    mounts bake with no particles, start frame, fade-in, no-duration keeps looping, a 300 ms beat
    fades out and stops drawing, 2× speed plays 2× fast, release fades over the life at that speed
    then stops, the next beat restarts faded-in, a trail owner / live params / an unbaked effect stay
    live, a baked beat draws no random numbers). `rigger-fx.js` rebuilt. `pnpm check:all` 616/616.
  - **Played locally** (headless Chromium, the served `overlay-buffaloduel` page with its
    `index.html` swapped for a local `apps/lines` build of this branch; census by shape —
    `n.emitter && 'maxLife' in n && 'agePercent' in n`): after a spin the served runtime drew ~70
    `Firecrackers_0013_Spark_Mini` + ~70 `Firecrackers_0012_Spark` + clouds/fire live particles;
    the local build drew 0 of them and 1–3 `bake_3c40462e_*` (`s_sparks_small`) sprites, frames
    advancing, one hidden after its strip released it. The roof bakes (`s_sparks_big`, `s_smoke`,
    `smokeclouds` on `R_Roof` `ON`/`ON_copy`) did not fire in the spins sampled, so they are
    unobserved. ⏳ Owner-verify by eye: the firecrackers and the roof (see Open items).
- 2026-11-02 — **Baked effects: an optional looping flipbook in place of the emitters** (branch
  `claude/fx-bake-flipbook`). Why: in `overlay-wishworld` ~1,900 of ~2,600 live particles at the pot
  peak were copies of one firecracker effect on 11 pots; the cost was per-particle simulation ×11,
  not fill. What landed:
  - **Doc + rules** (`engine-fx` `bake.ts`): `EffectDoc.bake = { enabled, fps, loopSeconds, scale,
    seam, result? }`, normalized and clamped (absent stays absent); `effectBakeHash` (FNV-1a of a
    key-sorted stringify of layers, params and the capture settings) marks a bake stale;
    `effectBakeBlockers` refuses exposed parameters, bone layers, Tier-C layers, cue-driven and
    timed layers and one-shot bursts; `planEffectBakeSheet` fits the frames on one ≤ 4096 px page
    (lowering the scale if needed); `effectBakeChoice` picks baked only when on + result + bakeable +
    undriven + every frame loaded; `effectBakeStartFrame` desyncs copies from
    `<effectId>|<instanceKey>|<x>,<y>` (no `Math.random`).
  - **Runtime** (`pixi-svelte`): `<EffectPlayer>` asks only when `doc.bake` exists and mounts
    `<BakedEffect>` (one sprite on the captured box, the bake's blend, the particle clock); any
    other doc renders exactly as before. `LayoutNodeView` passes the node id as `instanceKey`.
  - **/fx**: the **Bake** bar (`FxBakePanel.svelte`) — Live / Not baked / Stale / Baked, settings,
    the reasons an effect cannot bake, Bake now with progress, a preview, live-vs-baked cost.
    `fxBake.client.ts` captures in a private offscreen Pixi app (warm-up = longest life × 1.25,
    stepped by `emitterDeltaSeconds(1000/fps)`, frames read back un-premultiplied, a quarter-loop
    crossfade into the post-loop frames for a seamless seam).
  - **Pipeline**: `POST /api/fx/bake/upload-url` (presigned PUT of the page) + `POST /api/fx/bake`
    (writes the TexturePacker JSON from the grid); Save prunes every other bake of the effect,
    Delete drops them, a Save As copy drops the original's bake. `exportEffects` ships
    `exportableEffectDoc` (stale/disabled bakes stripped, listed as `staleBakes` and warned by
    `bake-editor-doc.mjs`; a shipping sheet joins `referencedAssetKeys`); `exportEditorArt` ships the
    sheet like any effect atlas (WebP/KTX2, page store) → pull → registered as
    `<assetKey>::bake_<hash>_NNN`.
  - **Bug found on the way:** destroying a second Pixi `Application` corrupts Pixi's shared batch
    pool (the stage's next render threw `textures.clear` on null), so the capture app is kept for
    the page's life — see [lessons/fx](../knowledge/lessons/fx.md).
  - Gates: `pnpm check:fx-bake` (`fx-spike` `effect-bake`, 71 Node checks), `fx-spike`
    `fx-bake-page` (14, the real `/fx` page in headless Chromium: off by default, bake, a seam that
    fails as a cut and passes as a crossfade, preview, save, stale), `fx-spike` `baked-runtime` (12,
    the real `<EffectPlayer>` in WebGL), `launcher-api` `check:fx-bake` (29, the server chain over an
    in-memory R2 with the real `loadRegionSet` and `exportEffects`). ⏳ Owner-verify live (above).
- 2026-11-02 — **`/fx` shows what an effect costs to draw** (branch `claude/fx-cost-readout`).
  Profiling `overlay-wishworld` on a phone-sized page found particles were most of the frame
  (pot beams at 1000 spawns/s capped at 200, a 1336×755 `ReelBackground` frame used as a particle,
  20–130 screens of additive overdraw; particles off cut mid-spin frame time ~61%), and nothing in
  `/fx` had warned. A **Cost** bar under the preview (`FxCostPanel.svelte`) now reads, from
  `FxStage`'s new `onCost` (measured every frame, reported every 250 ms): live particles and
  **coverage** (each live, visible particle's on-screen box clipped to the viewport, summed, ÷ the
  viewport) per layer and in total, now and at peak (reset on an edit or a view change), against
  `FX_COST_BUDGET` (layer 300 live / 1.5 screens, effect 800 / 4) in `fxCost.client.ts`; a per-layer
  table with Max, rate, life, blend and art size; hints for a rate far over the cap, very large
  particles and additive stacking. Coverage is against the preview viewport (`/fx` has no game
  canvas frame), and the panel says so with the size and zoom. Read-only: nothing writes the doc
  and the emitters play as before. The page now resolves every layer's atlas regions (not only
  material layers') for the art size. Gates: `fx-spike` `fx-cost` (geometry, settings, hints and
  the measure over a real `Emitter`, incl. that measuring changes neither config nor playback) and
  `fx-cost-page` (the real page in headless Chromium: the bar, the beam going over budget with the
  cap hint, coverage ×8-zoom with the additive hint, select from the panel); `fx-page` still 31/31.
  ⏳ Not clicked in the authed `/fx`; the budgets are first numbers to revisit after using it on
  real effects. A Tier-C layer's coverage is sampled 4×/s; a material layer's ignores its padding.
- 2026-10-27 — **Invisible Director can re-skin an effect's particle art and colours** (Director
  card 9H, [ADR-0011](../director/DECISIONS/0011-reskin-adapters-sound-fx-components.md), PR #1413,
  in review). Two adapter ops for the animator agent, `fx.get_effect` and `fx.update_art`
  (`apps/launcher-api/src/lib/server/director/ops/fx.ts`), save through `saveEffect` with
  `baseEtag` (the loaded sidecar is passed back, so a person's camera survives). An existing
  layer's `art.assetKey` (an atlas from `fxAtlases.ts`, the `/fx` loader's listing moved there
  verbatim), its frames and weights, and the values of its existing `color` / `colorStatic` stops
  change. Nothing else in the doc does: no emitter field, behaviour, placement, trigger, material,
  param or layer. Rig-particle layers, a colour a param drives, and an effect placed by a node
  bound to the math (also inside a component) are refused. The `/fx` page is unchanged.
- 2026-10-27 — **The Scene Editor plays effects at game speed** (branch
  `claude/shader-graph-step8d6-clock`). `EditorEffectLayer` (the Scene and Component Editor
  overlay) advanced its emitters by `ticker.deltaMS / 1000`, wall-clock seconds, where the game,
  `/fx` and the Rigger / Symbols overlay use `engine-fx`'s `emitterDeltaSeconds`
  (`deltaMS × DEFAULT_EMIT_SPEED`, 0.00234). Every effect there ran about 2.3× slower than in the
  game. It now uses the same helper; the effect-level `timeScale` still applies on top. Found in
  the Shader Graph 8d.6 review.
- 2026-10-24 — **Assemble from particles plays on the live element; the editor's Element FX preview
  plays on the live screen** (branch `claude/magical-curie-th1axi`). Owner report on
  `commonoverlayproject`: an Element FX cued on the base-game intro (Assemble, then Wobble and
  others) stopped the timeline's animation when its cue was reached, in the editor; asked for
  Assemble to play on the live element.
  - **Game (`pixi-svelte/elementFx`).** A break kind may be `live` (`KindImpl.live`, set on
    `assemble`). Its run gets `follow(rest, alpha, box)`, called every frame after the motion step:
    the element is rendered into the break's texture (`redraw`, at full alpha, restored in a
    `finally`; the element stays a render group while any live break draws it, refcounted, and is
    given back as it was by the last, unless its owner has since cached it as a texture), the
    texture (no MSAA) is remade 1.25× larger when the element outgrows it (capped at 4096 px; the
    old one let go a frame later), and the holder maps the box the cut was made in onto
    `liveRegion`: every box the element has filled so far, grown about its centre to the cut's
    proportions, at its current rest and alpha. It only grows, and evenly, so a zoom carries the
    specks while a rig swinging neither stretches nor shakes them. A live break with nothing to draw
    yet (no size, as in an intro zooming in from scale 0; hidden; not on stage) waits, the element
    hidden, and starts once it can; it used to fall back to a plain fade for good. The other breaks
    keep their still. Motion and filter kinds already composed with the owner in game.
  - **Editor (`elementFxPreview.client.svelte.ts`, `EditorCanvas.svelte`).** ▶ (and a screen
    timeline's cue, which plays through it) on a **screen** keeps the screen's surfaces drawing,
    hidden by CSS `visibility`, and copies them into the still every frame (`refresh` →
    `drawStill` → texture upload), so a playing timeline keeps moving under every kind. On a
    **node**, the still follows the node's drawn pose (`placement`, as the posed overlays do). HUD
    screens keep a still (their surfaces are shared). A copy that can no longer be uploaded (a
    cross-origin image reaching a surface mid-preview) ends the preview. Bone riders (the stand-in
    symbols on a shared canvas above the screens) are not in a screen's copy: during a live screen
    ▶ they draw on top, untouched by the effect (they used to vanish with the screen).
  - **Not changed:** a Screen-block effect on the base game plays on the base game's art around the
    reels, not on the reels (the guide now says to put a reels effect on the Reel grid node).
  - **Gates:** `check:element-fx` 163 → 177: assemble is live, dissolve stays a still; every frame
    the live element is drawn at full alpha and kept hidden; the specks sit at its rest, faded as it
    is; an owner move carries them; a zoom lays them over the new box from a remade still and lets
    the old one go a frame later; a zoom from nothing, and a hidden element, wait, then break; a
    swinging box grows the specks evenly and never shrinks them; two live breaks on one element give
    it back no longer a render group only when the last ends; back exactly at the end. Each check
    fails with its fix removed (the live flag, the wait, the refcount, the steady region). `check:svelte`
    (launcher, lines, pixi-svelte, engine-layout) at baseline, `pnpm lint`, `check:undefined-names`,
    `check:vendored-bundles`, `check:element-fx-flow` green.
  - **Verified in Chromium:** the real `playOnStill` on a moving square (a still kept the square at
    its start under Wobble and Assemble; live and placed, it followed), and a local build of the game
    against `commonoverlayproject`'s runtime bundle with Assemble injected on the Reel grid node,
    cued by the intro's `signal:introParticles`: it waited for the reels to have a size, then the
    specks' holder grew evenly with the zoom (board scale 0.01 → 1.05, then held as it settled) and
    the reels landed whole, no render group left behind. ⏳ The editor change is not clicked in a
    logged-in `/editor`.
- 2026-10-24 — **Custom Element FX kinds** (`custom:<id>`, step 3 of the
  [Invisible Shader Graph](../design/invisible-shader-graph.md)): a compiled shader graph,
  registered, plays wherever a built-in does. The 50 built-ins render identical to before. Detail in
  [status/shader-graph](shader-graph.md).
- 2026-10-23 — **The 17 shader passes share one GLSL library** (`constants-shared/glslLibrary.ts`, step 1 of the
  [Invisible Shader Graph](../design/invisible-shader-graph.md)). No visual change: every kind
  renders pixel-identical before and after. Detail in [status/shader-graph](shader-graph.md).
- 2026-10-23 — **Crystallize (ice shards)** (a 50th kind, break, exit). Owner ask: a crystallize
  into ice shards effect. A new break style, `ice` (`breakApart.ts`): the still is cut into crystal
  facets (the cells of seeds jittered off a grid, `pieces` 8–80, default 28), and cut a second time
  from a frozen copy of the still (the freeze pass at full cover, rendered once). The ice spreads
  from `from` (centre by default; bottom, top, edges) over the first 70% of the crystallizing
  (`freeze`, default 0.45 of the play): each facet grows from its own centre as the front reaches
  it, overshooting as it snaps in, with a white flash. It holds as ice with its seams traced in
  white and points twinkling, creaks (its seams open, it shivers), then bursts from its middle with
  a flash; the shards fly out, tumble end over end, glint as they turn face-on, shrink and fall
  (`gravity`). The seams, flashes and twinkles are masked to the element's own shape, so a symbol
  with a clear background draws none on the empty parts of its box. `check:element-fx` 116 → 126 (one
  of them caught "Ice from: edges" icing the middle first, fixed before it shipped). Rendered on
  WebGL1 and WebGL2. ⏳ Not clicked in a browser.
- 2026-10-22 — **Fix: a symbol state's effect was cut before it showed** (owner report: "I added an
  FX to Land and can't see it in game"). The reel board puts a symbol back to `static` the moment
  its land art reports done, and a still picture reports on its first frame, so the Land effect
  (ended by `{#key}` on the state) was cut the frame it started. An `explosion` effect had the same
  problem, and a symbol with no explosion art was skipped outright, so a melt-only explosion never
  played. Now:
  - A state's beat waits for its `enter` effects that end (`stateFxGate`, `apps/lines`): the art's
    completion is held until they have played out, and a state with no art of its own is paced by
    them alone.
  - `ElementFxPlayer` gains `ondone` (once every ending `enter` entry has played out —
    `elementFxEnterEnds`; at once with nothing to play on; never after unmount).
  - The board's "is this state authored?" questions (explosion skip, win cap, cascade intro cap)
    count an ending effect (`symbolStateHasBeat`).
  - Every beat keeps its cap. A symbol with no effects is untouched: its renderers get
    `props.oncomplete` as before.

  Reproduced in the real `apps/lines` game (Play4Fun mock, a magenta Glow on every symbol's Land):
  on `main` 0 symbols ever glowed; with the fix every landed symbol glowed and let go afterwards.
  `check:element-fx` 108 → 116 (the gate's order rules, mutation-checked, and the wiring);
  `check:symbol-fx` 39 green.
- 2026-10-22 — **Turn to gold** (a 49th kind, light & colour, emphasis). Owner ask: a turn to gold
  effect. One shader pass (`goldFilter`): polished gold spreads over the element's own pixels from
  `from` (the centre by default, as if touched; bottom, top, edges) behind a molten white-gold
  front. The art's outline and its light and dark become an embossed relief whose normal bends a
  studio reflection (bright above, a dark band, bright again below) and catches a highlight from
  the top left; the colour (`color`, default #ffc83d) runs from a deep version of itself to near
  white, so any metal colour works (silver, rose gold). It swells a little as it rings when the gold
  sets, holds for `hold` of the play (default 0.4; keyed and held at the middle it stays gold) with
  a glint sweeping across and four-point `sparkles` (on by default) twinkling, then draws back.
  Shares the held timing with freeze and petrify. `check:element-fx` 106 → 108. Rendered on WebGL1
  and WebGL2. ⏳ Not clicked in a browser.
- 2026-10-22 — **Petrify (stone)** (a 48th kind, light & colour, emphasis). Owner ask: a petrify
  into stone effect. One shader pass (`petrifyFilter`): granite creeps over the element's own
  pixels from `from` (bottom by default; top, edges, centre) behind a pale dusty front. The stone
  is `color` (default #9a958c) shaded by the art's brightness and a three-octave grain (`grain`
  2–30, default 9), light and dark specks, slab cracks (cellular noise, only some showing), and a
  relief lit from the top left — the art's outline and its light and dark read as height, so the
  star and the 7 on a card read carved. It locks with a thud (a short drop), holds for `hold` of the
  play (default 0.4; keyed and held at the middle it stays stone), then every crack opens and the
  front follows the slabs' own random order, so it flakes off a chip at a time at an even pace. The
  freeze's in / held / out timing is now shared (`holdSpan` / `holdCoverage`). `check:element-fx`
  104 → 106. Rendered on WebGL1 and WebGL2. ⏳ Not clicked in a browser.
- 2026-10-21 — **Electrocute** (a 47th kind, light & colour, emphasis). Owner ask: an electrocute
  effect. One shader pass (`electrocuteFilter`): up to six jagged arcs (`arcs`, default 3) run
  between points on the element's edge, re-struck 14 times a second — two octaves of 1-D noise
  across the line, pinned at its ends — a white-hot core in a halo of `color` (default #8fd8ff);
  the element's outline glows, and with `flicker` (on by default) it flashes now and then to a
  scorched negative. The motion jitters it violently (incommensurate sines). Struck at once, held,
  let go over its last fifth; steady while it loops. The pass reserves room past the box for the
  arcs only while they bite. `check:element-fx` 103 → 104. Rendered on WebGL1 and WebGL2 (the
  loop bound is constant, broken early by the arc count — fine on GLSL ES 1.00). ⏳ Not clicked in
  a browser.
- 2026-10-21 — **Poison** (a 46th kind, light & colour, loop). Owner ask: a poison effect. One
  shader pass (`poisonFilter`): the art drains to a sickly version of itself turned to `color`
  (default #8aff3c, acid green) with a little venom glow; dark veins (ridged value noise, `veins`
  2–24, default 8) creep in from the edges as the dose rises and pulse inward with a green beat;
  `bubbles` (on by default) rise through it as rings with a highlight. The motion sways it
  queasily (a turn and an out-of-phase squash). A loop: steady while looping (*Always*, or a
  symbol's *While in this state*); a counted play seeps in and recovers (`loopEnvelope`).
  `check:element-fx` 102 → 103 (the dose seeps in and out of a counted play, stays full while it
  loops, and the sway rests at both ends). Rendered on WebGL1 and WebGL2; a second look pass
  pushed the tint greener and the veins darker. ⏳ Not clicked in a browser.
- 2026-10-21 — **Element FX per symbol state** (Invisible Symbols State Machine). Owner ask: put the
  effects on the symbols' states — a land that shakes, a win that glows, an explosion that melts.
  - **Game** (`Symbol.svelte`, `editor-scenes.ts` `bakedSymbolFx()`): a symbol with any authored
    draws its bands in one container and, keyed on its state, plays the state's `enter` entries as
    it enters and loops its `always` entries while it stays; leaving ends them. No inheritance; the
    message icon plays none; a symbol with none draws as before. `check:element-fx` 100 → 102.
  - **`/symbols`** (the symbols agent): the doc's `symbolFx` section (symbol → state → entries,
    kept verbatim, pruned by `$lib/symbolFx.ts` for the save, the setter and the dirty signature;
    ≤ 12 per state), an Element FX block in the state panel under Layers (`EditorElementFx` with two
    triggers — *When it enters this state* / *While in this state (loops)* — new entries on
    `enter`, no stop cue), ✦ badges on the grid and a "✦ on <symbol>" row, ▶ over the panel's
    Preview (a sprite cell gained one; the rig preview copies its frame as it draws it), carried by
    the exporter, the `export-symbols` endpoint and `bake-editor-doc.mjs` as
    `bundle.symbols.symbolFx`; a bonus import brings a symbol's effects with its art.
    `check:symbol-fx` (39) runs the real save, export, endpoint, bake and Director op on an
    in-memory R2. Detail in [status/symbols](symbols.md).
  - `EditorElementFx` gained `triggers`, `triggerText`, `newTrigger`, `stopCue`, `intro` and
    `missedText`. ⏳ Not clicked in a browser.
- 2026-10-21 — **Burn to ashes** (a 45th kind, light & colour, exit). Owner ask: a burn-into-ashes
  effect, apart from Dissolve out (a plain noise burn). One shader pass (`burnFilter`): a fire
  front sweeps from `from` (bottom by default; top, edges, center, left, right), ragged with
  3-octave value noise (`grain`, default 6). Ahead of it the element scorches brown; on it the
  element's own shape burns in flickering flame (`color`, default #ff7a1a; brighter with
  strength); behind it lies ash (`ash`, default #6b6660) in the element's shape, cooling embers in
  it, lifting a little and crumbling away; `sparks` (on by default) rise from a field moving up
  through a band at the front. The front runs linearly from just short of the element to past all
  its ash by the end; the motion fades the last 6% so it surely ends hidden. `check:element-fx`
  99 → 100 (the front starts short, sweeps on, is past all the ash by the end). Rendered on WebGL1
  and WebGL2 (from the bottom and from the edges); the sparks were made denser after the first
  look. ⏳ Not clicked in a browser.
- 2026-10-21 — **Freeze (ice)** (a 44th kind, light & colour, emphasis). Owner ask: a freeze-into-ice
  effect. One shader pass (`freezeFilter`): frost creeps over the element's own pixels from `from`
  (edges by default; center, top, bottom), its front following the crystals (cellular noise, 3×3
  neighbour search — a constant-bound loop, fine on GLSL ES 1.00; `crystals` 3–40, default 12).
  What it covers turns to ice: `color` (default #9fdcff) shaded by the art's brightness with a
  hint of its own colour, so the art still reads; crystal boundaries and facets lit, the frost
  thicker where it started, the element's own edge frosted white, a bright line on the creeping
  front. It ices over, holds for `hold` of the play (default 0.4) with a glint sweeping across,
  then thaws back; the element shivers as the ice locks in. An emphasis, so it ends as it began;
  keyed, its progress held at the middle keeps it frozen. Two look passes in the harness: the
  first washed the art out to flat blue, the second kept too much of its hue; the third (above)
  reads as ice. `check:element-fx` 97 → 99 (ices over, holds with the glint only while held,
  thaws to untouched; shivers only as it locks). Rendered on WebGL1 and WebGL2. ⏳ Not clicked in a
  browser.
- 2026-10-21 — **Melt** (a 43rd kind, distort, exit). Owner ask: a melt effect. One shader pass
  (`meltFilter`): each column runs down by its own amount — a slow swell, finer streaks and a few
  long drips from 1-D value noise across the element (`drips`, 2–24, default 7) — and a row runs
  the further the lower it sits (row v moves down by d·(0.3 + 0.7v), inverted in closed form), so
  the top sinks while the bottom drips furthest, up to `length` element heights (default 0.8, ×
  strength). The run starts slow and then flows (t^1.6); `heat` (0–1, default 0) tints the
  running part in `color` (default #ff6a00) for hot metal. The kind's motion fades the element
  over the last 30% so it ends hidden like every exit, and the pass's padding grows with the run
  so the drips are never clipped. `check:element-fx` 95 → 97 (untouched at the start, runs to its
  end, makes more room as it runs, fades only at the end); the GLSL scan covers the new pass.
  Rendered on WebGL1 and WebGL2 in the headless harness (default, with heat, and a 1.6-height run
  with nothing clipped). ⏳ Not clicked in a browser.
- 2026-10-21 — **Shatter (glass)** (a 42nd kind, break, exit). Owner ask: a shatter-into-glass
  effect, apart from Crash. A `glass` break style (`cutGlass` in `breakApart.ts`): a spiderweb
  fracture — spokes from the impact (`impact`: random in the middle by default; center, top,
  bottom, left, right) crossed by irregular rings, denser near the hit, each cell clipped to the
  box (Sutherland–Hodgman) is a shard (`pieces`, 16–160, default 56). Over the first `crack` of the
  play (default 0.3) the cracks race out from the impact (a `Graphics` overlay, each line dark then
  light so it reads on any art; spokes bold, a quarter of the ring cracks left out, a flash at the
  hit) and a hairline gap opens round each shard they reach; then the pane falls in, the shards
  by the impact first, pushed out a little, coming towards the viewer, tumbling end over end
  (scaled across by the cosine of their turn) and dropping under `gravity`. The break meshes now
  pack pieces of any vertex count (a shard is a fan of n − 2 triangles) into ≤ 96-vertex meshes,
  and a piece can scale differently across and along. The outer ring sits far enough out that
  its chords clear the corners: a stress run of 1,080 layouts (every impact, 16 / 56 / 160 shards,
  three box shapes) tiles the box exactly. `check:element-fx` 89 → 95. Rendered on WebGL1 and
  WebGL2 in the headless harness. ⏳ Not clicked in a browser.
- 2026-10-21 — **Assemble from particles** (a 41st kind, break, entrance). Owner ask: the reverse
  of dissolve to particles. The same dust break played backwards: `KindImpl.reversed` makes the
  runtime run a break from its end (`breakProgress`), so the specks start blown away and invisible
  (a delay keeps them so), blow in from the **From** side swaying and growing, the far side settling
  first, and at the end the pieces go and the live element shows. Its no-renderer fallback drifts
  back in and fades up. Same params as the dissolve (Particles, From, Turbulence). As an entrance it
  also releases a held exit, so a dissolve to particles then an assemble brings the element back.
  `check:element-fx` 85 → 89 (through `playElementFx` with a stand-in renderer: starts hidden,
  comes together, ends at rest exactly; mutation-checked — without the reversal it fails).
  Rendered on WebGL1 and WebGL2 in the headless harness. ⏳ Not clicked in a browser.
- 2026-10-21 — **Dissolve to particles** (a 40th kind, break, exit). Owner ask: a
  dissolve-to-particles effect. The element turns to dust: a still of it is cut into square specks
  (`particles`, 100–2000, default 700) that let go in a ragged front — the side the `drift` wind
  blows to first (up-right by default; up, up-left, right, left, down), so specks blow off clear of
  what is left, the front roughened by value noise — and fly on the wind, picking up speed,
  swaying across it (`turbulence`), turning and shrinking to nothing. A new `dust` break style in
  `breakApart.ts` (`cutSpecks`, the same small batched meshes as crash and crumble); with no
  renderer it fades and drifts on its wind. Plays through the Flow's `elementEffect` and previews
  with ▶ like every kind (the Flow vocabulary reads the catalog, so nothing was regenerated).
  `check:element-fx` 79 → 85: the specks tile the element at the start, batch in meshes of ≤ 96
  vertices, let go on the wind's side first, shrink to nothing by the end and leave with the run.
  Rendered on WebGL1 and WebGL2 in the headless harness. ⏳ Not clicked in a browser.
- 2026-10-21 — **Element FX: code-review fixes to the editor preview and the Sphericon.**
  - **A posed node stays selectable.** The stand-in hiding a node behind its still now applies to
    the draw layers only (`previewResolveTransform`); the hit tests, the selection frame and the
    drag read `previewPoseTransform`, which only the Outline's Hide skips. Before, in Animate a
    node mid-effect could not be clicked or dragged and lost its handles.
  - **Esc during ▶** stops the preview only; it no longer also ran the stage's Esc (select parent).
  - **Cuts never blink the stage.** `coverStage` puts a frozen copy of every stage canvas (blend
    modes and opacity included) over the stage while a still is cut, for ▶ and for posed stills.
  - **Posed stills stay current.** An edit of a keyed entry re-poses it on the same still
    (`PosedOverlay.setEntries`); an edit of the node's art (not its Element FX or baked
    `coverBox`), a pan of a still the canvas's edge cropped, or zooming in past 1.25× of the cut
    zoom cuts a new still once it has held for 300 ms, the old one showing meanwhile. The posed
    sync now tracks the posed nodes' doc.
  - **The reel grid** is never keyable, in one rule: `keyableElementFxEntries` (engine-layout)
    serves `validateNodeActors`, the Animate rows, the ⚠ stale rows (a reel grid's old keys now
    show and can be deleted) and the stage posing (it no longer poses the reel grid).
  - **The Timeline** redraws its rows only when the keyed set changes (`keyedFxKey`), not on every
    param or strength edit. The FX section resets its open rows per node and per screen.
  - **Sphericon:** Tilt now tilts the solid towards the viewer (it only shifted the roll's start);
    its art is upright unturned and rolled half a turn (it was turned 90° as it folded); Rolls is
    taken in whole half-turns and the side swing returns to 0, so it unfolds upright (one roll
    used to end mirrored); a ray along a cone's slope is solved instead of dropped.
  - **Gates:** `check:element-fx` 78 → 79 (the reel grid rule) and its GLSL scan covers every
    GLSL ES 1.00 / 3.00 reserved word. Green: `check:element-fx-flow` (20), `check:flow-bonus-modes`
    (113), `check:component-timelines` (80), `check:component-state-machine` (184),
    `check:component-state-machine-editor` (79), `check:fx-node-params` (105),
    `check:timeline-rows`, `check:screen-timeline-mounts`, `check:editor-gl-contexts`,
    `check:vendored-bundles`, `check:svelte` at baseline (launcher-api 46, engine-layout 291,
    pixi-svelte 14), `pnpm lint`, `check:undefined-names`, the launcher build. The sphericon
    renders the same on WebGL1 and WebGL2 in the headless harness. ⏳ Not clicked in a browser.
- 2026-10-21 — **Element FX in the editor, the timeline and the state machine; a Sphericon.**
  Owner follow-ups: put Element FX in the component state machine and animate them on the stage;
  add a Sphericon 3D effect.
  - **Editor** (`EditorElementFx.svelte`, `elementFxPreview.client.svelte.ts`, `EditorCanvas.svelte`):
    the **Element FX** section on every node (the reel grid included) and on the Screen panel, with
    sparse writes and unreadable entries kept verbatim. **▶** plays the entry on the stage. The
    canvas hides everything but the element for three frames and copies its screen's surfaces into
    a still. It then hides the element and plays the real runtime on the still in a
    `createPixiSurface` overlay. Escape, a press, a wheel, pan or zoom cancel it.
  - **Keyed** (`screenTimeline.ts`, `EditorTimelinePanel.svelte`, `stateMachinePreview.ts`): two ✦
    rows per keyed entry (progress 0…1 resting at 0, strength 0…4 resting at 1), stale rows flagged,
    ◆ keying from Properties. A node keyed only on `efx:` is now in the preview drives, and the
    state-machine preview carries it. While a timeline or state is previewed, a posed overlay per
    node (one still, cut the first time it leaves rest) poses the effect on the stage and follows the
    node's drawn transform; the real node hides only while an entry is past rest.
  - **Sphericon** (a 39th kind, 3D): the element folds into a lit, spinning sphericon wrapped in
    its own art, rolls, and unfolds back — one ray-cast pass. A first run on WebGL1 failed on the
    reserved word `flat`; `check:element-fx` now scans for reserved words used as names.
  - **Break meshes** are cut into batches of ≤ 96 vertices: one large unbatched mesh kept the still
    bound after it was destroyed, and Pixi warned as a crumble ended.
  - **Gates:** `check:element-fx` 76 → 78. The editor gates the change touches are green: `check:svelte --only apps/launcher-api`
    at baseline (46), `check:editor-gl-contexts`, `check:component-timelines` (80),
    `check:component-state-machine` (184), `check:component-state-machine-editor` (79),
    `check:fx-node-params` (105), `check:timeline-rows`, `check:timeline-ratio-keys`,
    `check:doc-readers-unknown-fields` (271), `check:save-keeps-unknown-blocks` (154), `pnpm lint`,
    `check:undefined-names`, and the launcher build. Every kind, the sphericon included, renders
    with no shader error on WebGL1 and WebGL2 in the headless harness. ⏳ Not clicked in a browser.
- 2026-10-21 — **Element FX: effects that play ON an element.** Owner ask: FX placeable on assets
  (rig, `.irig`, flipbook, particle effect) and elements (screens, reels), and new ones (wave X /
  Y, flip on itself, twist, curl, glow, shine, crash, crumble, bounce 3D, more). Plan:
  [design/element-fx](../design/element-fx.md). **Engine change** (`constants-shared`,
  `pixi-svelte`, `engine-layout`, `engine-flow-v2`, `apps/lines`): it reaches online games only
  through a runtime-bundle republish.
  - **Catalog** (`constants-shared/elementFx`): the 38 kinds (39 with the sphericon above) with phase (emphasis / loop / enter /
    exit), default length and params; the entry shape and its reader (`readElementFxEntries`).
  - **Runtime** (`pixi-svelte/src/lib/elementFx`, subpath `pixi-svelte/elementFx`):
    `playElementFx` / `stopElementFx`. One runtime per container: motions fold into one change of
    its transform (owner writes mid-play become the new rest, everything restored exactly at the
    end); passes stack after its own filters, bounded by a `filterArea`; a break snapshots it and
    flies the still in one mesh (no renderer ⇒ a fade). Custom GLSL (perspective, wave, twist,
    curl, ripple, bulge, shine, colour mix, dissolve) compiles on WebGL1 and WebGL2: a first run on
    WebGL1 failed on `transpose()`, now written out and scanned for by the gate. Follows turbo.
  - **Engine**: `BaseNode.elementFx` and `Scene.elementFx`. `<LayoutNodeView>` wraps a node that
    carries some in one container (the node's `zIndex`, anchored by node id) with
    `<ElementFxPlayer>`; `<LayoutScene>` does the same for a screen (`screen:<id>`); flow- and
    engine-mounted screens register `screen:<id>` on their own container; the reel stack's
    `MainContainer` is `reels` and plays the reel grid node's entries. No FX ⇒ no container.
  - **Flow**: `elementEffect` / `stopElementEffect` and the `ElementFxKind` / `ElementFxTarget`
    enums; the launcher widens the target enum per project (`collectElementFxTargets`, editor and
    publish gate alike) and harvests Element FX cues into the cue palette. `gen:flow-vocab`
    regenerated (69 effects). `check:flow-bonus-modes` pins the additions and hashes the rest of
    every vocabulary as before.
  - **Save**: nodes keep the field verbatim; `normalizeScene` keeps `Scene.elementFx`;
    `componentFields.ts` lists it.
  - **Gates:** new `pnpm check:element-fx` (catalog, reader, samplers, the runtime on real Pixi
    containers, the WebGL1 GLSL scan, the wiring; mutation-checked: dropping the alpha restore
    fails 3 checks) and `pnpm --filter launcher-api check:element-fx-flow` (20). Also green:
    `check:flow-bonus-modes` (113), `check:flow-publish-gate`, `check:scene-cues`,
    `check:flow-symbols-follow-config`, `check:signal-scope`, the flow-spike `v2vocab` /
    `v2holdandwin` / `v2optional` / `vocab`, `gen:flow-vocab:check`,
    `check:doc-readers-unknown-fields` (271), `check:save-keeps-unknown-blocks` (154),
    `check:fx-node-params` (105), `check:depth-segments`,
    `check:component-links`, and `check:svelte` for `pixi-svelte`, `engine-layout` and
    `apps/lines` (at baseline). A headless Chromium harness rendered every kind at three moments and
    at the end on WebGL1 and WebGL2 with no shader error. ⏳ Not clicked in a browser.
- 2026-10-16 — **The editor previews every placement of a nested effect, not one copy.**
  `EditorEffectLayer` keyed its live emitters by the effect node's id, which every placement of one
  component shares. On a screen with three Pot Meters it built the first pot's beam, then moved
  that one emitter to each later pot, so one beam showed, at the last pot. The game draws all three.
  Per-placement values (the entry below) made this worse: two pots with different colours previewed
  as one. Editor-only, so no runtime republish.
  - **Key.** A placement is keyed by its id path from the top of the screen, `depthKey(ids)` (the
    key the depth split already records each node under). A top-level effect's key is its own id,
    as before. Each placement builds its own emitters and reads the params of the instance it sits
    in, so each pot plays its own beam in its own colour.
  - **Reports stay by node id**, which is what `EditorCanvas` (`mergeEffectReady` /
    `mergeEffectBounds`) and its chip and selection-box code read. A node is ready while any of its
    placements renders, the same union the canvas takes across its sublayers. Its box is the union
    of its placements' particle spreads, all in the node's own local space.
    - The union also holds across overlays. Each scene, depth segment and blend group reports from
      its own overlay, and three pots whose glow sits under their art land in three segments.
      `mergeEffectBounds` kept only the last report, so it now unions them (`mergeSpreadBoxes`,
      `editorCanvas.helpers.ts`).
  - The rig overlay had nothing to copy: it shares one instance per asset key and draws it at every
    target. The text overlay keys its objects by chain the same way (`chainKey`).
  - **Trade-off:** moving a top-level effect into a group (or out of one) changes its key, so its
    particles restart instead of carrying on.
  - **Gate:** `check:fx-node-params` 104 → 105. The new check scans the overlay and canvas wiring:
    placements keyed by path, reports by node id, the canvas's union. It fails on the old overlay.
    `check:depth-segments` gains §5: a one-id path keys as the id, three pots' glows get three keys
    in three segments, and `mergeSpreadBoxes` folds their reports into one enclosing box (it fails
    on a last-wins merge). Also green: `check:svelte --only apps/launcher-api` (at baseline),
    `pnpm lint`, `check:undefined-names`. ⏳ Not clicked in a browser.
- 2026-10-16 — **A placed effect's exposed parameters can be set where it is placed.** Owner
  report: an effect exposing `BeamAlpha` (number) and `Color` (colour), placed inside the Pot
  Meter's `Pot` part, showed neither parameter on the node: they were reachable only as a **Bind to
  value** target or an Animate channel (both need a source), and a colour one nowhere. **Engine
  change** (`engine-layout`): it reaches online games only through a runtime-bundle republish.
  - **Format.** `EffectNode.params?: Record<id, number | boolean | '#rrggbb'>`, this placement's
    values. Inside a component, `paramBindings['params.<id>'] = '<key>'` takes one from a param
    of the enclosing component, the format a nested instance already forwards with (#1237), so
    `pruneOrphanParamBindings` drops it when that param is deleted. Nodes are stored verbatim, so
    no normalizer change (gated: layout doc and component def keep both).
  - **One fold.** `placedFxParamValues` (`fxNodeParams.ts`) reads, per declared parameter, the
    component's param while it holds a value of the parameter's kind (a colour param's `0xrrggbb`
    reads as `#rrggbb`), else the node's own value, clamped by `effectParamValue`; an undeclared
    id or a mistyped value is skipped. `createNodeFold` puts the bound and keyed values on top
    (`nodeFxParamValues`), in one `$derived` that also tracks the component's params, so a
    per-placement or live param change reaches the emitter with no reset. `fxParamsDriven` now
    counts a node that sets a parameter (any kind, so a colour-only node gets a getter);
    `attachedEffectDrives` follows, so a bone-hosted effect gets `<DrivenEffectPlayer>` too. An
    effect node that sets nothing still mounts the bare `<EffectPlayer>` (parity).
  - **Blends rest on the placement.** `fxParamRest(params, channel, own)` with `own` =
    `placedFxParamValues`: a state-machine blend where only one side keys a parameter mixes from
    or towards the value the node sets (the component's param, else its own), else the default.
    `ComponentTimelinePlayer` takes the instance's params lazily (`() => providedParams`), so the
    rest follows a live param. The editor does the same: the Animate field shows (and ◆ keys) an
    unkeyed parameter at that value (`fxChannelValue(…, placed)`), and the State machine stage
    preview's player reads the component's preview params.
  - **Swapping the effect** on a node drops its values and forwards, since the new effect declares
    its own parameters.
  - **Editor.** Properties → **Effect → Parameters**: a slider + number box (number, the slider
    only with a usable `min..max`), a tick box (on/off) or a swatch (colour), **×** back to the
    default, a note when a **Bind to value** binding drives the same parameter, and the
    parameter's own note. In component mode each row has the **⇡** picker:
    `exposeEffectParam` (a `number` / `boolean` / `color` param at the value shown now),
    `linkEffectParam` (an existing param of the matching kind), × = `unlinkInstanceParam`
    (`instanceParamForwarding.ts`). The live overlay (`EditorEffectLayer`) now gets the open
    component's `componentParams` and the project's `componentDefaults` and resolves each nested
    instance's params on the way down (`forwardInstanceParams` → `resolveComponentParams`, as the
    rig layer does), and `previewEffectParamValues` folds the placement's values under the test
    values and the timeline.
  - **Gate:** `pnpm --filter launcher-api check:fx-node-params` 76 → 104 (a new §11, plus the
    compiled fold in §8 following a component param live, and the save round-trip in §9). Also
    green: `check:component-param-forwarding` (106), `check:component-state-machine` (151),
    `check:component-state-machine-editor` (42), `check:component-timelines` (80),
    `check:doc-readers-unknown-fields` (271),
    `check:save-keeps-unknown-blocks` (154), `check:component-links` (75), `check:depth-segments`,
    `check:vendored-bundles`, `check:undefined-names`, `check:svelte-init-order`, and
    `check:svelte` for `engine-layout` and `launcher-api` (at baseline). ⏳ Not clicked in a
    browser.
- 2026-10-15 — **Exposed parameters, Step 2: drive them from the node.** Plan: design §"Direction
  (2026-10-15)", the four steps, row 2. **Engine change** (`engine-cinematic`, `engine-layout`): it
  reaches online games only through a runtime-bundle republish.
  - **Binding target.** `VALUE_BINDING_TARGETS` gains `fxParam`, with `ValueBinding.fxParam` naming
    the parameter. `bindingTargetsForKind('effect')` offers it.
    - A **number** parameter takes the mapped output. With no authored out range it maps onto the
      parameter's own `min..max` (`defaultBindingOutRange(binding, param)`), and the value goes
      through `effectParamValue` (clamped).
    - A **bool** one switches by `threshold` / `below`, as `visible` does (`isSwitchBinding`), and
      never glides.
    - A **colour** parameter is not a target.
  - **Timeline channel.** `fx:<id>`, one per number or bool parameter, from
    `nodeActorChannelsForKind('effect', params)`.
    - `NodeActorChannel` is now ``(typeof NODE_ACTOR_CHANNELS)[number] | `fx:${string}` ``: the fixed
      list is one exported value, and `FX_PARAM_CHANNEL_PREFIX` is exported once, by the evaluator;
      `engine-layout` builds every channel name from it (`fxParamChannel`).
    - The evaluator (`sampleNodeActor`) samples every `fx:` channel of a property track under its
      own name: a number interpolates, a bool is keyed 0 / 1 on `hold` keys (Animate keys it that
      way). The node reads a bool as on from 0.5, so a blend steps it at half way.
    - Colours are left out: the evaluator interpolates colour only on a channel named `tint`.
    - `static/shared/cinematicEval.mjs` is regenerated.
  - **One fold.** `nodeActorBindings` turns each `fx:<id>` channel into an `fxParam` binding, so a
    timeline joins the node's own bindings in `allBindings` / `allOutputs`. `boundFxParamValues`
    (`fxNodeParams.ts`) reads them in order, the last value winning. That is the rule
    `withNodeActorOutputs` already gives `fill` and `frame`: a timeline after the node's own
    bindings, a later binding over an earlier one.
    - The fold is ONE function, `createNodeFold` (`nodeFold.svelte.ts`): `<LayoutNodeView>` runs it
      for every node (it replaced the view's inline `createBoundValues` → `withNodeActorOutputs`
      code, same deriveds) and `DrivenEffectPlayer.svelte` for a bone-hosted effect. It hands the
      effect's parameter shapes to `createBoundValues`, and gives `<EffectPlayer params>` a getter
      over a `$derived` of the values, recomputed when the outputs change, not once per layer per
      frame.
    - A **bone-hosted** effect (`hostSpineId`) has no view of its own, so `DrivenEffectPlayer` runs
      the fold for it, mounted only when something drives it. Whether something does is asked
      once per effect, untracked (`attachedEffectDrives`), so a re-render never swaps its player.
  - **State machine blend.** `blendNodeSamples` mixes `fx:` channels on an effect node. The player
    hands it each channel's rest, the parameter's default read from `resolveEffect`, so a blend
    where only one state keys the parameter mixes from or towards the default. With no rest known
    it steps at half way.
  - **Unknown or stale ids are inert and reported.** Inert at runtime: `boundFxParamValues` skips
    them, and the applier ignores a value no parameter declares.
    - `validateNodeActors` reports `fx-param-unknown`. Its new `effects` argument resolves the
      caller's own effects and defaults to resolving none, so validation never reads a
      process-wide registry: the editor passes the effects it loaded (`placedEffect`), and
      `/flow-v2`'s server load passes a resolver that knows none (it reads no effect docs, so
      `fx:` channels go unchecked on that page). An effect it does not know is left unchecked.
    - **Bind to value** shows `fxParamBindingIssue` (missing, unknown, colour) on the row.
  - **Editor.**
    - `placedEffects.client.svelte.ts` keeps the placed effects in the engine's own registry
      (`registerEffects`; the live overlay notes each doc it loads, a panel fetches one it lacks),
      so lists, validation and blends read them as the game does.
      - Both reads (the loader's and the overlay's `loadEffectDoc`) are pinned to the tab's
        project (`withEditorProject`), and `/api/editor/effect` now refuses a pin the session no
        longer holds (409 `scope-mismatch`). So a second tab on another project can't make this one
        list that project's parameters. The Rigger and Symbols, which send no pin, read as before.
      - A failed read is asked again after 5 s.
      - A doc is not refreshed when the tab regains focus. No effect reload signal exists to hang
        it on, and refreshing the lists alone would let them disagree with the stage. A canvas
        remount (or a page reload) reads the docs again.
    - **Bind to value** lists `⚡ <param>` in **drives** (number or on/off; an on/off one gets
      threshold / below). A number binding is created with its out range blank, so it follows the
      parameter's range, shown as the placeholder, even after the range changes in `/fx`.
    - **Animate** lists a `⚡ <param>` row per parameter (a number field, or a tick box that keys a
      stepped key).
    - The shared Timeline module gains a `host.actorChannels(cast)` hook and a
      `keyProperty(…, ease)` argument. `/rigger` passes neither and is unchanged; `timeline.mjs`
      is regenerated.
      - The editor adds the effect's rows through the hook (`fxTimelineRows` in
        `screenTimeline.ts`).
      - A keyed `fx:` channel the effect does not declare shows as `⚠`, so its keys can be removed.
        That includes an effect whose last parameter was removed.
      - While the effect is not loaded, every keyed `fx:` channel is listed as it is.
    - The panel's issues re-run when an effect doc lands, and check every host (the component and
      each in **Also on**) against the loaded effects, loading the ones they place.
    - `EditorEffectLayer`'s `effectParamValues(node, doc)` is now passed by all three overlay
      mounts, from `previewEffectParamValues` (the binding test values and the previewed timeline
      or state machine, through the same fold).
  - **Ship chain.** Nothing new travels. Bindings ride the node (layout and component readers pass
    nodes through), channels ride the cinematic doc (stored and exported verbatim), parameters ride
    the `EffectDoc`.
  - **Parity.**
    - An effect node with no `fxParam` binding and no `fx:` channel mounts `<EffectPlayer>` with no
      `params` getter and creates no fold (`fxParamsDriven` is `undefined`); a bone-hosted one mounts
      the bare player as before.
    - A player whose timelines key no `fx:` channel holds no rest, and a blend without one leaves
      `fx:` keys alone.
    - The one per-frame addition everywhere: `sampleNodeActor` scans a property track's channel
      names for the `fx:` prefix (a few string checks per driven node actor). At init every view
      also makes one small `attachedEffectDrives` closure, whose cache is created only by a rig
      with attached effects.
    - `engine-layout` now depends on `engine-fx` (pure, PixiJS-free) for `effectParamValue`.
  - **Verified.** New gate `pnpm --filter launcher-api check:fx-node-params`
    (`scripts/check-fx-node-params.ts`, discovered by `check:all`, 76 checks).
    - It covers the lists, the range mapping, bool thresholds, precedence, unknown ids (inert,
      reported, ignored by a real applier), the evaluator and its static copy, and a state machine
      whose states key `fx:intensity` / `fx:burst`, with blends both-sided, towards and from the
      default, and with no rest.
    - Those values move a REAL `Emitter` through `bindEffectParams` with no reset (every particle
      in flight is still flying, aged by every frame).
    - The real `createNodeFold`, compiled with Svelte's compiler, maps a component param and a
      registered engine source onto the parameters (a switch never glides) and merges a moving
      timeline. An undriven effect gets no getter. A bone-hosted effect's drive is asked once and
      holds.
    - The Timeline's rows: loaded with parameters, with none, and not loaded.
    - Save → normalize (layout doc, component def, cinematic store) → export → bundle JSON → the
      game's registries → a player built from the baked docs.
    - Source checks that the two components run the fold (with their drive), that the editor
      pins its effect reads and refreshes its issues, that the route refuses a mismatch, and
      that the server passes its own resolver. `check:component-links` lists `editor/effect`
      among the routes that refuse a mismatched project.
    - Mutation-checked: each of 37 single mutations turns it red.
      - Engine: each list, the default range, the switch, last-wins, the colour exclusion, the
        clamp, the prefix, the evaluator and its copy, the blend rests (both sides), the player's
        rests, a blend with no rest blending `fx:` anyway.
      - Bindings and channels: validation (and its default reading the registry), channel →
        binding and its output, the glide exclusion, the parameter shape (in `createBoundValues`,
        and as the fold's 4th argument), the timeline merge, the getter and its gating,
        `fxParamsDriven`.
      - Bone-hosted effects: the asked-once cache; a per-render drive or a fold without its drive,
        in either component.
      - Editor and server: the no-parameters rows, the issues' refresh and resolver, both pinned
        reads, the retry, the route's refusal, the server resolver, the overlay wiring.
    - `check:doc-readers-unknown-fields` now carries an `fxParam` binding in its layout and
      component docs.
    - `cinematic-screen-timeline.mjs`'s pure-file shim lists `fxNodeParams`.
  - **NOT browser-verified** (auth + Postgres + R2 gated) — open item above.
- 2026-10-15 — **The depth split reaches inside nested components and groups.** Owner report after
  the entry below shipped: an FX inside a nested component still covered the art after it in that
  component. The split only looked at a screen's top-level nodes, so a placed component whose def
  is `[glow FX, piece art]` stayed in one segment and its art stayed under the FX surface.
  `depthSegments` now walks the tree in draw order (into groups, parts and resolvable components)
  and records each node's segment by its id path (`segmentOf`, keyed by `depthKey`). A group or
  component that the split crosses is walked on every segment it spans, and each node's own art is
  drawn only on its own segment: the 2D pass through a `drawNode` wrapper that tracks the path,
  and the rig, text and FX layers through a new `depthSlice` prop (`inDepthSlice`). A path the
  split never visited (a repeater's cards) draws with its nearest ancestor. The FX layer now also
  rebuilds when `nodeFilter` changes. Gate: `check:depth-segments` (now covers the nested case;
  mutation-verified: not walking into components fails 7 checks, and dropping the ancestor
  fallback fails 1). Verified: svelte-check at baseline (47), eslint, Prettier,
  `check:undefined-names`, launcher build, and the real `EditorCanvas` in headless Chromium with
  `[bg, pot{glow FX, art}, frame]`. On `main` the pot's art is drawn on the 2D canvas under the FX
  layer; now it is on a canvas above it. Only the FX layer of the glow's segment fetches the
  effect, and moving the glow after the art merges back to one segment under the frame. Particles
  were not drawn (no effect server), so a look on a real effect is still owed.
- 2026-10-15 — **Turbo speeds up the particles: one particle clock** (owner decision, design
  §"Decided (owner, 2026-10-15)"). **This changes how every game looks IN TURBO:** every particle
  effect now plays twice as fast while turbo is on — authored FX, rig-bound FX, Tier-C rig particles,
  win coins and flight trails. Until now turbo sped up the rest of the presentation (the symbol
  and anticipation rigs, Flow's delays) and the particles ran at normal speed beside it. With turbo
  off nothing changes. **Engine change** (`pixi-svelte`,
  `apps/lines`): it reaches online games only through a runtime-bundle republish.
  - **The clock.** `packages/pixi-svelte/src/lib/particleClock.ts`, also a subpath export
    (`pixi-svelte/particleClock`) so a plain `.ts` module can use it without the barrel (the
    `webfontloader` SSR trap of the 2026-09-04 entry).
    - `setParticleTimeScale(read)` and `particleTimeScale()`, default 1.
    - A read that is not a finite number above 0, or that throws, counts as 1. 0 would be a pause,
      and pausing is not this clock's job.
    - The read is always untracked, so a timer started inside an effect never makes that effect
      re-run, and restart its burst, on a turbo toggle.
  - **Who follows it.**
    - `<ParticleEmitter>` now steps through `particleStepSeconds`: the emit-speed step ×
      `effect.timeScale` × the clock. Every coded emitter (`engine-game` `WinCoins`, `FlightView`'s
      trail, the per-app `WinCoins`) and every authored layer goes through that component.
    - Tier-C rig particles advance their clip by the emitter's step, so they follow with no change.
    - These wall-clock timers divide by the clock at the moment they start, via `particleWallMs`:
      `<EffectLayer>`'s trigger `duration` and `emitFor`, `<RiggedEffect>`'s `delay` (its
      `duration` rides `emitFor`), `SymbolLayer`'s one-shot FX completion, and a flight's
      trail-settle wait. A burst therefore keeps its shape: the same particles, in half the time.
    - A turbo toggle mid-burst doesn't re-time a running timer.
  - **Who sets it.**
    - `apps/lines`' `Game.svelte`, at boot beside the effect registrations:
      `setParticleTimeScale(stateBetDerived.timeScale)`, which is `isTurbo ? 2 : 1`, read live.
    - The other reference apps (`cluster`, `scatter`, `ways`, `price`, `number-picker`) each have
      their own `Game.svelte` and share no boot module, so their coins stay at normal speed in turbo.
      They are dev / reference games, not the shipped runtime.
    - No tool sets the clock: `/fx`, the Scene Editor and the Rigger / Symbols overlay drive their
      own emitters and preview at normal speed. The launcher imports no game boot code.
  - **Left alone on purpose:**
    - Flow's `showContainer.durationMs` pin stays a normal-speed measurement, because Flow already
      divides its delays by the same turbo scalar.
    - Flipbook clips don't follow this clock.
    - The flight head's own flight time is still unscaled by turbo (only a slam speeds it up). In
      turbo the trail behind it is therefore shorter.
  - **Verified.**
    - New gate `pnpm check:fx-particle-clock` (`tools/fx-spike/particleClock.ts`, discovered by
      `check:all`).
    - Parity at 1: the step is bit-identical to `emitterDeltaSeconds × effect.timeScale` across
      frame lengths and emit speeds, and timer lengths are unchanged.
    - At 2, on the real `Emitter`: the step doubles, a burst spawns the same 49 particles in 7
      frames instead of 13, the particles age twice as fast, and a Tier-C clip advances by the
      doubled step.
    - Bad reads are 1, and a timer started in turbo keeps its halved length through a toggle.
    - Source checks: every `<EffectLayer>` / `<RiggedEffect>` timer divides, `<ParticleEmitter>`
      steps only through the clock, the game sets it, and no launcher file does.
    - Mutation-checked: an unscaled step, an undivided timer, a missing ≤ 0 guard, a raw
      `duration` or `delay`, or the boot call removed each turns it red.
  - **NOT browser-verified:** no turbo spin has been watched yet. Owner pass: toggle turbo during a
    big win and check the coins, the authored win FX and a flight trail run faster without growing
    denser.
- 2026-10-15 — **Exposed parameters: review fixes** (on top of the Step 1 entry below).
  - **A curve with equal ends no longer crashes any renderer.** The library keeps one node of a
    one-entry list, or of a two-entry list with equal values, and a non-stepped one-node list throws
    on its first update (`Cannot read properties of null (reading 'time')`). In the game the
    `ParticleEmitter` tick has no try/catch, so the Pixi ticker stopped for good. Colour start ==
    end and the stock `moveSpeed` with equal ends (2026-10-13, "Found, not fixed") hit it today; a
    parameter default equal to a curve's other end saved one too.
    - The single-point → stepped guard is now ONE `engine-fx` helper, `stepCollapsedValueLists`. It
      runs on the CLONED config wherever a renderer binds one: `bindArt` (runtime sprite path and
      all three launcher stages), the Tier-C `bindRigParticle` in `<ParticleEmitter>`, `FxStage`'s
      `bindRigParticleConfig`, and the applier's rebuild of a behaviour.
    - The stored doc is never altered.
    - The applier's working copies come from the layer's own config, not the stepped bound copy, so
      a value that opens the curve again interpolates instead of sticking as a step.
  - **A driven `emitterLifetime` now sets the burst length.** `init` → `emit` latched the config's
    lifetime into the emission countdown before the drive wrote it. New `bindEffectParams` (the
    applier + its first values) restarts the countdown when a drive changed it. All four renderers
    bind through it, and `FxStage` sets `emit` after binding on its placeholder and rig-particle
    paths too.
  - **⚡ New parameter… on a value outside the row's range** (Offset X 640 on a −500..500 row)
    widens the parameter's range instead of clamping the default. Mapped leaves are extended along
    the same line, so exposing never changes the look.
  - **The page always equals what Save stores.**
    - Every `doc =` on `/fx` goes through one `setDoc` that re-applies the defaults.
    - Deleting a layer drops the drives that name it; a parameter left with none stays. A drive on a
      removed behaviour stays (⚠), so switching the section back on restores it.
    - A new, pasted, duplicated or renamed layer never takes a key an orphan drive still names
      (`nextLayerKey`, `uniqueLayerKey`, `layerKeyTaken`).
  - **Inspector cost.** A row's "is it driven" check no longer runs the row's setter and lists the
    leaves on every render. What a row writes is cached by row key and recomputed only when the
    layer's set of leaves changes, and the full exposure is built only when ⚡ is clicked. Measured
    in Node on the Smoke preset: 70 rows per render, 13.6 ms → 0.05 ms.
  - **Nits.**
    - `pos.x / pos.y` are written in the space `init` uses (config space turned by the emitter's
      `rotation`), and apply / restore at the defaults write nothing. Before, the mount-time
      `restore()` moved a rotated emitter's spawn point.
    - `<ParticleEmitter>` skips its params effect's first run, so the mount binds once.
    - The applier keeps plain arrays (no `Map` iteration per frame), and `EditorEffectLayer`
      iterates its nodes as before when nothing supplies values.
    - Two drives on one value are flagged (`param-target-duplicate`) in the panel, amber.
    - `RIG_PARTICLE_BEHAVIOR_TYPE` is defined once in `engine-fx`; `pixi-svelte`'s
      `rigParticleBehavior` imports it.
    - `renameParamTo` no longer shadows its argument.
    - `rigger-fx.js` rebuilt.
  - **Verified.** `pnpm check:fx-params` grows the cases below, each mutation-checked: it goes red
    with the `bindArt` guard removed, the re-latch removed, `pos` ignoring rotation, the working copy
    taken from the stepped bound copy, and the range widening removed.
    - Collapsed alpha, colour and `moveSpeed` lists plus a one-point scale render on the real
      `Emitter` through `bindArt`, with the stored config byte-identical.
    - The burst lasts the driven 3 s, including when emission starts later.
    - The out-of-range expose leaves the saved config byte-identical, for an as-is and a mapped leaf.
    - The layer-delete and key-reservation model.
    - The rotated `spawnPos` is left alone at the defaults and matches `init` + `rotate` when driven.
    - Shared targets are flagged.
  - **NOT browser-verified** (auth + Postgres + R2 gated).
- 2026-10-15 — **Exposed parameters, Step 1: any value of an effect can be a named parameter
  that moves the effect live with no reset.** Owner ask (2026-10-15): expose parameters of an
  effect and drive them from outside; any parameter, not a fixed list. Plan:
  [design §"Direction (2026-10-15)"](../design/invisible-fx.md).
  - **Schema.** `EffectDoc.params?: EffectParam[]` — `{ id, kind: number | color | bool, default,
    min?, max?, note?, drives }`, each drive `{ id, layer?, path, from?, to? }`. Paths:
    `emitter.<field>`, `behavior:<type>[#n].<dot.path>`, `placement.offset.x|y`, `effect.alpha |
    scale | tint | timeScale`. The art behaviours and Tier C's `spineParticle` are refused.
  - **One module: `packages/engine-fx/src/params.ts`** (exported from the package, PixiJS-free):
    the parser, the mapping (number → number linear + clamped; number → colour RGB lerp; bool picks
    from / to; colour writes itself), `applyEffectParamDefaults`, validation, the leaf listing, and
    the live applier. `normalizeEffectDoc` keeps `params` fail-closed (a malformed parameter or
    drive is dropped; one whose layer or behaviour is gone is KEPT, reported by validation and
    inert) and writes every drive's default into the configs, idempotently. An effect without
    `params` is byte-identical: same object, same JSON, no new key.
  - **How a value applies.** `Emitter.init` kills every live particle, so the applier never calls
    it: it rebuilds only the driven behaviour from a copy of the BOUND config (art kept) with the
    old instance's own constructor and swaps it into the same slot of `initBehaviors` /
    `updateBehaviors` / `recycleBehaviors` — at most once per behaviour per frame, only on a
    change. Emitter fields are set with `init`'s own coercion (`spawnPos` through
    `updateSpawnPos`). No values, or values equal to the defaults, do nothing. Two library traps
    surfaced and are handled: a rebuilt behaviour whose value list collapses to one point (a curve
    end dragged onto the other's value) is built STEPPED, because the library throws on such a list
    (now one helper for every renderer — see the review-fixes entry); and `fxForces` now resolves its movement coupling on update as
    well as on init, so a strength swapped in mid-flight keeps folding into
    `moveAcceleration` / `moveSpeedStatic`'s velocity.
  - **Four renderers, one applier.** `<EffectPlayer params>` takes a getter read on the Pixi
    ticker (not a reactive prop) → `<EffectLayer>` → `<ParticleEmitter fxParams timeScale>`; a new
    `EffectParamGroup.svelte` wrapper is mounted only when the doc has an `effect.*` drive. `/fx`'s
    `FxStage`, the Scene Editor's `EditorEffectLayer` (`effectParamValues` prop) and the
    Rigger/Symbols `fxOverlay` (`FxPlayOptions.params`) use the same applier; the latter two apply
    the `effect.*` defaults (no stored leaf) and get live values from Steps 2–4. `rigger-fx.js`
    rebuilt. `effect.scale` sizes free layers only: `<RigBoneAttach>` divides its parent's scale
    out, so a bone layer keeps its bone's size (alpha and tint reach every layer).
  - **`/fx` UI.** ⚡ on every inspector row (sliders, number boxes, colour fields, the force
    On and rotate-to-travel switches): **New parameter…** or **Drive with** an existing one. The
    leaves are found by running the row's own setter on a scratch copy and diffing — so a row that
    writes two leaves (direction ± spread, a rectangle's width) exposes both, a non-linear side
    effect (Lifetime min dragging max) is dropped, a clamped row is exposed through its own leaf,
    and a row whose behaviour exists only off its default (spin at 0) says to move it first. An
    **All parameters** tree lists every scalar leaf of the layer. The **Exposed parameters** panel
    (Layers column) edits id, kind, range, default and note (saved), lists each drive with an
    editable from → to, ✕ and a ⚠ when it no longer resolves, and has a **Preview** slider (not
    saved) that moves the stage live. A driven row shows ⚡ with the parameter's name; an as-is
    drive keeps it editable (it edits the default), a mapped one makes it read-only. Every change
    the page makes to the doc goes through one setter that re-applies the defaults (see the
    review-fixes entry above), so what the page shows is what Save stores. A layer rename follows
    into the drives. Save / lease / unsaved-guard paths are unchanged.
  - **Verified.** New gate `pnpm check:fx-params` (`tools/fx-spike/exposedParams.ts`, discovered by
    `check:all`): the parser (good / bad paths, `#n`, the excluded behaviours), the mapping,
    defaults-in-config + normalize idempotence + no-params byte identity, the expose model on real
    inspector setters, and the real `Emitter` — the same live particle objects survive, the count
    does not drop, live and new particles show the new alpha / scale / colour / force, the three
    behaviour arrays keep their order and length, one rebuild per behaviour per call, every emitter
    field equals what `init` makes of the same value, `restore()`, the collapsed-list guard, and the
    save → export → bake round-trip carrying `params` verbatim. Mutation-checked: dropping the
    `updateBehaviors` swap, reverting the `fxForces` fix or removing the list guard each turns it
    red. The 16 other fx-spike gates, `check:rig-fx-overrides`, `check:rig-flipbook-overrides`,
    `check:doc-readers-unknown-fields` (now covering a parameter and a drive), `engine-fx`
    typecheck + lint, `check:vendored-bundles`, and `check:svelte` for `apps/launcher-api` (47) and
    `packages/pixi-svelte` (14) at their baselines are green; `launcher-api` and `apps/lines` build.
  - **Fixed alongside:** Particle → Kind's **Rig clip** option carried `value="rig"`, but the
    model's kind is `'spine'`, so choosing it set `particleKind: 'rig'` — the rig picker never
    showed and Save normalized the layer back to a sprite. It now carries `'spine'`.
  - **Found, then fixed on `main`:** the Scene Editor overlay drew a free layer at the node origin
    and never applied its authored `placement.offset`. #1221 (the entry below) put each free layer
    in a container at its offset; merging it here made an offset drive in the Scene Editor move
    that container to the driven offset, as it does in the game and `/fx`.
  - **NOT browser-verified** — `/fx` is auth + Postgres + R2 gated (open item above). **Engine
    change** (`engine-fx`, `pixi-svelte`): it reaches shipped games only through a runtime-bundle
    republish.
- 2026-10-15 — **An FX previews under the art that follows it in the outline.** Owner-approved
  follow-up to the restack entry below. The Scene and Component Editors stack one surface per
  kind for each screen (2D, then rigs, then text, then FX), so every FX drew over every sprite,
  rig and text on its screen; the game draws them in outline order. `EditorCanvas.svelte` now
  splits a screen into **depth segments** (`depthSegments` in `editorCanvas.helpers.ts`): a new
  segment starts at the first node with other art after an FX, and each segment gets its own
  2D / rig / text / FX surfaces, so later art draws over the FX. A screen with no FX ahead of
  other art stays one segment with the same surfaces and report keys as before. The cost is WebGL
  contexts: each later segment adds a rig, text or FX layer only when it holds that kind. Report
  buffers are keyed per segment (`<sceneId>#seg<i>`) and dropped when a reorder merges a segment
  away (`forgetReportKey`). A full-screen dim is drawn by one segment's rig layer only (the one
  holding the dim anchor, else the first with a rig), so it never doubles. `EditorTextLayer` gained the `nodeFilter` the rig and FX layers already had.
  Inside one segment the fixed 2D → rig → text → FX order still applies, and a node's own `zIndex`
  is still not read by the editor. Gate: `check:depth-segments` (mutation-verified: never
  splitting, and ignoring a bound anchor, each fail it). Verified: svelte-check at baseline (47),
  eslint, Prettier, `check:undefined-names`, launcher build, and the real `EditorCanvas` mounted in
  headless Chromium. With `[bg, FX, frame]` the stack is now 2D(bg) → FX → 2D(frame), where before
  it was one 2D canvas (bg and frame) under the FX. Reordering the FX to the end merges it back to
  one segment with no errors. Particles were not drawn in that harness (no effect server), so the
  pixels on a real effect are owed a look.
- 2026-10-15 — **Placed FX restack when the outline order changes.** Owner report: in the
  Component Editor the FX ignored their order. `EditorEffectLayer.svelte` (the Scene and
  Component Editors' live particle overlay) only added a node's container when it was built, and
  a rebuild only repositioned kept nodes. So reordering FX in the outline, hiding and showing
  one, or swapping its effect left them stacked in the order they were built. Each rebuild now
  re-appends the containers in tree order, as `FxStage` already does for layers. This fixes the
  order among FX only; FX against other art is the entry above. Verified: the restack loop against
  `pixi.js` 8.22.0 (`addChild` moves a kept child to the top, so a reorder and an insert both
  land in outline order). Not driven in a browser.
- 2026-10-15 — **The Scene Editor previews a free layer at its offset.** `/editor`'s live particle
  overlay (`EditorEffectLayer.svelte`) built every emitter at the node origin and never read
  `placement.offset`, while the game's `<EffectLayer>` mounts a free layer in a container at that
  offset — so an offset layer previewed in one place and played in another. Each free layer's
  emitter now sits in a child container at `planLayer(layer).offset`, the same reduction the
  runtime mounts from, so the two can't drift on this again. The measured particle spread (the
  selection-box fit) follows, since it is read off the node container. Bone layers are still
  skipped by the overlay. Not a vendored bundle, so no rebuild. Verified: the fx-spike `placement`
  and `player` gates, `pnpm check:svelte --only apps/launcher-api` (47, at baseline), lint and
  `check:undefined-names` pass, and a one-off Node run of the overlay's container shape against
  the real `Emitter` put the particle and its bounds at the authored offset. **Not driven in a
  browser** (`/editor` is auth + Postgres + R2 gated).
- 2026-10-15 — **A bone-bound FX turned the opposite way to its bone in the game.** Owner report:
  an FX parented to a bone looked right in `/fx` and the Rigger, but in the exported game it had a
  different orientation.
  - **Cause.** `<RigBoneAttach followRotation>` set `rotation = -bone.getWorldRotationX()`, a
    y-up → y-down flip. But RigView poses its skeleton y-down already, so the flip ran twice and the
    attachment turned by −θ where the bone turned by +θ. Only 0° and 180° agreed. The Rigger and
    `/symbols` previews read the angle of the bone's projected x-axis (`fxMatrix`), which is right,
    so the game was the odd one out. A binding with a **draw slot** had a second error: it mounts
    under the slot host, which RigView already turns to the slot's bone, and the bone's angle was
    added on top of that.
  - **Fix.** One rule, `pixi-svelte` `boneRotationInParent` (`src/lib/rigBoneRotation.ts`). It takes
    the bone's x-axis in the rig's frame, maps it to world, and maps it back into the attachment's
    parent frame. `<RigBoneAttach>` uses it, so this fixes every bone follower in the game: rig FX
    (`RiggedEffect`), Rigger flipbook clips (`RiggedFlipbook`), Tier-B bone layers (`EffectLayer`)
    and the bone-ridden reveal symbol. `/fx`'s `FxStage` had the same formula on the same y-down
    RigView, so its Tier-B backdrop was mirrored too. It now calls the same helper.
  - **Mirrored rigs.** A follower INSIDE a flipped rig shares its mirror and lines up with the bone.
    A follower mounted BESIDE a flipped rig (the reveal rider, a layout node's attached effects) is
    not mirrored, so it keeps the axis the flip spares: its up-axis under an X flip (the editor's
    `unrotatedScale` reading), its x-axis under a Y flip. It is upright at rest and turns the way the
    bone visibly turns. The old formula happened to get this one case right, and it is unchanged.
  - **Still differs from the Scene Editor preview** on a rig node that is rotated or flipped. The
    preview's bone rider ignores the node's rotation and doesn't reverse its turn under a flip. That
    gap predates this change.
  - **Known lag.** Under a slot host, the parent's world transform is read from the last render, so
    on a fast-moving slot bone the FX can be a frame off. Position has always had the same lag.
  - **Verified.** New fixture `packages/pixi-svelte/fixtures/rigBoneRotation.fixture.ts` runs against
    a real engine-rig skeleton. It checks a plain mount, a fitted rig, a rig flipped on X, a slot on
    the same bone or another bone, a sibling host, and a sibling of a rig flipped on X or Y. It also
    checks that the game's angle equals the Rigger preview's for every pose. It fails against the
    old sign, against ignoring the parent frame, and against an x-axis-only rule (which turns a
    follower beside an X-flipped rig upside down). Prettier, lint, `check:undefined-names`,
    `check:svelte` (pixi-svelte + launcher at baseline) and `check:vendored-bundles` all pass. **Not
    pixel-verified in a browser.** **Engine change:** live games get it with the next runtime
    release. Any game with a bone follower on a ROTATED bone will look different from today. It
    will now turn the way the bone does.
- 2026-10-14 — **Sprite rotation + pivot on sprite layers.** Owner ask: rotate the art the way it
  spawns on the particle, and choose whether it spawns at its centre, top, bottom, left or right.
  - **What shipped.** A **Sprite** section under Art (sprite layers only): **Rotation (°)**
    −180..180, a 3×3 **Pivot** grid (centre, edges, corners) plus **Pivot X / Y** 0..1 for any
    point in between. One new custom behavior, `fxSprite` (`packages/engine-fx/src/sprite.ts`).
  - **How it works.** The pivot is the particle's `anchor`. The rotation offset is NOT added to
    `particle.rotation`, which is also the launch direction and what spin, `noRotation` and
    rotate-to-travel write. It rides on `skew = (−θ, θ)`, which PIXI's matrix turns into a pure
    rotation by `rotation + θ`, so the offset composes with all of them and the particle flies
    exactly where it did before. `recycleParticle` resets both fields, because pooled particles
    keep them across `emitter.init` (switching the section back to defaults in the editor would
    otherwise leave stale art).
  - **Back-compat.** Like `fxForces`, it lives in `layer.config.behaviors`, so no EffectDoc schema
    or ship-chain change. A layer at the defaults carries no `fxSprite`, so existing effects are
    byte-identical; **Apply preset…** keeps the layer's sprite settings. Registered in
    `registerFxBehaviors`, so the runtime, `/fx`, the Scene Editor and the Rigger/Symbols overlay
    all render it; `rigger-fx.js` rebuilt.
  - **Verified.** `pnpm check:fx-sprite` (new, discovered by `check:all`): the clamp, defaults ⇒
    no behavior, position + rotation identical with and without the offset on the real `Emitter`,
    PIXI's own local matrix is an unsheared rotation by `rotation + θ`, recycle resets, preset
    keeps it, and the save → export → bake chain carries it verbatim. All 16 fx-spike gates,
    lint and `check:vendored-bundles` pass. **Not driven in a browser** — owner pass owed.
- 2026-10-13 — **The Rigger now plays the forces; every vendored bundle is gated against its source.**
  Owner report: the new forces did not play in the Rigger. The Rigger's static `view.html` loads a
  COMMITTED build of `fxOverlay` (`static/rigger/vendor/rigger-fx.js`), not the source, and the
  forces PR never rebuilt it — the bundle had last been built at #1108, so it had no `fxForces` and
  was still on PixiJS ~8.8 while the launcher runs ~8.22. Rebuilt `rigger-fx.js`, and
  `rigger-text.js`, which had drifted the same way. A "rebuild `rigger-fx.js` after editing the
  overlay" note had been written five times in the Rigger docs and still decayed, so the fix is a
  gate rather than another note: `pnpm --filter launcher-api check:vendored-bundles` rebuilds
  `rigger-fx.js`, `rigger-text.js` and `invisible-rig.js` into a temp dir and fails if any differs
  byte-for-byte from the committed file, naming the `build:<name>` that fixes it (the builds are
  deterministic). `check:all` discovers it, so CI runs it with no workflow edit. Verified: it fails
  on the stale bundles and passes after the rebuild. Not driven in a browser.
- 2026-10-13 — **Forces: stackable gravity / wind / vortex / attractor / turbulence / drag on every layer.**
  Owner ask: controllable gravity, a vortex that can also throw particles outward, and any other
  forces worth having.
  - **What shipped.** One new custom behavior, `fxForces` (`packages/engine-fx/src/forces.ts`). Its
    config is a stack of entries, each with an `enabled` switch:
    - **gravity**: strength, angle;
    - **wind**: strength, angle, gust 0..1, gusts/s;
    - **vortex**: centre x/y (offset from the emitter), swirl, CW/CCW, radial (+ out = centrifugal,
      − in = centripetal), radius, falloff;
    - **attractor**: centre, ± strength, radius, falloff, absorb radius (particles inside it are
      recycled);
    - **turbulence**: strength, cell size, evolve/s. It is a two-octave curl field, so particles
      swirl without bunching;
    - **drag**: amount.

    The `/fx` inspector has a **Forces** section with **Add a force…**, and each entry has **On**,
    **✕**, and slider + number-box rows.
  - **How it combines with movement.** No movement behavior is replaced. With `moveAcceleration`
    or `moveSpeedStatic` on the layer, the forces add into that behavior's `config.velocity`, so its
    max-speed cap and rotate-to-travel apply to the forced motion and drag slows the launch. With
    anything else (`moveSpeed`/`fxSpeed`, or no movement) the forces keep their own velocity, from
    rest, and add it on top. So Gravity works in either movement mode. The old acceleration-mode
    knobs are untouched in the data, so saved effects render the same. Only their labels changed:
    "Acceleration X/Y", "Acceleration (launch + constant pull)".
  - **Frame-rate independent.** Each step uses `deltaSec`, and with drag it is the exact solution
    of `v' = a − k·v`, so the decay and the terminal speed `a/k` do not depend on fps. Gusts and
    turbulence follow particle age, not the frame count.
  - **Back-compat + schema.** Forces live inside `layer.config.behaviors`, the verbatim
    `EmitterConfigV3`, like `fxAlpha`, so there is NO EffectDoc schema change and no
    normalize/export/bake/pull change: those pass `config` through untouched (asserted). A layer
    without forces carries no `fxForces` entry, and removing the last force deletes it, so every
    existing effect stays byte-identical. `readFxForces` is the one clamp: it drops unknown kinds,
    pins ranges, wraps angles and maps NaN to the default. The behavior and the inspector both
    read through it.
  - **One registration.** `fxForces` joins `registerFxBehaviors`, which the runtime
    `<ParticleEmitter>` and the launcher's shared `effectEmitter.client.ts` already call at module
    load, before any emitter is built. That covers `/fx`, the Scene Editor, the Symbols overlay
    and the game — but NOT the Rigger until its committed bundle was rebuilt (next entry).
  - **Pre-existing bug fixed alongside: the angle convention was upside down.** The Direction hint
    (and the guide) said 90° = up. The library rotates in screen space, where y grows down, so 90°
    is DOWN. The real `Emitter` proves it in the gate. As a result the Fountain, Fire, Smoke and
    Sparks presets launched downward and Rain launched upward. Those presets now use 270° / 90°,
    and the hint, guide and `emitterParams.ts` assertion are corrected. Saved effects are NOT
    rewritten: an effect someone tuned by eye already looks the way it was tuned.
  - **Found, not fixed (library):** a stock `moveSpeed` whose start and end values are EQUAL throws
    inside `@barvynkoa/particle-emitter` (`PropertyList.intValueComplex`: `next` is null) on the
    first update. Typing the same Speed start and end in the inspector can therefore hit it. It was
    reproduced headlessly and is untouched here. *(Fixed 2026-10-15 for every renderer — see the
    "Exposed parameters: review fixes" entry.)*
  - **Verified.**
    - New gate `pnpm check:fx-forces` (`tools/fx-spike/forces.ts`, 59 assertions, run in CI by
      `check:all` in the Checks workflow like the other fx-spike harnesses). It covers: the clamp; absent forces = no change;
      gravity ½gt² along 0/90/270° with 30 vs 240 fps agreement; vortex radial out/in, CW/CCW
      sense, radius and falloff, centre offset and the no-NaN centre; attractor pull/push/absorb;
      exact drag and terminal speed; wind gust range; turbulence that is bounded, divergence-free
      and deterministic. It then drives the real `Emitter` with no movement, `fxSpeed` and
      `moveAcceleration`, checks the max-speed cap, a vortex on a moved emitter and sink recycling,
      and runs the save → export → bake round-trip that rebuilds the behavior.
    - The 14 other fx-spike harnesses plus `check:rig-fx-overrides` and
      `check:rig-flipbook-overrides` are green.
    - `engine-fx` typecheck and lint are clean. `pnpm check:svelte --only apps/launcher-api` is at
      48, the same as the baseline, with none in FX files.
  - **NOT browser-verified.** `/fx` is auth + Postgres + R2 gated (open item 0). **Engine change on
    `main`**: it reaches shipped games only through a runtime-bundle republish.
- 2026-10-03 — **An effect placed inside a component no longer also bursts at the stage origin**
  (found by the Hold and Win 12c done-when rehearsal, #1006).
  - **The bug:** `Effects.svelte` auto-mounts every event-triggered effect that is not placed, at
    the stage origin. The game's `placedEffectIds()` walked only the scenes, so an effect node
    inside a component def counted as unplaced. An FX in a Pot therefore fired twice on each cue:
    on its pot, and unscoped in the top-left corner, on every pot's cue. Measured at the burst's
    peak: 47 particles from each emitter.
  - **The fix:** one walk, `collectPlacedEffectIds` (engine-layout), over the scenes and every
    shipped def. The game and the launcher's `effectReachability.ts` both call it; the launcher
    already walked the defs.
  - **Verified:** `test-placed-effects.mjs` (6 assertions), and on the real game the same Pot FX
    fires on its own pot only, with 0 particles anywhere else.
- 2026-10-02 — **Trigger scope (Hold and Win Phase 12a, #1003).**
  - `EmitterTrigger.scope` fires a layer only on events about one part (a meter, a tier, a reel),
    matched against the event's `scope`.
  - A layer with no scope takes the scope of the component it is placed in, so a "pot full" effect
    in the Pot fires on its own pot.
  - **Scope** field in `/fx` (`*` = every part); kept by `normalizeEffectDoc` and `layerTrigger`.

  Detail: [hold-and-win](hold-and-win.md).
- 2026-09-30 — **Leaving with unsaved edits asks in-app too.** The page's own `beforeunload` (reload / tab close only) is replaced by the shared `guardUnsavedWork` (`src/lib/unsavedGuard.ts`), so a tool-bar switch or Back with an unsaved effect now raises the app's confirm dialog (Cancel / Leave anyway) instead of discarding it silently. The pagehide lease release is unchanged; opening another effect is still guarded by `confirmDiscard`.
- 2026-09-29 — **Guide refreshed to match the UI** ([tools/fx.md](../tools/fx.md)): Particle → Kind, and the force-save overwrite prompt.
- 2026-09-28 — **A manual Save asks before overwriting a colleague's newer save again.** The Save button was bound `onclick={saveEffect}` where `saveEffect(force = false)`, so the click event arrived as a truthy `force`: the transport sent `force` instead of the base ETag, `writeGuard` skipped its conflict check, and every manual Save was an unconditional overwrite. Now `onclick={() => saveEffect()}`. Same fix in /symbols and /localization (one change). New guard `pnpm --filter launcher-api check:event-bound-flags` (wired into the Lint workflow's *launcher gates hold* step) fails on any function whose first parameter is a boolean bound straight to an `on…` attribute or `addEventListener`; it carries a self-test so a regex drift fails loudly, and it flags all three pre-fix pages. Verified by running the real `SaveState` (Svelte-compiled) against a stub server holding a newer ETag: the old binding sent `{force:true}` with no prompt, the new one sends the stale `baseEtag`, gets the conflict and reaches the overwrite prompt; the three pages compile to `(event, saveEffect) => saveEffect()`. Not driven in a browser (the tools are auth + Postgres + R2 gated). **SHIPPED 2026-09-28** — merged as `3354b50e` (#821); verified live by reading the served client chunks for all three pages: before the deploy each Save button compiled to a direct `__click=<save>`, after it to the wrapped `__click=[handler, <save>]`.
- 2026-09-04 — **A rig plays its bound FX wherever it is mounted: the join moved from the two mount sites into `<RigProvider>`.** Owner-reported: particle FX bound on the rig `R_Wins` (the big-win tier rig in `invisible_wall/test6`) never appeared in game. Nothing was wrong with the authoring or the pipeline — the `.irig` carried ten `event.fx` keyframes → `v_winripple`, `skeletons.json` listed the rig as JSON so the bake keyed the manifest `R_Wins`, and `deploy/effects/v_winripple.json` shipped. **`<RiggedEffect>` was mounted in exactly two places** — `LayoutNodeView`'s `kind:'spine'` branch and `SymbolRigMain` — each carrying its own hand-copy of the same ~25-line resolve-and-mount block. `R_Wins` is neither: it reaches the game as a component PARAM (`winSpine`/`bigRig`) of the `win` component, which binds the coded `WinVisual` → `engine-game`'s `WinAnimation`, which mounts its own `<RigProvider>` and never called `resolveRigFx`. So the binding was baked, correct, and read by nothing — and the same held for **every other rig in the engine**: `Background`, `TransitionAnimation`, `FreeSpinIntro/OutroVisual`, `FreeSpinAnimation`, `Anticipation`, `BoardFrame`, `InfoOverlay`, `Cinematic`/`CinematicActor`, `LayoutScene`, `StackedPicture`. ~20 mount sites, 2 of them wired. (It also rendered NOWHERE else: `Effects.svelte` deliberately excludes rig-bound ids from its free auto-mount to avoid a 0,0 phantom burst.) **Fixed at the seam, not at the site:** new `packages/pixi-svelte/src/lib/rigBoundContent.ts` declares a resolver contract (`setRigBoundContentResolver` / `resolveRigBoundContent`, plus a shared FROZEN empty returned by identity), `<RigProvider>` asks it for whatever is bound to the rig it just resolved and mounts a `<RiggedEffect>` / `<RiggedFlipbook>` per entry, and `engine-layout`'s new `rigBoundContentInstall.ts` fills the contract in from the four registries. The dependency inverts the same way `registerFxBehaviors(Emitter)` does — `pixi-svelte` sits BELOW `engine-layout`, so the lower package declares the shape and the higher one supplies it. **No boot step to forget:** `registerRigFx` / `registerRigFlipbooks` install the resolver themselves, so a game that has bindings always has the lookup and one that has none never pays for it. Both hand-copies deleted (they would now double-mount). The install imports `pixi-svelte/rigBoundContent` — a **new subpath export**, deliberately not the barrel: `registerRigFx` is pulled into `apps/lines`' SSR route analysis, and the barrel drags `webfontloader`, which touches `window` at import time and crashes the prerender (hit and fixed during this change). Keyed by the rig's RESOLVED `assetKey` (already the bundle folder the manifests use, even when the caller passed an editor doc's full R2 prefix). Parity: a rig with no bindings gets the frozen empty by identity ⇒ nothing mounts, no `{#each}` churn. Verified: new headless harness `tools/fx-spike/rigBound.ts` (`pnpm --filter fx-spike run rig-bound`, 34 assertions) covering the un-installed empty, self-install, the full props mapping incl. `slot`→`drawSlot`, folder tolerance, dangling-id drops, the flipbook twin's `foldFlipbookPlayback`, latest-wins re-registration, and a **regression block reproducing the real `R_Wins` rig** (one effect keyed `continuous` on ten animations ⇒ ten DISTINCT `{#each}` keys, since a collision would silently drop nine tiers); the thirteen pre-existing fx-spike harnesses + `check:rig-fx-overrides` / `check:rig-flipbook-overrides` stay green; `svelte-check` clean on every touched file (187 pre-existing errors unchanged — they sit in real source, NOT in `static/assets/**`: `Game.svelte`, the `stories/` fixtures and ~60 other files; what makes them safe is the unchanged COUNT plus the fact that no diagnostic names the new seam); `apps/lines` and `launcher-api` both build. **NOT browser-verified** — `/fx` and the project's game are auth + Postgres + R2 gated, so the WebGL pixels are owner-owned (open item 2). **Engine change on `main` — reaches shipped games only via a runtime-bundle republish.** **SHIPPED 2026-09-04** — merged as `ca74c142` (#590); the shared `_runtime/lines` runtime now carries it (release `4337001`, the `engine(win)` merge that landed 20s behind it and contains it), so every online game on that runtime runs this engine. **Two deploy lessons worth keeping:** the auto-release's *Refresh the test server* step reported SUCCESS while all nine attempts returned 502 — by design, it never fails the job — and `games.invisiblewall.org` was fully down (`/` 502'd too), not mid-rehydrate; the bundle reached the games through the server's boot-time hydrate and the NEXT release's refresh, not through that step. So a green release is not proof: verify the SERVED bundle. The cheap check is a string literal that survives minification — here `grep -c "rigBoundContent] resolver threw"` against `https://games.invisiblewall.org/<game>/_app/immutable/bundle.*.js`, which is how this one was confirmed live.
- 2026-08-28 (fix 2) — **The Min / Max mins are stored ABSOLUTE, and all four thumbs share one axis.** Owner-reported after fix 1: "when I move the start and end MAX, the min also moves". Two causes, both in the presentation of an otherwise-correct model. (1) Each `min` slider was capped at ITS OWN `max`, so dragging the max **rescaled the min's track** — the min thumb slid from 45% to 25% of its groove while its value never changed. All four sliders now share the section's axis (`lo`..`hi`), and overshoot is clamped in `setCurveBound` where it belongs. (2) The floors were stored as RATIOS (`startMult`/`endMult`) and the absolute redisplayed as `max × ratio`, so every drag tick re-derived the min through a divide-then-multiply — invisible in the model tests, but a float smear in the number box and one more place for the two to couple. They are stored as the ABSOLUTE numbers the author typed now (`startMin`/`endMin`); the behavior derives its own ratio at init. Both legacy forms (`startMult`/`endMult` from fix 1, and the library's whole-curve `minMult` in the presets) are still read and migrate on first edit, so nothing already saved renders differently. Verified by simulating real drags tick-by-tick — an 86-tick max drag up and back leaves the min bit-identical. `tools/fx-spike/variation.ts` is at 121 assertions; the eleven other harnesses stay green. Still NOT browser-verified (auth-gated `/fx`).
- 2026-08-28 (fix) — **Min / Max: four bounds that are actually four bounds.** The first cut mapped the inspector's four boxes onto the library's THREE degrees of freedom (one whole-curve `minMult`) and derived the mode from the numbers. Owner-reported, both real: (1) on Scale, clicking a `min` made the sliders vanish and unticked the box — dragging a min to/above its max, or against a zero `End max`, pinned the ratio to 1, and `varied` was `minMult < 1`, so the mode switched ITSELF off; (2) on Movement, moving one end dragged the others, because `startMin`/`endMin` were both derived from that single shared ratio. Fixed at the root: `fxScale` + `fxSpeed` join `fxAlpha` in `engine-fx/src/behaviors.ts`, each mirroring its stock twin but carrying `startMult` **and** `endMult` — two independent floors, drawn per particle and interpolated across its life, so `t=0` lands in `[curve(0)·startMult, curve(0)]` and `t=1` in `[curve(1)·endMult, curve(1)]` independently. Multi-point curves keep their shape (the factor scales the whole list). `varied` is now keyed off the behavior TYPE, never the numbers, so only the toggle can turn the mode off; each `min` slider tops out at its own `max`; and dragging a `max` holds its own `min` at its ABSOLUTE value. A stock `minMult` (the presets, and anything authored before the split) is read as both floors and migrated on first edit, so nothing re-renders differently until it is touched. `fxSpeed` reproduces `SpeedBehavior`'s integration exactly, with one deliberate improvement: the launch direction is stored as a UNIT vector, so a curve starting at 0 cannot hit the stock `normalize()` divide-by-zero. Verified: `engine-fx` typecheck, launcher `tsc` clean over every FX module, `pixi-svelte` + launcher builds, and `tools/fx-spike/variation.ts` grown to ~110 assertions — including a regression block that reproduces BOTH reported bugs and closed-form checks of the new behaviors' particle output. The eleven other fx-spike harnesses stay green. Still NOT browser-verified (auth-gated `/fx`). **Engine change on `main` — reaches shipped games only via a runtime-bundle republish.**
- 2026-08-28 — **Per-particle Min / Max everywhere the library can express it, a colour overlay, spin accel + a rotation lock, flipbook speed/loop, and layer stack ops.** The inspector's biggest gap wasn't a missing knob, it was that a section VANISHED when its behavior was absent (`{#if alphaEnds}`) — so a layer without an alpha curve gave the author no way to add one. Every curve section now carries an **On** switch, and Alpha/Scale/Speed a **Min / Max** switch. The variation itself is the library's own model: `minMult` on `scale`/`moveSpeed` (a random multiplier in `[minMult, 1]` drawn once per particle and applied to the whole curve), so `min` writes the ratio and `max` writes the authored endpoint — and, unavoidably, **one ratio governs both ends of a curve**, which the UI says out loud rather than faking independent bands. `alpha` is the one curve the library gives no `minMult` and NOTHING randomises tint, so `engine-fx/src/behaviors.ts` adds exactly two custom behaviors — **`fxAlpha`** (the stock alpha config plus `minMult`; the two swap by TYPE alone, so variation-off configs stay 100% stock) and **`fxColorOverlay`** (a colour blended in at a per-particle intensity, running at order `Late` so it composes over `color`; it remembers the tint it last wrote, so with no colour behavior present it can't compound its own output into a runaway tint). They are import-free classes and `registerFxBehaviors(Emitter)` takes the class as an argument, keeping `engine-fx` PixiJS-free; the runtime registers in `<ParticleEmitter>` and all three launcher stages inherit it from the shared `effectEmitter.client.ts`. Also: `art.framerate`/`art.loop` (an EffectDoc schema addition — absent ⇒ the old match-life default, so every existing effect is byte-identical) threaded through `bindArt` at all four call sites; spin **accel** and a `noRotation` **angle lock** exposed; **▲▼ reorder / ⧉ duplicate / Copy-Paste-across-effects** in the Layers panel, with `FxStage` re-appending emitter containers in doc order each rebuild so a reorder actually restacks the preview (it only ever added them at creation). Verified: `engine-fx` typecheck, launcher `tsc` clean over every FX module, launcher build, and a new headless harness `tools/fx-spike/variation.ts` (`pnpm --filter fx-spike run variation`, 80 assertions) covering purity, the alpha↔fxAlpha swap, the ratio math, the two behaviors' actual particle output, `registerFxBehaviors`, flipbook binding, layer ops, and save→reopen through `normalizeEffectDoc`. All ten pre-existing fx-spike harnesses stay green. **NOT browser-verified** — `/fx` is auth + Postgres + R2 gated (open item 1). **Engine change on `main` — reaches shipped games only via a runtime-bundle republish.**
- 2026-08-27 — **A rig binding now carries draw depth + five modifiers, not just an effect and a bone.** `evtObj.fx` gained `slot` (draw at that slot's place in the skeleton draw order, via the reference Pixi runtime `addSlotObject`) plus `alpha` / `scale` / `delay` / `duration` / `speed`, all optional and all ABSENT by default so every rig baked before them is byte-identical. `readRigFxOverrides` in `engine-layout` is the single clamp the bake, the runtime registry and both live previews read through, and `rigFxExport.ts` now imports the binding type instead of hand-mirroring it. `duration` closes a real preview-vs-game divergence: `forceEmit` started emission and nothing ended it, so a continuous effect fired from a keyframe emitted forever in-game while the previews capped at ~1.5s. Guarded by `check:rig-fx-overrides` (mutation-verified). Detail + the owed in-game pixel check in [status/rigger](rigger.md).
- 2026-08-20 — **The Tier-B backdrop skeleton never loaded: `loadFxRig` fetched its atlas pages with `Assets.load`.** Pixi's resolver picks a loader by the URL's apparent EXTENSION and drops the query string first, so `/rig-viewer/file?dir=…&name=….webp` reads as extension-less — the load resolves to `null` and reading `.source` off it throws, aborting the skeleton. Exactly the trap the emitters' own page loading was fixed for in July (`/api/editor/asset?key=…`), in the one place that still called `Assets.load`; it now goes through the same `loadPageSource` (fetch → `createImageBitmap` → `ImageSource`). Surfaced via the admin boot-mark preview, which reuses this helper — full story + the live verification in [launcher.md](launcher.md).
- 2026-08-03 — **Preview↔runtime FX speed mismatch fixed — the `/fx` editor now plays effects at the EXACT game speed.** The in-game runtime (`ParticleEmitter.svelte`) advanced the emitter by `deltaMS * 0.00234` (~2.34× real seconds), but the `/fx` preview (`FxStage.svelte`) used `deltaMS / 1000` (1× real seconds) — so an effect ran ~2.34× faster in-game than the editor showed, the drift behind mis-timed authored delays. Both now advance through ONE shared scalar: new `packages/engine-fx/src/playback.ts` — `DEFAULT_EMIT_SPEED = 0.00234`, `emitterDeltaSeconds(deltaMS, emitSpeed?)`, and `emitterSecondsToWallMs(emitterSeconds, emitSpeed?)` (emitter-lifetime → true wall-clock ms; `1/0.00234 ≈ 427ms` per emitter-second). All three emitter-driving renderers now call `emitterDeltaSeconds` — the runtime `ParticleEmitter.svelte`, the `/fx` `FxStage.svelte`, and the shared Rigger/Symbols `fxOverlay.client.ts`; each preview's backdrop RIG stays on real seconds (a rig clip is wall-clock). **Effects now appear ~2.34× faster in the editor than before — that is the correct, game-matching speed, not a regression.** `emitterSecondsToWallMs` also backs Flow v2's new `showContainer.durationMs` pin (an FX node's contribution to a screen's duration). Verified: `engine-fx` typecheck clean + offline scalar math. NOT browser-verified (auth-gated `/fx`). **Engine change on `main` — reaches shipped games only via a runtime-bundle republish.**
- 2026-07-14 — `/symbols` + Rigger `fxOverlay` now apply the bone's full transform, matching the game ([detail in history](../history.md))
- 2026-07-14 — rig FX rides the bone's full transform (rotation + scale) via `followRotation`/`followScale`; published to `_runtime/lines` ([detail in history](../history.md))
- 2026-07-14 — fixed `RigBoneAttach` bone-follow drift in a scaled game (map world→parent-local) ([detail in history](../history.md))
- 2026-07-13 — live runtime bundle now ships FX (effects + rigFx), parity with the offline bake ([detail in history](../history.md))
- 2026-07-13 — rig FX render fixes: cross-talk firing + effect-ignored-rig-transform in `RiggedEffect` ([detail in history](../history.md))
- 2026-07-10 — rig-timeline DIRECT binding (pick an effect on a Rigger keyframe) + live particle preview in the Rigger ([detail in history](../history.md))
