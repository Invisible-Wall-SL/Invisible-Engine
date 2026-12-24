/**
 * Invisible Flow v2 — the runtime interpreter (schema §10). The graph (dynamic delays fed by
 * `compute`, arithmetic nodes, function inputs/outputs with recursion) is walked directly.
 *
 * The interpreter is PURE logic over an INJECTED environment (`FlowV2Env`) — it never imports
 * a Svelte-rune module, an emitter, or `setTimeout`; a game (or a headless harness) wires those
 * once. That keeps it testable (record the env calls) and keeps the timing REAL (every effect /
 * broadcast / delay is awaited, so a recorded log reflects the true order + resolved durations).
 *
 * It walks two kinds of edges from the schema graph:
 *  - EXEC edges (control): `execFrom(node, execPin)` runs a node, then follows its outgoing exec
 *    edge from that out-pin to the next node. An exec-out with no edge ends the chain.
 *  - DATA edges (value): `resolveDataIn(node, pin)` pulls a value — from a wired source
 *    (event payload / forEach item|index / function input / a `functionCall`'s cached output /
 *    a `compute` evaluated on demand), or from the node's own `DataSource` (literal / accessor).
 *
 * Robustness mirrors v1's parity-safe stance: unknown refs, missing edges, and authored-but-
 * incomplete graphs resolve to a sensible no-op / `undefined` — never a thrown error — so a
 * partially-authored flow degrades gracefully rather than crashing a live round.
 */

import { flattenGroups } from './collapse';
import { containerEventDeclId } from './containerEvents';
import {
	instanceEventFieldOf,
	instanceEventPin,
	instanceInputOf,
	instanceTriggerOf,
	instanceValueOf,
} from './instanceNodes';
import { CUE_SCOPE_PIN } from './pins';
import type { SpawnAt } from './spawn';
import { INSTANCE_REF_HANDLE_PIN, SPAWN_INSTANCE_PIN, SPAWN_TRIGGER_INSTANCE } from './spawnNodes';
import { variableEntries, type FlowStateAccess, type FlowVariableWrite } from './state';
import type {
	Accessor,
	BranchNode,
	Compare,
	ComputeNode,
	ComputeOp,
	ContainerId,
	DataSource,
	DelayNode,
	FlowDoc,
	FlowInstanceNode,
	ForEachNode,
	FunctionId,
	FunctionLibraryDoc,
	Graph,
	Guard,
	InstanceRef,
	InstanceRefNode,
	Node,
	NodeId,
	PinPath,
	TemplateVocabulary,
} from './types';

// ---------------------------------------------------------------------------
// The injected runtime environment. A game wires these to the SAME primitives the coded
// path uses (the emitter, the generic scene mounter, `stateBet` turbo, `waitForTimeout`);
// a harness wires a recorder. The interpreter only ever talks to this surface.
// ---------------------------------------------------------------------------

export interface FlowV2Env {
	/** An `action` node — invoke a named template effect/command with its resolved payload. */
	effect(name: string, payload: Record<string, unknown>): void | Promise<void>;
	/**
	 * A `fireCue` node — broadcast a named cue (with any resolved payload).
	 *
	 * `opts.await` forwards the node's own "Wait for this cue to finish" tick, purely so an env can
	 * SKIP work it would throw away: the game's env measures how long an author-named cue's animation
	 * runs (there is no completion event to listen for — see `cueDuration.ts`), and that walk is
	 * pointless for the overwhelming majority of fires, which nobody waits on. It is a hint, not
	 * permission: the interpreter alone decides whether to await the returned promise, so an env that
	 * ignores `opts` is correct and unchanged.
	 */
	broadcast(
		cue: string,
		payload: Record<string, unknown>,
		opts?: { await?: boolean },
	): void | Promise<void>;
	/** A `delay` node — wait the (already turbo-scaled) duration. */
	waitForTimeout(ms: number): Promise<void>;
	/** The live turbo scalar (`() => isTurbo ? 2 : 1`); a `delay`'s ms is divided by it. */
	timeScale(): number;
	/** A `showContainer` node — mount the referenced scene at the given z. */
	showContainer(containerId: string, z: number): void | Promise<void>;
	/** A `hideContainer` node — unmount the referenced container. */
	hideContainer(containerId: string): void | Promise<void>;
	/** A `showContainer` node with `awaitComplete` — resolve once the container next COMPLETES (its
	 *  `complete:<id>` fires and it is hidden). Blocks the exec chain so an authored overlay holds the
	 *  round until the player taps. Optional: an env without it (a pure recorder) makes the hold a
	 *  no-op (resolves immediately), so a headless harness never deadlocks. */
	awaitContainerComplete?(containerId: string): Promise<void>;
	/** A `showContainer` node's `durationMs` data-out — the wall-clock ms of the container's backing
	 *  scene's LONGEST animation (max over its rig/effect nodes), so an author can wire it into a
	 *  Delay's `ms` and hold for exactly the screen's animation. The env maps the containerId → its
	 *  scene → duration; the generic runtime needs no access to the doc's containers. Optional: an env
	 *  without it (a pure recorder) resolves the pin to `0`, so a headless harness never depends on
	 *  loaded assets. */
	containerAnimationMs?(containerId: string): number;
	/** An `$engine.<key>` accessor read — a template global (e.g. `reels`, `slots`). */
	engineRead(key: string): unknown;
	/** A `textMessage` node's `show`/`hide` exec — raise or clear the node's FLOW-SHOWN flag (the game
	 *  OR-s it with the node's `visibleWhile` state-gate to decide the overlay's visibility). Optional:
	 *  a pure recorder env without it makes show/hide a no-op, so a headless harness never renders. */
	setMessageShown?(nodeId: string, shown: boolean): void;
	/**
	 * A `playCinematic` node's `play` exec — mount + start the cinematic `cinematicId`.
	 *
	 * Resolves when the cinematic REACHES ITS END, so the node can hold the chain with
	 * `awaitComplete`. A looping cinematic never ends, so the implementation resolves immediately
	 * for `loop` — the alternative is a promise nothing can settle. Optional: a pure recorder env
	 * without it makes play a no-op, so a headless harness never mounts anything.
	 */
	playCinematic?(
		cinematicId: string,
		opts: { loop?: boolean; speed?: number },
	): Promise<void> | void;
	/** A `playCinematic` node's `stop` exec — unmount/stop it. */
	stopCinematic?(cinematicId: string): void;
	/**
	 * An `enterMode` node — enter game mode `modeId` now (`nest`) or after the current modes
	 * (`queue`). Optional: a recorder env without it makes the node a no-op.
	 */
	enterMode?(
		modeId: string,
		opts: { policy: 'nest' | 'queue'; cause?: string },
	): void | Promise<void>;
	/** An `exitMode` node — close `modeId` (the mode on screen when undefined). Optional. */
	exitMode?(modeId: string | undefined, total?: number): void | Promise<void>;
	/**
	 * A `componentInstance` node's `fire:<trigger>` exec-in (§6.3) — fire the trigger on THAT placed
	 * instance (its own bus and scope). The game decides what an instance that is not on screen
	 * gets (`apps/lines` `flowV2Runtime`: dropped, with a trace). Optional: a recorder env without
	 * it fires nothing.
	 */
	fireInstanceTrigger?(ref: InstanceRef, trigger: string): void | Promise<void>;
	/** A `componentInstance` node's `in:<input>` data-in, applied on any of its exec-ins — set the
	 *  bool / number / text input on that instance. Optional. */
	setInstanceInput?(ref: InstanceRef, input: string, value: unknown): void;
	/** A `componentInstance` node's `value:<id>` data-out — the instance's current value
	 *  (`<layer>.state`). Optional: a recorder env reads `undefined`. */
	readInstanceValue?(ref: InstanceRef, value: string): unknown;
	/** A `waitForState` node — resolve once the instance's layer is in `state` (at once when it
	 *  already is). Optional: a recorder env without it makes the wait a no-op. */
	awaitInstanceState?(ref: InstanceRef, layer: string, state: string): Promise<void>;
	/**
	 * The game's variables and timers (game-families §3.1–§3.2) — a `$var` read, the Set / Change
	 * Variable nodes and the timer nodes. The store outlives every run (`createFlowState`), held by
	 * the game. Optional: an env without it reads every variable as `undefined` and makes the nodes
	 * no-ops (every doc authored before P10.3 has none).
	 */
	state?: FlowStateAccess;
	/**
	 * A `spawn` node (game-families §3.3) — create an instance of `componentId` in spawn layer
	 * `layer` and return its handle, or `undefined` when the layer refused it (full, not listed, a
	 * cell off its grid). Optional: an env without it spawns nothing.
	 */
	spawn?(layer: string, componentId: string, at: SpawnAt): unknown;
	/** A `despawn` node — remove the instance whose handle this is (one not live: nothing). */
	despawn?(instance: unknown): void;
	/** A `$live.<layer>` read — the layer's live handles. The interpreter copies what it gets, so a
	 *  despawn inside a `forEach` over it is safe either way. Optional: an env without it reads `[]`. */
	liveInstances?(layer: string): readonly unknown[];
	/**
	 * Where a spawned instance's handle lives now, as the placed-instance address the
	 * `componentInstance` env calls take (`setInstanceInput`, `fireInstanceTrigger`,
	 * `readInstanceValue`, `awaitInstanceState`); `undefined` once it is despawned. An
	 * `instanceRef` node and a spawned `waitForState` go through it. Optional: an env without it
	 * reaches no spawned instance.
	 */
	spawnedRef?(instance: unknown): InstanceRef | undefined;
}

