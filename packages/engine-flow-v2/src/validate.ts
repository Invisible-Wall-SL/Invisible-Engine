/**
 * Invisible Flow v2 — the FlowDoc validator (schema §1–§7). A PURE pass over the graph +
 * the template vocabulary + the function library, returning a typed, structured issue
 * list. It never mutates and never throws; the editor lists + focuses each issue.
 *
 * Each check has a stable `code` string (so the UI + tests can key off it):
 *  - `ref-unresolved`      — a node's `ref` (event/action/cue/container/function) is unknown.
 *  - `rules-only-in-rgs`   — an action only a rules-decided game may call (`boardResolve`,
 *                            `boardRefill`, `boardShuffle`), in a game the RGS decides: `withOutcome`
 *                            dropped it from the vocabulary. Reported INSTEAD of `ref-unresolved`.
 *  - `exec-in-fanin`       — an exec-in has >1 incoming exec edge (§2: at most one predecessor).
 *  - `data-in-fanin`       — a data-in has >1 incoming data edge (§2: at most one source).
 *  - `entry-has-exec-in`   — an `event` node has an incoming exec edge (§3: entry points have none).
 *  - `edge-endpoint`       — an edge names a node/pin that doesn't exist, or wrong kind/dir.
 *  - `type-mismatch`       — a data edge whose source type isn't `assignable` to the target (§1).
 *  - `unfilled-data-in`    — a data-in with neither an incoming edge nor a valid `DataSource`.
 *  - `data-in-shadowed`    — a data-in fed by BOTH an edge and a literal/accessor source. The edge
 *                            wins at runtime (`resolveDataIn` reads it first), so the stored source
 *                            is silently dead — a warning, not an error (the graph still runs).
 *  - `signal-cross-event`  — a `gameSignals` data-out wired into a node that never runs on THAT
 *                            event's exec chain. `resolveDataOut` reads a signal pin as
 *                            `scope.trigger[<field>]` — the FIRING event's payload, whatever pin the
 *                            wire was dragged from — so it resolves to `undefined` on every dispatch
 *                            that reaches the target. Only the graph knows which chain a node sits
 *                            on, so the runtime cannot catch this.
 *  - `literal-type`        — a `literal` DataSource whose value doesn't match the pin type.
 *  - `accessor-unresolved` — an `accessor` DataSource that doesn't resolve in scope.
 *  - `fn-requires`         — a `functionCall` whose target's `requires` isn't satisfied by the
 *                            doc's `templateId` vocabulary.
 *  - `entry-outside-body`  — a `functionEntry`/`functionResult` in the TOP-LEVEL `FlowDoc.graph`
 *                            (§5: those two kinds live ONLY inside a `FunctionDef.body`).
 *  - `fn-body-entry`       — a `FunctionDef.body` lacks exactly one `functionEntry` referencing it.
 *  - `fn-body-result`      — a `FunctionDef.body` lacks exactly one `functionResult` referencing it.
 *  - `duplicate-id`        — a node id is used more than once across the graph + its group bodies. A
 *                            group body keeps its ids and `flattenGroups` inlines them, so a collision
 *                            would make two nodes share an id after flatten (the runtime indexes BY id,
 *                            so they collapse and edges cross-wire). Flatten now re-namespaces it safely,
 *                            but the collision is a data smell the id minter should never produce.
 *  - `text-message-empty`  — a `textMessage` node whose `text` is blank: it renders nothing and
 *                            harvests no localization key (a warning — the graph still runs).
 *  - `cinematic-await-loop`  — a `playCinematic` that BOTH loops and awaits completion: it can
 *                            never resume, so the round hangs (an ERROR, not a warning).
 *  - `cinematic-missing-ref` — a `playCinematic` naming no cinematic (a warning — it is inert).
 *  - `hold-without-release`  — a `showContainer{awaitComplete}` whose container can never be
 *                            completed: no tap surface on its scene, no `hideContainer` that can
 *                            still run while the chain is held, no `complete:<id>` entry. The round
 *                            hangs forever (an ERROR, the `cinematic-await-loop` failure mode).
 *  - `tap-without-hold`      — the mirror: a container whose scene HAS a tap-to-continue overlay, but
 *                            no `showContainer{awaitComplete}` and no `complete:<id>` entry waits for
 *                            it. INFO, not a warning — the tap still emits its `tapSignal` and the
 *                            once-per-session `tapToStart`, so it is a hint, not a defect.
 *  - `startup-tap-surface`   — a screen shown at start-up and never hidden whose scene carries a tap
 *                            surface armed on mount: it covers the idle game and blocks Space (an
 *                            ERROR; `startupTapIssues` in `startupScreens.ts`, which the editor and
 *                            the publish gate add).
 *  - `text-message-value`  — a `{name}` in a message's text that is no live value, or one this kind of
 *                            game never has: it prints as written, or stays at zero. (A WARNING.)
 *  - `text-message-gate`   — a message visible in a Hold and Win moment in a game without one. (A
 *                            WARNING.)
 *  - `text-message-unreachable` — a `textMessage` with NO state-gate (`visibleWhile` unset/`'none'`)
 *                            AND no incoming `show` exec edge: nothing can ever make it appear.
 *  - `mode-unset`          — a `modeTrigger` / `enterMode` naming no mode, or a mode section whose
 *                            id is not a mode id (an ERROR: it can never fire / enters nothing).
 *  - `mode-entry-scope`    — a mode entry in a section that never runs it: a `modeTrigger` for mode
 *                            B inside mode A's section, or `allModesFinished` inside any mode section
 *                            but `basegame` (a WARNING — the graph runs, the entry is dead).
 *  - `container-scene-missing` — a show/hide of a container whose scene the layout no longer has
 *                            (`containersMissingScene`): nothing draws for it, and a hold on it never
 *                            releases. A WARNING, so an author mid-edit can still publish; judged only
 *                            when the caller projects the layout's scene ids in.
 *  - `symbol-not-in-play`  — a `SymbolName` literal (a data-in, a list element or a branch-guard
 *                            operand) naming a symbol the project's Game Config no longer has in play.
 *                            Kept as authored, never rewritten. A WARNING, judged only when the
 *                            vocabulary carries the project's symbols (`withSymbols`): an empty
 *                            `SymbolName` means they are unknown.
 *  - `respin-event-off-board` — a respin feature event handled in a mode tab that is not a respin
 *                            mode's, where it never fires (a WARNING; `respinTabIssues` in
 *                            `reference/addOns.ts`, which the editor and the publish gate add).
 *  - `spins-hold-scene-missing` — a spins mode's tab holds the round on a screen the layout lacks, so
 *                            its free spins never continue (an ERROR; `spinsTabIssues`, beside it).
 *  - `spins-counter-unswapped` — a spins mode's tab in a flow that drives the screens never takes the
 *                            base free-spin counter down, so both counters draw (a WARNING; same).
 *  - `instance-missing`    — a `componentInstance` / `waitForState` node names an instance that is
 *                            not placed (with a name) on that screen, or whose component def or exact
 *                            pinned version cannot be resolved (an ERROR: the node reaches nothing).
 *  - `instance-pin-missing` — a wire or a stored source to an input, event or value the instance's
 *                            pinned interface no longer has, or a wait on a layer it lacks (an ERROR;
 *                            §6.3: the pins follow the component, so a removed input breaks the wire).
 *  - `instance-state-unknown` — a `waitForState` naming a state its layer never enters (an ERROR:
 *                            the wait would never resolve).
 *  - `instance-text-key`   — a literal fed to a `text` input that is not a localization key (no
 *                            letter) — plan §8: a text input carries a key, never free text.
 *  - `instance-text-wire`  — a `text` input fed by a wire from a pin that is not a harvested key
 *                            source (an instance event's payload field is; a compute string or a
 *                            game-signal value is not), so the text would bypass localization
 *                            (a WARNING: the wire runs, untranslated).
 *  - `instance-event-duplicate` — two nodes naming the same instance both wire the same event pin:
 *                            the runtime runs the first wire only, so the second is dead (an ERROR).
 *                            Every instance check runs only when the caller projects the instances
 *                            in (`PinContext.instances`); absent ⇒ unknown layout ⇒ never guess.
 *  - `spawn-layer-unknown` / `spawn-not-spawnable` / `spawn-cell-free` / `spawn-handle-unfed` — the spawn checks
 *                            (`spawnValidate.ts`, game-families §3.3), judged only when the caller
 *                            projects the spawn layers in (`PinContext.spawnLayers`).
 *  - `guard-type-mismatch` — a branch guard row tests a `bool`/`string`/enum read of KNOWN type
 *                            (an `$engine` value, a `$trigger` field of the chain's event) with
 *                            `eq`/`ne` against a literal of another kind (`guardLiteralMismatch`).
 *                            Both are strict `===` at runtime, so the row is constant (a WARNING).
 *
 * GAME MODES (`docs/design/hold-and-win.md` §4.5): `FlowDoc.modes` sections are each validated like
 * the global graph, and an issue found in one carries that section's `mode`. Node ids are unique
 * across ALL sections, so the editor's jump-to-node is never ambiguous.
 *
 * The checks mirror the schema's rules; a flagged doc is still structurally a FlowDoc — the
 * issues are an authoring aid + the connect-time gate, not a runtime crash.
 */

