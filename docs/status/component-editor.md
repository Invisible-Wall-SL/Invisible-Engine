# Invisible Component Editor — status

> Design: [docs/design/invisible-editor.md](../design/invisible-editor.md) (§8) · Guide: [docs/tools/component-editor.md](../tools/component-editor.md) · Agent: [`.claude/agents/invisible-components.md`](../../.claude/agents/invisible-components.md)
>
> Companion tool: [Scene Editor status](./editor.md) — since Rive plan Phase 4a (2026-10-13) this tool **is** the Scene Editor's Components side: `/editor` places instances on screens and authors the `ComponentDef`s on the same stage. This file keeps the component-authoring story; navigation between the two sides is in the editor status.

**One-line state:** Built, now the **Components side of `/editor`** (`/editor?view=components`; the old `/components` redirect route is removed) — authoring (instances/params/signals), per-project "This game's defaults" with version history, and multi-version def history are on `main`; since 2026-12-03 every placement draws the latest saved def (no pins). **Component timelines** (Animate mode on the Components side, Rive plan Phase 4b) are on `main`. The per-component **state machine** (Phase 5) is built: **5a** (2026-10-13, in review) adds `inputs` + `stateMachine` to the `ComponentDef`, folds `signals` into trigger inputs, and runs one interpreter per placed instance; **5b** (2026-10-13, in review, stacked on 5a) is the State Machine panel in Animate, the Inputs block and the stage preview — ⏳ not browser-verified.

## Current state
Authoring for **components** (prefabs), mounted inside `/editor` as its Components side (`routes/(app)/editor/ComponentWorkspace.svelte`) — launcher-native, full-page, SSR off, gated on the **`editor`** tool (the `componentEditor` registry entry is kept: its card opens `/editor?view=components`, doc slug `component-editor`, lease key `componentEditor`). `/editor?component=<id>` opens one component; the old `/components` route is a 307 redirect (`routes/(app)/components/+server.ts` via `$lib/componentLinks.ts`) that keeps every other query param. Storage, versioning and format are unchanged (`componentStorage.ts`). Components load for the active client/project (project shadows shared shadows built-in); **Save** always writes a project-scoped component: a shared or built-in draft saves as the project's copy under the same id (`componentSave.client.ts`); only **Promote to shared** writes `_shared/`.

Shipped capabilities on `main`:
- **✎ Rename** (2026-10-23, in review) — the project's own components rename from the list; the
  id and version stay, so no reference breaks and no pin is flagged. Detail under Recent changes.
- **⧉ Duplicate** (2026-10-23, in review) — any component in the list (project, shared, built-in)
  copies into a new project component with its own node ids, timelines and state machine, and
  this game's defaults baked in. Detail under Recent changes, 2026-10-23. A copy of a built-in
  **follows** it (2026-12-30, in review): it keeps gaining the built-in's new options, and a copy
  made before that is linked from the **Copy of** card. Detail under Recent changes, 2026-12-30.