/** The lookups + environment a run needs — the template contract, the function library,
 *  and the injected side-effect surface. */
export interface RunContext {
	vocab: TemplateVocabulary;
	library: FunctionLibraryDoc;
	env: FlowV2Env;
	/**
	 * The game mode on screen (`docs/design/hold-and-win.md` §4.5) — a signal goes to that mode's graph
	 * (`FlowDoc.modes`) first. Absent ⇒ only the global graph, as before modes existed.
	 */
	activeMode?: () => string;
}

// ---------------------------------------------------------------------------
// The execution scope — the values a node can read while its chain runs. Threaded
// immutably: a forEach seeds `{ ...scope, item, index }`, a functionCall seeds
// `{ trigger, input }` for the body (a function body sees no outer item/index).
// ---------------------------------------------------------------------------

/**
 * What the function calls and spawns of a run last put out, by node then pin, read back by a data
 * edge from them. Each iteration of a PARALLEL loop has its own, whose writes also reach its
 * parent's: the iterations run the same nodes interleaved, so with one shared record every one of
 * them would read the last one's spawned instance.
 */
class Outputs {
	private readonly byNode = new Map<NodeId, Record<string, unknown>>();
	constructor(private readonly parent?: Outputs) {}
	set(id: NodeId, outputs: Record<string, unknown>): void {
		this.byNode.set(id, outputs);
		this.parent?.set(id, outputs);
	}
	get(id: NodeId): Record<string, unknown> | undefined {
		return this.byNode.get(id) ?? this.parent?.get(id);
	}
}

interface Scope {
	/** The outputs of the parallel iteration this runs in; absent ⇒ the run's own. */
	outputs?: Outputs;
	/** The event payload that seeded this run (`$trigger.*` — read as the event's data-outs). */
	trigger: Record<string, unknown>;
	/** The dispatch context that seeded this run (`$context.*` — e.g. the surrounding `bookEvents`
	 *  list a coded handler's second argument carries). Empty `{}` when the game passes none. */
	context: Record<string, unknown>;
	/** The current forEach element (`$item[.member]`), when inside a loop body. */
	item?: unknown;
	/** The current forEach counter (`$index`), when inside a loop body. */
	index?: number;
	/** A function's resolved inputs (`$input.<name>`), when inside a function body. */
	input?: Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// A per-run interpreter instance. Holds the doc/library/vocab/env + a cache of each
// `functionCall`'s resolved outputs (a call runs earlier in the exec order, so a later
// data read pulls its cached outputs) keyed by call NodeId.
// ---------------------------------------------------------------------------

/**
 * A graph with its groups flattened, kept per graph object: a doc is not edited in place (the game's
 * is fixed for the session, the editor replaces a graph on every edit), so a tick or timer entry that
 * builds an interpreter every frame flattens each graph once, not on every run.
 */
const flatGraphs = new WeakMap<Graph, Graph>();
const flattened = (graph: Graph): Graph => {
	let flat = flatGraphs.get(graph);
	if (!flat) flatGraphs.set(graph, (flat = flattenGroups(graph)));
	return flat;
};

class FlowInterpreter {
	private readonly nodesById = new Map<NodeId, Node>();
	/** What this run's function calls and spawns last put out. */
	private readonly outputs = new Outputs();
	/** Each function's body FLATTENED of groups (§5.2), keyed by function id. */
	private readonly fnBodies = new Map<FunctionId, Graph>();

	private readonly doc: FlowDoc;

	constructor(
		doc: FlowDoc,
		private readonly ctx: RunContext,
	) {
		// §5.2: FLATTEN all `group` nodes back into their bodies BEFORE interpreting — a group is a pure
		// fold, semantically identical to its expanded form, so the interpreter never sees one. Function
		// bodies may also carry groups, so flatten those too.
		this.doc = { ...doc, graph: flattened(doc.graph) };
		this.indexNodes(this.doc.graph);
		// A function body's nodes must also resolve by id (recursion into a call's body).
		for (const fn of ctx.library.functions) {
			const body = flattened(fn.body);
			this.fnBodies.set(fn.id, body);
			this.indexNodes(body);
		}
	}

	private indexNodes(graph: Graph): void {
		for (const node of graph.nodes) this.nodesById.set(node.id, node);
	}

	/**
	 * Find the authored handler for `eventName`, seed the trigger + context scope, and run. Two
	 * possible entries, in order: (1) a dedicated `event` node whose `ref === eventName` (walk its
	 * `exec` out-pin); (2) failing that, the single `gameSignals` node — if the vocab has a NON-INTENT
	 * event named `eventName`, walk FROM that node's exec-out pin named `eventName` (the show-node
	 * pattern: continue from the pin's wired target, the source node is not re-run). No handler for
	 * `eventName` in either → parity-safe no-op.
	 */
	async runEvent(
		eventName: string,
		payload: Record<string, unknown>,
		context: Record<string, unknown>,
	): Promise<void> {
		const entry = this.doc.graph.nodes.find((n) => n.kind === 'event' && n.ref === eventName);
		if (entry) {
			await this.execFrom(this.doc.graph, entry.id, 'exec', { trigger: payload, context });
			return;
		}

		// Fall back to the `gameSignals` node's exec-out pin named `eventName` (book + lifecycle only —
		// an intent event is never a gameSignals pin, so it stays a no-op here).
		const signals = this.doc.graph.nodes.find((n) => n.kind === 'gameSignals');
		if (!signals) return; // no authored handler → parity-safe no-op.
		const surfaced = this.ctx.vocab.events.find(
			(e) => e.name === eventName && e.category !== 'intent',
		);
		if (!surfaced) return; // not a surfaced signal → parity-safe no-op.
		await this.runExecChain(this.doc.graph, signals.id, eventName, { trigger: payload, context });
	}

	/**
	 * Fire a container's component event (the FUSED exec-out pin on a `showContainer` node). The
	 * pin's decl id is `<componentId>.on<Event>`; find the authored exec edge FROM that pin on a
	 * `showContainer` node and walk from the edge's TARGET — the show node is NOT re-run (re-running
	 * it would re-mount the container). No wired edge → parity-safe no-op (the coded press runs).
	 */
	async runContainerEvent(
		componentId: string,
		event: string,
		payload: Record<string, unknown>,
		context: Record<string, unknown>,
	): Promise<void> {
		const declId = containerEventDeclId(componentId, event);
		const edge = this.doc.graph.exec.find(
			(e) => e.from.pin === declId && this.nodesById.get(e.from.node)?.kind === 'showContainer',
		);
		if (!edge) return; // no authored handler for this container-event pin → parity-safe no-op.
		await this.execFrom(this.doc.graph, edge.to.node, edge.to.pin, {
			trigger: payload,
			context,
		});
	}

	/**
	 * Fire a placed instance's raised EVENT (§6.3): the `event:<event>` exec-out on the
	 * `componentInstance` node that names `instanceId`. Walks from the edge's target — the instance
	 * node is not re-run (re-running it would re-apply its inputs). The payload seeds `$trigger`, so
	 * the pin's `event:<event>:<field>` data-outs resolve. No wired edge ⇒ parity-safe no-op.
	 */
	async runInstanceEvent(
		instanceId: string,
		event: string,
		payload: Record<string, unknown>,
		context: Record<string, unknown>,
	): Promise<void> {
		const edge = instanceEventEdge(this.doc.graph, instanceId, event);
		if (!edge) return;
		await this.execFrom(this.doc.graph, edge.to.node, edge.to.pin, { trigger: payload, context });
	}

	/**
	 * Fire a SPAWNED instance's raised event (§3.3): the `event:<event>` exec-out on the
	 * `instanceRef` node of `componentId`. `payload` carries the instance's handle in `instance`.
	 */
	async runSpawnedEvent(
		componentId: string,
		event: string,
		payload: Record<string, unknown>,
		context: Record<string, unknown>,
	): Promise<void> {
		const edge = spawnedEventEdge(this.doc.graph, componentId, event);
		if (!edge) return;
		await this.execFrom(this.doc.graph, edge.to.node, edge.to.pin, { trigger: payload, context });
	}

	/** This run's graph's nodes (groups flattened). */
	nodes(): Node[] {
		return this.doc.graph.nodes;
	}

	/** The ids of this run's graph's nodes `hit` accepts, in graph order (groups flattened). */
	entries(hit: (node: Node) => boolean): string[] {
		return this.doc.graph.nodes.filter(hit).map((n) => n.id);
	}

	/** Run the entry node `nodeId` (an `onVariable` / `onTick` / `onTimer` / `onInput`) with its
	 *  payload as `$trigger`. */
	async runEntry(nodeId: NodeId, trigger: Record<string, unknown>): Promise<void> {
		await this.execFrom(this.doc.graph, nodeId, 'exec', { trigger, context: {} });
	}

	/**
	 * Run every `modeTrigger` (or, for `allFinished`, every `allModesFinished`) entry in this graph
	 * that matches the transition, one after another in graph order.
	 */
	async runModeTransition(transition: FlowModeTransition): Promise<void> {
		const trigger: Record<string, unknown> = {
			...(transition.payload ?? {}),
			mode: transition.mode ?? '',
			cause: transition.cause ?? '',
			total: transition.total ?? 0,
		};
		for (const node of this.doc.graph.nodes) {
			const matches =
				transition.kind === 'allFinished'
					? node.kind === 'allModesFinished'
					: node.kind === 'modeTrigger' &&
						node.modeId === transition.mode &&
						(node.on ?? 'enter') === transition.kind;
			if (matches) await this.execFrom(this.doc.graph, node.id, 'exec', { trigger, context: {} });
		}
	}