import { flattenGroups } from './collapse';
import {
	SCREEN_TRANSITION_ACTION,
	WAIT_FOR_SCREEN_TRANSITION_ACTION,
} from './screenTransitionActions';
import { containersMissingScene } from './containerScenes';
import {
	instanceEventFieldOf,
	instanceEventOf,
	instanceInputOf,
	instanceInputPin,
	instanceTriggerOf,
	instanceValueOf,
	isLocalizationKey,
} from './instanceNodes';
import { isRulesOnlyInRgs } from './reference/outcome';
import { flowGraphs } from './runtime';
import { dataSourceType, type PinContext } from './pins';
import { deriveGraphPins } from './scope';
import { INSTANCE_HANDLE_FIELDS, instanceHandleField } from './spawnNodes';
import { spawnNodeIssues } from './spawnValidate';
import {
	guardLiteralMismatch,
	instanceEventOwner,
	triggerOwners,
	type TypedRead,
} from './triggers';
import { SYMBOL_ENUM, symbolsOf } from './symbols';
import { isRespinMessageGate, TEXT_MESSAGE_VALUES, textMessageTokens } from './textMessage';
import { assignable } from './types-check';
import { STATE_ENTRY_KINDS, variableDeclIssues, variableNodeIssues } from './variableValidate';
import { docVariables } from './variables';
import type {
	ContainerEventDecl,
	DataEdge,
	DataSource,
	FlowDoc,
	FlowInstanceDecl,
	FunctionDef,
	FunctionLibraryDoc,
	Node,
	Pin,
	PinDir,
	PinKind,
	PinPath,
	TemplateVocabulary,
	TypeRef,
	VocabRequirement,
} from './types';

/** The stable issue codes. Exhaustive union so callers can switch on it safely. */
export type FlowIssueCode =
	| 'ref-unresolved'
	| 'exec-in-fanin'
	| 'exec-out-fanout'
	| 'data-in-fanin'
	| 'entry-has-exec-in'
	| 'edge-endpoint'
	| 'type-mismatch'
	| 'unfilled-data-in'
	| 'data-in-shadowed'
	| 'signal-cross-event'
	| 'literal-type'
	| 'accessor-unresolved'
	| 'fn-requires'
	| 'entry-outside-body'
	| 'fn-body-entry'
	| 'fn-body-result'
	| 'duplicate-id'
	| 'text-message-empty'
	| 'text-message-unreachable'
	| 'text-message-value'
	| 'text-message-gate'
	| 'cinematic-await-loop'
	| 'cinematic-missing-ref'
	| 'hold-without-release'
	| 'tap-without-hold'
	| 'startup-tap-surface'
	| 'mode-unset'
	| 'mode-entry-scope'
	| 'container-scene-missing'
	| 'symbol-not-in-play'
	| 'respin-event-off-board'
	| 'spins-hold-scene-missing'
	| 'spins-counter-unswapped'
	| 'instance-missing'
	| 'instance-pin-missing'
	| 'instance-state-unknown'
	| 'instance-text-key'
	| 'instance-text-wire'
	| 'instance-event-duplicate'
	| 'guard-type-mismatch'
	| 'variable-unknown'
	| 'variable-type'
	| 'variable-scope'
	| 'variable-duplicate'
	| 'variable-shadows-money'
	| 'variable-server-owned'
	| 'rules-only-in-rgs'
	| 'tick-async'
	| 'tick-fast'
	| 'input-unknown'
	| 'spawn-layer-unknown'
	| 'spawn-not-spawnable'
	| 'spawn-cell-free'
	| 'spawn-handle-unfed'
	| 'screen-transition-unwaited'
	/** Raised by the launcher, which knows the Element FX runtime: an `elementEffect` on `stage`
	 *  whose kind the stage refuses (`stageFxRefusal`). */
	| 'stage-fx-refused';

/** `info` is an authoring HINT: the doc runs, nothing is wrong, but an authored surface is idle. */
export type FlowIssueSeverity = 'error' | 'warning' | 'info';

/** Where an issue is located — a node, an edge, or a specific pin. */
export type FlowIssueAt =
	| { on: 'node'; node: string }
	| { on: 'pin'; node: string; pin: string }
	| { on: 'execEdge'; from: PinPath; to: PinPath }
	| { on: 'dataEdge'; from: PinPath; to: PinPath }
	| { on: 'variable'; variable: string };

export interface FlowIssue {
	code: FlowIssueCode;
	severity: FlowIssueSeverity;
	message: string;
	at: FlowIssueAt;
	/** The game-mode section (`FlowDoc.modes` key) the issue is in; absent ⇒ the global graph. */
	mode?: string;
}

// ---------------------------------------------------------------------------
// Small helpers over the graph.
// ---------------------------------------------------------------------------

/** Find a pin by id + direction + kind. `exec` is shared by the exec-in and exec-out of the
 *  same node (the schema convention), so a plain id lookup is ambiguous — the endpoint's
 *  direction/kind disambiguates which one an edge means. */
const pinOf = (pins: Pin[], id: string, dir?: PinDir, kind?: PinKind): Pin | undefined =>
	pins.find(
		(p) =>
			p.id === id &&
			(dir === undefined || p.dir === dir) &&
			(kind === undefined || p.kind === kind),
	);

/** Does a `literal` value match its declared pin type (best-effort JS-runtime check)? */
const literalMatches = (type: TypeRef, value: unknown): boolean => {
	switch (type.t) {
		case 'int':
		case 'ms':
			return typeof value === 'number' && Number.isInteger(value);
		case 'float':
			return typeof value === 'number';
		case 'bool':
			return typeof value === 'boolean';
		case 'string':
			return typeof value === 'string';
		case 'enum':
			return typeof value === 'string';
		case 'struct':
			return typeof value === 'object' && value !== null;
		case 'list':
			return Array.isArray(value);
		case 'instance':
			return false; // a handle comes from a spawn or a live set, never a literal.
	}
};

/** Is every requirement in `requires` present in the template vocabulary? */
const requirementSatisfied = (req: VocabRequirement, vocab: TemplateVocabulary): boolean => {
	const has = (names: string[] | undefined, pool: Set<string>) =>
		(names ?? []).every((n) => pool.has(n));
	return (
		has(req.events, new Set(vocab.events.map((e) => e.name))) &&
		has(req.actions, new Set(vocab.actions.map((a) => a.name))) &&
		has(req.cues, new Set(vocab.cues.map((c) => c.name))) &&
		has(req.structs, new Set(vocab.structs.map((s) => s.name))) &&
		has(req.enums, new Set(vocab.enums.map((e) => e.name))) &&
		has(req.collections, new Set(vocab.collections.map((c) => c.name)))
	);
};

/** Which of a node's data-ins are fed by an incoming data edge (so need no DataSource). */
const wiredDataIns = (nodeId: string, edges: DataEdge[]): Set<string> =>
	new Set(edges.filter((e) => e.to.node === nodeId).map((e) => e.to.pin));

/** Resolve a node's `ref`, if it has one, against the vocab/library. */
const refResolves = (node: Node, ctx: PinContext): boolean => {
	switch (node.kind) {
		case 'event':
			return ctx.vocab.events.some((e) => e.name === node.ref);
		case 'action':
			return ctx.vocab.actions.some((a) => a.name === node.ref);
		case 'fireCue':
			return ctx.vocab.cues.some((c) => c.name === node.ref);
		case 'functionCall':
			return ctx.library.functions.some((f) => f.id === node.ref);
		default:
			return true; // container refs are validated against the doc's own `containers` below.
	}
};

/** Count every node id in a graph INCLUDING those nested inside group bodies (recursively). */
const collectIdCounts = (
	graph: FlowDoc['graph'],
	counts: Map<string, number> = new Map(),
): Map<string, number> => {
	for (const n of graph.nodes) {
		counts.set(n.id, (counts.get(n.id) ?? 0) + 1);
		if (n.kind === 'group') collectIdCounts(n.body, counts);
	}
	return counts;
};

// ---------------------------------------------------------------------------
// Hold safety — can a `showContainer{awaitComplete}` ever be released? (check i)
// ---------------------------------------------------------------------------

/**
 * The nodes an AWAITING `showContainer` blocks: everything reachable from its plain `exec`
 * continuation. While the hold is pending that continuation has not run, so NOTHING in this set can
 * release it — which is why a `hideContainer` sitting downstream of the hold (the canonical
 * show → tap → hide chain) must NOT count as a release.
 *
 * The walk follows EVERY exec-out of a blocked node, container-event pins included: a container that
 * never mounts can never fire its buttons either. The hold node's OWN container-event pins are not
 * walked — that container IS mounted (the hold begins after the mount), so a button on the held
 * screen is exactly the thing that can still run.
 */
const blockedByHold = (graph: FlowDoc['graph'], holdId: string): Set<string> => {
	const blocked = new Set<string>();
	const queue = graph.exec
		.filter((e) => e.from.node === holdId && e.from.pin === 'exec')
		.map((e) => e.to.node);
	let id = queue.pop();
	while (id !== undefined) {
		if (id !== holdId && !blocked.has(id)) {
			blocked.add(id);
			for (const e of graph.exec) if (e.from.node === id) queue.push(e.to.node);
		}
		id = queue.pop();
	}
	return blocked;
};