- **Author a component** — create Blank (`UI`/`Overlay`/`Scenery`) or a pre-wired **Button** (pre-declares the `action` param); build the `root` element tree on the shared editor canvas (Text/Rect/atlas/rig/sheet regions), outline + properties reused from the Scene Editor. Opened from a screen in place: double-click a placed instance, **◇ Edit component in place**, **◇ Edit as component** on a container, or the left-pane Components list. A breadcrumb tracks nested defs edited in place (Esc goes up one level; nesting stops at `MAX_COMPONENT_DEPTH` via `canEnterNested` in `editor/componentWorkspace.ts`).
- **Declare the engine contract** (the "Component variables" block) — **Engine params** (curated catalog: bet/win/balance/…), **Your params** (custom author inputs: string/image/number/color/boolean, with per-param defaults, bound to a node's image/tint/text/font/size/colour), and **Signals** (the kind's engine signals, grouped by family, or any Flow cue name; declare-only, since cue fields are free text). **scoped by** names the param a placement's signal scope comes from (Phase 12a). Text nodes have an **Expose as params** shortcut.
- **Per-instance engine bindings** (Flow-driven-game Phase 6, 2026-06-30) — any placed instance can be made clickable (`action`) or lifecycle-gated (`visibleSource`) without the def declaring the param (shared `engineBindings.ts` + an "Engine bindings" tray in `EditorProperties`); UI for `visibleFor` / `screenAnchor` / custom-param `options`; and **per-instance signal rebinding** (`cueSignalOverrides` — override which engine signal drives a rig cue, e.g. `win` vs `bigWin`).
- **Button-state-driven rig animations** (2026-06-25) — `RigNode.stateAnimations` (hover/pressed/selected/disabled/spinning cascade), authored via "Plays on button state"; blank-default rig = a state-only overlay over a resting button image. A state can be ticked **play to end** (2026-11-30): its clip plays in full on every entry, even after the state ends.
- **Versioning** — a changed save bumps `version` AND keeps every historical `<id>.v<N>.json` snapshot, as the component's history: the top-bar **Version** dropdown, **Inspect** (read-only) and **Back to latest** browse them, and **↺ Restore this version** (2026-12-24) puts one back on the stage to save as a new version. A placement does NOT pin a version: since 2026-12-03 it always draws the latest saved def, in the Scene Editor, the bake and the game (owner decision; it reverses the 2026-06-05 pin-by-default rule, design §8.9). A placement's legacy `componentVersion` is ignored and dropped when the Scene Editor loads the doc. The one exact-version read left is the zone art's config pin (Salmons' `bridge#`, [arcade-prop-components](../design/arcade-prop-components.md) §6), shipped as the bundle's `componentVersions`.
- **Promote to shared** (2026-06-24) — holders of the `componentPublish` capability (admin by default) get a top-bar button writing a `_shared/editor-components/<id>.json` snapshot; enforced server-side. The kept draft stays project-scoped and still shadows the shared copy.
- **Skinnable coded parts** (2026-10-02, Hold and Win 12c, #1006). A coded part whose catalog entry
  declares a `skin` takes the author's own nodes inside it: the Pot, the Respin Counter, the Jackpot
  Tile, the Total Win Bar, the Letter Tile, the Wheel and the Cell Tile. Those nodes draw in place
  of the coded drawing, and the part keeps its behaviour. The Pot and the Wheel also take art params. The bar's
  **Edit inside ‹part› ›** edits the part's children, and the canvas previews the art and the
  children. A **(Hold and Win)** create type per part makes a project copy.
  Contract: [hold-and-win](hold-and-win.md) Decisions.
- **Expose a nested component's params on its parent** (2026-10-15, branch
  `claude/gifted-hawking-uv5utk`, in review, ⏳ not browser-verified). Inside a component, a
  nested instance's param can come from the open component: **⇡ Expose on ‹parent›** declares a
  copy on the parent, or the same picker takes it from an existing parent param of the same kind
  (`paramBindings['params.<key>']`). Each placement of the parent then sets it like any other param.
  Contract: design §13.2 item 4. Detail under Recent changes, 2026-10-15. The same **⇡** sits on a
  placed effect's exposed parameters (2026-10-16): see [status/fx](fx.md).