	// -------------------------------------------------------------------------
	// Exec walk. Run the node at `nodeId`, then follow its outgoing exec edge FROM
	// `execPinId` (within `graph`) to the next node and continue. Some nodes drive their
	// own follow-on (branch/forEach/sequence/parallel/functionCall) and return the pin(s)
	// to continue from; the default is a single `exec` out.
	// -------------------------------------------------------------------------

	private async execFrom(
		graph: Graph,
		nodeId: NodeId,
		execPinId: string,
		scope: Scope,
	): Promise<void> {
		let node: Node | undefined = this.nodesById.get(nodeId);
		let pin = execPinId;
		// Loop the linear default case to avoid deep recursion on long chains.
		while (node) {
			const next: PinPath | undefined = await this.runNode(graph, node, pin, scope);
			if (!next) return;
			node = this.nodesById.get(next.node);
			pin = next.pin;
		}
	}

	/** Follow the single outgoing exec edge from `(nodeId, pinId)`; `undefined` if none. */
	private nextExec(graph: Graph, nodeId: NodeId, pinId: string): PinPath | undefined {
		const edge = graph.exec.find((e) => e.from.node === nodeId && e.from.pin === pinId);
		return edge?.to;
	}

	/** Run all subchains reachable from `(nodeId, pinId)` to completion (a helper for the
	 *  branch/sequence/parallel/forEach follow-ons that must AWAIT a whole subchain). */
	private async runExecChain(
		graph: Graph,
		nodeId: NodeId,
		pinId: string,
		scope: Scope,
	): Promise<void> {
		const next = this.nextExec(graph, nodeId, pinId);
		if (next) await this.execFrom(graph, next.node, next.pin, scope);
	}

	// -------------------------------------------------------------------------
	// Per-node behaviour. Returns the next `PinPath` to continue the linear walk from, or
	// `undefined` when this node has already driven its own continuation (or ends a chain).
	// -------------------------------------------------------------------------

	private async runNode(
		graph: Graph,
		node: Node,
		execPinId: string,
		scope: Scope,
	): Promise<PinPath | undefined> {
		switch (node.kind) {
			case 'event':
			case 'functionEntry':
			case 'modeTrigger':
			case 'allModesFinished':
			case 'onVariable':
			case 'onTick':
			case 'onTimer':
			case 'onInput':
				// Exec START points: their job is just to hand off to the exec-out.
				return this.nextExec(graph, node.id, 'exec');

			case 'setVariable': {
				// The write applies HERE, synchronously (§3.1): the last write in execution order wins.
				const value = this.resolveDataIn(graph, node.id, 'value', scope);
				if (value !== undefined) this.ctx.env.state?.write(node.variable, value);
				return this.nextExec(graph, node.id, 'exec');
			}

			case 'changeVariable': {
				const by =
					node.op === 'toggle' ? undefined : this.resolveDataIn(graph, node.id, 'by', scope);
				this.ctx.env.state?.change(node.variable, node.op, by, { min: node.min, max: node.max });
				return this.nextExec(graph, node.id, 'exec');
			}

			case 'startTimer': {
				const ms = Number(this.resolveDataIn(graph, node.id, 'ms', scope));
				this.ctx.env.state?.startTimer(node.timer, Number.isFinite(ms) ? ms : 0, !!node.repeat);
				return this.nextExec(graph, node.id, 'exec');
			}

			case 'stopTimer':
				this.ctx.env.state?.stopTimer(node.timer);
				return this.nextExec(graph, node.id, 'exec');

			case 'pauseTimer':
				this.ctx.env.state?.pauseTimer(node.timer, execPinId !== 'resume');
				return this.nextExec(graph, node.id, 'exec');

			case 'enterMode': {
				const cause = this.resolveDataIn(graph, node.id, 'cause', scope);
				if (node.modeId) {
					await this.ctx.env.enterMode?.(node.modeId, {
						policy: node.policy ?? 'nest',
						...(typeof cause === 'string' && cause ? { cause } : {}),
					});
				}
				return this.nextExec(graph, node.id, 'exec');
			}

			case 'exitMode': {
				const raw = this.resolveDataIn(graph, node.id, 'total', scope);
				const total = raw === undefined ? NaN : Number(raw);
				// Blank = the mode this chain is about (a Mode trigger's or a mode event's `mode`), else
				// the mode on screen. So a blank Exit mode in a mode's own exit chain names the mode that
				// just exited (a no-op), never the one underneath it.
				const about = typeof scope.trigger.mode === 'string' ? scope.trigger.mode : undefined;
				await this.ctx.env.exitMode?.(
					node.modeId || about || undefined,
					Number.isFinite(total) ? total : undefined,
				);
				return this.nextExec(graph, node.id, 'exec');
			}

			case 'gameSignals':
				// An exec START point (a mechanic-signal SOURCE): `runEvent` walks FROM its per-event
				// exec-out pin, never re-running it as a mid-chain node. An accidental visit is a
				// safe no-op (it has no single canonical `exec` out-pin to continue from).
				return undefined;

			case 'action':
				await this.ctx.env.effect(node.ref, this.resolvePayload(graph, node, scope));
				return this.nextExec(graph, node.id, 'exec');

			case 'fireCue': {
				// AWAIT the cue's subscribers only when the node opts in (`await: true`), matching the
				// coded handlers' `broadcast` (fire-and-forget) vs `broadcastAsync` (awaited) split. A
				// fire-and-forget cue still triggers its subscribers; the flow just doesn't block.
				const payload = this.resolvePayload(graph, node, scope);
				// The optional scope pin (Phase 12a) joins the payload only when it resolves to a scope,
				// so an unscoped cue — a cleared literal included — broadcasts exactly what it did before
				// the pin existed. A cue that declares a `scope` of its own keeps its own field.
				const declared = this.ctx.vocab.cues
					.find((c) => c.name === node.ref)
					?.payload.some((p) => p.name === CUE_SCOPE_PIN);
				if (!declared) {
					const cueScope = this.resolveDataIn(graph, node.id, CUE_SCOPE_PIN, scope);
					if (cueScope === undefined || cueScope === '') delete payload[CUE_SCOPE_PIN];
					else payload[CUE_SCOPE_PIN] = cueScope;
				}
				const done = this.ctx.env.broadcast(node.ref, payload, { await: !!node.await });
				if (node.await) await done;
				return this.nextExec(graph, node.id, 'exec');
			}

			case 'delay': {
				const ms = this.resolveDelayMs(graph, node, scope);
				const scale = this.ctx.env.timeScale() || 1;
				await this.ctx.env.waitForTimeout(ms / scale);
				return this.nextExec(graph, node.id, 'exec');
			}

			case 'showContainer': {
				await this.ctx.env.showContainer(node.ref, this.zOf(node.ref));
				// ROUND-BLOCK HOLD: when the show node opts in, block the chain until this container next
				// completes (its `complete:<id>` → `hideContainer`, i.e. a tap on a `tapToContinue` overlay).
				// A recorder env without the hook resolves immediately (headless never deadlocks).
				if (node.awaitComplete) await this.ctx.env.awaitContainerComplete?.(node.ref);
				return this.nextExec(graph, node.id, 'exec');
			}

			case 'hideContainer': {
				await this.ctx.env.hideContainer(node.ref);
				return this.nextExec(graph, node.id, 'exec');
			}

			case 'playCinematic': {
				if (execPinId === 'stop') {
					this.ctx.env.stopCinematic?.(node.ref);
					return this.nextExec(graph, node.id, 'exec');
				}
				const started = this.ctx.env.playCinematic?.(node.ref, {
					loop: node.loop,
					speed: node.speed,
				});
				// `awaitComplete` holds the chain until the cinematic reaches its end. Guarded on
				// `!loop`: a looping cinematic never completes, so awaiting one would hang the round
				// for good — the `showContainer{awaitComplete}`-with-no-release trap. `validate` flags
				// the combination at authoring time; this refuses to deadlock even if one slips
				// through (a hand-edited doc, or an older editor).
				if (node.awaitComplete && !node.loop && started) await started;
				return this.nextExec(graph, node.id, 'exec');
			}

			case 'textMessage': {
				// `hide` inlet clears the flow-shown flag; `show` raises it and — if `autoHideMs` is set —
				// schedules a turbo-scaled auto-clear that does NOT block the chain (the message flashes
				// while the round proceeds). Both inlets continue from the single `exec` out-pin.
				if (execPinId === 'hide') {
					this.ctx.env.setMessageShown?.(node.id, false);
				} else {
					this.ctx.env.setMessageShown?.(node.id, true);
					if (node.autoHideMs && node.autoHideMs > 0) {
						const scale = this.ctx.env.timeScale() || 1;
						void this.ctx.env
							.waitForTimeout(node.autoHideMs / scale)
							.then(() => this.ctx.env.setMessageShown?.(node.id, false));
					}
				}
				return this.nextExec(graph, node.id, 'exec');
			}

			case 'branch': {
				const taken = this.evalGuard(graph, node, scope) ? 'then' : 'else';
				return this.nextExec(graph, node.id, taken);
			}

			case 'forEach': {
				await this.runForEach(graph, node, scope);
				return this.nextExec(graph, node.id, 'done');
			}

			case 'sequence': {
				for (let i = 0; i < Math.max(0, node.count); i++) {
					await this.runExecChain(graph, node.id, `then[${i}]`, scope);
				}
				return undefined; // its subchains carry the flow; nothing linear follows.
			}

			case 'parallel': {
				const runs: Promise<void>[] = [];
				for (let i = 0; i < Math.max(0, node.count); i++) {
					runs.push(this.runExecChain(graph, node.id, `then[${i}]`, scope));
				}
				await Promise.all(runs);
				return undefined;
			}

			case 'functionCall': {
				await this.runFunctionCall(graph, node, scope);
				return this.nextExec(graph, node.id, 'exec');
			}

			case 'componentInstance':
				await this.applyInstance(
					graph,
					node,
					execPinId,
					{ container: node.container, instance: node.instance },
					scope,
				);
				return this.nextExec(graph, node.id, 'exec');

			case 'instanceRef': {
				// §3.3: the handle fed (or, on an event chain, the instance that raised it), reached where
				// it lives now; a despawned one takes nothing.
				const ref = this.spawnedRefOf(node.componentId, this.handleOf(graph, node, scope));
				if (ref) await this.applyInstance(graph, node, execPinId, ref, scope);
				return this.nextExec(graph, node.id, 'exec');
			}

			case 'spawn': {
				const at: SpawnAt =
					node.at === 'cell'
						? {
								cell: {
									col: Number(this.resolveDataIn(graph, node.id, 'col', scope)),
									row: Number(this.resolveDataIn(graph, node.id, 'row', scope)),
								},
							}
						: {
								x: Number(this.resolveDataIn(graph, node.id, 'x', scope)),
								y: Number(this.resolveDataIn(graph, node.id, 'y', scope)),
							};
				const instance = this.ctx.env.spawn?.(node.layer, node.componentId, at);
				this.outputsOf(scope).set(node.id, { instance, spawned: instance !== undefined });
				return this.nextExec(graph, node.id, 'exec');
			}

			case 'despawn': {
				const instance = this.resolveDataIn(graph, node.id, SPAWN_INSTANCE_PIN, scope);
				if (instance !== undefined) this.ctx.env.despawn?.(instance);
				return this.nextExec(graph, node.id, 'exec');
			}

			case 'waitForState': {
				const ref: InstanceRef | undefined =
					node.componentId === undefined
						? { container: node.container, instance: node.instance }
						: this.spawnedRefOf(node.componentId, this.handleOf(graph, node, scope));
				if (ref) await this.ctx.env.awaitInstanceState?.(ref, node.layer, node.state);
				return this.nextExec(graph, node.id, 'exec');
			}

			case 'functionResult':
			case 'compute':
				// A result ends a function body (its data-ins are pulled by the caller); a compute
				// is pure and never exec-run (pulled during data resolution). Nothing to continue.
				return undefined;

			case 'group':
				// §5.2: groups are FLATTENED away in the ctor, so the walk never reaches one. An
				// accidental visit is a safe no-op (exhaustiveness for the Node union).
				return undefined;
		}
	}