/**
 * Does a shared FUNCTION's body (or anything it calls) ever hide `ref`? A `hideContainer` inside a
 * function body is invisible to a graph scan, and missing it would turn a working doc RED — so the
 * library is walked too, cycle-guarded by the set of function ids already visited.
 */
export const functionHidesContainer = (
	fnId: string,
	ref: string,
	library: FunctionLibraryDoc,
	seen: Set<string>,
): boolean => {
	if (seen.has(fnId)) return false;
	seen.add(fnId);
	const fn = library.functions.find((f) => f.id === fnId);
	if (!fn) return false;
	const scan = (graph: FlowDoc['graph']): boolean => {
		for (const node of graph.nodes) {
			if (node.kind === 'hideContainer' && node.ref === ref) return true;
			if (node.kind === 'group' && scan(node.body)) return true;
			if (node.kind === 'functionCall' && functionHidesContainer(node.ref, ref, library, seen)) {
				return true;
			}
		}
		return false;
	};
	return scan(fn.body);
};

/** Does this node take `ref` down — directly, or through the function it calls? */
const hidesContainer = (node: Node, ref: string, library: FunctionLibraryDoc): boolean =>
	(node.kind === 'hideContainer' && node.ref === ref) ||
	(node.kind === 'functionCall' &&
		functionHidesContainer(node.ref, ref, library, new Set<string>()));

/**
 * `hold-without-release` + `tap-without-hold` (check i) — the authoring-time half of the round-block
 * hold. `showContainer{awaitComplete}` blocks the exec chain (and the book pump awaiting it) until
 * `mount.complete(ref)` or `mount.hide(ref)` fires; nothing at runtime times it out, deliberately (a
 * player who walks away mid-outro should find the screen still up). So an unreleasable hold is a
 * round that hangs forever, and only the graph + the backing SCENE together can see it coming.
 *
 * A hold is RELEASED by any of three authored surfaces:
 *   1. a `tapToContinue` (or `completeOnLoaded`) surface on the container's own scene — the tap calls
 *      `completeActiveScreen` → `mount.complete(ref)`, resuming this very chain;
 *   2. a `hideContainer` for `ref` that can still run while the hold is pending (`mount.hide` releases
 *      holds so they never leak) — including one reached through a shared function;
 *   3. an authored `complete:<ref>` event entry — the HANDOFF shape the v1→v2 translator emits.
 *
 * NEVER GUESS (`scope.ts`): both checks read `ctx.containerTaps`, and a container ABSENT from that
 * map is unresolved — skipped entirely. An unsaved/standalone project projects no scenes, so the map
 * is empty and this pass reports NOTHING rather than reddening every flow in the editor.
 *
 * KNOWN LIMIT (fails toward the error, so it is stated rather than papered over): at runtime
 * `dispatchFlowV2Complete` scans the SHOWN containers top-down, so a full-screen tap surface on a
 * DIFFERENT mounted container also releases the topmost hold. A doc that works only by that
 * cross-talk is still flagged — it is an authoring accident, not a wiring.
 */
const holdSafetyIssues = (graph: FlowDoc['graph'], ctx: PinContext): FlowIssue[] => {
	const taps = ctx.containerTaps;
	if (!taps) return [];
	const issues: FlowIssue[] = [];
	const completeEntry = (ref: string): boolean =>
		graph.nodes.some((n) => n.kind === 'event' && n.ref === `complete:${ref}`);

	for (const node of graph.nodes) {
		if (node.kind !== 'showContainer' || !node.awaitComplete) continue;
		if (taps[node.ref] === undefined) continue; // unresolved container ⇒ never guess.
		if (taps[node.ref] || completeEntry(node.ref)) continue;
		const blocked = blockedByHold(graph, node.id);
		const released = graph.nodes.some(
			(n) => !blocked.has(n.id) && hidesContainer(n, node.ref, ctx.library),
		);
		if (released) continue;
		issues.push({
			code: 'hold-without-release',
			severity: 'error',
			message: `show container '${node.id}' waits for '${node.ref}' to complete, but nothing can complete it — its screen has no tap-to-continue, no Hide Container for it can run while the chain is held, and there is no 'complete:${node.ref}' event. The round would hang here forever`,
			at: { on: 'node', node: node.id },
		});
	}

	// The mirror: an authored tap surface nothing waits for. The tap is not dead (it still emits its
	// `tapSignal` and the once-per-session `tapToStart`), so this is a HINT, not a defect.
	const held = new Set<string>();
	for (const n of graph.nodes) if (n.kind === 'showContainer' && n.awaitComplete) held.add(n.ref);
	const reported = new Set<string>();
	for (const node of graph.nodes) {
		if (node.kind !== 'showContainer' || node.awaitComplete) continue;
		if (taps[node.ref] !== true || reported.has(node.ref)) continue;
		if (held.has(node.ref) || completeEntry(node.ref)) continue;
		reported.add(node.ref);
		issues.push({
			code: 'tap-without-hold',
			severity: 'info',
			message: `container '${node.ref}' has a tap-to-continue overlay, but no show node waits for it and there is no 'complete:${node.ref}' event — the tap advances nothing (turn on "Wait for this screen" here, or author the complete event)`,
			at: { on: 'node', node: node.id },
		});
	}
	return issues;
};

/**
 * `duplicate-id` check on the RAW (pre-flatten) graph: any node id used more than once across the
 * graph + its group bodies. `flattenGroups` inlines a group's body (which keeps its ids), so a
 * collision makes two nodes share an id after flatten — and the runtime indexes/resolves edges BY id,
 * so they collapse and edges cross-wire. Flatten now re-namespaces the collision so it is no longer a
 * runtime break, hence a WARNING; but it is a data smell (a fixed id minter never produces one).
 */
const duplicateIdIssues = (graph: FlowDoc['graph']): FlowIssue[] =>
	duplicateIdIssuesFrom(collectIdCounts(graph));

const duplicateIdIssuesFrom = (counts: Map<string, number>): FlowIssue[] => {
	const issues: FlowIssue[] = [];
	for (const [id, count] of counts) {
		if (count > 1) {
			issues.push({
				code: 'duplicate-id',
				severity: 'warning',
				message: `node id '${id}' is used ${count} times (across the graph + its group bodies); flatten re-namespaces the collision, but the id minter should keep ids unique`,
				at: { on: 'node', node: id },
			});
		}
	}
	return issues;
};

/**
 * `container-scene-missing` — every Show / Hide Container on a container whose scene is gone from the
 * layout (`missing`: ContainerId → its sceneId). The container itself still resolves, so nothing else
 * catches it, and the hold-safety checks deliberately skip a container whose scene did not resolve.
 */
const missingSceneIssues = (
	graph: FlowDoc['graph'],
	missing: ReadonlyMap<string, string>,
): FlowIssue[] => {
	const issues: FlowIssue[] = [];
	if (missing.size === 0) return issues;
	for (const node of graph.nodes) {
		if (node.kind !== 'showContainer' && node.kind !== 'hideContainer') continue;
		const sceneId = missing.get(node.ref);
		if (sceneId === undefined) continue;
		const [label, verb] = node.kind === 'showContainer' ? ['show', 'shows'] : ['hide', 'hides'];
		const scene = sceneId === node.ref ? '' : ` (scene '${sceneId}')`;
		issues.push({
			code: 'container-scene-missing',
			severity: 'warning',
			message: `${label} container '${node.id}' ${verb} screen '${node.ref}'${scene}, which is not in this game's layout (Scene Editor) — nothing will draw for it, and any step waiting on it will never continue. Restore the screen in /editor (History…) or remove it from the Flow`,
			at: { on: 'node', node: node.id },
		});
	}
	return issues;
};

// ---------------------------------------------------------------------------
// The validator.
// ---------------------------------------------------------------------------