- **Segmented counters — Repeat (count)** (2026-10-20, branch `claude/component-repeat-segments`,
  in review, ⏳ not browser-verified). A repeater in count mode repeats a segment component N times,
  N bound to a game value (`respinsStart`, `freeSpinsTotal`); each segment gets `index` / `count` and
  the values the bar passes down, and its own state machine lights it. Built-in starter **Segmented
  Counter**. Detail under Recent changes, 2026-10-20; guide
  [§ Segmented counters](../tools/invisible-editor.md#segmented-counters--repeat-count).
- **Bind to value** (2026-10-02, Hold and Win Phase 12b) — a node's `valueBindings`: a number (a component param, an engine source, or the instance's own pot via `meter.{meter}.*`) mapped in → out onto a transform offset, a show/hide threshold, a fill reveal (sprite / flipbook / rect), a held clip frame, a rig animation scrub or a rig bone. Authored in the shared Properties section (`EditorValueBindings.svelte`) with a test-value scrub previewed on the canvas and overlays (`valuePreview.client.svelte.ts`). Guide §3b; contract in [hold-and-win](hold-and-win.md).
- **Listeners + events in the editor** (Rive plan Phase 6b, 2026-10-13, in review, ⏳ not browser-verified). Properties → **Listeners** for a selected node of the component (`EditorListeners.svelte`: rows "On [down/up/hover in/hover out/click] → [fire trigger | set input | toggle bool | raise event]", pickers fed by the def's inputs and events, ⚠ per node from `validateComponentEvents`), **Component variables → Events** below Inputs (`EditorEvents.svelte`: add; ✎ rename-as-replace — the page's dialog lists the listeners, states and timeline `event:` cues that raise it, the listeners and states follow, a cue does not; × remove — asks when something raises it, the raises stay and are flagged; payload fields typed int / number / ms / bool / text key, optional), the shared payload editor (`EditorRaisePayload.svelte`: a value, an input's current value, or a localization key), and in the **State machine** inspector **On enter → ＋ raise event**. The stage preview answers the pointer while the State machine tab is shown: `EditorCanvas` reports moves / presses / releases with the DEEPEST node under the pointer (a hit-test into containers) through `onStagePointer`, `$lib/timeline/listenerPreview.ts` (`StagePointer`, `listeningChain`) turns them into enter / leave / down / up / click deepest-first, and the game's own `ComponentEventDispatcher` runs them against the preview runner; `placeLayers` routes a timeline's `event:` cue to it while running; the inspector's **Events** log lists every raise (time, event, origin, payload). Pure edits in `$lib/timeline/listenerEdit.ts`: listener and on-enter ids are MINTED (`l_` / `e_` + 6 random chars) against the draft's and the last-saved def's ids, so a row this build cannot read (kept by the save, never seen by the client) is never shadowed; event ids are author names. Everything is the draft — the existing component save (`check:component-links` still 71) — and read-only while Inspecting. Gate: `pnpm --filter launcher-api check:component-listeners-events-editor` (64). UI: [guide](../tools/invisible-editor.md#listeners-and-events).
- **Listeners + events in the format and the runtime** (Rive plan Phase 6a, 2026-10-13, on `main` as #1186). `ComponentDef.events` (`{id, payload?: ParamDecl[], note?}` — Flow's own `ParamDecl`), a node's `on: NodeListener[]` (`{id, event: down|up|enter|leave|click, action: fire|set|toggle|raise}`) and a state's `onEnter: SmEnterAction[]` (a raise with an `id`). Per placed instance, `ComponentEventDispatcher` (`engine-layout/componentEvents.ts`, pure): a listening node is wrapped in a hit surface (`LayoutNodeView`, only when it has listeners), its listeners fire the instance's triggers on its own bus and set its runner's inputs; an event raised by a listener, a state being entered or an `event:<id>` timeline cue leaves on the Flow press road (`getFlowPress()(instanceNodeId, eventId, payload, 'event')`), so Phase 7 only adds the pins; the game plays no press sound for it. A press target with listeners keeps its press (both fire). Raises go through one ordered queue per instance, drained after the current work (never mid-mount, nothing after destroy); a raised event has its own namespace on the road (it never runs a press or `action` pin of the same name — event pins are Phase 7's). Payload `{ key }`s are localization keys (source-as-key) and the harvest collects them. An older build's save keeps newer listener / `onEnter` / payload rows (#1185's rule). The interface (`componentInterface`) lists `events`; `validateComponentEvents` gives the editor its issues; the normalizer keeps the three blocks and drops malformed listeners whole. No listener and no event ⇒ no dispatcher, no context, no wrapper (parity). Format, semantics and the event-id/input-id decision: plan §5 and §6.1. Gate: `pnpm --filter launcher-api check:component-listeners-events` (100 checks, incl. real headless Pixi hit-testing, the raise queue's order and destroy guard, and the game's real resolver keeping events apart from presses); `check:save-keeps-unknown-blocks` has a 6a section; `check:doc-readers-unknown-fields` §13 covers the new blocks.
- **The State Machine panel** (Rive plan Phase 5b, 2026-10-13, in review, ⏳ not browser-verified). Animate on a component now has two tabs under the stage, **Timeline** and **State machine** (`ComponentWorkspace.svelte` `animateTab`; both panels stay mounted, hidden, so an unsaved timeline survives the switch). `EditorStateMachinePanel.svelte`: a layers tab strip (＋ Layer, Rename, 🗑), ＋ State (a picker over the component's timelines — `componentTimelinesOf` of `/api/cinematics/list`), the layer's graph on `@xyflow/svelte` (`SmGraphNode.svelte`: Entry / Any / Exit pills and state cards named after their timeline — `layerGraph` in `$lib/timeline/stateMachineEdit.ts`), wires → transitions (`connect`: from Entry sets the entry), an inspector for the selected transition (conditions with per-kind ops, exit time, blend) or state (name, timeline, speed, loop, Open timeline, Set as entry), a ⚠ pill over `validateStateMachine`, and **Preview inputs** (trigger buttons, bool switches, number fields) driving the game's `ComponentStateMachineRunner` on a rAF clock; its layers are placed on the game's own `ComponentTimelinePlayer` (`$lib/timeline/stateMachinePreview.ts`) whose samples go to the stage through the Timeline panel's preview seam (`setTimelinePreview`, under the panel's own owner), the active state lights its card and tab, a fired transition flashes its arrow. Double-clicking a card (or **Open timeline**) opens the Timeline tab on that timeline (`EditorTimelinePanel` `openRequest`). The machine lives on the draft (`def.stateMachine`, `def.inputs`): it saves with the component through the existing save (ETag, project pin, `scopeMismatch`, versions, History — `check:component-links` still 71, no new write), and Animate stays disabled while Inspecting. Card and pseudo-node positions save as `SmState.pos` / `SmLayer.pseudoPos` (runtime-ignored; the normalizer keeps them). **Component variables → Inputs** (`EditorProperties.svelte`, was *Signals*): the trigger rows are the declared signals (**+ Add trigger** is the old catalog picker, untouched), bool / number rows are added from a name + kind row, each with a default (a number also a **from** engine value source); ✎ renames an input everywhere it is read (the dialog says what fires the old name — rename is delete + add of the wire contract), × removes it, asking first when a transition reads it: the conditions stay, fail closed in game and show ⚠ `condition-input-unknown` until fixed (never widened); inputs are read-only while Inspecting (`stateMachineEdit.ts`: `addInput` / `removeInput` / `renameInput` / `setInputDefault` / `setInputSource`). The stage preview runs the game's own `ComponentStateMachineRunner` AND `ComponentTimelinePlayer` (`stateMachinePreview.ts`: `previewPlayer`, `placeLayers` — a `signal:` cue a state timeline crosses fires the runner's trigger — `playerDrives`), `enter` fires on ▶ Run and ↺ Reset, the rAF loop sleeps at rest and never resumes after stop/unmount; the graph answers Delete only while its tab is shown, drops its selection when hidden and resets (selection, layer tab, preview inputs) when another component opens; a new layer/state/transition never reuses an id the saved def had (`stateMachineIds`), for the keep-unknown-fields save. Gate: `pnpm --filter launcher-api check:component-state-machine-editor` (42 checks: the edits, the inputs list, reserved ids, the graph, the preview on the real player — blend, `signal:` cue routing, a missing timeline — positions saved, the panel's delete/selection/reset guards). UI: [guide](../tools/invisible-editor.md#the-state-machine).
- **Inputs + state machine in the format** (Rive plan Phase 5a, 2026-10-13, in review — the normalizer and runtime). `ComponentDef.inputs` (`{id, kind: bool|number|trigger, default?, source?, note?}`, kinds in the exported `COMPONENT_INPUT_KINDS`) and `ComponentDef.stateMachine` (`layers[] → {id, entry, states[{id, timeline, speed?, loop?}], transitions[{id, from, to, conditions?, exitTime?, blend?}]}`; `any`/`exit` reserved) are additive and versioned with the def. **Signals fold into trigger inputs** (plan §12 #4): `componentInputs(def)` / `componentTriggers(def)` in `engine-layout/componentInterface.ts` is the one reader — the Signals block, the Animate **Plays on** picker (`componentTimelineSignals`), Flow's projection of declared signals (`flowV2Projection.ts`) and the runtime all read through it; a def with only `signals` yields the same triggers, and nothing is migrated (`signals` stays readable). Saving keeps both blocks and drops malformed rows (`normalizeComponent`: an input of an unknown kind; a transition with a condition this build cannot read is dropped whole, never widened; `check:doc-readers-unknown-fields` §13 proves unknown extras are ignored). Toggling a signal off in the Signals block also removes a trigger input of that id. Runtime, semantics and gate: [cinematic status](cinematic.md) and the plan's §5.
- **Component timelines — Animate mode** (Rive plan Phase 4b, 2026-10-13, ⏳ not browser-verified). A **Design | Animate** toggle in the editor bar (`ComponentWorkspace.svelte`); Animate mounts the screens' `EditorTimelinePanel.svelte` with a `component` host. A timeline is a cinematic with `host: {kind:'component', componentId}` (id `c_<component>_<name>`), saved through `/api/cinematics/*`. The panel adds **Plays on** (`playOn`: `enter`, the def's declared signals, rig cues' `completeSignal`s, ✎ any name — `componentTimelineSignals` in `$lib/timeline/screenTimeline.ts`), **Also on** (`playOnComponents`) and a ⚠ issues pill (`validateNodeActors` on the def and every reused-on component, plus "no Plays on"). The canvas only selects in Animate; Animate is disabled while Inspecting a version; the panel stays mounted (hidden) and saves an unsaved timeline when the host changes. Runtime, format and access: [cinematic status](cinematic.md). UI: [guide](../tools/invisible-editor.md#animate-a-component).
- **"This game's defaults"** (2026-09-17, design Phase B3) — a second panel under *Component variables* setting the open def's params for the ACTIVE PROJECT only, stored in the §13.3 sidecar (`editor/<project>/component-defaults/<id>.json`) so a SHARED def can look different per game without being forked. Lists every `!engineProvided` param with the instance panel's widgets; empty = inherit (the key stays absent, `×` restores it); its own `SaveState` + **Save for this game** + conflict badge, separate from the def's versioned save. Each save backs up the version it replaces (newest 20 per component, under `component-defaults-backups/`); **History…** beside it opens the shared version-history modal (#857). Both editor canvases resolve it (see [editor status](./editor.md)).

## Open items / next
1. **Behaviour layer — per [rive-style-editor.md](../design/rive-style-editor.md)** (approved 2026-10-13; it supersedes the `BehaviorTrack`/`TweenStep` design in invisible-editor §8.5–8.7). Phase 4a (components in place) and Phase 4b (component timelines) are on `main`; Phase 5a (the state-machine format + runtime) and 5b (the State Machine panel) are on `main`; Phase 6a (listeners + events: format, runtime, validation, normalizer) is on `main`; 6b (the editor: Listeners, Events, On enter, the pointer preview and Events log) is in review; **next is Phase 7** (Flow instance nodes: the event pins — with their own pin id form, not the press pins' `containerEventDeclId`, plan §6.2). Open from 5b: the preview samples a state's timeline as last saved (an unsaved Timeline-tab edit shows after Save); conditions pick inputs by id (no picker for engine value sources yet — the **from** field is typed). Open from 4b: a component's own timelines are still project-scoped; since Phase 9d a timeline can be promoted to the shared library and placed on any component as a link, and the panel keys text, visibility and cues (see [editor status](editor.md) 2026-10-20, 9d). Anything needing branching/RGS math/stateful logic stays a coded `mount`.
2. **Nesting depth capped at 4** (`MAX_COMPONENT_DEPTH`, cycle-guarded; 2 until 2026-10-23, when a counter inside a component needed 3; 3 until 2026-12-30, when a Dial Roll in a dial, in a row, in a reel frame needed 4) — widen only when a game needs it. A nested instance, like a placed one, draws the latest def (no pins since 2026-12-03).
3. **Authoring gaps** — undo / redo covers the draft since 2026-12-24; no autosave (unsaved drafts are in-memory only, discarded on close with a warning; "This game's defaults" is a second, separate manual save); authoring a SHARED component as its only copy, and a promote-from-Library-row affordance, are not built.
4. **A per-project default only reaches a built game on its next publish/bake** — the bundle carries the map, so changing a default in the tool does not retroactively change an already-published game.
5. **A scale value binding back at rest leaves the node at its last scale** — `foldBoundTransform`
   (`engine-layout/src/lib/valueBindings.ts`) returns the node's own `scale` (`undefined` when the
   def sets none) once a `scale` binding's output is back at 1, and the Pixi container keeps the
   scale it last had, so a node lifted by a binding never comes back down without a remount. Fix
   in the fold or `LayoutNodeView` (an absent scale draws 1), under the current-games harness. The
   card table works around it today (a board unit's drag does not lift):
   [game-families](game-families.md) open item 0c.

## Blocked (owner / external)
- **⏳ Browser-verify Copy of** (auth-gated, owner): (a) Components side → open your HUD Readout
  copy for Getting Hot. Properties shows a **Copy of** card above Component variables, reading
  *— none —*, with a button **Follow HUD Readout · N new options**. Click it: the select reads
  *HUD Readout*, the header says *Following HUD Readout …*, and the draft is unsaved. (b) Select
  the copy's **Caption** or **Value** part: a **Text** section lists its twelve options (auto-fit
  font to box, box width, …). (c) `Ctrl+Z` takes the link and the options away again; redo, then
  **Save component**. Reload: the card still reads *HUD Readout*. (d) On a screen, select a placed
  instance of the copy: Params shows the **Caption** and **Value** groups. Tick **auto-fit font to
  box** under Value: the amount shrinks to stay inside the background, on the stage and, after a
  publish, in the game. (e) ⧉ Duplicate the built-in **Text Box**: the new copy's card already
  reads *Text Box*. (f) **Inspect** an older version: the card is disabled. (g) A component you
  built yourself shows the card with *— none —* and no Follow button, and looks and plays as before.
- **⏳ Browser-verify `featureWorth`** (auth-gated, owner): in a Hold and Win project, give the
  TOTAL WIN component a number input **from** `featureWorth` with tier transitions (≥ 1000 → medium
  …). Play a feature: the tier steps up during the respins, not only at the end tally. Check that
  **Bind to value → Hold and Win** lists *Feature worth*.
- **⏳ Browser-verify segmented counters** (auth-gated, owner): (a) Components side → Library →
  create from **Segmented Counter**: the stage shows three segments 1 2 3; Properties → **Repeat
  (count)** → **Pass to each segment** → `value` test slider at 1 lights only segment 1, at 3 all
  three; **preview count** 5 draws five. (b) Open **Counter Segment** → Animate → State machine: ▶ Run,
  set `value` under the inputs: Lit / Unlit follow `value >= {index}`. (c) Re-skin: set `litImage` /
  `unlitImage` (or the colours) on your copy; set first / last variants to end-cap segments; the stage
  follows. (d) Place the bar on the Hold and Win screen (respins) and a copy with `countSource =
  freeSpinsTotal`, `valueSource = freeSpinsLeft` on the free-spin screen; publish and play: the
  segment count follows the award (a retrigger adds segments), and segments go dark as spins are
  used. (e) Every other screen and game looks and plays as before.
- **⏳ Browser-verify param forwarding** (auth-gated, owner): (a) open your Pot Meter copy →
  **Edit inside Pot ›**, select a firecracker: Properties → Component instance → Params shows a
  **⇡** picker beside each param. Pick **Expose on ‹Pot›** for `lightAt`: the row now reads
  `⇡ from ‹Pot› · lightAt`, and Component variables lists `lightAt` with the piece's value as its
  default. Do it on a second piece: it gets `lightAt_2`. (b) **🔥 Light order**: the exposed
  params' defaults are renumbered under Component variables, and the pieces' own values stay as
  they were. (c) On a third piece pick an existing param under **Take from
  ‹Pot›'s** (`pieceArt` shared by several pieces, say), then × it: the row gets its own value
  back and the parent param stays. (d) Expose an image or rig param: the canvas, and the rig
  layer, show the parent's default. (e) **Save**, then on the Pots screen select a pot: its
  Params list `lightAt`, `lightAt_2`, …; change one and the canvas and the game follow, while the
  other pots stay as they were. (f) **Inspect** an older version: the **⇡** pickers and × are
  disabled. (g) Publish and play: each pot lights its pieces at its own thresholds, and a
  project with no forwards looks and plays as before.
- **⏳ Browser-verify Phase 6b** (auth-gated, owner): (a) open a component with a trigger input
  (say `win`) → Properties → **Component variables → Events**: add `pressed`, open it, add a payload
  field `amount` (int); ✎ rename it to `tapped` and back (the dialog lists what raises it). (b)
  select a node (a button sprite) → **Listeners → + Listener**: set **On click → raise event →
  pressed**, fill `amount` = 5; add **On hover in → set input** on a bool. (c) **Animate → State
  machine**: on a state's inspector, **On enter → ＋ raise event** `pressed`. (d) hover and click
  the button on the stage: the **Events** log lists `listener pressed amount=5`; **▶ Run** logs the
  entry state's raise; an **On click → fire trigger win** listener moves the machine. Switch to
  the Timeline tab and back: the stage no longer reacts while hidden; Delete / Backspace in the
  Timeline tab deletes nothing in the graph. (e) × the event: the dialog warns, the listener row
  shows ⚠, nothing is dropped. (f) **Save**, reload: listeners, events and On enter are back;
  **Inspect** an older version: every new control is disabled. (g) Place the component on a screen,
  publish, play: the button reacts (hover / click) and nothing else on screen changed.
- **⏳ Browser-verify Phase 4a** (auth-gated, owner): the home card and an `/editor?component=X&project=P` link land on the right component; double-click a placed instance on a screen opens it with `‹screen› › ‹name›` crumbs and Esc returns to that screen; a nested instance opens one level in and a third level is refused with the message; Esc clears a selection before leaving; leaving a dirty draft or dirty game defaults asks; Save / Save on top / Promote / version Inspect / This game's defaults + History still work; the screens' unsaved edits survive a round trip; reload on `/editor?component=<id>` reopens it.
- **⏳ Browser-verify Phase 5b** (auth-gated, owner): (a) open a component → **Animate** → the **State machine** tab; with two saved timelines (say *Idle* and *Win*), **＋ State** each: the first card shows the ● entry dot; drag a wire Idle → Win, click the arrow: add a condition on a trigger (declare `win` first under Properties → Inputs → **+ Add trigger**), set exit time 1 on a Win → Idle arrow; **▶ Run**, press **▸ win** under Preview inputs: the stage plays Win, the arrow flashes, the tab shows the state, Idle resumes when Win ends. (b) **＋ Layer**, a second layer keying another node: both run. (c) Double-click a card: the Timeline tab opens on that timeline; switch back: the graph is as left. (d) Properties → Inputs: add a bool and a number, set defaults; ✎ rename the trigger a condition reads: the condition follows; × on it warns. (e) **Save** (the editor bar), reload, reopen: the graph, positions and inputs are back; Inspect an older version: the tab is disabled with the rest of Animate. (f) Place the component on a screen, publish, play: the machine runs per instance; a `playOn: enter` pop-in on the same node shows first, then idle takes over.
- **⏳ Browser-verify Phase 4b** (auth-gated, owner): (a) open a component → **Animate** → ＋ New; **Plays on** defaults to `enter`; select a named node, key it at two times, ▶ previews; an unnamed / duplicate-named node shows the refusal; Save, reload, reopen. (b) Place two instances of it on one screen, publish and play the game: both play when they appear and hold the last frame. (c) A component **scoped by** a param with a timeline on a scoped signal: firing it for one scope plays only that instance. (d) **Also on** another component with the same node names: its instances play it too; a missing name shows in the ⚠ pill. (e) Animate is disabled while Inspecting a version; double-click/drag/Delete do nothing in Animate; Design behaves as before afterwards. (f) A user with `editor` but not `rigger` can list/open/save component timelines but never sees a rig cinematic; component timelines are absent from `/flow-v2`'s playCinematic picker.
- **Live-verify** — component render paths (state animations, version resolution, instance rebinding) build clean and type-check but are largely not browser-verified on the auth-gated canvas; owner confirms live.

## Recent changes
- 2026-12-30 — **A copy of a built-in keeps getting the built-in's new options** (branch
  `claude/project-thread-iolfzb`, in review, ⏳ not browser-verified; owner report: a ⧉ Duplicate
  of the HUD Readout made for Getting Hot did not show the Caption / Value text options added
  since, so its text could not be made to fit its box).
  - **Cause.** `mergeBuiltinCodedParams` gives a stored snapshot its built-in's later params and
    node `paramBindings`, matched by def id and node id. A ⧉ Duplicate has a new def id and fresh
    node ids and recorded nothing about its source, so the merge never reached it.
  - **The link.** `ComponentDef.copiedFrom = { id, nodes? }` (`engine-layout` `types.ts`): the
    built-in a copy descends from, and copy node id → that built-in's node id. ⧉ Duplicate
    records it (`copyLinkForDuplicate`, `componentCopy.ts`): for a source under a built-in's id
    (the built-in, or a project / shared snapshot of it), and handed on with the node map composed
    for a copy of a copy. A copy of an authored component records nothing.
  - **The merge.** `mergeBuiltinCodedParams` finds the coded twin by the def's id, else by
    `copiedFrom.id` (`codedTwinOf`). For a copy the node bindings go through `copiedFrom.nodes`,
    and no `standsFor` is added (a Duplicate already cloned the source's). Still additive, author
    wins, the same reference when nothing is missing, resolve-time only. A def with no link, or a
    link naming an id this build has no built-in for, resolves exactly as stored. The
    current-games harness (`republish.mjs`) gets the same rule in a PR of its own, since its
    verdict refuses a PR that edits the harness; until then it bakes a linked copy as stored.
  - **Copies made before the link.** Properties shows a **Copy of** card
    (`editor/EditorCopyOf.svelte`) for a project component under its own id: a select of the
    built-ins, and, when the component has no link and one built-in is clearly its original
    (`guessCopiedFrom`: it binds at least one coded part, every part it binds is in that built-in,
    and that built-in alone shares the most param keys), a one-click **Follow ‹name› · N new
    options**. Choosing sets the link on the draft with the options merged in (`followBuiltin`;
    nodes paired by `pairCopyNodes`: roots, then a coded part bound once on each side, then kind +
    label unique on each side), as one undoable edit that **Save component** stores. *— none —*
    stops following and keeps what was added. Disabled in Inspect, in Animate, without the lease
    and when writes are blocked.
  - **Storage.** `normalizeComponent` keeps the link (`normalizeCopiedFrom`): an id is required,
    a def naming itself and node entries for nodes the def no longer has are dropped. The bake
    ships the field as part of the def; the runtime does not read it.
  - **Limits.** Only a copy of a BUILT-IN follows, and only additively (new params and their
    bindings). A copy of a project or shared authored component does not pick up its original's
    later edits; that needs a three-way update. A param the author deleted from a linked copy
    comes back, as it does on a snapshot under a built-in's id. The guess was checked on fixtures,
    not on the owner's stored copy: if its parts were replaced by plain nodes there is no Follow
    button, and the select still links it.
  - **Gates.** `packages/engine-layout/scripts/test-component-copy.mjs` (38 assertions),
    `check:component-duplicate` section 9 (74 checks). Run with `check:component-rename`, `check:save-keeps-unknown-blocks`,
    `pnpm check:svelte --only apps/launcher-api,packages/engine-layout`, eslint, prettier.

- **2026-12-30 — Copy, cut, paste and duplicate** (owner request; branch
  `claude/project-thread-86mxvj`, in review). `Ctrl/⌘+C / X / V / D` on the selected nodes, and Copy /
  Paste in the Outline's row menu, as the Screens side has. The rules are pure, in
  `$lib/editor/nodeClipboard.ts`; the workspace holds one clipboard, kept across components.
  A copy gets fresh ids and free names (`Title 2`: a timeline finds its node by name, and Animate
  refuses a shared one), and Align Targets inside the selection follow. Cut and pasted back, a node
  keeps its id, because placements key overrides by it. Copies land after the selected node, never
  in a locked container; engine-bound nodes stay at the top level. In another component the bound
  params come along (shared when identical, renamed when a different one has the key); missing inputs
  and events are named in the bar, not added, because a first event changes how cues route. Pasting a
  component inside itself is refused. Gate: `check:node-clipboard` (13). Checked in headless Chromium
  on a throwaway page mounting the real workspace with the API stubbed: every key, undo, redo, the
  menu, across two components, the refusal, off in Animate. ⏳ Not tried in the signed-in editor.
  Not covered: copying between the Screens side and a component (two clipboards), and a copied
  node's animation.