	/**
	 * §6.3: every fed `in:<input>` data-in is applied first — a wired one, or one with a stored
	 * source — so "set the amount, then fire win" is one node. An unfed input is left alone (every
	 * data-in is optional). A `fire:<trigger>` inlet then fires that trigger on the instance; `set`
	 * fires nothing. An `event:` pin is never an inlet: the event runners walk from its wired target.
	 */
	private async applyInstance(
		graph: Graph,
		node: FlowInstanceNode | InstanceRefNode,
		execPinId: string,
		ref: InstanceRef,
		scope: Scope,
	): Promise<void> {
		const fed = new Set<string>(Object.keys(node.inputs ?? {}));
		for (const edge of graph.data) if (edge.to.node === node.id) fed.add(edge.to.pin);
		for (const pin of fed) {
			const input = instanceInputOf(pin);
			if (input === undefined) continue;
			const value = this.resolveDataIn(graph, node.id, pin, scope);
			if (value !== undefined) this.ctx.env.setInstanceInput?.(ref, input, value);
		}
		const trigger = instanceTriggerOf(execPinId);
		if (trigger !== undefined) await this.ctx.env.fireInstanceTrigger?.(ref, trigger);
	}

	/** The spawned instance a node addresses: its `instance` data-in when it is fed (a wire or a
	 *  stored source — one that resolves nothing, a refused Spawn's, addresses nothing), else, on a
	 *  spawned instance's event chain, the instance that raised the event. */
	private handleOf(graph: Graph, node: Node, scope: Scope): unknown {
		const fed =
			node.inputs?.[SPAWN_INSTANCE_PIN] !== undefined ||
			graph.data.some((e) => e.to.node === node.id && e.to.pin === SPAWN_INSTANCE_PIN);
		return fed
			? this.resolveDataIn(graph, node.id, SPAWN_INSTANCE_PIN, scope)
			: scope.trigger[SPAWN_TRIGGER_INSTANCE];
	}

	/** Where `handle` lives now, when it is a live instance of `componentId` — an instance of
	 *  another component (a mixed live set, another component's event chain) is never addressed. */
	private spawnedRefOf(componentId: string, handle: unknown): InstanceRef | undefined {
		const of = isRecord(handle) ? handle.componentId : undefined;
		if (typeof of === 'string' && of !== componentId) return undefined;
		return this.ctx.env.spawnedRef?.(handle);
	}

	// -------------------------------------------------------------------------
	// forEach. Iterate the resolved list; each iteration seeds `{ ...scope, item, index }`
	// and runs the `body` exec chain to completion. `sequence` awaits each in order;
	// `parallel` runs them concurrently. The `done` continuation is followed by the caller.
	// -------------------------------------------------------------------------

	private outputsOf(scope: Scope): Outputs {
		return scope.outputs ?? this.outputs;
	}

	private async runForEach(graph: Graph, node: ForEachNode, scope: Scope): Promise<void> {
		const list = this.resolveDataIn(graph, node.id, 'in', scope);
		const items = Array.isArray(list) ? list : [];
		const iterate = (item: unknown, index: number, outputs = scope.outputs): Promise<void> =>
			this.runExecChain(graph, node.id, 'body', { ...scope, item, index, outputs });

		if (node.mode === 'parallel') {
			const parent = this.outputsOf(scope);
			await Promise.all(items.map((item, i) => iterate(item, i, new Outputs(parent))));
		} else {
			for (let i = 0; i < items.length; i++) await iterate(items[i], i);
		}
	}

	// -------------------------------------------------------------------------
	// functionCall. Resolve each declared data input in the CURRENT scope, run the target
	// function's body (seeded with `{ trigger, input }`), capture the `functionResult`'s
	// data-ins as the call's outputs, and cache them by the call's id for later data reads.
	// -------------------------------------------------------------------------

	private async runFunctionCall(
		graph: Graph,
		node: Node & { ref: string },
		scope: Scope,
	): Promise<void> {
		const fn = this.ctx.library.functions.find((f) => f.id === node.ref);
		if (!fn) {
			this.outputsOf(scope).set(node.id, {}); // unknown function → no outputs, parity-safe.
			return;
		}
		// The GROUP-FLATTENED body (§5.2), indexed once in the ctor (falls back to the raw body).
		const body = this.fnBodies.get(fn.id) ?? fn.body;

		// Build the input map from the FunctionDef's declared data inputs, resolved in the
		// caller's scope (a wired data-in pulls its edge; else the call node's own DataSource).
		const input: Record<string, unknown> = {};
		for (const pin of fn.inputs) {
			if (pin.kind !== 'data') continue;
			input[pin.id] = this.resolveDataIn(graph, node.id, pin.id, scope);
		}

		const bodyScope: Scope = {
			trigger: scope.trigger,
			context: scope.context,
			input,
			outputs: scope.outputs,
		};
		const entry = body.nodes.find((n) => n.kind === 'functionEntry' && n.ref === fn.id);
		if (entry) await this.execFrom(body, entry.id, 'exec', bodyScope);

		// Capture the outputs from the body's functionResult data-ins.
		const result = body.nodes.find((n) => n.kind === 'functionResult' && n.ref === fn.id);
		const outputs: Record<string, unknown> = {};
		if (result) {
			for (const pin of fn.outputs) {
				if (pin.kind !== 'data') continue;
				outputs[pin.id] = this.resolveDataIn(body, result.id, pin.id, bodyScope);
			}
		}
		this.outputsOf(scope).set(node.id, outputs);
	}

	// -------------------------------------------------------------------------
	// Data resolution. If a data edge feeds `(nodeId, pinId)`, resolve its SOURCE pin;
	// otherwise fall back to the node's own `DataSource` (literal / accessor / unwired wire).
	// -------------------------------------------------------------------------

	private resolveDataIn(graph: Graph, nodeId: NodeId, pinId: string, scope: Scope): unknown {
		const edge = graph.data.find((e) => e.to.node === nodeId && e.to.pin === pinId);
		if (edge) return this.resolveDataOut(graph, edge.from, scope);

		const node = this.nodesById.get(nodeId);
		const src = node?.inputs?.[pinId];
		if (!src) return undefined;
		return this.resolveDataSource(src, scope);
	}