export const validateFlowDoc = (
	doc: FlowDoc,
	vocab: TemplateVocabulary,
	library: FunctionLibraryDoc,
	// §6.1: the container-event surface (ContainerId → aggregated component-event decls). When supplied,
	// each `showContainer` node FUSES the matching container's configured component events as exec-out
	// pins (`derivePins`), so an edge from `spinButton.onSpin` resolves as a real endpoint. Optional so
	// every existing caller still compiles.
	containerEvents?: Record<string, ContainerEventDecl[]>,
	// The RESOLVED release surface per container (ContainerId → does its scene mount a tap-to-continue /
	// completeOnLoaded?). Feeds the hold-safety checks ONLY, and only for the containers it keys: absent
	// (an unsaved project, a headless caller) ⇒ those checks report nothing at all — never guess.
	containerTaps?: Record<string, boolean>,
	// The layout's scene ids, for `container-scene-missing`. Absent or empty ⇒ the layout is unknown
	// and that check reports nothing.
	sceneIds?: Iterable<string>,
	// §6.3: the placed, named component instances (placed node id → projected interface). Feeds the
	// `componentInstance` / `waitForState` pins and every `instance-*` check. Absent ⇒ the layout is
	// unknown: base pins only, and those checks report nothing — never guess.
	instances?: Record<string, FlowInstanceDecl>,
	// Who decides the outcome (game-families §2.1): absent ⇒ the RGS, as for every slot, so a
	// variable may never stand for money (`variable-shadows-money`).
	outcome?: PinContext['outcome'],
	// §3.3: the spawn layers on the flow's screens (layer node id → decl). Feeds the spawn nodes'
	// pins and every spawn check. Absent ⇒ the layout is unknown: those checks report nothing.
	spawnLayers?: PinContext['spawnLayers'],
): FlowIssue[] => {
	const ctx: PinContext = {
		vocab,
		library,
		containerEvents,
		containerTaps,
		instances,
		variables: docVariables(doc),
		outcome,
		spawnLayers,
	};
	const containerIds = new Set(doc.containers.map((c) => c.id));
	const missingScenes = new Map(
		containersMissingScene(doc.containers, sceneIds ?? []).map((c) => [c.id, c.sceneId]),
	);
	// The `duplicate-id` scan runs on the RAW graph (before flatten collapses group bodies in) — that
	// is where a body-vs-main id collision is visible. §5.2: the structural checks then run on the
	// FLATTENED graph so exec/data rules apply to the real semantics — a `group` is a pure fold, so its
	// boundary pins would otherwise look like unfilled/dangling endpoints.
	const issues: FlowIssue[] = [];
	const idCounts = new Map<string, number>();
	for (const { modeId, graph } of flowGraphs(doc)) {
		collectIdCounts(graph, idCounts);
		const flat = flattenGroups(graph);
		const scoped = validateGraph(flat, ctx, {
			mode: 'flow',
			containerIds,
			templateId: doc.templateId,
		});
		scoped.push(...modeScopeIssues(graph, modeId));
		scoped.push(...variableNodeIssues(flat, ctx, modeId, doc));
		scoped.push(...missingSceneIssues(flat, missingScenes));
		scoped.push(...screenTransitionIssues(flat, library));
		issues.push(
			...(modeId === undefined ? scoped : scoped.map((issue) => ({ ...issue, mode: modeId }))),
		);
	}
	return [...duplicateIdIssuesFrom(idCounts), ...variableDeclIssues(doc, outcome), ...issues];
};

/**
 * `screen-transition-unwaited` — an info (`shader-graph-screens.md` §9.1): a `screenTransition`
 * that is not blocking (its `blocking` literally true; a wired one is not judged) whose chain never
 * reaches a `waitForScreenTransition`, in the graph or a library function its chain calls.
 * Legitimate (a transition may play under the next beat), so a hint, never a defect.
 */
const screenTransitionIssues = (
	graph: FlowDoc['graph'],
	library: FunctionLibraryDoc,
): FlowIssue[] => {
	const waits = (nodes: readonly Node[]): boolean =>
		nodes.some((n) => n.kind === 'action' && n.ref === WAIT_FOR_SCREEN_TRANSITION_ACTION);
	const functionWaits = new Map(
		library.functions.map((fn) => [fn.id, waits(flattenGroups(fn.body).nodes)]),
	);
	const next = new Map<string, string[]>();
	for (const edge of graph.exec) {
		next.set(edge.from.node, [...(next.get(edge.from.node) ?? []), edge.to.node]);
	}
	const byId = new Map(graph.nodes.map((n) => [n.id, n]));
	const reachesWait = (from: string): boolean => {
		const seen = new Set<string>([from]);
		const todo = [...(next.get(from) ?? [])];
		while (todo.length) {
			const id = todo.pop();
			if (id === undefined || seen.has(id)) continue;
			seen.add(id);
			const node = byId.get(id);
			if (node?.kind === 'action' && node.ref === WAIT_FOR_SCREEN_TRANSITION_ACTION) return true;
			if (node?.kind === 'functionCall' && functionWaits.get(node.ref)) return true;
			todo.push(...(next.get(id) ?? []));
		}
		return false;
	};
	const issues: FlowIssue[] = [];
	for (const node of graph.nodes) {
		if (node.kind !== 'action' || node.ref !== SCREEN_TRANSITION_ACTION) continue;
		const blocking = node.inputs?.blocking;
		if (blocking && (blocking.kind !== 'literal' || blocking.value === true)) continue;
		if (reachesWait(node.id)) continue;
		issues.push({
			code: 'screen-transition-unwaited',
			severity: 'info',
			message: `screen transition '${node.id}' is not blocking and its chain never reaches a Wait for transition, so it plays under whatever comes next. Put a Wait for transition after the screen change if the next beat should wait for it (or leave it, if it should not)`,
			at: { on: 'node', node: node.id },
		});
	}
	return issues;
};

const MODE_ID = /^[A-Za-z][A-Za-z0-9_-]*$/;

/**
 * The mode-entry checks for one section (`modeId` undefined ⇒ the global graph): an entry or an Enter
 * mode node must name a mode, and an entry must sit where `runFlowModeTransition` will run it.
 */
const modeScopeIssues = (graph: FlowDoc['graph'], modeId: string | undefined): FlowIssue[] => {
	const issues: FlowIssue[] = [];
	if (modeId !== undefined && !MODE_ID.test(modeId)) {
		const first = graph.nodes[0];
		if (first) {
			issues.push({
				code: 'mode-unset',
				severity: 'error',
				message: `mode section '${modeId}' is not a mode id (a letter, then letters, digits, _ or -)`,
				at: { on: 'node', node: first.id },
			});
		}
	}
	for (const node of graph.nodes) {
		if ((node.kind === 'modeTrigger' || node.kind === 'enterMode') && !node.modeId?.trim()) {
			issues.push({
				code: 'mode-unset',
				severity: 'error',
				message:
					node.kind === 'modeTrigger'
						? `mode trigger '${node.id}' names no mode, so it never fires`
						: `enter-mode node '${node.id}' names no mode to enter`,
				at: { on: 'node', node: node.id },
			});
		}
		if (
			node.kind === 'modeTrigger' &&
			modeId !== undefined &&
			node.modeId &&
			node.modeId !== modeId
		) {
			issues.push({
				code: 'mode-entry-scope',
				severity: 'warning',
				message: `mode trigger '${node.id}' listens for '${node.modeId}' inside the '${modeId}' section, which only runs its own mode's triggers — move it to the '${node.modeId}' tab or the global graph`,
				at: { on: 'node', node: node.id },
			});
		}
		if (node.kind === 'allModesFinished' && modeId !== undefined && modeId !== 'basegame') {
			issues.push({
				code: 'mode-entry-scope',
				severity: 'warning',
				message: `'on all modes finished' node '${node.id}' sits in the '${modeId}' section and never fires there — move it to the global graph or the base game tab`,
				at: { on: 'node', node: node.id },
			});
		}
	}
	return issues;
};

/**
 * Validate a `FunctionDef.body` as its own graph (§5). Runs the same structural/type checks as
 * `validateFlowDoc` — minus `entry-outside-body` (entry/result are LEGAL here) — and adds the
 * body-shape checks: exactly one `functionEntry` and one `functionResult`, both referencing this
 * function. A body has no containers, so container refs (if any) are reported as unresolved.
 */
export const validateFunctionDef = (
	fn: FunctionDef,
	vocab: TemplateVocabulary,
	library: FunctionLibraryDoc,
): FlowIssue[] => {
	const ctx: PinContext = { vocab, library };
	// §5.2: a function body may itself contain groups — flatten before the structural checks, but scan
	// the RAW body for duplicate ids first (a body's own group bodies can collide with it).
	const body = flattenGroups(fn.body);
	const issues = [
		...duplicateIdIssues(fn.body),
		...validateGraph(body, ctx, {
			mode: 'body',
			containerIds: new Set<string>(),
			templateId: fn.id,
		}),
	];

	const entries = body.nodes.filter((n) => n.kind === 'functionEntry' && n.ref === fn.id);
	const results = body.nodes.filter((n) => n.kind === 'functionResult' && n.ref === fn.id);
	if (entries.length !== 1) {
		issues.push({
			code: 'fn-body-entry',
			severity: 'error',
			message: `function '${fn.name}' body must contain exactly one functionEntry referencing it (found ${entries.length})`,
			at: { on: 'node', node: entries[0]?.id ?? fn.id },
		});
	}
	if (results.length !== 1) {
		issues.push({
			code: 'fn-body-result',
			severity: 'error',
			message: `function '${fn.name}' body must contain exactly one functionResult referencing it (found ${results.length})`,
			at: { on: 'node', node: results[0]?.id ?? fn.id },
		});
	}
	return issues;
};

interface GraphCheckOptions {
	mode: 'flow' | 'body';
	containerIds: Set<string>;
	templateId: string;
}