	/**
	 * A Delay's hold in ms, FAIL-SAFE for a wired `ms`. A measurable wire (finite, > 0 — e.g. a
	 * `showContainer.durationMs` that resolved a real animation length) wins. But when the pin CAN'T
	 * measure — the asset isn't loaded, a clip name doesn't match, the scene has no animated node, or
	 * an OLDER runtime doesn't know the pin at all — it yields `0`/`NaN`; feeding that straight to the
	 * timer collapses the hold to 0 and tears the shown screen down the instant it mounts (the "rig
	 * and FX stopped playing" footgun). So an unmeasurable wire falls back to the node's OWN authored
	 * literal `ms` (the author's floor). An UNWIRED Delay is unchanged — it already reads that literal.
	 * Final guard: a non-finite/negative result is `0`.
	 */
	private resolveDelayMs(graph: Graph, node: DelayNode, scope: Scope): number {
		const edge = graph.data.find((e) => e.to.node === node.id && e.to.pin === 'ms');
		if (edge) {
			const wired = Number(this.resolveDataOut(graph, edge.from, scope));
			if (Number.isFinite(wired) && wired > 0) return wired;
		}
		const src = node.inputs?.ms;
		const literal = src === undefined ? NaN : Number(this.resolveDataSource(src, scope));
		return Number.isFinite(literal) && literal >= 0 ? literal : 0;
	}

	/** Resolve the value produced at a data-OUT `(srcNode, srcPin)`. */
	private resolveDataOut(graph: Graph, from: PinPath, scope: Scope): unknown {
		const src = this.nodesById.get(from.node);
		if (!src) return undefined;
		switch (src.kind) {
			case 'event':
			case 'modeTrigger':
			case 'onVariable':
			case 'onTick':
				// An event data-out IS the payload field named by the pin id.
				return scope.trigger[from.pin];
			case 'gameSignals': {
				// A gameSignals data-out pin is `<eventName>.<field>`; since only the firing event's exec
				// chain runs, `scope.trigger` IS that event's payload — resolve the field after the FIRST
				// `.` (a field name never contains a `.`; the event name might, so split once).
				const dot = from.pin.indexOf('.');
				if (dot === -1) return undefined;
				return scope.trigger[from.pin.slice(dot + 1)];
			}
			case 'forEach':
				if (from.pin === 'item') return scope.item;
				if (from.pin === 'index') return scope.index;
				return undefined;
			case 'functionEntry':
				// A function-entry data-out IS the matching input (pin id = input name).
				return scope.input?.[from.pin];
			case 'functionCall':
				// The call already executed earlier in the exec order → read its cached output.
				return this.outputsOf(scope).get(from.node)?.[from.pin];
			case 'compute':
				return this.evalCompute(graph, src, scope);
			case 'showContainer': {
				// The `durationMs` data-out: the backing scene's longest animation in wall-clock ms,
				// computed by the injected env (containerId → scene → max over its animated nodes). A
				// recorder env without the hook resolves it to 0 (headless never depends on loaded assets).
				if (from.pin === 'durationMs') return this.ctx.env.containerAnimationMs?.(src.ref) ?? 0;
				// Otherwise a container-event payload data-out (`<componentId>.on<Event>.<field>`, e.g. a
				// repeater's `onSelect.betModeKey`): read `<field>` from the fired event's trigger payload.
				// Only ONE container-event chain runs at a time, so `scope.trigger` IS that event's payload
				// (`{ betModeKey: key }`). The field is the tail after the last `.` (field names carry none).
				return scope.trigger[from.pin.slice(from.pin.lastIndexOf('.') + 1)];
			}
			case 'componentInstance': {
				// A `value:<id>` data-out reads the live instance through the env (`undefined` when the
				// instance is not on screen, or in a recorder env). An `event:<event>:<field>` data-out is
				// the raised event's payload field: only one instance-event chain runs at a time, so
				// `scope.trigger` IS that event's payload.
				const value = instanceValueOf(from.pin);
				if (value !== undefined) {
					return this.ctx.env.readInstanceValue?.(
						{ container: src.container, instance: src.instance },
						value,
					);
				}
				const field = instanceEventFieldOf(from.pin);
				return field ? scope.trigger[field.field] : undefined;
			}
			case 'instanceRef': {
				const handle = this.handleOf(graph, src, scope);
				const of = isRecord(handle) ? handle.componentId : undefined;
				if (from.pin === INSTANCE_REF_HANDLE_PIN)
					return typeof of === 'string' && of !== src.componentId ? undefined : handle;
				const value = instanceValueOf(from.pin);
				if (value !== undefined) {
					const ref = this.spawnedRefOf(src.componentId, handle);
					return ref ? this.ctx.env.readInstanceValue?.(ref, value) : undefined;
				}
				const field = instanceEventFieldOf(from.pin);
				return field ? scope.trigger[field.field] : undefined;
			}
			case 'spawn': {
				const out = this.outputsOf(scope).get(src.id);
				if (from.pin === SPAWN_INSTANCE_PIN) return out?.instance;
				if (from.pin === 'spawned') return out?.spawned ?? false;
				return undefined;
			}
			default:
				return undefined;
		}
	}

	/** Resolve a literal / accessor / (unwired) wire `DataSource` in scope. */
	private resolveDataSource(src: DataSource, scope: Scope): unknown {
		switch (src.kind) {
			case 'literal':
				return src.value;
			case 'accessor':
				return this.resolveAccessor(src.path, scope);
			case 'wire':
				return undefined; // a wire with no data edge → unfilled.
		}
	}

	private resolveAccessor(acc: Accessor, scope: Scope): unknown {
		switch (acc.on) {
			case 'item':
				if (acc.member === undefined) return scope.item;
				return isRecord(scope.item) ? scope.item[acc.member] : undefined;
			case 'index':
				return scope.index;
			case 'input':
				return scope.input?.[acc.name];
			case 'engine':
				return this.ctx.env.engineRead(acc.key);
			case 'trigger':
				// No member → the WHOLE event payload (e.g. a mechanic effect that consumes the raw
				// book event); a member → that payload field.
				return acc.member === undefined ? scope.trigger : scope.trigger[acc.member];
			case 'context':
				return acc.member === undefined ? scope.context : scope.context[acc.member];
			case 'var':
				return this.ctx.env.state?.read(acc.id);
			case 'live':
				// A copy, always: `runForEach` iterates what it is handed, and a despawn in the body
				// must not shift the walk (§3.3).
				return [...(this.ctx.env.liveInstances?.(acc.layer) ?? [])];
		}
	}

	// -------------------------------------------------------------------------
	// compute. A pure value op, pulled on demand: resolve its operand DataSources
	// (a `wire` operand pulls that compute's own data edge) and apply the op.
	// -------------------------------------------------------------------------

	private evalCompute(graph: Graph, node: ComputeNode, scope: Scope): unknown {
		const op: ComputeOp = node.compute;
		if (op.op === 'member') {
			const on = this.resolveOperand(graph, node.id, 'on', op.on, scope);
			return isRecord(on) ? on[op.member] : undefined;
		}
		const a = Number(this.resolveOperand(graph, node.id, 'a', op.a, scope));
		const b = Number(this.resolveOperand(graph, node.id, 'b', op.b, scope));
		const av = Number.isFinite(a) ? a : 0;
		const bv = Number.isFinite(b) ? b : 0;
		switch (op.op) {
			case 'add':
				return av + bv;
			case 'sub':
				return av - bv;
			case 'mul':
				return av * bv;
			case 'div':
				return bv === 0 ? 0 : av / bv;
		}
	}

	/** Resolve a single compute operand: a `wire` source pulls the compute's own data edge
	 *  at that pin; a literal/accessor resolves in scope. */
	private resolveOperand(
		graph: Graph,
		nodeId: NodeId,
		pinId: string,
		src: DataSource,
		scope: Scope,
	): unknown {
		if (src.kind === 'wire') return this.resolveDataIn(graph, nodeId, pinId, scope);
		return this.resolveDataSource(src, scope);
	}

	// -------------------------------------------------------------------------
	// Guards (branch). A small comparison set — resolve each Compare's operands, apply the
	// op; `all` = AND, `any` = OR. An empty guard is vacuously true.
	// -------------------------------------------------------------------------

	private evalGuard(graph: Graph, node: BranchNode, scope: Scope): boolean {
		const guard: Guard = node.guard;
		const cmp = (c: Compare, i: number, group: 'all' | 'any'): boolean => {
			const left = this.resolveOperand(graph, node.id, `${group}.${i}.left`, c.left, scope);
			const right = this.resolveOperand(graph, node.id, `${group}.${i}.right`, c.right, scope);
			return compare(left, c.op, right);
		};
		const all = guard.all ?? [];
		const any = guard.any ?? [];
		const allOk = all.every((c, i) => cmp(c, i, 'all'));
		const anyOk = any.length === 0 ? true : any.some((c, i) => cmp(c, i, 'any'));
		return allOk && anyOk;
	}

	// -------------------------------------------------------------------------
	// payload. `{}` keyed by each of the node's DATA-IN pin ids → its resolved value.
	// (For an action/fireCue whose ref doesn't resolve, there are no declared params, so
	// its `inputs` map is the only pin source — mirror it directly.)
	// -------------------------------------------------------------------------

	private resolvePayload(
		graph: Graph,
		node: Node & { ref: string },
		scope: Scope,
	): Record<string, unknown> {
		const pinIds = this.payloadPinIds(node);
		const payload: Record<string, unknown> = {};
		for (const pinId of pinIds) payload[pinId] = this.resolveDataIn(graph, node.id, pinId, scope);
		return payload;
	}