const validateGraph = (
	graph: FlowDoc['graph'],
	ctx: PinContext,
	opts: GraphCheckOptions,
): FlowIssue[] => {
	const { vocab, library } = ctx;
	const issues: FlowIssue[] = [];
	const { nodes, exec, data } = graph;
	const { containerIds } = opts;

	const nodeById = new Map<string, Node>(nodes.map((n) => [n.id, n]));
	// Pins come from the GRAPH pass, not from bare `derivePins`: a node alone cannot tell which
	// forEach body it sits in (so what `$item` is) nor what an incoming data edge carries (so what a
	// `forEach.in` fed by wire iterates). Both are what the two checks below need.
	const { pins: pinsById, scopeItem } = deriveGraphPins(graph, ctx);
	// Which event chain(s) reach each node — what makes a `gameSignals` wire / a `$trigger` accessor
	// judgeable. Empty for a function body (no event/gameSignals entries there) ⇒ both checks skip.
	const owners = triggerOwners(graph);

	// --- (a) every node `ref` resolves; container refs resolve against the doc's containers ---
	for (const node of nodes) {
		// A screen-lifecycle `complete:<container>` event is valid when `<container>` is a real
		// container — the game dispatches it when that screen finishes (§A2, `dispatchFlowV2Complete`).
		// These are dynamic per-screen, so the template vocabulary can't enumerate them.
		const eventCompleteOk =
			node.kind === 'event' &&
			node.ref.startsWith('complete:') &&
			containerIds.has(node.ref.slice('complete:'.length));
		const resolves = refResolves(node, ctx);
		if (!resolves && node.kind === 'action' && isRulesOnlyInRgs(node.ref, ctx.outcome)) {
			issues.push({
				code: 'rules-only-in-rgs',
				severity: 'error',
				message: `action node '${node.id}' calls '${node.ref}', which only a rules-decided game may call — in an RGS game the server deals, refills and resolves the board`,
				at: { on: 'node', node: node.id },
			});
		} else if (!resolves && !eventCompleteOk) {
			issues.push({
				code: 'ref-unresolved',
				// EVENTS are the OPEN input boundary: the game dispatches whatever name it likes (book
				// events, lifecycle/signals, a translated `complete:<screen>`), so an event ref outside
				// the vocab is a WARNING (fewer derived data-out pins), not an error. Actions/cues/
				// containers/functions are CLOSED (the game must implement them) → an error.
				severity: node.kind === 'event' ? 'warning' : 'error',
				message: `${node.kind} node '${node.id}' references unknown '${
					'ref' in node ? node.ref : ''
				}'`,
				at: { on: 'node', node: node.id },
			});
		}
		if (
			(node.kind === 'showContainer' || node.kind === 'hideContainer') &&
			!containerIds.has(node.ref)
		) {
			issues.push({
				code: 'ref-unresolved',
				severity: 'error',
				message: `${node.kind} node '${node.id}' references unknown container '${node.ref}'`,
				at: { on: 'node', node: node.id },
			});
		}
		// (§5) function entry/result nodes belong ONLY inside a `FunctionDef.body`.
		if (opts.mode === 'flow' && (node.kind === 'functionEntry' || node.kind === 'functionResult')) {
			issues.push({
				code: 'entry-outside-body',
				severity: 'error',
				message: `${node.kind} node '${node.id}' cannot appear in the top-level flow graph (it lives only inside a function body)`,
				at: { on: 'node', node: node.id },
			});
		}
	}

	// --- (a2) §6.3 placed instances: the node must name a placed, named instance on that screen whose
	// def (and exact pinned version) resolved; a stored source must feed a pin the interface still has;
	// a wait must name a layer and a state the machine has; a text literal must be a key. Judged only
	// when the caller projected the instances in — an absent map is an unknown layout.
	issues.push(...instanceIssues(nodes, pinsById, data, ctx));
	issues.push(...instanceEventDuplicateIssues(nodes, exec, ctx));
	issues.push(...spawnNodeIssues(nodes, pinsById, graph, ctx, owners));

	// --- (b + c) edge endpoints + fan-in + fan-out + entry-has-no-exec-in ---
	const execInCount = new Map<string, number>(); // keyed by `key(pin)`.
	const execOutCount = new Map<string, number>();
	const key = (p: PinPath) => `${p.node}\u0000${p.pin}`;

	const endpointOk = (p: PinPath, wantKind: PinKind, wantDir: PinDir): boolean => {
		const pins = pinsById.get(p.node);
		if (!pins) return false;
		return !!pinOf(pins, p.pin, wantDir, wantKind);
	};

	// A wire to an instance pin the interface no longer has (an input, event or value removed from
	// the component) is reported as `instance-pin-missing`, not a bare bad endpoint — judged only for
	// the endpoint that FAILED, on a resolved instance node (an unresolved one already reports
	// `instance-missing`), and only for an interface pin form (a bad `exec` is a bad endpoint).
	const stalePin = (p: PinPath, kind: PinKind, dir: PinDir): string | undefined => {
		if (endpointOk(p, kind, dir)) return undefined;
		const node = nodeById.get(p.node);
		const resolved =
			node?.kind === 'componentInstance'
				? !!resolvedInstance(node, ctx)
				: node?.kind === 'instanceRef' &&
					!!ctx.spawnLayers &&
					Object.values(ctx.spawnLayers).some((l) =>
						l.spawnable.some((s) => s.componentId === node.componentId && !s.missing),
					);
		if (!resolved) return undefined;
		const interfacePin =
			instanceTriggerOf(p.pin) ??
			instanceInputOf(p.pin) ??
			instanceEventOf(p.pin) ??
			instanceValueOf(p.pin);
		return interfacePin === undefined ? undefined : p.pin;
	};
	for (const edge of exec) {
		if (!endpointOk(edge.from, 'exec', 'out') || !endpointOk(edge.to, 'exec', 'in')) {
			const stale = stalePin(edge.from, 'exec', 'out') ?? stalePin(edge.to, 'exec', 'in');
			issues.push(
				stale !== undefined
					? {
							code: 'instance-pin-missing',
							severity: 'error',
							message: `exec edge ${edge.from.node}.${edge.from.pin} → ${edge.to.node}.${edge.to.pin}: the component no longer has the pin '${stale}' (its trigger or event was removed or renamed) — rewire it or remove the wire`,
							at: { on: 'execEdge', from: edge.from, to: edge.to },
						}
					: {
							code: 'edge-endpoint',
							severity: 'error',
							message: `exec edge ${edge.from.node}.${edge.from.pin} → ${edge.to.node}.${edge.to.pin} has an invalid endpoint`,
							at: { on: 'execEdge', from: edge.from, to: edge.to },
						},
			);
			continue;
		}
		execInCount.set(key(edge.to), (execInCount.get(key(edge.to)) ?? 0) + 1);
		execOutCount.set(key(edge.from), (execOutCount.get(key(edge.from)) ?? 0) + 1);
		// (c) an `event` (entry) node must have no incoming exec edge.
		const target = nodeById.get(edge.to.node);
		if (target && (target.kind === 'event' || STATE_ENTRY_KINDS.has(target.kind))) {
			issues.push({
				code: 'entry-has-exec-in',
				severity: 'error',
				message: `${target.kind === 'event' ? 'event' : target.kind} node '${target.id}' is an entry point and cannot have an incoming exec edge`,
				at: { on: 'execEdge', from: edge.from, to: edge.to },
			});
		}
	}
	for (const [k, count] of execInCount) {
		if (count > 1) {
			const [node, pin] = k.split('\u0000');
			issues.push({
				code: 'exec-in-fanin',
				severity: 'error',
				message: `exec-in ${node}.${pin} has ${count} incoming exec edges (at most one predecessor allowed)`,
				at: { on: 'pin', node, pin },
			});
		}
	}
	// The runtime follows ONE wire out of an exec-out (`nextExec` takes the first it finds), so every
	// further wire from the same pin is dead: it never runs, in the editor preview or in the game.
	for (const [k, count] of execOutCount) {
		if (count > 1) {
			const [node, pin] = k.split('\u0000');
			issues.push({
				code: 'exec-out-fanout',
				severity: 'error',
				message:
					`exec-out ${node}.${pin} has ${count} outgoing exec wires, but only the first one ` +
					'runs — chain the steps in series (or through a Sequence node) instead',
				at: { on: 'pin', node, pin },
			});
		}
	}

	// --- (b + d) data edges: endpoints, fan-in, and the type check ---
	const dataInCount = new Map<string, number>();
	for (const edge of data) {
		if (!endpointOk(edge.from, 'data', 'out') || !endpointOk(edge.to, 'data', 'in')) {
			const stale = stalePin(edge.from, 'data', 'out') ?? stalePin(edge.to, 'data', 'in');
			issues.push(
				stale !== undefined
					? {
							code: 'instance-pin-missing',
							severity: 'error',
							message: `data edge ${edge.from.node}.${edge.from.pin} → ${edge.to.node}.${edge.to.pin}: the component no longer has the pin '${stale}' (its input, payload field or state layer was removed or renamed) — rewire it or remove the wire`,
							at: { on: 'dataEdge', from: edge.from, to: edge.to },
						}
					: {
							code: 'edge-endpoint',
							severity: 'error',
							message: `data edge ${edge.from.node}.${edge.from.pin} → ${edge.to.node}.${edge.to.pin} has an invalid endpoint`,
							at: { on: 'dataEdge', from: edge.from, to: edge.to },
						},
			);
			continue;
		}
		dataInCount.set(key(edge.to), (dataInCount.get(key(edge.to)) ?? 0) + 1);

		// (d) type check: source data-out type must be assignable to the target data-in type.
		const fromPin = pinOf(pinsById.get(edge.from.node)!, edge.from.pin, 'out', 'data')!;
		const toPin = pinOf(pinsById.get(edge.to.node)!, edge.to.pin, 'in', 'data')!;
		if (fromPin.dataType && toPin.dataType && !assignable(fromPin.dataType, toPin.dataType)) {
			issues.push({
				code: 'type-mismatch',
				severity: 'error',
				message: `data edge ${edge.from.node}.${edge.from.pin} → ${edge.to.node}.${edge.to.pin}: ${typeName(
					fromPin.dataType,
				)} is not assignable to ${typeName(toPin.dataType)}`,
				at: { on: 'dataEdge', from: edge.from, to: edge.to },
			});
		}
	}
	for (const [k, count] of dataInCount) {
		if (count > 1) {
			const [node, pin] = k.split('\u0000');
			issues.push({
				code: 'data-in-fanin',
				severity: 'error',
				message: `data-in ${node}.${pin} has ${count} incoming data edges (at most one source allowed)`,
				at: { on: 'pin', node, pin },
			});
		}
	}

	// --- (d2) a `gameSignals` data-out only resolves on ITS OWN event's exec chain ---
	// The signals node shows every event's pins at once, so a wire across chains LOOKS authored but
	// reads `scope.trigger[<field>]` off the firing event's payload — i.e. `undefined`, which then
	// becomes `NaN` inside any effect that does arithmetic on it. Silent at runtime by design (the
	// interpreter never throws on an unresolved pin), so this is where it must be caught.
	for (const edge of data) {
		const fromNode = nodeById.get(edge.from.node);
		let event: string;
		let owner: string;
		if (fromNode?.kind === 'gameSignals') {
			const dot = edge.from.pin.indexOf('.');
			if (dot === -1) continue;
			event = owner = edge.from.pin.slice(0, dot);
		} else if (fromNode?.kind === 'componentInstance' || fromNode?.kind === 'instanceRef') {
			// An instance event's payload data-out (`event:<event>:<field>`) reads the same way: only on
			// the chain its `event:<event>` pin starts.
			const field = instanceEventFieldOf(edge.from.pin);
			if (!field) continue;
			event = field.event;
			owner = instanceEventOwner(fromNode.id, `event:${field.event}`);
		} else continue;
		const reached = owners.get(edge.to.node);
		// Absent ⇒ no entry reaches the target (an orphan chain) ⇒ never guess.
		if (!reached || reached.has(owner)) continue;
		// Sorted so the message is deterministic. An owner may be a container-event chain rather than a
		// vocab event, so the fix is phrased without naming a pin to re-source from (there may be none).
		const on = [...reached]
			.sort()
			.map((e) => `'${e}'`)
			.join(', ');
		issues.push({
			code: 'signal-cross-event',
			severity: 'error',
			message: `data edge ${edge.from.node}.${edge.from.pin} → ${edge.to.node}.${edge.to.pin}: this pin carries the '${event}' payload, but ${edge.to.node} runs on ${on} — it resolves to undefined every dispatch. Move the node onto the '${event}' chain, or feed this pin from the event whose chain it is already on.`,
			at: { on: 'dataEdge', from: edge.from, to: edge.to },
		});
	}

	// --- (e) every non-wired data-in has a valid DataSource (literal type / accessor scope) ---
	for (const node of nodes) {
		const pins = pinsById.get(node.id)!;
		const wired = wiredDataIns(node.id, data);
		for (const pin of pins) {
			if (pin.dir !== 'in' || pin.kind !== 'data') continue;
			if (wired.has(pin.id)) {
				// The edge WINS at runtime (`resolveDataIn` reads it before the node's own `inputs`), so a
				// literal/accessor left on the same pin is dead — and silently so, which reads as "my
				// accessor is being ignored". A `wire` source is the sanctioned "use the edge" marker.
				const shadowed = node.inputs?.[pin.id];
				if (shadowed && shadowed.kind !== 'wire') {
					issues.push({
						code: 'data-in-shadowed',
						severity: 'warning',
						message: `data-in ${node.id}.${pin.id} is fed by BOTH an incoming data edge and a stored ${shadowed.kind} source — the edge wins at runtime, so the ${shadowed.kind} is ignored`,
						at: { on: 'pin', node: node.id, pin: pin.id },
					});
				}
				continue;
			}
			const src = node.inputs?.[pin.id];
			if (!src) {
				// An OPTIONAL param (`ParamDecl.optional`) is meant to be leavable — the effect behind it
				// defaults the absent field. Erroring on it would flag the author for doing exactly what
				// the param's own help invites ("unset ⇒ the kind's default").
				if (pin.optional) continue;
				issues.push({
					code: 'unfilled-data-in',
					severity: 'error',
					message: `data-in ${node.id}.${pin.id} has no incoming edge and no literal/accessor source`,
					at: { on: 'pin', node: node.id, pin: pin.id },
				});
				continue;
			}
			validateDataSource(node, pin, src, ctx, scopeItem.get(node.id), owners.get(node.id), issues);
		}
	}
	issues.push(...guardSymbolIssues(nodes, vocab));
	issues.push(...guardTypeIssues(nodes, vocab, owners));

	// --- (f) each functionCall's target `requires` is satisfied by the template vocabulary ---
	for (const node of nodes) {
		if (node.kind !== 'functionCall') continue;
		const fn: FunctionDef | undefined = library.functions.find((f) => f.id === node.ref);
		if (!fn) continue; // already reported by (a) `ref-unresolved`.
		if (!requirementSatisfied(fn.requires, vocab)) {
			issues.push({
				code: 'fn-requires',
				severity: 'error',
				message: `functionCall '${node.id}' → '${fn.name}': template '${opts.templateId}' does not satisfy its vocabulary requirements`,
				at: { on: 'node', node: node.id },
			});
		}
	}

	// --- (h) playCinematic: awaiting a LOOPING cinematic can never resume. This is the one
	// combination that hangs a round forever rather than merely looking wrong, so it is an ERROR,
	// not a warning — the same failure mode as `showContainer{awaitComplete}` with no release.
	// A cinematic with no id is inert; that one is a warning (the graph still runs).
	for (const node of nodes) {
		if (node.kind !== 'playCinematic') continue;
		if (node.awaitComplete && node.loop) {
			issues.push({
				code: 'cinematic-await-loop',
				severity: 'error',
				message: `cinematic '${node.id}' loops AND awaits completion — a looping cinematic never completes, so the flow would hang here forever`,
				at: { on: 'node', node: node.id },
			});
		}
		if (!node.ref) {
			issues.push({
				code: 'cinematic-missing-ref',
				severity: 'warning',
				message: `cinematic '${node.id}' names no cinematic — it plays nothing`,
				at: { on: 'node', node: node.id },
			});
		}
	}

	// --- (i) hold safety: a round-block hold nothing can release, + its mirror. Scoped to the
	// containers whose scene actually resolved (see `holdSafetyIssues`).
	issues.push(...holdSafetyIssues(graph, ctx));

	// --- (g) textMessage authoring aids: blank text renders nothing; a message with neither a
	// state-gate nor an incoming `show` edge can never appear. Both are warnings (the graph still runs).
	for (const node of nodes) {
		if (node.kind !== 'textMessage') continue;
		if (!node.text.trim()) {
			issues.push({
				code: 'text-message-empty',
				severity: 'warning',
				message: `text message '${node.id}' has no text — it renders nothing and adds no localization key`,
				at: { on: 'node', node: node.id },
			});
		}
		const has = (value: string) => ctx.vocab.values?.some((v) => v.name === value) ?? false;
		for (const token of textMessageTokens(node.text)) {
			const value = TEXT_MESSAGE_VALUES.find((v) => v.name === token);
			if (value && has(value.needs)) continue;
			issues.push({
				code: 'text-message-value',
				severity: 'warning',
				message: value
					? `text message '${node.id}' prints {${token}}, a value this game does not have`
					: `text message '${node.id}' writes {${token}}, which is not a live value — it shows as written`,
				at: { on: 'node', node: node.id },
			});
		}
		if (isRespinMessageGate(node.visibleWhile) && !has('respinsLeft')) {
			issues.push({
				code: 'text-message-gate',
				severity: 'warning',
				message: `text message '${node.id}' is visible in a Hold and Win moment, but this game has no Hold and Win`,
				at: { on: 'node', node: node.id },
			});
		}
		const gated = node.visibleWhile !== undefined && node.visibleWhile !== 'none';
		const hasShowEdge = exec.some((e) => e.to.node === node.id && e.to.pin === 'show');
		if (!gated && !hasShowEdge) {
			issues.push({
				code: 'text-message-unreachable',
				severity: 'warning',
				message: `text message '${node.id}' has no "visible while" gate and no incoming Show edge — nothing can make it appear`,
				at: { on: 'node', node: node.id },
			});
		}
	}

	return issues;
};

// ---------------------------------------------------------------------------
// §6.3 — placed component instances.
// ---------------------------------------------------------------------------

/** The instance decl a node names, when the projection has it ON THAT SCREEN with its def resolved. */
const resolvedInstance = (
	node: Node & { container: string; instance: string },
	ctx: PinContext,
): FlowInstanceDecl | undefined => {
	const decl = ctx.instances?.[node.instance];
	return decl && decl.container === node.container && !decl.missing ? decl : undefined;
};

const instanceIssues = (
	nodes: Node[],
	pinsById: Map<string, Pin[]>,
	data: FlowDoc['graph']['data'],
	ctx: PinContext,
): FlowIssue[] => {
	const issues: FlowIssue[] = [];
	if (!ctx.instances) return issues; // unknown layout ⇒ never guess.
	const nodeById = new Map(nodes.map((n) => [n.id, n] as const));
	// A wire into a text input carries a key only when its source is one the harvest already lists:
	// an instance event's payload field (`{ key }`, harvested with the def).
	const keySource = (from: PinPath): boolean =>
		nodeById.get(from.node)?.kind === 'componentInstance' &&
		instanceEventFieldOf(from.pin) !== undefined;
	for (const node of nodes) {
		if (node.kind !== 'componentInstance' && node.kind !== 'waitForState') continue;
		if (node.kind === 'waitForState' && node.componentId !== undefined) continue; // spawned (§3.3)
		const label = node.kind === 'componentInstance' ? 'component node' : 'wait-for-state node';
		const decl = ctx.instances[node.instance];
		if (!decl || decl.container !== node.container) {
			issues.push({
				code: 'instance-missing',
				severity: 'error',
				message: `${label} '${node.id}' names component instance '${node.instance}' on screen '${node.container}', which is not placed there with a name — place and name it in /editor, or remove the node`,
				at: { on: 'node', node: node.id },
			});
			continue;
		}
		if (decl.missing) {
			issues.push({
				code: 'instance-missing',
				severity: 'error',
				message: `${label} '${node.id}': the component '${decl.componentId}' of instance '${decl.name}' is not in this project — restore it in /editor`,
				at: { on: 'node', node: node.id },
			});
			continue;
		}
		if (node.kind === 'waitForState') {
			const value = decl.interface.values.find((v) => v.layer === node.layer);
			if (!value) {
				issues.push({
					code: 'instance-pin-missing',
					severity: 'error',
					message: `wait-for-state node '${node.id}' waits on layer '${node.layer}' of '${decl.name}', which its state machine does not have${decl.interface.values.length ? ` (${decl.interface.values.map((v) => v.layer).join(', ')})` : ''}`,
					at: { on: 'node', node: node.id },
				});
			} else if (!value.states.includes(node.state)) {
				issues.push({
					code: 'instance-state-unknown',
					severity: 'error',
					message: `wait-for-state node '${node.id}' waits for '${decl.name}' layer '${node.layer}' to reach '${node.state}', which is not one of its states (${value.states.join(', ')}) — the wait would never end`,
					at: { on: 'node', node: node.id },
				});
			}
			continue;
		}
		const pins = pinsById.get(node.id) ?? [];
		for (const [pinId, src] of Object.entries(node.inputs ?? {})) {
			if (pinOf(pins, pinId, 'in', 'data')) continue;
			const input = instanceInputOf(pinId);
			issues.push({
				code: 'instance-pin-missing',
				severity: 'error',
				message:
					input === undefined
						? `component node '${node.id}' stores a ${src.kind} for '${pinId}', which is not an input of '${decl.name}'`
						: `component node '${node.id}' sets '${input}', which '${decl.name}' (${decl.componentId}) no longer declares as a bool, number or text input — remove the stored value or restore the input`,
				at: { on: 'pin', node: node.id, pin: pinId },
			});
		}
		for (const input of decl.interface.inputs) {
			if (input.kind !== 'text') continue;
			const pin = instanceInputPin(input.id);
			const src = node.inputs?.[pin];
			if (src?.kind === 'literal' && !isLocalizationKey(src.value)) {
				issues.push({
					code: 'instance-text-key',
					severity: 'error',
					message: `component node '${node.id}' feeds text input '${input.id}' of '${decl.name}' with ${JSON.stringify(src.value)}, which is not a localization key — a text input carries a key (at least one letter), never free text or a bare number`,
					at: { on: 'pin', node: node.id, pin },
				});
			}
			for (const edge of data) {
				if (edge.to.node !== node.id || edge.to.pin !== pin || keySource(edge.from)) continue;
				issues.push({
					code: 'instance-text-wire',
					severity: 'warning',
					message: `component node '${node.id}' feeds text input '${input.id}' of '${decl.name}' from ${edge.from.node}.${edge.from.pin}, which is not a localization key source — the text shows untranslated. Feed it a key literal, or an event payload field (harvested with its component)`,
					at: { on: 'dataEdge', from: edge.from, to: edge.to },
				});
			}
		}
	}
	return issues;
};