	/** The DATA-IN pin ids of an action/fireCue: the declared params, unioned with any keys
	 *  present in the node's own `inputs` map (robust to an unresolved ref). */
	private payloadPinIds(node: Node & { ref: string }): string[] {
		const ids = new Set<string>(Object.keys(node.inputs ?? {}));
		if (node.kind === 'action') {
			const decl = this.ctx.vocab.actions.find((a) => a.name === node.ref);
			for (const p of decl?.params ?? []) ids.add(p.name);
		} else if (node.kind === 'fireCue') {
			const decl = this.ctx.vocab.cues.find((c) => c.name === node.ref);
			for (const p of decl?.payload ?? []) ids.add(p.name);
		}
		return [...ids];
	}

	private zOf(containerId: string): number {
		return this.doc.containers.find((c) => c.id === containerId)?.z ?? 0;
	}
}

// ---------------------------------------------------------------------------
// Helpers.
// ---------------------------------------------------------------------------

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

/** The bounded comparison set (schema §3 Guard) — no coercion beyond number/string equality. */
const compare = (left: unknown, op: Compare['op'], right: unknown): boolean => {
	switch (op) {
		case 'eq':
			return left === right;
		case 'ne':
			return left !== right;
		case 'lt':
			return numeric(left) < numeric(right);
		case 'lte':
			return numeric(left) <= numeric(right);
		case 'gt':
			return numeric(left) > numeric(right);
		case 'gte':
			return numeric(left) >= numeric(right);
	}
};

const numeric = (v: unknown): number => {
	const n = Number(v);
	return Number.isFinite(n) ? n : NaN;
};

// ---------------------------------------------------------------------------
// The one entry point a game (or harness) calls when a book/game event fires.
// ---------------------------------------------------------------------------

/**
 * Run the authored handler for `eventName` with `payload`. Finds the matching `event` node,
 * seeds a trigger scope, and walks its exec chain. If no `event` node reacts to `eventName`,
 * it is a no-op (parity-safe: an un-authored event falls through to the coded handler).
 */
export const runFlowEvent = async (
	doc: FlowDoc,
	ctx: RunContext,
	eventName: string,
	payload: Record<string, unknown>,
	context: Record<string, unknown> = {},
): Promise<void> => {
	const interpreter = new FlowInterpreter(scopeForSignal(doc, ctx.activeMode?.(), eventName), ctx);
	await interpreter.runEvent(eventName, payload, context);
};

// ---------------------------------------------------------------------------
// GAME MODES (`docs/design/hold-and-win.md` §4.5). A FlowDoc carries a global `graph` plus one graph
// per mode (`modes`). Every entry point below picks ONE graph and runs the unchanged interpreter over
// `{ ...doc, graph }`, so the walk itself knows nothing about modes.
// ---------------------------------------------------------------------------

/** One move of the engine's mode stack, as the flow sees it (`engine-game` `ModeTransition`). */
export interface FlowModeTransition {
	kind: 'enter' | 'exit' | 'resume' | 'allFinished';
	mode?: string;
	cause?: string;
	total?: number;
	payload?: Record<string, unknown>;
}

/** Mode `modeId`'s own graph, if the doc has one. */
export const flowModeGraph = (doc: FlowDoc, modeId: string | undefined): Graph | undefined =>
	modeId ? doc.modes?.[modeId]?.graph : undefined;

/** Every graph of the doc — the global one (no `modeId`) first, then each mode's. */
export const flowGraphs = (doc: FlowDoc): { modeId?: string; graph: Graph }[] => [
	{ graph: doc.graph },
	...Object.entries(doc.modes ?? {})
		.filter(([, scope]) => scope?.graph)
		.map(([modeId, scope]) => ({ modeId, graph: scope.graph })),
];

const withGraph = (doc: FlowDoc, graph: Graph): FlowDoc => ({ ...doc, graph });

/** Does `graph` handle `eventName` — an `event` node for it, or a wired `gameSignals` pin? */
export const graphHandlesSignal = (graph: Graph, eventName: string): boolean =>
	graph.nodes.some((n) => n.kind === 'event' && n.ref === eventName) ||
	graphOwnsSignal(graph, eventName);

/** The doc to run `eventName` on: the active mode's graph when it handles the signal, else global. */
const scopeForSignal = (doc: FlowDoc, modeId: string | undefined, eventName: string): FlowDoc => {
	const graph = flowModeGraph(doc, modeId);
	return graph && graphHandlesSignal(graph, eventName) ? withGraph(doc, graph) : doc;
};

/** Does `graph` (or a group body inside it) hold a node `hit` accepts? */
const graphHas = (graph: Graph, hit: (node: Node) => boolean): boolean =>
	graph.nodes.some((n) => hit(n) || (n.kind === 'group' && graphHas(n.body, hit)));

/**
 * Does an exec chain of `graph` from the nodes `starts` reach a node `hit` accepts? A group on the
 * chain counts as a whole. A call into the function library is not followed.
 */
const chainReaches = (
	graph: Graph,
	starts: readonly string[],
	hit: (node: Node) => boolean,
): boolean => {
	const byId = new Map(graph.nodes.map((n) => [n.id, n] as const));
	const seen = new Set<string>();
	const queue = [...starts];
	for (let id = queue.pop(); id !== undefined; id = queue.pop()) {
		if (seen.has(id)) continue;
		seen.add(id);
		const node = byId.get(id);
		if (node && (hit(node) || (node.kind === 'group' && graphHas(node.body, hit)))) return true;
		for (const e of graph.exec) if (e.from.node === id) queue.push(e.to.node);
	}
	return false;
};

/** The nodes the chain for `eventName` starts at in `graph`: its `event` nodes and the targets of
 *  its `gameSignals` pin. */
const signalChainStarts = (graph: Graph, eventName: string): string[] => {
	const signals = new Set(graph.nodes.filter((n) => n.kind === 'gameSignals').map((n) => n.id));
	return [
		...graph.exec
			.filter((e) => e.from.pin === eventName && signals.has(e.from.node))
			.map((e) => e.to.node),
		...graph.nodes.filter((n) => n.kind === 'event' && n.ref === eventName).map((n) => n.id),
	];
};

const holdsForTap = (node: Node): boolean =>
	node.kind === 'showContainer' && node.awaitComplete === true;

/**
 * Does the chain a flow runs for `eventName` reach an action calling `action`? The chain is the
 * graph the runtime picks for the signal (the active mode's when it handles it, else the global
 * one), walked along exec wires from its `event` nodes and its `gameSignals` pin. A group on the
 * chain counts as a whole. A call into the function library is not followed.
 */
export const signalChainCallsAction = (
	doc: FlowDoc,
	modeId: string | undefined,
	eventName: string,
	action: string,
): boolean => {
	const { graph } = scopeForSignal(doc, modeId, eventName);
	return chainReaches(
		graph,
		signalChainStarts(graph, eventName),
		(n) => n.kind === 'action' && n.ref === action,
	);
};

/**
 * Does entering mode `modeId` by the book event `eventName` hold for the player — a held Show
 * (`showContainer{awaitComplete}`) on one of the mode's Mode trigger (enter) chains (its own graph's
 * or the global one's), or on the chain the flow runs for `eventName` with the mode on screen?
 */
export const modeEntryHolds = (doc: FlowDoc, modeId: string, eventName: string): boolean => {
	const { graph } = scopeForSignal(doc, modeId, eventName);
	if (chainReaches(graph, signalChainStarts(graph, eventName), holdsForTap)) return true;
	return [flowModeGraph(doc, modeId), doc.graph].some(
		(g) =>
			!!g &&
			chainReaches(
				g,
				g.nodes
					.filter(
						(n) => n.kind === 'modeTrigger' && n.modeId === modeId && (n.on ?? 'enter') === 'enter',
					)
					.map((n) => n.id),
				holdsForTap,
			),
	);
};

/**
 * Present a mode-stack transition: the matching `modeTrigger` entries of the mode's OWN graph, then
 * those of the global graph. An `allFinished` runs the `allModesFinished` entries of the `basegame`
 * graph, then the global graph. A doc with no such entry is a no-op.
 */
export const runFlowModeTransition = async (
	doc: FlowDoc,
	ctx: RunContext,
	transition: FlowModeTransition,
): Promise<void> => {
	const own = flowModeGraph(doc, transition.kind === 'allFinished' ? 'basegame' : transition.mode);
	for (const graph of [own, doc.graph]) {
		if (!graph) continue;
		await new FlowInterpreter(withGraph(doc, graph), ctx).runModeTransition(transition);
	}
};

/**
 * Something the game's variable and timer store (`state.ts`) says is due: a timer ran out, a tick
 * node's period came round, a mapped key went down or up, or a batch of variable writes was flushed.
 */
export type FlowStateEntry =
	| { kind: 'timer'; timer: string }
	| { kind: 'tick'; node: string; dt: number }
	| { kind: 'input'; action: string; phase: 'down' | 'up' }
	| { kind: 'variables'; batch: readonly FlowVariableWrite[] };

const stateEntryHit = (
	entry: Exclude<FlowStateEntry, { kind: 'variables' }>,
): ((node: Node) => boolean) => {
	switch (entry.kind) {
		case 'timer':
			return (n) => n.kind === 'onTimer' && n.timer === entry.timer;
		case 'tick':
			return (n) => n.kind === 'onTick' && n.id === entry.node;
		case 'input':
			return (n) =>
				n.kind === 'onInput' && n.action === entry.action && (n.phase ?? 'down') === entry.phase;
	}
};

/**
 * Run the entries `entry` fires (§3.1–§3.2), one after another in graph order: the active mode's
 * graph when it has one for it, else the global graph — the rule a signal follows. A tick names its
 * node, so a mode's tick runs only while that mode is on screen. A variables batch is split per
 * variable by the same rule, so a mode's On variable for one variable never hides the global graph's
 * for another; each `onVariable` entry it fires (`variableEntries`) runs with `{ value, previous }`.
 * A tick seeds `{ dt }`. Nothing to run ⇒ no interpreter is built.
 */
export const runFlowStateEntry = async (
	doc: FlowDoc,
	ctx: RunContext,
	entry: FlowStateEntry,
): Promise<void> => {
	const modeGraph = flowModeGraph(doc, ctx.activeMode?.());
	if (entry.kind === 'variables') {
		const watches = (graph: Graph | undefined, id: string): boolean =>
			!!graph && graphHas(graph, (n) => n.kind === 'onVariable' && n.variable === id);
		const parts: { graph: Graph; batch: FlowVariableWrite[] }[] = [];
		const part = (graph: Graph, w: FlowVariableWrite): void => {
			const found = parts.find((p) => p.graph === graph);
			if (found) found.batch.push(w);
			else parts.push({ graph, batch: [w] });
		};
		for (const w of entry.batch) {
			if (modeGraph && watches(modeGraph, w.id)) part(modeGraph, w);
			else if (watches(doc.graph, w.id)) part(doc.graph, w);
		}
		for (const { graph, batch } of parts) {
			const run = new FlowInterpreter(withGraph(doc, graph), ctx);
			const fires = variableEntries({ nodes: run.nodes(), exec: [], data: [] }, batch);
			for (const fire of fires)
				await run.runEntry(fire.node, { value: fire.value, previous: fire.previous });
		}
		return;
	}
	const hit = stateEntryHit(entry);
	// A tick names one node of one graph: the flattened ids the store reported tell which.
	const holds = (graph: Graph): boolean =>
		entry.kind === 'tick'
			? flattened(graph).nodes.some((n) => n.id === entry.node && n.kind === 'onTick')
			: graphHas(graph, hit);
	const graph =
		modeGraph && holds(modeGraph) ? modeGraph : holds(doc.graph) ? doc.graph : undefined;
	if (!graph) return;
	const run = new FlowInterpreter(graph === doc.graph ? doc : withGraph(doc, graph), ctx);
	const trigger: Record<string, unknown> = entry.kind === 'tick' ? { dt: entry.dt } : {};
	for (const id of run.entries(hit)) await run.runEntry(id, trigger);
};

/** Does the doc react to mode transitions at all (so a game can skip a run for each one)? */
export const flowHandlesModeTransitions = (doc: FlowDoc): boolean =>
	flowGraphs(doc).some(({ graph }) =>
		graph.nodes.some((n) => n.kind === 'modeTrigger' || n.kind === 'allModesFinished'),
	);

/**
 * Run the authored handler for a container's component event (`<componentId>` firing `<event>`).
 * Entry is the FUSED exec-out pin on a `showContainer` node — the interpreter walks FROM the pin's
 * wired target, without re-running the show node. If no exec edge is wired from that pin, it is a
 * no-op (parity-safe: an un-authored press falls through to the coded handler). Mirrors `runFlowEvent`.
 */
export const runFlowContainerEvent = async (
	doc: FlowDoc,
	ctx: RunContext,
	componentId: string,
	event: string,
	payload: Record<string, unknown> = {},
	context: Record<string, unknown> = {},
): Promise<void> => {
	const modeGraph = flowModeGraph(doc, ctx.activeMode?.());
	const scoped =
		modeGraph && graphOwnsContainerEvent(modeGraph, componentId, event)
			? withGraph(doc, modeGraph)
			: doc;
	const interpreter = new FlowInterpreter(scoped, ctx);
	await interpreter.runContainerEvent(componentId, event, payload, context);
};

/**
 * PURE ownership predicate — true iff the FlowDoc wires an exec edge FROM a `showContainer` node's
 * fused pin for `<componentId>.on<Event>`. The game (Part 2) calls this to SUPPRESS the coded press
 * when the flow owns it, so the two never double-fire. No env/ctx needed — a static graph read.
 */
export const flowOwnsContainerEvent = (
	doc: FlowDoc,
	componentId: string,
	event: string,
	activeMode?: string,
): boolean => {
	const modeGraph = flowModeGraph(doc, activeMode);
	return (
		graphOwnsContainerEvent(doc.graph, componentId, event) ||
		(modeGraph !== undefined && graphOwnsContainerEvent(modeGraph, componentId, event))
	);
};

const graphOwnsContainerEvent = (graph: Graph, componentId: string, event: string): boolean => {
	const declId = containerEventDeclId(componentId, event);
	const nodesById = new Map(graph.nodes.map((n) => [n.id, n] as const));
	return graph.exec.some(
		(e) => e.from.pin === declId && nodesById.get(e.from.node)?.kind === 'showContainer',
	);
};

/** Which node an instance event belongs to: the placed `componentInstance` naming an instance, or
 *  the `instanceRef` of a spawned component. */
type InstanceEventOwner = (node: Node) => boolean;

const placedOwner =
	(instanceId: string): InstanceEventOwner =>
	(node) =>
		node.kind === 'componentInstance' && node.instance === instanceId;

const spawnedOwner =
	(componentId: string): InstanceEventOwner =>
	(node) =>
		node.kind === 'instanceRef' && node.componentId === componentId;

/**
 * Does `pin` of `node` carry the `event:<event>` exec-out of a node `owns` accepts — directly, or
 * through a group's `out_<i>` boundary pin whose `inner` leads there, however many groups deep (a
 * node inside B inside A reaches the outer graph through A's pin, whose `inner` is B's pin, whose
 * `inner` is the node's)?
 */
const carriesInstanceEvent = (
	node: Node | undefined,
	pin: string,
	owns: InstanceEventOwner,
	eventPin: string,
): boolean => {
	if (node?.kind === 'componentInstance' || node?.kind === 'instanceRef')
		return owns(node) && pin === eventPin;
	// Read defensively: this runs at click time on the stored doc, and a malformed group (no
	// `boundary`, a pin without `inner`, a body without `nodes`) simply does not own the event.
	if (node?.kind !== 'group') return false;
	const b = (node.boundary ?? []).find(
		(p) => p?.id === pin && p.dir === 'out' && p.kind === 'exec',
	);
	if (!b?.inner) return false;
	const inner = (node.body?.nodes ?? []).find((n) => !!n && n.id === b.inner.node);
	return carriesInstanceEvent(inner, b.inner.pin, owns, eventPin);
};

/**
 * The exec edge out of the `event:<event>` pin of the node `owns` accepts. An interpreter's graph
 * is flattened, so the edge is on it directly. The OWNERSHIP read runs on the stored doc, where a
 * group keeps its body: a wire inside the body is found there, and a wire that CROSSES one or more
 * group boundaries is stored on the graph outside them from the outermost group's `out_<i>` pin,
 * which `carriesInstanceEvent` follows back in. Never flattens (which rewires and throws on a
 * malformed group; this runs at click time). A second node owning the same event is a validation
 * error (`instance-event-duplicate`); the first wire wins here.
 */
const ownedEventEdge = (
	graph: Graph,
	owns: InstanceEventOwner,
	event: string,
): { to: PinPath } | undefined => {
	// Read defensively, like `carriesInstanceEvent`: a stored group body may be malformed.
	const pin = instanceEventPin(event);
	const nodes = (graph.nodes ?? []).filter((n): n is Node => !!n && typeof n === 'object');
	const nodeById = new Map(nodes.map((n) => [n.id, n] as const));
	const edge = (graph.exec ?? []).find(
		(e) => !!e?.from && carriesInstanceEvent(nodeById.get(e.from.node), e.from.pin, owns, pin),
	);
	if (edge) return edge;
	for (const node of nodes) {
		if (node?.kind !== 'group' || !node.body) continue;
		const inner = ownedEventEdge(node.body, owns, event);
		if (inner) return inner;
	}
	return undefined;
};

/** The exec edge out of the `event:<event>` pin of the `componentInstance` naming `instanceId`. */
const instanceEventEdge = (
	graph: Graph,
	instanceId: string,
	event: string,
): { to: PinPath } | undefined => ownedEventEdge(graph, placedOwner(instanceId), event);

/** The exec edge out of the `event:<event>` pin of the `instanceRef` of `componentId` (§3.3). */
const spawnedEventEdge = (
	graph: Graph,
	componentId: string,
	event: string,
): { to: PinPath } | undefined => ownedEventEdge(graph, spawnedOwner(componentId), event);

/**
 * Run the authored chain for a placed instance's raised EVENT (`<instanceId>` raising `<event>`,
 * §6.3) — the instance-node twin of {@link runFlowContainerEvent}. Entry is the `event:<event>`
 * exec-out of the `componentInstance` node naming the instance; the walk starts at its wired target.
 * The active mode's graph first when it owns the event, else the global one. Unwired ⇒ no-op.
 */
export const runFlowInstanceEvent = async (
	doc: FlowDoc,
	ctx: RunContext,
	instanceId: string,
	event: string,
	payload: Record<string, unknown> = {},
	context: Record<string, unknown> = {},
): Promise<void> => {
	const modeGraph = flowModeGraph(doc, ctx.activeMode?.());
	const scoped =
		modeGraph && instanceEventEdge(modeGraph, instanceId, event) ? withGraph(doc, modeGraph) : doc;
	await new FlowInterpreter(scoped, ctx).runInstanceEvent(instanceId, event, payload, context);
};

/**
 * PURE ownership predicate — true iff the FlowDoc wires an exec edge FROM the `event:<event>` pin of
 * a `componentInstance` node naming `instanceId`, in the global graph or the active mode's. Events
 * have their own namespace: a press or `action` pin of the same name never counts, and an owned
 * event never suppresses a press (nothing coded runs for a raised event).
 */
export const flowOwnsInstanceEvent = (
	doc: FlowDoc,
	instanceId: string,
	event: string,
	activeMode?: string,
): boolean => {
	const modeGraph = flowModeGraph(doc, activeMode);
	return (
		instanceEventEdge(doc.graph, instanceId, event) !== undefined ||
		(modeGraph !== undefined && instanceEventEdge(modeGraph, instanceId, event) !== undefined)
	);
};

/**
 * Run the authored chain for a SPAWNED instance's raised event (§3.3): the `event:<event>` exec-out
 * of the `instanceRef` node of `componentId`, with the raising instance's handle in
 * `$trigger.instance` (beside the event's payload fields). The active mode's graph first when it
 * owns the event, else the global one. Unwired ⇒ no-op.
 */
export const runFlowSpawnedEvent = async (
	doc: FlowDoc,
	ctx: RunContext,
	componentId: string,
	event: string,
	instance: unknown,
	payload: Record<string, unknown> = {},
	context: Record<string, unknown> = {},
): Promise<void> => {
	const modeGraph = flowModeGraph(doc, ctx.activeMode?.());
	const scoped =
		modeGraph && spawnedEventEdge(modeGraph, componentId, event) ? withGraph(doc, modeGraph) : doc;
	await new FlowInterpreter(scoped, ctx).runSpawnedEvent(
		componentId,
		event,
		{ ...payload, [SPAWN_TRIGGER_INSTANCE]: instance },
		context,
	);
};

/** PURE ownership predicate — does the doc wire the `event:<event>` pin of an `instanceRef` of
 *  `componentId`, in the global graph or the active mode's? */
export const flowOwnsSpawnedEvent = (
	doc: FlowDoc,
	componentId: string,
	event: string,
	activeMode?: string,
): boolean => {
	const modeGraph = flowModeGraph(doc, activeMode);
	return (
		spawnedEventEdge(doc.graph, componentId, event) !== undefined ||
		(modeGraph !== undefined && spawnedEventEdge(modeGraph, componentId, event) !== undefined)
	);
};

/**
 * PURE ownership predicate — true iff the FlowDoc wires an exec edge FROM a `gameSignals` node's
 * exec-out pin named `eventName`. The `gameSignals` node surfaces ALL book+lifecycle events, but
 * the author only WIRES some; ownership must be gated on the signal being wired, else an UNWIRED
 * signal would suppress its coded handler and drop the event. The game (Part 2) calls this to
 * SUPPRESS the coded handler ONLY for wired signals, so the two never double-fire. Mirrors
 * `flowOwnsContainerEvent`'s shape — no env/ctx needed, a static graph read.
 */
export const flowOwnsSignal = (doc: FlowDoc, eventName: string, activeMode?: string): boolean => {
	const modeGraph = flowModeGraph(doc, activeMode);
	return (
		graphOwnsSignal(doc.graph, eventName) ||
		(modeGraph !== undefined && graphHandlesSignal(modeGraph, eventName))
	);
};

function graphOwnsSignal(graph: Graph, eventName: string): boolean {
	const nodesById = new Map(graph.nodes.map((n) => [n.id, n] as const));
	return graph.exec.some(
		(e) => e.from.pin === eventName && nodesById.get(e.from.node)?.kind === 'gameSignals',
	);
}

/**
 * Lifecycle signals that MOUNT SCREENS. They only take effect when the flow DRIVES SCREENS (i.e. it
 * owns `load`, so `flowV2DrivesScreens` is true and the mount model's shown set becomes the active
 * screen set). A flow that owns one of these WITHOUT owning `load` cannot mount the screen it points
 * at — yet its ownership still SUPPRESSES the coded lifecycle path — which is the "half-on" dead
 * state that silently hides the game (e.g. the basegame board / reel never mounts). Book events are
 * deliberately NOT here: they present OVER whatever screen is mounted (driven or coded), so their
 * ownership is always safe.
 */
export const SCREEN_LIFECYCLE_SIGNALS: ReadonlySet<string> = new Set(['load', 'tapToStart']);

/** A FlowDoc's screen-driving posture — see {@link flowScreenDrivingStatus}. */
export interface FlowScreenDrivingStatus {
	/** The flow authors the `load` entry (an `event` node with `ref: 'load'` OR a wired `gameSignals`
	 *  `load` exec pin) ⇒ it is the SOLE screen renderer (`flowV2DrivesScreens`). */
	drivesScreens: boolean;
	/** The flow has `showContainer`/`hideContainer` nodes ⇒ it INTENDS to mount/unmount screens. */
	hasContainerNodes: boolean;
	/** HALF-ON: screen-driving intent (container nodes) but it does NOT own `load`, so it cannot
	 *  actually mount screens while its ownership suppresses the coded path — the dead state a game
	 *  must guard against. */
	halfOn: boolean;
}

/**
 * Classify a FlowDoc's screen-driving posture (a pure graph read). `halfOn` is the dangerous state
 * an engine must guard: `showContainer`/`hideContainer` nodes are present (so the author intends to
 * drive screens) but the flow does NOT own `load` (so `flowV2DrivesScreens` is false and those
 * container shows never reach the active screen set). Owning `tapToStart` ALONE (e.g. to unlock
 * audio) is deliberately NOT half-on — only a container node signals an intent to MOUNT a screen, so
 * a purely audio/book-event flow that happens to wire `tapToStart` is never flagged.
 */
export const flowScreenDrivingStatus = (doc: FlowDoc): FlowScreenDrivingStatus => {
	const drivesScreens =
		doc.graph.nodes.some((n) => n.kind === 'event' && n.ref === 'load') ||
		flowOwnsSignal(doc, 'load');
	const hasContainerNodes = doc.graph.nodes.some(
		(n) => n.kind === 'showContainer' || n.kind === 'hideContainer',
	);
	return { drivesScreens, hasContainerNodes, halfOn: !drivesScreens && hasContainerNodes };
};

/**
 * PURE graph read — the set of container ids that some `showContainer{awaitComplete}` node targets,
 * i.e. the containers that CAN register a round-block hold. The mount model uses this to SCOPE its
 * order-independent completion latch: a `complete(id)` that arrives before its hold is registered is
 * only latched for one of these declared targets, so a persistent container (basegame/hudBar — never
 * an await target) is never spuriously latched and a later `awaitComplete` on it can't pre-resolve.
 */
export const awaitCompleteContainerIds = (doc: FlowDoc): Set<ContainerId> => {
	const ids = new Set<ContainerId>();
	for (const { graph } of flowGraphs(doc)) {
		for (const node of graph.nodes) {
			if (node.kind === 'showContainer' && node.awaitComplete) ids.add(node.ref);
		}
	}
	return ids;
};
/**
 * PURE graph read — the set of container ids some `hideContainer` node targets, i.e. the containers
 * this doc ever takes back down.
 *
 * It exists to tell two INCOMPATIBLE authoring models apart, because a consumer that reads "is this
 * container mounted?" means completely different things under each:
 *
 *  - **SHOW/HIDE PER ROUND** (Book of Borut) — a celebration container is shown when its
 *    presentation starts and hidden when it ends, so MOUNTED means "on screen right now".
 *  - **MOUNT ONCE, TOGGLE BY CUE** (`drivenSeed`, and therefore every project seeded from it) — the
 *    free-spin intro/outro containers are shown at start-up and NEVER hidden; their bound components
 *    render nothing until a `freeSpinIntroShow`-style cue fires. There MOUNTED means nothing at all:
 *    it is true for the whole session.
 *
 * The spin-button celebration lock (`apps/lines` `Game.svelte`) reads this to pick the right test per
 * container: one in this set still locks on MOUNT (unchanged), one that is not must be judged by its
 * visibility CUE instead. Without the split, a seeded flow pins the lock on from boot — found live on
 * `invisible_wall/test6`, whose turbo button was greyed for the entire session and whose slam-stop was
 * dead, because `freeSpinIntro`/`freeSpinOutro` were shown once at start and never hidden.
 *
 * Group BODIES are walked too (unlike {@link awaitCompleteContainerIds}, which reads the top level
 * only): a `hideContainer` collapsed into a group is still a hide, and missing one would silently
 * switch that container back to the cue test. Done with a plain recursive scan rather than
 * `flattenGroups`, which rewires edges and THROWS on a malformed group — this is a boot-time read and
 * must not be able to take the game down for a graph the interpreter itself tolerates.
 *
 * LIMITATION: a `hideContainer` living inside a shared FUNCTION body is not seen (the function library
 * is a separate doc this pure read has no handle on). Such a container falls back to the cue test, so
 * the lock can only ever fail OPEN — the celebration stays slam-skippable, which is the pre-lock
 * behaviour. Failing open is the deliberate direction: failing closed is what left `test6`'s HUD dead.
 */
export const hideContainerIds = (doc: FlowDoc): Set<ContainerId> => {
	const ids = new Set<ContainerId>();
	const scan = (graph: Graph): void => {
		for (const node of graph.nodes) {
			if (node.kind === 'hideContainer') ids.add(node.ref);
			else if (node.kind === 'group' && node.body) scan(node.body);
		}
	};
	for (const { graph } of flowGraphs(doc)) scan(graph);
	return ids;
};