/** `instance-event-duplicate`: the runtime walks the FIRST wire out of an instance's event pin, so
 *  a second node naming the same instance and wiring the same event is dead. */
const instanceEventDuplicateIssues = (
	nodes: Node[],
	exec: FlowDoc['graph']['exec'],
	ctx: PinContext,
): FlowIssue[] => {
	const issues: FlowIssue[] = [];
	if (!ctx.instances) return issues;
	const nodeById = new Map(nodes.map((n) => [n.id, n]));
	const first = new Map<string, string>();
	for (const edge of exec) {
		const node = nodeById.get(edge.from.node);
		if (node?.kind !== 'componentInstance') continue;
		const event = instanceEventOf(edge.from.pin);
		if (event === undefined) continue;
		const key = `${node.instance}\u0000${event}`;
		const owner = first.get(key);
		if (owner === undefined) {
			first.set(key, node.id);
			continue;
		}
		if (owner === node.id) continue;
		issues.push({
			code: 'instance-event-duplicate',
			severity: 'error',
			message: `component node '${node.id}' wires event '${event}' of instance '${node.instance}', which node '${owner}' already wires — only the first wire runs; keep one node per instance event`,
			at: { on: 'execEdge', from: edge.from, to: edge.to },
		});
	}
	return issues;
};

// ---------------------------------------------------------------------------
// `symbol-not-in-play` — a stored symbol the project no longer deals.
// ---------------------------------------------------------------------------

/** The symbol names a literal of `type` stores: itself for a `SymbolName`, its elements for a list. */
const symbolNamesIn = (type: TypeRef, value: unknown): string[] => {
	if (type.t === 'enum')
		return type.name === SYMBOL_ENUM && typeof value === 'string' ? [value] : [];
	if (type.t === 'list' && Array.isArray(value)) {
		return value.flatMap((element) => symbolNamesIn(type.of, element));
	}
	return [];
};

/** One warning per symbol a literal names outside the project's symbols; none while those are
 *  unknown (an empty `SymbolName`). `where` is the data-in, or the guard operand (`all.0.right`). */
const symbolNotInPlayIssues = (
	node: string,
	where: string,
	src: DataSource,
	vocab: TemplateVocabulary,
): FlowIssue[] => {
	if (src.kind !== 'literal') return [];
	const inPlay = symbolsOf(vocab);
	if (inPlay.length === 0) return [];
	return symbolNamesIn(src.type, src.value)
		.filter((name) => !inPlay.includes(name))
		.map((name) => ({
			code: 'symbol-not-in-play' as const,
			severity: 'warning' as const,
			message: `${node}.${where} names symbol '${name}', which is not in play in this project — kept as authored. Pick an in-play symbol, or put '${name}' back on the reels in Invisible Game Config.`,
			at: { on: 'pin' as const, node, pin: where },
		}));
};

/** {@link symbolNotInPlayIssues} over a `branch` guard's inline operands, which have no pin. */
const guardSymbolIssues = (nodes: Node[], vocab: TemplateVocabulary): FlowIssue[] =>
	nodes.flatMap((node) => {
		if (node.kind !== 'branch') return [];
		// A stored doc is untyped JSON: a branch saved without a guard must not stop validation.
		const groups = { all: node.guard?.all ?? [], any: node.guard?.any ?? [] };
		return Object.entries(groups).flatMap(([group, rows]) =>
			rows.flatMap((row, i) => [
				...symbolNotInPlayIssues(node.id, `${group}.${i}.left`, row.left, vocab),
				...symbolNotInPlayIssues(node.id, `${group}.${i}.right`, row.right, vocab),
			]),
		);
	});

const readLabel = (read: TypedRead): string =>
	read.on === 'engine' ? `$engine.${read.key}` : `$trigger.${read.member}`;

/** `guard-type-mismatch` over every branch row — the rule itself is `guardLiteralMismatch`, which the
 *  inspector reads too, so the warning and the inspector's one-click fix never disagree. */
const guardTypeIssues = (
	nodes: Node[],
	vocab: TemplateVocabulary,
	owners: Map<string, Set<string>>,
): FlowIssue[] =>
	nodes.flatMap((node) => {
		if (node.kind !== 'branch') return [];
		const groups = { all: node.guard?.all ?? [], any: node.guard?.any ?? [] };
		return Object.entries(groups).flatMap(([group, rows]) =>
			rows.flatMap((row, i): FlowIssue[] => {
				const bad = guardLiteralMismatch(vocab, row, owners.get(node.id));
				if (!bad) return [];
				const pick = bad.type.t === 'bool' ? ' (on / off)' : '';
				return [
					{
						code: 'guard-type-mismatch',
						severity: 'warning',
						message: `branch ${node.id}: ${readLabel(bad.read)} is ${typeName(bad.type)}, but the guard compares it (${row.op}) to the literal ${JSON.stringify(bad.value)} — ${row.op} is exact, so this comparison is always ${row.op === 'ne'}. Use a ${typeName(bad.type)} literal${pick}.`,
						at: { on: 'pin', node: node.id, pin: `${group}.${i}.${bad.literal}` },
					},
				];
			}),
		);
	});

// ---------------------------------------------------------------------------
// Per-data-in DataSource validation (check e's inner half).
// ---------------------------------------------------------------------------

const validateDataSource = (
	node: Node,
	pin: Pin,
	src: DataSource,
	ctx: PinContext,
	/** The enclosing forEach's element type (`deriveGraphPins`), when derivable. */
	scopeItem: TypeRef | undefined,
	/** The event chain(s) that reach this node (`triggerOwners`) — what types `$trigger`. */
	triggerEvents: Set<string> | undefined,
	issues: FlowIssue[],
): void => {
	if (src.kind === 'wire') {
		// Declared `wire` but no incoming edge reached here (caller already excluded wired pins).
		issues.push({
			code: 'unfilled-data-in',
			severity: 'error',
			message: `data-in ${node.id}.${pin.id} is set to 'wire' but has no incoming data edge`,
			at: { on: 'pin', node: node.id, pin: pin.id },
		});
		return;
	}
	if (src.kind === 'literal') {
		if (pin.dataType && !assignable(src.type, pin.dataType)) {
			issues.push({
				code: 'literal-type',
				severity: 'error',
				message: `literal on ${node.id}.${pin.id} is ${typeName(src.type)} but the pin is ${typeName(
					pin.dataType,
				)}`,
				at: { on: 'pin', node: node.id, pin: pin.id },
			});
		} else if (pin.dataType && !literalMatches(pin.dataType, src.value)) {
			issues.push({
				code: 'literal-type',
				severity: 'error',
				message: `literal value on ${node.id}.${pin.id} does not match ${typeName(pin.dataType)}`,
				at: { on: 'pin', node: node.id, pin: pin.id },
			});
		}
		issues.push(...symbolNotInPlayIssues(node.id, pin.id, src, ctx.vocab));
		return;
	}
	// accessor — must resolve against the vocab/scope. `$engine.<key>` must be a known collection;
	// `$item.<member>` must be a real field of the loop's element struct; `$trigger.<member>` must be
	// a field of the event whose chain the node is on. The rule for scope-dependent accessors is
	// NEVER GUESS: they are only checked where the graph pass actually resolved the enclosing scope
	// (an unresolved `$input`/orphan-chain scope is accepted structurally).
	const acc = src.path;
	// `$trigger.<member>` is the accessor twin of the `signal-cross-event` wire check: both read the
	// FIRING event's payload, so a member the owning event doesn't declare is `undefined` at runtime.
	// (`accessorType` cannot type a `$trigger` read — it sees one node, not which chain it is on — so
	// the general type check at the bottom is dead for it; the single-owner case is typed here.)
	if (acc.on === 'trigger' && acc.member !== undefined && triggerEvents?.size) {
		const decls = [...triggerEvents]
			.map((name) => ctx.vocab.events.find((e) => e.name === name))
			.filter((e) => e !== undefined);
		// Judge ONLY when every owning trigger is a declared vocab event — a container-event chain
		// (`<componentId>.on<Event>`) or a `complete:<screen>` entry has no declared payload to check.
		if (decls.length === triggerEvents.size) {
			const field = decls.flatMap((e) => e.payload).find((p) => p.name === acc.member);
			if (!field) {
				const fields = decls.flatMap((e) => e.payload.map((p) => p.name));
				issues.push({
					code: 'accessor-unresolved',
					severity: 'error',
					message: `accessor $trigger.${acc.member} on ${node.id}.${pin.id} is not a field of ${decls
						.map((e) => `'${e.name}'`)
						.join('/')} (${fields.length ? fields.join(', ') : 'no payload fields'})`,
					at: { on: 'pin', node: node.id, pin: pin.id },
				});
				return;
			}
			// It resolves — now type it, but only from an UNAMBIGUOUS single owner: two owning events
			// could declare the same field name at different types, and we never guess.
			if (decls.length === 1 && pin.dataType && !assignable(field.type, pin.dataType)) {
				issues.push({
					code: 'type-mismatch',
					severity: 'error',
					message: `accessor $trigger.${acc.member} on ${node.id}.${pin.id} is ${typeName(
						field.type,
					)} but the pin is ${typeName(pin.dataType)}`,
					at: { on: 'pin', node: node.id, pin: pin.id },
				});
				return;
			}
		}
	}
	if (acc.on === 'engine') {
		// `$engine` reads BOTH halves of the template's engine surface: a COLLECTION (an iterable a
		// `forEach` walks) or a VALUE (a scalar a `branch` guard tests). Only collections used to
		// resolve here, which made every scalar the reader answers — balance, gameType, the free-spin
		// counters — an `accessor-unresolved` error, i.e. unauthorable.
		const value = ctx.vocab.values.find((v) => v.name === acc.key);
		if (!value && !ctx.vocab.collections.some((c) => c.name === acc.key)) {
			issues.push({
				code: 'accessor-unresolved',
				severity: 'error',
				message: `accessor $engine.${acc.key} on ${node.id}.${pin.id} is not a known engine value or collection`,
				at: { on: 'pin', node: node.id, pin: pin.id },
			});
			return;
		}
		// A value carries its type, so the read is checkable — same strictness as the `$trigger` field
		// check above (a collection's element type only matters inside a `forEach`, so it is left).
		if (value && pin.dataType && !assignable(value.type, pin.dataType)) {
			issues.push({
				code: 'type-mismatch',
				severity: 'error',
				message: `accessor $engine.${acc.key} on ${node.id}.${pin.id} is ${typeName(
					value.type,
				)} but the pin is ${typeName(pin.dataType)}`,
				at: { on: 'pin', node: node.id, pin: pin.id },
			});
			return;
		}
	}
	if (acc.on === 'live' && ctx.spawnLayers && !ctx.spawnLayers[acc.layer]) {
		issues.push({
			code: 'spawn-layer-unknown',
			severity: 'error',
			message: `accessor $live.${acc.layer} on ${node.id}.${pin.id} reads a layer no screen of this flow places`,
			at: { on: 'pin', node: node.id, pin: pin.id },
		});
		return;
	}
	if (acc.on === 'item' && acc.member !== undefined && scopeItem?.t === 'instance') {
		if (!instanceHandleField(acc.member)) {
			issues.push({
				code: 'accessor-unresolved',
				severity: 'error',
				message: `accessor $item.${acc.member} on ${node.id}.${pin.id} is not a field of an instance (${Object.keys(INSTANCE_HANDLE_FIELDS).join(', ')})`,
				at: { on: 'pin', node: node.id, pin: pin.id },
			});
			return;
		}
	} else if (acc.on === 'item' && acc.member !== undefined && scopeItem) {
		if (scopeItem.t !== 'struct') {
			issues.push({
				code: 'accessor-unresolved',
				severity: 'error',
				message: `accessor $item.${acc.member} on ${node.id}.${pin.id} reads a member of ${typeName(
					scopeItem,
				)}, which has no members`,
				at: { on: 'pin', node: node.id, pin: pin.id },
			});
			return;
		}
		// An undeclared struct is a vocabulary gap, not an authoring error — don't guess its fields.
		const struct = ctx.vocab.structs.find((s) => s.name === scopeItem.name);
		if (struct && !struct.fields.some((f) => f.name === acc.member)) {
			issues.push({
				code: 'accessor-unresolved',
				severity: 'error',
				message: `accessor $item.${acc.member} on ${node.id}.${pin.id} is not a field of struct ${
					scopeItem.name
				} (${struct.fields.map((f) => f.name).join(', ')})`,
				at: { on: 'pin', node: node.id, pin: pin.id },
			});
			return;
		}
	}
	// The accessor RESOLVES — now check it carries the pin's type (the accessor twin of the data-edge
	// type check). Only fires when BOTH types are known.
	const accType = dataSourceType(ctx, src, scopeItem);
	if (accType && pin.dataType && !assignable(accType, pin.dataType)) {
		issues.push({
			code: 'type-mismatch',
			severity: 'error',
			message: `accessor on ${node.id}.${pin.id} is ${typeName(accType)} but the pin is ${typeName(
				pin.dataType,
			)}`,
			at: { on: 'pin', node: node.id, pin: pin.id },
		});
	}
};

/** A short human name for a `TypeRef`, for issue messages. */
const typeName = (t: TypeRef): string => {
	switch (t.t) {
		case 'enum':
			return `enum ${t.name}`;
		case 'struct':
			return `struct ${t.name}`;
		case 'list':
			return `list<${typeName(t.of)}>`;
		case 'instance':
			return t.component ? `instance<${t.component}>` : 'instance';
		default:
			return t.t;
	}
};
