<script lang="ts">
	// Invisible Flow v2 — the node inspector (Phase 2b.2). Given the SELECTED node, its
	// `PinContext` (template vocabulary + function library), and the doc's containers, it
	// renders a kind-specific editor so every node becomes fully authorable — clearing the
	// `unfilled-data-in` warnings a freshly-added node validates with. It NEVER touches pins
	// (those stay derived by `derivePins`) or edges (that's the wiring loop) — only a node's
	// stored REFERENCE / per-kind fields / data-source `inputs`, via the pure `graphOps`
	// setters. Each edit calls `onchange(nextDoc)`; the page re-seeds + revalidates + autosaves.
	import {
		derivePins,
		flattenGroups,
		guardLiteralMismatch,
		guardOperandType,
		spawnedInstanceDecl,
		triggerOwners,
		type Accessor,
		type CompareOp,
		type ComputeOp,
		type ContainerRef,
		type DataSource,
		type Guard,
		type Node as V2Node,
		type Pin,
		type PinContext,
		type PinScope,
		isRespinMessageGate,
		RESPIN_MESSAGE_GATES,
		TEXT_MESSAGE_VALUES,
		type TextMessageNode,
		type PlayCinematicNode,
		type SpawnAtMode,
		type TypeRef,
	} from 'engine-flow-v2';
	import {
		setBranchGuard,
		setComputeOp,
		setCount,
		setForEachMode,
		setGroupLabel,
		setNodeInput,
		setNodeRef,
		setFireCueAwait,
		setShowContainerAwaitComplete,
		setTextMessageFields,
		setPlayCinematicFields,
		setModeNodeFields,
		setWaitForStateFields,
		setStateNodeFields,
		setSpawnFields,
		setInstanceRefComponent,
		type ModeNodePatch,
		type StateNodePatch,
	} from './graphOps';
	import { spawnableComponents, typeLabel } from './palette';
	import EnumLiteral from './EnumLiteral.svelte';
	import { fetchFontCatalog, type EditorFont } from '../editor/fonts.client';
	import {
		ELEMENT_FX_KIND_ENUM,
		SCREEN_TRANSITION_ACTION,
		SCREEN_TRANSITION_KIND_ENUM,
		type FlowDoc,
	} from 'engine-flow-v2';
	import { customElementFxVersion } from '$lib/customElementFx.svelte';
	import { isStageEffect, stageKindRefusal } from '$lib/flowScreenFx';
	import InfoTip from '$lib/ui/InfoTip.svelte';
	import {
		screenTransitionKindGroups,
		screenTransitionKindLabel,
		transitionLoad,
		transitionLoadText,
	} from '$lib/screenFx';
	import { isScreenTransitionKind } from 'constants-shared/screenTransition';
	import { resolve } from '$app/paths';

	let {
		doc,
		node,
		ctx,
		scope,
		modes = [],
		cinematics = [],
		timelineIssues = {},
		onchange,
		oneditcomponent,
		shaderQuery,
	}: {
		doc: FlowDoc;
		node: V2Node;
		ctx: PinContext;
		/** The node's graph-resolved scope (`deriveGraphPins`) — so a `forEach.item` fed by wire reads
		 *  its real element type here too, not an untyped pin. */
		scope?: PinScope;
		/** The game modes a mode node can name (the project's registry + the doc's mode tabs). */
		modes?: { id: string; label: string }[];
		/** What a `playCinematic` node can play — screen timelines first (`cinematicPickerOptions`). */
		cinematics?: { id: string; label: string }[];
		/** Screen-timeline id → its node-actor problems (`validateNodeActors`, from the server). */
		timelineIssues?: Record<string, string[]>;
		onchange: (next: FlowDoc) => void;
		/** Open the placement's component in the Scene Editor (the page confirms first, and refuses
		 *  while the doc is unsaved). */
		oneditcomponent?: (instanceId: string) => void;
		/** The `/shaders` query that opens a custom kind's graph, when this user may open it. */
		shaderQuery?: (kind: string) => string | undefined;
	} = $props();

	// --- screen FX (Shader Graph 8e, `shader-graph-screens.md` §9.1) ----------------------------
	/** A node's literal input, when it is one. */
	const literalInput = (pin: string): unknown => {
		const source = node.inputs?.[pin];
		return source?.kind === 'literal' ? source.value : undefined;
	};
	const isTransition = $derived(node.kind === 'action' && node.ref === SCREEN_TRANSITION_ACTION);
	const transitionKind = $derived.by(() => {
		const kind = isTransition ? literalInput('kind') : undefined;
		return isScreenTransitionKind(kind) ? kind : undefined;
	});
	/** The transition kinds as their pickers group them: the built-in exits, then the project's
	 *  Shader Graph effects. */
	const transitionGroups = $derived.by(() => {
		customElementFxVersion();
		return screenTransitionKindGroups();
	});
	const stageEffect = $derived(isStageEffect(node));
	const stageRefusal = $derived(stageEffect ? stageKindRefusal(literalInput('kind')) : undefined);
	/** How an enum's dropdown reads on this node: the transition kinds grouped and named, and on the
	 *  whole stage each Element FX kind it refuses flagged. */
	function enumDecor(name: string): {
		groups?: readonly { label: string; values: readonly string[] }[];
		labelOf?: (value: string) => string;
		flag?: (value: string) => string | undefined;
	} {
		if (name === SCREEN_TRANSITION_KIND_ENUM) {
			return {
				groups: transitionGroups.map((g) => ({ label: g.label, values: g.kinds })),
				labelOf: screenTransitionKindLabel,
			};
		}
		if (name === ELEMENT_FX_KIND_ENUM && stageEffect) {
			return {
				flag: (value) => (stageKindRefusal(value) ? 'does not play on the whole stage' : undefined),
			};
		}
		return {};
	}

	// --- placed component instances (Rive plan §6.2, Phase 7) --------------------------------
	/** A Wait for state on a SPAWNED instance (game-families §3.3): it names a component, not a node. */
	const spawnedWait = $derived(node.kind === 'waitForState' && node.componentId !== undefined);
	/** The projected instance this node names — on ITS screen, else undefined; for a spawned wait, its
	 *  component's interface. */
	const instanceDecl = $derived(
		node.kind === 'waitForState' && node.componentId !== undefined
			? spawnedInstanceDecl(ctx, node.componentId)
			: node.kind === 'componentInstance' || node.kind === 'waitForState'
				? (() => {
						const decl = ctx.instances?.[node.instance];
						return decl && decl.container === node.container ? decl : undefined;
					})()
				: undefined,
	);
	const waitLayers = $derived(instanceDecl?.interface.values ?? []);
	const waitStates = $derived(
		node.kind === 'waitForState'
			? (waitLayers.find((v) => v.layer === node.layer)?.states ?? [])
			: [],
	);

	// --- spawning (game-families §3.3) ----------------------------------------------------------
	const spawnLayers = $derived(ctx.spawnLayers ?? {});
	const spawnLayerList = $derived(Object.values(spawnLayers));
	/** Every component some layer lists: what an Instance ref or a spawned wait can name. */
	const spawnComponents = $derived(spawnableComponents(spawnLayers));
	const spawnLayer = $derived(node.kind === 'spawn' ? spawnLayers[node.layer] : undefined);
	/** A layer change keeps the component when the new layer lists it (else its first), and falls
	 *  back to x / y on a layer with no grid. */
	function onSpawnLayerChange(layer: string): void {
		if (node.kind !== 'spawn') return;
		const decl = spawnLayers[layer];
		const lists = decl?.spawnable.some((s) => s.componentId === node.componentId);
		onchange(
			setSpawnFields(doc, node.id, {
				layer,
				...(decl && !lists ? { componentId: decl.spawnable[0]?.componentId ?? '' } : {}),
				...(decl && decl.placement !== 'grid' && node.at === 'cell' ? { at: 'xy' } : {}),
			}),
		);
	}
	function onSpawnFieldChange(patch: { componentId?: string; at?: SpawnAtMode }): void {
		onchange(setSpawnFields(doc, node.id, patch));
	}

	// --- game-mode nodes --------------------------------------------------------
	function onModeFieldChange(patch: ModeNodePatch): void {
		onchange(setModeNodeFields(doc, node.id, patch));
	}

	// --- variables, timers, tick and keys (game-families §3.1–§3.2) ---------------------------
	/** The doc's variables (`ctx.variables`): what a variable node and a `$var` read can name. */
	const variables = $derived(ctx.variables ?? []);
	const nodeVariable = $derived(
		'variable' in node && typeof node.variable === 'string'
			? variables.find((v) => v.id === node.variable)
			: undefined,
	);
	/** The key map's actions, for an On Input node. */
	const inputActions = $derived((doc.inputs ?? []).map((b) => b.action));
	function onStateFieldChange(patch: StateNodePatch): void {
		onchange(setStateNodeFields(doc, node.id, patch));
	}
	/** A number field's value, or `undefined` for a blank one. */
	const optionalNumber = (raw: string): number | undefined => {
		const n = Number(raw);
		return raw.trim() === '' || !Number.isFinite(n) ? undefined : n;
	};
	const MODE_TRIGGER_ON: { value: 'enter' | 'exit' | 'resume'; label: string }[] = [
		{ value: 'enter', label: 'Enter — the mode starts playing' },
		{ value: 'exit', label: 'Exit — the mode finished' },
		{ value: 'resume', label: 'Resume — a mode on top of it finished' },
	];

	const vocab = $derived(ctx.vocab);

	// The function-boundary nodes (§5). Their pins ARE the function's FIXED signature, so the
	// inspector renders them READ-ONLY here: no ref/field/data-source editing (that would alter the
	// signature). Wiring TO/FROM their pins on the canvas is still allowed. (Adding/removing a
	// function's inputs/outputs — which would change these — is a LATER feature.)
	const isSignatureNode = $derived(node.kind === 'functionEntry' || node.kind === 'functionResult');

	// The node's derived pins — the summary + the DATA-IN editor list both read from these.
	const pins = $derived<Pin[]>(derivePins(node, ctx, scope));
	// Entry/result data-ins are the function's declared outputs (fed by the body via wires), never
	// literal/accessor-authored here — so the editable Inputs list is empty for signature nodes.
	const dataIns = $derived(
		isSignatureNode ? [] : pins.filter((p) => p.dir === 'in' && p.kind === 'data'),
	);

	// A data-in that is FED BY A WIRE (an incoming data edge) is set by that wire, so it is
	// skipped by the source editor; only free data-ins expose a literal/accessor editor.
	const wiredIn = (pinId: string): boolean =>
		doc.graph.data.some((e) => e.to.node === node.id && e.to.pin === pinId);

	// The current DataSource for a node data-in: its stored `inputs[pinId]`, else a default
	// literal typed by the pin (so a fresh pin starts editable, not blank).
	const sourceFor = (pin: Pin): DataSource => {
		const stored = node.inputs?.[pin.id];
		if (stored && stored.kind !== 'wire') return stored;
		return defaultLiteral(pin.dataType);
	};

	// A literal/accessor stored on a pin that is ALSO wired. The edge wins at runtime, so it is dead
	// (the `data-in-shadowed` warning) — and since the wired row below renders no source editor, it
	// was otherwise UNCLEARABLE: the panel reported a problem the UI gave no way to fix. New wires
	// re-stamp the pin `wire` on connect (`addDataEdgeIn`); this clears the ones already in a doc.
	const shadowedSource = (pinId: string): DataSource | undefined => {
		const stored = node.inputs?.[pinId];
		return stored && stored.kind !== 'wire' ? stored : undefined;
	};

	// Whether that DataSource is the PHANTOM default rather than something the doc actually stores.
	// The editor renders the default so a fresh pin isn't blank, but only `onchange` commits it — so
	// accepting the default stores NOTHING and the pin stays unfilled. That bites hardest where the
	// default IS the wanted value (an enum's first member, `false`): re-picking the value already
	// shown fires no change event, so there is no interaction that would save it. The editors below
	// render an unset pin honestly instead of showing a value the doc doesn't have.
	const isUnset = (pin: Pin): boolean => {
		const stored = node.inputs?.[pin.id];
		return !stored || stored.kind === 'wire';
	};

	// --- ref-carrying editors --------------------------------------------------
	const isRefKind = $derived(
		node.kind === 'event' ||
			node.kind === 'action' ||
			node.kind === 'fireCue' ||
			node.kind === 'functionCall' ||
			node.kind === 'showContainer' ||
			node.kind === 'hideContainer',
	);

	// The valid refs for a ref-carrying kind, projected from the vocab / library / containers.
	const refOptions = $derived.by((): { value: string; label: string }[] => {
		switch (node.kind) {
			case 'event':
				return vocab.events.map((e) => ({ value: e.name, label: e.name }));
			case 'action':
				return vocab.actions.map((a) => ({ value: a.name, label: `${a.name} · ${a.category}` }));
			case 'fireCue':
				return vocab.cues.map((c) => ({ value: c.name, label: c.name }));
			case 'functionCall':
				return ctx.library.functions.map((f) => ({ value: f.id, label: f.name }));
			case 'showContainer':
			case 'hideContainer':
				return doc.containers.map((c: ContainerRef) => ({
					value: c.id,
					label: `${c.id} (${c.sceneId})`,
				}));
			default:
				return [];
		}
	});

	const currentRef = $derived(isRefKind ? ((node as { ref?: string }).ref ?? '') : '');

	function onRefChange(value: string): void {
		onchange(setNodeRef(doc, node.id, value));
	}

	// --- showContainer round-block hold ----------------------------------------
	function onAwaitCompleteChange(value: boolean): void {
		onchange(setShowContainerAwaitComplete(doc, node.id, value));
	}

	// --- fireCue await ---------------------------------------------------------
	function onFireCueAwaitChange(value: boolean): void {
		onchange(setFireCueAwait(doc, node.id, value));
	}

	// --- forEach ---------------------------------------------------------------
	function onModeChange(mode: 'sequence' | 'parallel'): void {
		onchange(setForEachMode(doc, node.id, mode));
	}

	// --- sequence / parallel ---------------------------------------------------
	function onCountChange(value: number): void {
		if (!Number.isFinite(value)) return;
		onchange(setCount(doc, node.id, value));
	}

	// --- data-in source editing ------------------------------------------------
	function onInputChange(pinId: string, src: DataSource | undefined): void {
		onchange(setNodeInput(doc, node.id, pinId, src));
	}

	// --- group (§5.2) ----------------------------------------------------------
	function onGroupLabelChange(label: string): void {
		onchange(setGroupLabel(doc, node.id, label));
	}

	// --- textMessage (§6.3) ----------------------------------------------------
	// The node CARRIES its content (text/place/visibleWhile/autoHideMs/style), not a vocab ref, so it
	// is edited directly here through one field-patch setter (`setTextMessageFields`). Each handler
	// guards on the kind — Svelte narrows `node` inside the `{#if}` template block, but the setters
	// close over `node` where that narrowing doesn't hold. A blank/undefined value clears an optional
	// field (autoHideMs/style) so an unused field is never stored (see the setter's doc).
	const VISIBLE_WHILE_OPTIONS: {
		value: NonNullable<TextMessageNode['visibleWhile']>;
		label: string;
	}[] = [
		{ value: 'none', label: 'None (only via a Show wire)' },
		{ value: 'idle', label: 'Idle (before a spin)' },
		{ value: 'spinning', label: 'Spinning' },
		{ value: 'freeSpins', label: 'Free spins' },
		{ value: 'always', label: 'Always (while this flow is active)' },
	];
	const PLACEMENT_OPTIONS: { value: NonNullable<TextMessageNode['placement']>; label: string }[] = [
		{ value: 'infoBar', label: 'Info bar (the game’s message line)' },
		{ value: 'anchor', label: 'Fixed position (custom anchor)' },
	];
	// Default matches the engine (`TEXT_MESSAGE_DEFAULTS.placement`): a message with no explicit
	// placement uses the shared info-bar channel, like every other in-game message.
	const placementOf = (n: TextMessageNode): NonNullable<TextMessageNode['placement']> =>
		n.placement ?? 'infoBar';

	// --- playCinematic ---------------------------------------------------------
	// `loop` and `awaitComplete` are mutually exclusive; `setPlayCinematicFields` enforces that
	// (turning one on clears the other), so the two checkboxes cannot build the deadlock combo.
	function onCinematicRefChange(ref: string): void {
		if (node.kind !== 'playCinematic') return;
		onchange(setPlayCinematicFields(doc, node.id, { ref: ref.trim() }));
	}
	function onCinematicFlagChange(key: 'loop' | 'awaitComplete', value: boolean): void {
		if (node.kind !== 'playCinematic') return;
		onchange(setPlayCinematicFields(doc, node.id, { [key]: value }));
	}
	function onCinematicSpeedChange(raw: number): void {
		if (node.kind !== 'playCinematic') return;
		if (!Number.isFinite(raw) || raw <= 0) return;
		onchange(setPlayCinematicFields(doc, node.id, { speed: raw }));
	}
	/** Does this game have what a message value or moment reads? */
	const hasValue = (name: string): boolean =>
		ctx.vocab.values?.some((value) => value.name === name) ?? false;
	const messageValues = $derived(TEXT_MESSAGE_VALUES.filter((value) => hasValue(value.needs)));
	/** The Hold and Win moments, for a game that has them — or a message already on one. */
	const respinGates = $derived(
		hasValue('respinsLeft') ||
			(node.kind === 'textMessage' && isRespinMessageGate(node.visibleWhile))
			? RESPIN_MESSAGE_GATES
			: [],
	);
	let messageField = $state<HTMLTextAreaElement>();
	/** Write a live value into the message where the cursor is (at the end if it was never there). */
	function insertMessageValue(name: string): void {
		if (node.kind !== 'textMessage' || !name) return;
		const text = messageField?.value ?? node.text;
		const touched = messageField !== undefined && messageField.dataset.touched === node.id;
		const from = touched ? messageField!.selectionStart : text.length;
		const to = touched ? messageField!.selectionEnd : text.length;
		onTextChange(`${text.slice(0, from)}{${name}}${text.slice(to)}`);
	}
	function onTextChange(text: string): void {
		if (node.kind !== 'textMessage') return;
		onchange(setTextMessageFields(doc, node.id, { text }));
	}
	// Normalized 0..1 anchor — clamp so a stray value can't push the message off-canvas.
	function onPlaceChange(axis: 'x' | 'y', raw: number): void {
		if (node.kind !== 'textMessage') return;
		if (!Number.isFinite(raw)) return;
		const v = Math.min(1, Math.max(0, raw));
		onchange(setTextMessageFields(doc, node.id, { place: { ...node.place, [axis]: v } }));
	}
	function onVisibleWhileChange(value: NonNullable<TextMessageNode['visibleWhile']>): void {
		if (node.kind !== 'textMessage') return;
		onchange(setTextMessageFields(doc, node.id, { visibleWhile: value }));
	}
	function onPlacementChange(value: NonNullable<TextMessageNode['placement']>): void {
		if (node.kind !== 'textMessage') return;
		onchange(setTextMessageFields(doc, node.id, { placement: value }));
	}
	// 0/empty ⇒ clear the field (stay shown until a Hide wire or the gate flips).
	function onAutoHideChange(raw: number): void {
		if (node.kind !== 'textMessage') return;
		const ms = Number.isFinite(raw) && raw > 0 ? Math.trunc(raw) : undefined;
		onchange(setTextMessageFields(doc, node.id, { autoHideMs: ms }));
	}
	// Merge one style key, pruning empties — an all-empty style object is dropped so the node falls
	// back entirely to the engine's default message style (default HUD font / size / fill).
	function onStyleChange(part: { font?: string; size?: number; color?: string }): void {
		if (node.kind !== 'textMessage') return;
		const merged = { ...(node.style ?? {}), ...part };
		const style: NonNullable<TextMessageNode['style']> = {};
		if (typeof merged.font === 'string' && merged.font.trim()) style.font = merged.font.trim();
		if (typeof merged.size === 'number' && Number.isFinite(merged.size) && merged.size > 0)
			style.size = merged.size;
		if (typeof merged.color === 'string' && merged.color.trim()) style.color = merged.color.trim();
		onchange(
			setTextMessageFields(doc, node.id, {
				style: Object.keys(style).length > 0 ? style : undefined,
			}),
		);
	}

	// The project's font catalog (the SAME source the Scene Editor's font picker uses), for the Font
	// dropdown below. Cached module-side, so this fetch is cheap + shared across tools.
	let fontOptions = $state<EditorFont[]>([]);
	$effect(() => {
		let cancelled = false;
		void fetchFontCatalog().then((cat) => {
			if (!cancelled) fontOptions = cat.fonts;
		});
		return () => {
			cancelled = true;
		};
	});

	// --- compute ---------------------------------------------------------------
	const COMPUTE_OPS = ['add', 'sub', 'mul', 'div', 'member'] as const;
	const isArith = (op: ComputeOp['op']): boolean => op !== 'member';

	function onComputeOpChange(op: ComputeOp['op']): void {
		if (node.kind !== 'compute') return;
		const cur = node.compute;
		let next: ComputeOp;
		if (op === 'member') {
			const on = cur.op === 'member' ? cur.on : 'a' in cur ? cur.a : defaultLiteral({ t: 'int' });
			const member = cur.op === 'member' ? cur.member : '';
			next = { op: 'member', on, member };
		} else {
			const a = cur.op === 'member' ? cur.on : cur.a;
			const b = cur.op === 'member' ? defaultLiteral({ t: 'int' }) : cur.b;
			next = { op, a, b };
		}
		onchange(setComputeOp(doc, node.id, next));
	}

	function onComputeOperand(which: 'a' | 'b' | 'on', src: DataSource): void {
		if (node.kind !== 'compute') return;
		const cur = node.compute;
		let next: ComputeOp;
		if (cur.op === 'member') {
			next = which === 'on' ? { ...cur, on: src } : cur;
		} else {
			next = which === 'a' ? { ...cur, a: src } : which === 'b' ? { ...cur, b: src } : cur;
		}
		onchange(setComputeOp(doc, node.id, next));
	}

	function onComputeMember(member: string): void {
		if (node.kind !== 'compute' || node.compute.op !== 'member') return;
		onchange(setComputeOp(doc, node.id, { ...node.compute, member }));
	}

	// --- branch guard ----------------------------------------------------------
	const COMPARE_OPS: CompareOp[] = ['eq', 'ne', 'lt', 'lte', 'gt', 'gte'];
	const guardRows = $derived(node.kind === 'branch' ? (node.guard.all ?? []) : []);

	function writeGuard(all: Guard['all']): void {
		if (node.kind !== 'branch') return;
		const guard: Guard = { ...node.guard, all };
		onchange(setBranchGuard(doc, node.id, guard));
	}
	// The dispatch(es) whose exec chain reaches this Branch — the event whose payload `$trigger` is.
	const branchOwners = $derived(
		node.kind === 'branch' ? triggerOwners(flattenGroups(doc.graph)).get(node.id) : undefined,
	);

	/**
	 * The TYPE the other side of a comparison establishes, so picking `literal` beside it seeds the
	 * matching editor. Without this a guard operand is always typed `int` (`defaultLiteral(undefined)`),
	 * which makes a non-numeric read untestable: `eq`/`ne` are strict `===` at runtime, so comparing
	 * `$engine.isAutoSpinning` or `meterUpdate`'s `$trigger.full` to the number box's `1` is
	 * `true === 1` — silently always false. A declared engine value carries its type, a `$trigger`
	 * field the one its chain's event declares, a stored literal its own. Undefined ⇒ the old `int`
	 * default, so a number-vs-number guard is unchanged.
	 */
	function guardSideType(other: DataSource): TypeRef | undefined {
		return guardOperandType(vocab, other, branchOwners);
	}

	/** The literal a mismatched guard row is fixed to: a number's truth carries over to a bool (`eq 1`
	 *  ⇒ `eq on`, what the author meant); anything else starts from the type's default. */
	function retypedLiteral(lit: DataSource, type: TypeRef): DataSource {
		if (type.t === 'bool' && lit.kind === 'literal' && typeof lit.value === 'number') {
			return { kind: 'literal', type, value: lit.value !== 0 };
		}
		return defaultLiteral(type);
	}

	/** Whether two `TypeRef`s name the same literal editor — `int` vs `float` differ, and two enums
	 *  differ unless they are the SAME enum (both render a dropdown, of different members). */
	function sameType(a: TypeRef, b: TypeRef): boolean {
		if (a.t !== b.t) return false;
		if (a.t === 'enum' && b.t === 'enum') return a.name === b.name;
		return true;
	}

	function addGuardRow(): void {
		if (node.kind !== 'branch') return;
		const rows = [...(node.guard.all ?? [])];
		rows.push({
			left: defaultLiteral({ t: 'int' }),
			op: 'eq',
			right: defaultLiteral({ t: 'int' }),
		});
		writeGuard(rows);
	}
	function removeGuardRow(i: number): void {
		if (node.kind !== 'branch') return;
		const rows = (node.guard.all ?? []).filter((_, k) => k !== i);
		writeGuard(rows);
	}
	function setGuardOp(i: number, op: CompareOp): void {
		if (node.kind !== 'branch') return;
		const rows = (node.guard.all ?? []).map((r, k) => (k === i ? { ...r, op } : r));
		writeGuard(rows);
	}
	function setGuardSide(i: number, side: 'left' | 'right', src: DataSource): void {
		if (node.kind !== 'branch') return;
		const other = side === 'left' ? 'right' : 'left';
		const rows = (node.guard.all ?? []).map((r, k) => {
			if (k !== i) return r;
			const row = { ...r, [side]: src } as typeof r;
			// Re-seed the OPPOSITE literal when this side establishes a different type. A row starts
			// `int eq int`, so switching one side to a bool/enum read would otherwise leave a number box
			// facing it — and the author cannot fix it, because re-picking "literal" in a dropdown that
			// already reads "literal" fires no change. Only a LITERAL is re-seeded (an accessor or wire
			// is the author's own choice), and only on a real type change, so a number-vs-number guard
			// is untouched.
			const want = guardSideType(row[side]);
			const have = row[other];
			if (want && have.kind === 'literal' && !sameType(have.type, want)) {
				return { ...row, [other]: defaultLiteral(want) } as typeof r;
			}
			return row;
		});
		writeGuard(rows);
	}

	// --- DataSource helpers ----------------------------------------------------
	/** An enum's values in the composed vocabulary — `SymbolName`'s are the project's symbols. */
	function enumValues(name: string): readonly string[] {
		return vocab.enums.find((e) => e.name === name)?.values ?? [];
	}

	// A sensible default literal for a `TypeRef` (or an untyped fallback), used to seed a fresh
	// operand / data-in so the editor is never blank.
	function defaultLiteral(type: TypeRef | undefined): DataSource {
		const t = type ?? { t: 'int' };
		switch (t.t) {
			case 'bool':
				return { kind: 'literal', type: t, value: false };
			case 'string':
				return { kind: 'literal', type: t, value: '' };
			case 'enum':
				return { kind: 'literal', type: t, value: enumValues(t.name)[0] ?? '' };
			case 'list':
				// A list of a SCALAR element (float/int/ms/bool/string/enum) is authorable as a
				// literal (comma-separated in the editor below), seeded EMPTY. A list of structs or
				// handles (or nested lists) still has no literal form → wire.
				if (t.of.t === 'struct' || t.of.t === 'list' || t.of.t === 'instance')
					return { kind: 'wire' };
				return { kind: 'literal', type: t, value: [] };
			case 'struct':
			case 'instance':
				// Structs and instance handles cannot be literals — they must be wired.
				return { kind: 'wire' };
			default:
				return { kind: 'literal', type: t, value: 0 };
		}
	}

	// A scalar-list literal is authored as a comma/space-separated string. `[]` (empty) is a valid
	// value — the consuming effect treats it as "no per-item override" (falls back to its defaults).
	function formatListLiteral(value: unknown): string {
		return Array.isArray(value) ? value.join(', ') : '';
	}
	function parseListLiteral(text: string, elem: TypeRef): unknown[] {
		const tokens = text
			.split(/[\s,]+/)
			.map((s) => s.trim())
			.filter((s) => s.length > 0);
		if (elem.t === 'float') return tokens.map(Number).filter(Number.isFinite);
		if (elem.t === 'int' || elem.t === 'ms')
			return tokens.map((s) => Math.trunc(Number(s))).filter(Number.isFinite);
		if (elem.t === 'bool') return tokens.map((s) => s === 'true');
		return tokens; // string / enum — keep as-is
	}
</script>

<div class="inspector">
	<div class="summary">
		<div class="head">
			<span class="kind">{node.kind}</span>
			<span class="id" title={node.id}>{node.id}</span>
		</div>
		<ul class="pinlist">
			{#each pins as p (p.dir + ':' + p.kind + ':' + p.id)}
				<li>
					<span class="pdir">{p.dir}</span>
					<span class="pkind {p.kind}">{p.kind}</span>
					<span class="pid">{p.label ?? p.id}</span>
					{#if p.dataType}<span class="ptype">{typeLabel(p.dataType)}</span>{/if}
				</li>
			{/each}
		</ul>
	</div>

	<div class="fields">
		{#if isSignatureNode}
			<InfoTip label="Signature node">
				This is the function's {node.kind === 'functionEntry' ? 'Entry' : 'Result'} node — it carries
				the function's fixed signature. Wire to/from its pins to author the body; the signature itself
				isn't editable here.
			</InfoTip>
		{/if}

		{#if isRefKind}
			<label class="field">
				<span class="flabel">Reference</span>
				<select value={currentRef} onchange={(e) => onRefChange(e.currentTarget.value)}>
					<option value="" disabled>— choose —</option>
					{#each refOptions as opt (opt.value)}
						<option value={opt.value}>{opt.label}</option>
					{/each}
				</select>
			</label>
		{/if}

		{#if node.kind === 'showContainer'}
			<label class="field check">
				<input
					type="checkbox"
					checked={node.awaitComplete === true}
					onchange={(e) => onAwaitCompleteChange(e.currentTarget.checked)}
				/>
				<span class="flabel">Hold until this screen completes (tap)</span>
			</label>
			<InfoTip label="Hold">
				Pauses the round after mounting until the overlay's <strong>Tap to continue</strong> fires
				its
				<code>complete</code> — the generic free-spin/intro/outro hold.
			</InfoTip>
		{/if}

		{#if node.kind === 'fireCue'}
			<label class="field check">
				<input
					type="checkbox"
					checked={node.await === true}
					onchange={(e) => onFireCueAwaitChange(e.currentTarget.checked)}
				/>
				<span class="flabel">Wait for this cue to finish</span>
			</label>
			<InfoTip label="Waiting for a cue"
				><p>
					Pauses the chain until the cue finishes, instead of firing it and running straight on.
					Turn this ON when a LATER node undoes what the cue starts — e.g.
					<code>boardWithAnimateSymbols</code> must be awaited or the
					<code>hideWinLine</code> after it erases the win line before the symbols finish animating.
				</p>
				<p>
					What "finishes" means depends on the cue. An <strong>engine</strong> cue waits for its
					listeners. A cue <strong>you named</strong> in the Scene Editor has no listener that can
					report back, so it waits for the <strong>animation it starts</strong> — the longest clip any
					cued rig or flipbook plays for this signal, on a screen this flow currently shows. A looping
					cue waits one cycle (a loop has no end, and you asked to wait). Nothing shown names the cue
					⇒ no wait. The wait is turbo-scaled and a slam collapses it, like a Delay.
				</p>
				<p>
					"Shown" means <strong>shown by this flow</strong> — a screen it mounted with
					<strong>Show</strong>. A cued character on a screen the <em>game</em> puts up, with no
					<strong>Show</strong> for it anywhere in this flow, is not measured and the wait is zero
					(the cue still fires, and still animates). Pair it with a <strong>Delay</strong> there.
				</p></InfoTip
			>
		{/if}

		{#if (node.kind === 'componentInstance' || node.kind === 'waitForState') && !spawnedWait}
			{#if instanceDecl}
				<p class="hint">
					<strong>{instanceDecl.name}</strong> on screen <code>{node.container}</code> — component
					<code>{instanceDecl.componentId}</code>.
					{#if instanceDecl.missing}
						<strong>Its component is not in this project</strong> — restore it in the Scene Editor.
					{/if}
				</p>
				<button
					type="button"
					class="jump"
					onclick={() => oneditcomponent?.(node.instance)}
					title="Open this component in the Scene Editor, in place (or double-click the node)"
				>
					◇ Edit component
				</button>
			{:else}
				<p class="hint">
					<strong
						>Instance <code>{node.instance}</code> is not placed on screen
						<code>{node.container}</code> with a name.</strong
					> Place and name it in the Scene Editor, or remove this node.
				</p>
			{/if}
		{/if}

		{#if node.kind === 'componentInstance' && instanceDecl}
			<InfoTip label="Component pins">
				Its pins follow the component: <strong>Set</strong> applies the fed inputs;
				<strong>▸ trigger</strong>
				inlets apply them and fire; <strong>on‹Event›</strong> outlets start their own chain when
				the component raises the event; <strong>‹layer›.state</strong> reads the state machine. A text
				input takes a localization key.
			</InfoTip>
		{/if}

		{#if node.kind === 'waitForState' && node.componentId !== undefined}
			<label class="field">
				<span class="flabel">Spawned component</span>
				<select
					value={node.componentId}
					onchange={(e) =>
						onchange(
							setWaitForStateFields(doc, node.id, {
								componentId: e.currentTarget.value,
								layer: '',
								state: '',
							}),
						)}
				>
					{#if !spawnComponents.includes(node.componentId)}
						<option value={node.componentId}>{node.componentId || '(pick a component)'}</option>
					{/if}
					{#each spawnComponents as c (c)}
						<option value={c}>{c}</option>
					{/each}
				</select>
			</label>
			{#if instanceDecl?.missing === 'def'}
				<p class="hint">
					<strong>Its component is not in this project</strong> — restore it in the Scene Editor.
				</p>
			{/if}
		{/if}

		{#if node.kind === 'waitForState'}
			<label class="field">
				<span class="flabel">Layer</span>
				<select
					value={node.layer}
					onchange={(e) =>
						onchange(
							setWaitForStateFields(doc, node.id, { layer: e.currentTarget.value, state: '' }),
						)}
				>
					<option value="" disabled>— choose —</option>
					{#each waitLayers as v (v.layer)}
						<option value={v.layer}>{v.layer}</option>
					{/each}
				</select>
			</label>
			<label class="field">
				<span class="flabel">Wait until state</span>
				<select
					value={node.state}
					onchange={(e) =>
						onchange(setWaitForStateFields(doc, node.id, { state: e.currentTarget.value }))}
				>
					<option value="" disabled>— choose —</option>
					{#each waitStates as s (s)}
						<option value={s}>{s}</option>
					{/each}
				</select>
			</label>
			<InfoTip label="Waiting">
				Holds the chain until the layer is in that state (at once when it already is). An instance
				not on screen, or hidden, does not hold; a slam releases it.
			</InfoTip>
			{#if spawnedWait}
				<InfoTip label="Instance input">
					Feed <strong>instance</strong> the handle to wait on (a Spawn's output, a
					<code>$live</code> loop's <code>$item</code>). Blank on a chain a spawned instance's event
					started: that instance.
				</InfoTip>
			{/if}
		{/if}

		{#if node.kind === 'spawn'}
			<label class="field">
				<span class="flabel">Spawn layer</span>
				<select value={node.layer} onchange={(e) => onSpawnLayerChange(e.currentTarget.value)}>
					{#if !spawnLayer}
						<option value={node.layer}>{node.layer || '(pick a layer)'}</option>
					{/if}
					{#each spawnLayerList as l (l.layer)}
						<option value={l.layer}>{l.name} · {l.placement} · cap {l.cap}</option>
					{/each}
				</select>
			</label>
			<label class="field">
				<span class="flabel">Component</span>
				<select
					value={node.componentId}
					onchange={(e) => onSpawnFieldChange({ componentId: e.currentTarget.value })}
				>
					{#if !spawnLayer?.spawnable.some((s) => s.componentId === node.componentId)}
						<option value={node.componentId}>{node.componentId || '(pick a component)'}</option>
					{/if}
					{#each spawnLayer?.spawnable ?? [] as sp (sp.componentId)}
						<option value={sp.componentId}
							>{sp.componentId}{sp.missing ? ' (component missing)' : ''}</option
						>
					{/each}
				</select>
			</label>
			<label class="field">
				<span class="flabel">Place at</span>
				<select
					value={node.at ?? 'xy'}
					onchange={(e) =>
						onSpawnFieldChange({ at: e.currentTarget.value === 'cell' ? 'cell' : 'xy' })}
				>
					<option value="xy">A point (x / y, in the layer's space)</option>
					{#if spawnLayer?.placement === 'grid' || node.at === 'cell'}
						<option value="cell">A cell (col / row of the layer's grid)</option>
					{/if}
				</select>
			</label>
			{#if spawnLayerList.length === 0}
				<p class="hint">
					No screen of this flow places a <strong>Spawn layer</strong>. Add one in the Scene Editor
					and list the components it may spawn.
				</p>
			{:else}
				<InfoTip label="When it refuses">
					<strong>spawned</strong> is off when the layer refuses it: it is full (cap {spawnLayer?.cap ??
						'?'}), does not list the component, or the cell is off its grid. The layer lists what it
					may spawn in the Scene Editor.
				</InfoTip>
			{/if}
		{/if}

		{#if node.kind === 'despawn'}
			<InfoTip label="Despawn">
				Removes the instance on <strong>instance</strong> (a Spawn's output, a <code>$live</code>
				loop's <code>$item</code>). One already gone is ignored, so removing inside a loop over the
				same layer is safe.
			</InfoTip>
		{/if}

		{#if node.kind === 'instanceRef'}
			<label class="field">
				<span class="flabel">Spawned component</span>
				<select
					value={node.componentId}
					onchange={(e) => onchange(setInstanceRefComponent(doc, node.id, e.currentTarget.value))}
				>
					{#if !spawnComponents.includes(node.componentId)}
						<option value={node.componentId}>{node.componentId || '(pick a component)'}</option>
					{/if}
					{#each spawnComponents as c (c)}
						<option value={c}>{c}</option>
					{/each}
				</select>
			</label>
			<InfoTip label="Spawned pins">
				Its pins follow the component, as on a placed instance. Feed <strong>instance</strong> the
				handle to address; its <strong>on‹Event›</strong> outlets run when ANY spawned
				<code>{node.componentId || '…'}</code> raises the event, and then a blank
				<strong>instance</strong> means the one that raised it (also on
				<code>$trigger.instance</code>).
			</InfoTip>
		{/if}

		{#if node.kind === 'group'}
			<label class="field">
				<span class="flabel">Name</span>
				<input
					type="text"
					value={node.label}
					placeholder="Group name"
					onchange={(e) => onGroupLabelChange(e.currentTarget.value)}
				/>
			</label>
		{/if}

		{#if node.kind === 'modeTrigger' || node.kind === 'enterMode' || node.kind === 'exitMode'}
			<datalist id="flow-v2-mode-ids">
				{#each modes as m (m.id)}
					<option value={m.id}>{m.label}</option>
				{/each}
			</datalist>
			<label class="field">
				<span class="flabel">Mode</span>
				<input
					type="text"
					list="flow-v2-mode-ids"
					value={node.modeId ?? ''}
					placeholder={node.kind === 'exitMode' ? 'the mode on screen' : 'e.g. holdAndWin'}
					onchange={(e) => onModeFieldChange({ modeId: e.currentTarget.value })}
				/>
			</label>
		{/if}

		{#if node.kind === 'modeTrigger'}
			<label class="field">
				<span class="flabel">Fires on</span>
				<select
					value={node.on ?? 'enter'}
					onchange={(e) =>
						onModeFieldChange({ on: e.currentTarget.value as 'enter' | 'exit' | 'resume' })}
				>
					{#each MODE_TRIGGER_ON as o (o.value)}
						<option value={o.value}>{o.label}</option>
					{/each}
				</select>
			</label>
			<InfoTip label="Mode trigger">
				Starts a chain when the engine's mode stack moves this mode. <strong>Enter</strong> fires
				when the mode actually starts — a queued mode starts later than the book's
				<code>modeEnter</code>. Its <code>total</code> output carries what the mode won on
				<strong>Exit</strong>.
			</InfoTip>
		{/if}

		{#if node.kind === 'enterMode'}
			<label class="field">
				<span class="flabel">Policy</span>
				<select
					value={node.policy ?? 'nest'}
					onchange={(e) => onModeFieldChange({ policy: e.currentTarget.value as 'nest' | 'queue' })}
				>
					<option value="nest">Nest — play it now, on top of the current mode</option>
					<option value="queue">Queue — play it after the current modes finish</option>
				</select>
			</label>
			<InfoTip label="Merging">
				A mode already playing or queued merges instead of starting twice. The book stays the source
				of truth: this orders the presentation, it never invents a feature.
			</InfoTip>
		{/if}

		{#if node.kind === 'exitMode'}
			<InfoTip label="Exit mode">
				Blank closes the mode on screen. Feed <code>total</code> to tell its exit trigger what it won.
			</InfoTip>
		{/if}

		{#if node.kind === 'allModesFinished'}
			<InfoTip label="All modes finished">
				Fires when no mode is playing or queued — back at the base game. Collect, big win and idle
				hang off this. It only fires from the Global tab or the Base game tab.
			</InfoTip>
		{/if}

		{#if node.kind === 'setVariable' || node.kind === 'changeVariable' || node.kind === 'onVariable'}
			<label class="field">
				<span class="flabel">Variable</span>
				<select
					value={node.variable}
					onchange={(e) => onStateFieldChange({ variable: e.currentTarget.value })}
				>
					{#if !nodeVariable}
						<option value={node.variable}>{node.variable || '(pick a variable)'}</option>
					{/if}
					{#each variables as v (v.id)}
						<option value={v.id}>{v.id} · {v.type}{v.mode ? ` · ${v.mode}` : ''}</option>
					{/each}
				</select>
			</label>
			{#if variables.length === 0}
				<p class="hint">Declare a variable in the <strong>Variables</strong> panel first.</p>
			{/if}
		{/if}

		{#if node.kind === 'changeVariable'}
			<label class="field">
				<span class="flabel">Change</span>
				<select
					value={node.op}
					onchange={(e) =>
						onStateFieldChange({ op: e.currentTarget.value as 'add' | 'sub' | 'toggle' })}
				>
					<option value="add">Add (by, blank = 1)</option>
					<option value="sub">Subtract (by, blank = 1)</option>
					<option value="toggle">Toggle (a bool)</option>
				</select>
			</label>
			{#if node.op !== 'toggle'}
				<div class="row2">
					<label class="field">
						<span class="flabel">Min</span>
						<input
							type="number"
							value={node.min ?? ''}
							placeholder="none"
							onchange={(e) => onStateFieldChange({ min: optionalNumber(e.currentTarget.value) })}
						/>
					</label>
					<label class="field">
						<span class="flabel">Max</span>
						<input
							type="number"
							value={node.max ?? ''}
							placeholder="none"
							onchange={(e) => onStateFieldChange({ max: optionalNumber(e.currentTarget.value) })}
						/>
					</label>
				</div>
			{/if}
		{/if}

		{#if node.kind === 'onVariable'}
			<label class="field">
				<span class="flabel">Fires when</span>
				<select
					value={node.on ?? 'changed'}
					onchange={(e) =>
						onStateFieldChange({ on: e.currentTarget.value as 'changed' | 'crosses' })}
				>
					<option value="changed">It changes (once a frame, latest value)</option>
					<option value="crosses">It crosses a threshold</option>
				</select>
			</label>
			{#if node.on === 'crosses'}
				<div class="row2">
					<label class="field">
						<span class="flabel">Threshold</span>
						<input
							type="number"
							value={node.threshold ?? ''}
							onchange={(e) =>
								onStateFieldChange({ threshold: optionalNumber(e.currentTarget.value) })}
						/>
					</label>
					<label class="field">
						<span class="flabel">Direction</span>
						<select
							value={node.direction ?? 'either'}
							onchange={(e) =>
								onStateFieldChange({
									direction: e.currentTarget.value as 'up' | 'down' | 'either',
								})}
						>
							<option value="either">Either way</option>
							<option value="up">Up (reaches it from below)</option>
							<option value="down">Down (reaches it from above)</option>
						</select>
					</label>
				</div>
				<InfoTip label="Crossing">
					"Lives reaches 0" is <strong>down</strong> through 0: the chain runs the write that takes it
					there, with no polling.
				</InfoTip>
			{/if}
		{/if}

		{#if node.kind === 'onTick'}
			<label class="field">
				<span class="flabel">Every (ms)</span>
				<input
					type="number"
					min="0"
					value={node.every ?? ''}
					placeholder="every frame"
					onchange={(e) => onStateFieldChange({ every: optionalNumber(e.currentTarget.value) })}
				/>
			</label>
			<InfoTip label="Ticks">
				For game rules (spawn every 800 ms, speed up every 10 s). A tick chain may not wait (no
				Delay, no awaited cue or cinematic); under 100 ms is warned.
			</InfoTip>
		{/if}

		{#if node.kind === 'startTimer' || node.kind === 'stopTimer' || node.kind === 'pauseTimer' || node.kind === 'onTimer'}
			<label class="field">
				<span class="flabel">Timer</span>
				<input
					type="text"
					value={node.timer}
					onchange={(e) => onStateFieldChange({ timer: e.currentTarget.value.trim() })}
				/>
			</label>
		{/if}

		{#if node.kind === 'startTimer'}
			<label class="field check">
				<input
					type="checkbox"
					checked={node.repeat === true}
					onchange={(e) => onStateFieldChange({ repeat: e.currentTarget.checked || undefined })}
				/>
				<span class="flabel">Repeat — restart each time it runs out</span>
			</label>
			<InfoTip label="Timers">
				Starting a running timer restarts it. Timers run on the game's frame: they stop when the
				game stops drawing (a hidden tab), not for a menu or a modal.
			</InfoTip>
		{/if}

		{#if node.kind === 'pauseTimer'}
			<InfoTip label="Pause / Resume">
				Wire <strong>Pause</strong> to hold the timer, <strong>Resume</strong> to let it run on.
			</InfoTip>
		{/if}

		{#if node.kind === 'onInput'}
			<label class="field">
				<span class="flabel">Action</span>
				<select
					value={node.action}
					onchange={(e) => onStateFieldChange({ action: e.currentTarget.value })}
				>
					{#if !inputActions.includes(node.action)}
						<option value={node.action}>{node.action || '(pick an action)'}</option>
					{/if}
					{#each inputActions as a (a)}
						<option value={a}>{a}</option>
					{/each}
				</select>
			</label>
			<label class="field">
				<span class="flabel">When the key goes</span>
				<select
					value={node.phase ?? 'down'}
					onchange={(e) => onStateFieldChange({ phase: e.currentTarget.value as 'down' | 'up' })}
				>
					<option value="down">Down</option>
					<option value="up">Up</option>
				</select>
			</label>
			<InfoTip label="Key map"
				>Map keys to actions in the <strong>Variables</strong> panel's key map.</InfoTip
			>
		{/if}

		{#if node.kind === 'playCinematic'}
			<label class="field">
				<span class="flabel">Cinematic</span>
				{#if cinematics.length}
					<select value={node.ref} onchange={(e) => onCinematicRefChange(e.currentTarget.value)}>
						<option value="">— pick a timeline or cinematic —</option>
						{#if node.ref && !cinematics.some((c) => c.id === node.ref)}
							<option value={node.ref}>{node.ref} (not in this project)</option>
						{/if}
						{#each cinematics as option (option.id)}
							<option value={option.id}>{option.label}</option>
						{/each}
					</select>
				{:else}
					<input
						type="text"
						value={node.ref}
						placeholder="e.g. bonus_intro"
						onchange={(e) => onCinematicRefChange(e.currentTarget.value)}
					/>
				{/if}
			</label>
			<InfoTip label="Timeline or cinematic">
				A <strong>Timeline</strong> animates a screen's nodes (Scene Editor → Animate); a
				<strong>Cinematic</strong> stages rigs (<strong>/rigger → Cinematic</strong>). Either ships
				with the game.
			</InfoTip>
			{#each timelineIssues[node.ref] ?? [] as issue, i (`${i}:${issue}`)}
				<p class="hint warn">⚠ {issue}</p>
			{/each}

			<label class="field">
				<span class="flabel">Speed</span>
				<input
					type="number"
					min="0.1"
					step="0.1"
					value={node.speed ?? 1}
					onchange={(e) => onCinematicSpeedChange(Number(e.currentTarget.value))}
				/>
			</label>

			<label class="field row">
				<input
					type="checkbox"
					checked={node.loop ?? false}
					onchange={(e) => onCinematicFlagChange('loop', e.currentTarget.checked)}
				/>
				<span class="flabel">Loop until stopped</span>
			</label>
			<label class="field row">
				<input
					type="checkbox"
					checked={node.awaitComplete ?? false}
					onchange={(e) => onCinematicFlagChange('awaitComplete', e.currentTarget.checked)}
				/>
				<span class="flabel">Wait for it to finish</span>
			</label>
			<InfoTip label="Loop vs wait">
				These two are mutually exclusive — a looping cinematic never finishes, so waiting for one
				would hang the round. Turning either on clears the other.
			</InfoTip>
		{/if}
		{#if node.kind === 'textMessage'}
			<label class="field">
				<span class="flabel">Message text</span>
				<textarea
					class="msg-text"
					rows="2"
					bind:this={messageField}
					value={node.text}
					placeholder="e.g. Click spin button to start"
					onfocus={(e) => (e.currentTarget.dataset.touched = node.id)}
					onchange={(e) => onTextChange(e.currentTarget.value)}
				></textarea>
			</label>
			<label class="field">
				<span class="flabel">Add a live value</span>
				<select
					value=""
					onchange={(e) => {
						insertMessageValue(e.currentTarget.value);
						e.currentTarget.value = '';
					}}
				>
					<option value="">Choose a value…</option>
					{#each messageValues as value (value.name)}
						<option value={value.name}>{value.label}</option>
					{/each}
				</select>
			</label>
			<InfoTip label="Live values">
				Mix words and values in one message, as many as you like:
				<code>{'Respins {respinsLeft} of {respinTotal}'}</code> shows "Respins 2 of 3" and follows the
				game. Choosing a value writes it where the cursor is in the text.
			</InfoTip>
			<InfoTip label="Localization key">
				This exact text is the <strong>localization key</strong> — it's the default line shown, and what
				the translator resolves per language.
			</InfoTip>

			<label class="field">
				<span class="flabel">Placement</span>
				<select
					value={placementOf(node)}
					onchange={(e) =>
						onPlacementChange(e.currentTarget.value as NonNullable<TextMessageNode['placement']>)}
				>
					{#each PLACEMENT_OPTIONS as opt (opt.value)}
						<option value={opt.value}>{opt.label}</option>
					{/each}
				</select>
			</label>
			<InfoTip label="Placement">
				<strong>Info bar</strong> shows it in the game's shared message line, exactly like win
				messages (single slot — the latest message wins). <strong>Fixed position</strong> draws it as
				its own overlay at the anchor below.
			</InfoTip>

			<label class="field">
				<span class="flabel">Visible while (state gate)</span>
				<select
					value={node.visibleWhile ?? 'none'}
					onchange={(e) =>
						onVisibleWhileChange(
							e.currentTarget.value as NonNullable<TextMessageNode['visibleWhile']>,
						)}
				>
					{#each VISIBLE_WHILE_OPTIONS as opt (opt.value)}
						<option value={opt.value}>{opt.label}</option>
					{/each}
					{#if respinGates.length > 0}
						<optgroup label="Hold and Win">
							{#each respinGates as opt (opt.value)}
								<option value={opt.value}>{opt.label}</option>
							{/each}
						</optgroup>
					{/if}
				</select>
			</label>
			<InfoTip label="State gate">
				A sustained game state that shows the message continuously — e.g. <strong>Idle</strong> for
				a standing "Click spin button to start". Leave on <strong>None</strong> for a transient
				message driven only by a <code>Show</code> wire.
				{#if respinGates.length > 0}
					The <strong>Hold and Win</strong> choices need no wire either: short moments (a reset, a collect,
					a jackpot) stay up long enough to read, and the most specific message has the info bar.
				{/if}
			</InfoTip>

			{#if placementOf(node) === 'anchor'}
				<div class="place-row">
					<label class="field">
						<span class="flabel">Anchor X (0–1)</span>
						<input
							type="number"
							min="0"
							max="1"
							step="0.01"
							value={node.place.x}
							onchange={(e) => onPlaceChange('x', Number(e.currentTarget.value))}
						/>
					</label>
					<label class="field">
						<span class="flabel">Anchor Y (0–1)</span>
						<input
							type="number"
							min="0"
							max="1"
							step="0.01"
							value={node.place.y}
							onchange={(e) => onPlaceChange('y', Number(e.currentTarget.value))}
						/>
					</label>
				</div>
				<InfoTip label="Anchor">
					Normalized position on the game canvas — 0,0 is top-left, 1,1 bottom-right.
				</InfoTip>
			{/if}

			<label class="field">
				<span class="flabel">Auto-hide after (ms)</span>
				<input
					type="number"
					min="0"
					step="100"
					value={node.autoHideMs ?? ''}
					placeholder="0 = stay until Hide / gate flips"
					onchange={(e) => onAutoHideChange(Number(e.currentTarget.value))}
				/>
			</label>
			<InfoTip label="Auto-hide">
				For a transient message shown via a <code>Show</code> wire (e.g. a "Good luck" fired from
				the spin button, ~1200 ms). <strong>0 / empty</strong> keeps it up until a
				<code>Hide</code> wire or the state gate turns off.
			</InfoTip>

			{#if placementOf(node) === 'anchor'}
				<label class="field">
					<span class="flabel">Font</span>
					<select
						value={node.style?.font ?? ''}
						onchange={(e) => onStyleChange({ font: e.currentTarget.value })}
					>
						<option value="">Game default (matches other game text)</option>
						{#each fontOptions as f (f.id)}
							<option value={f.id}>{f.name}</option>
						{/each}
					</select>
				</label>
				<div class="place-row">
					<label class="field">
						<span class="flabel">Text size (optional)</span>
						<input
							type="number"
							min="0"
							step="1"
							value={node.style?.size ?? ''}
							placeholder="engine default"
							onchange={(e) => onStyleChange({ size: Number(e.currentTarget.value) })}
						/>
					</label>
					<label class="field">
						<span class="flabel">Color (optional)</span>
						<input
							type="text"
							value={node.style?.color ?? ''}
							placeholder="#ffffff"
							onchange={(e) => onStyleChange({ color: e.currentTarget.value })}
						/>
					</label>
				</div>
				<InfoTip label="Style fallback">
					Blank fields fall back to the game's default text style. <strong>Font</strong> lists the
					project's fonts (the same set the Scene Editor offers); <strong>Game default</strong> uses the
					font the rest of the game text renders in.
				</InfoTip>
			{/if}
		{/if}

		{#if node.kind === 'forEach'}
			<label class="field">
				<span class="flabel">Mode</span>
				<select
					value={node.mode}
					onchange={(e) =>
						onModeChange(e.currentTarget.value === 'parallel' ? 'parallel' : 'sequence')}
				>
					<option value="sequence">sequence</option>
					<option value="parallel">parallel</option>
				</select>
			</label>
		{/if}

		{#if node.kind === 'sequence' || node.kind === 'parallel'}
			<label class="field">
				<span class="flabel">Count</span>
				<input
					type="number"
					min="1"
					step="1"
					value={node.count}
					onchange={(e) => onCountChange(Number(e.currentTarget.value))}
				/>
			</label>
		{/if}

		{#if node.kind === 'compute'}
			<label class="field">
				<span class="flabel">Op</span>
				<select
					value={node.compute.op}
					onchange={(e) => onComputeOpChange(e.currentTarget.value as ComputeOp['op'])}
				>
					{#each COMPUTE_OPS as op (op)}
						<option value={op}>{op}</option>
					{/each}
				</select>
			</label>
			{#if isArith(node.compute.op) && node.compute.op !== 'member'}
				<div class="field">
					<span class="flabel">a</span>
					{@render dataSourceEditor(
						node.compute.a,
						undefined,
						(s) => onComputeOperand('a', s),
						false,
					)}
				</div>
				<div class="field">
					<span class="flabel">b</span>
					{@render dataSourceEditor(
						node.compute.b,
						undefined,
						(s) => onComputeOperand('b', s),
						false,
					)}
				</div>
			{:else if node.compute.op === 'member'}
				<div class="field">
					<span class="flabel">on</span>
					{@render dataSourceEditor(
						node.compute.on,
						undefined,
						(s) => onComputeOperand('on', s),
						false,
					)}
				</div>
				<label class="field">
					<span class="flabel">member</span>
					<input
						type="text"
						value={node.compute.member}
						placeholder="field name"
						onchange={(e) => onComputeMember(e.currentTarget.value)}
					/>
				</label>
			{/if}
		{/if}

		{#if node.kind === 'branch'}
			<div class="guard">
				<div class="ghead">
					<span class="flabel">Guard · all of</span>
					<button class="mini" type="button" onclick={addGuardRow}>+ add</button>
				</div>
				{#if guardRows.length === 0}
					<p class="empty">No comparisons — the branch always takes <code>then</code>.</p>
				{/if}
				{#each guardRows as row, i (i)}
					<!-- A row saved before its read's type was known keeps its number literal, and re-picking
					     "literal" fires no change — so the `guard-type-mismatch` warning carries its fix here. -->
					{@const bad = guardLiteralMismatch(vocab, row, branchOwners)}
					<div class="grow">
						<div class="side">
							{@render dataSourceEditor(
								row.left,
								guardSideType(row.right),
								(s) => setGuardSide(i, 'left', s),
								false,
							)}
						</div>
						<select
							class="op"
							value={row.op}
							onchange={(e) => setGuardOp(i, e.currentTarget.value as CompareOp)}
						>
							{#each COMPARE_OPS as op (op)}
								<option value={op}>{op}</option>
							{/each}
						</select>
						<div class="side">
							{@render dataSourceEditor(
								row.right,
								guardSideType(row.left),
								(s) => setGuardSide(i, 'right', s),
								false,
							)}
						</div>
						{#if bad}
							<p class="hint warn">
								⚠ {row.op} is exact, so a {typeLabel(bad.type)} never equals this literal.
								<button
									class="mini"
									type="button"
									onclick={() =>
										setGuardSide(i, bad.literal, retypedLiteral(row[bad.literal], bad.type))}
									>Use {bad.type.t === 'bool' ? 'on / off' : typeLabel(bad.type)}</button
								>
							</p>
						{/if}
						<button class="mini rm" type="button" onclick={() => removeGuardRow(i)} title="remove"
							>✕</button
						>
					</div>
				{/each}
			</div>
		{/if}

		{#if dataIns.length > 0}
			<div class="datains">
				<span class="flabel">Inputs</span>
				{#each dataIns as pin (pin.id)}
					{#if wiredIn(pin.id)}
						{@const shadowed = shadowedSource(pin.id)}
						<div class="field wired">
							<span class="pinname">{pin.label ?? pin.id}</span>
							<span class="wiredtag">wired</span>
							{#if shadowed}
								<button
									class="mini"
									type="button"
									title="The incoming wire wins at runtime, so this stored {shadowed.kind} is dead. Clearing it changes nothing the game does — it only clears the warning."
									onclick={() => onInputChange(pin.id, { kind: 'wire' })}
								>
									Clear dead {shadowed.kind}
								</button>
							{/if}
						</div>
					{:else}
						<div class="field">
							<span class="pinname" title={pin.doc ?? ''}
								>{pin.label ?? pin.id}{#if pin.dataType}<span class="ptype"
										>{typeLabel(pin.dataType)}</span
									>{/if}{#if pin.optional}<span class="popt">optional</span>{/if}</span
							>
							{@render dataSourceEditor(
								sourceFor(pin),
								pin.dataType,
								(s) => onInputChange(pin.id, s),
								true,
								isUnset(pin),
								pin.optional === true,
							)}
						</div>
					{/if}
				{/each}
			</div>
		{/if}

		{#if isTransition}
			<div class="screenfx" data-screen-transition>
				{#if transitionKind}
					{@const load = transitionLoad(transitionKind)}
					<p class="hint" class:warn={load.kind === 'compiled' && load.over}>
						{transitionLoadText(transitionKind)}
					</p>
				{/if}
				<InfoTip label="Transition">
					Freezes the screen and goes on at once. Put the screen change right after this node, then
					<strong>Wait for transition</strong>. A blocking transition is a flourish over a screen
					that does not change.
				</InfoTip>
				{#if transitionKind && shaderQuery?.(transitionKind)}
					<a class="shader-link" href="{resolve('/shaders')}?{shaderQuery(transitionKind)}"
						>Open in Shader Graph ↗</a
					>
				{/if}
			</div>
		{/if}
		{#if stageRefusal}
			<p class="hint warn" data-stage-refusal>
				⚠ This kind plays nothing on the whole stage: {stageRefusal}. Pick a light, distortion or
				loop kind with a pixel pass.
			</p>
		{/if}
	</div>
</div>

{#snippet dataSourceEditor(
	src: DataSource,
	type: TypeRef | undefined,
	commit: (s: DataSource) => void,
	allowWire: boolean,
	/** `src` is the phantom default, not a stored value — render "nothing chosen", not a value the
	 *  doc doesn't have. Only the node data-in list passes this; operand editors always store. */
	unset = false,
	/** The pin may legitimately stay unset (the effect defaults it) — say so instead of demanding. */
	optional = false,
)}
	{@const mode = src.kind}
	<div class="dse">
		<select
			class="dse-mode"
			value={mode === 'wire' ? 'wire' : mode}
			onchange={(e) => {
				const v = e.currentTarget.value;
				if (v === 'literal') commit(defaultLiteral(type));
				else if (v === 'accessor') commit({ kind: 'accessor', path: { on: 'index' } });
				else commit({ kind: 'wire' });
			}}
		>
			{#if allowWire}<option value="wire">wire</option>{/if}
			<option value="literal">literal</option>
			<option value="accessor">accessor</option>
		</select>

		{#if src.kind === 'literal'}
			{@const lt = src.type}
			{#if lt.t === 'bool'}
				<select
					value={unset ? '' : src.value === true ? 'true' : 'false'}
					onchange={(e) =>
						commit({ kind: 'literal', type: lt, value: e.currentTarget.value === 'true' })}
				>
					{#if unset}
						<!-- A bare checkbox draws the phantom default (`false`) as an unchecked box, so an
						     untouched pin LOOKS off. For an optional pin whose effect default is `true`
						     (`zoom`, `greyOut`) that is the OPPOSITE of what the game does — the board still
						     zoomed. Render the unset state honestly (like the enum/number editors) so picking
						     on/off is the only way to display a value, and it always commits. -->
						<option value="" disabled>{optional ? '— default —' : '— choose —'}</option>
					{/if}
					<option value="true">on</option>
					<option value="false">off</option>
				</select>
			{:else if lt.t === 'string'}
				<input
					type="text"
					value={String(src.value ?? '')}
					onchange={(e) => commit({ kind: 'literal', type: lt, value: e.currentTarget.value })}
				/>
			{:else if lt.t === 'enum'}
				{@const decor = enumDecor(lt.name)}
				<EnumLiteral
					enumName={lt.name}
					values={enumValues(lt.name)}
					value={src.value}
					{unset}
					{optional}
					groups={decor.groups}
					labelOf={decor.labelOf}
					flag={decor.flag}
					commit={(value) => commit({ kind: 'literal', type: lt, value })}
				/>
			{:else if lt.t === 'list' && lt.of.t === 'enum'}
				<!-- A list of an ENUM (e.g. `symbols: SymbolName[]`) is PICKED, not typed. -->
				{@const enumName = lt.of.t === 'enum' ? lt.of.name : ''}
				<EnumLiteral
					list
					{enumName}
					values={enumValues(enumName)}
					value={src.value}
					commit={(value) => commit({ kind: 'literal', type: lt, value })}
				/>
			{:else if lt.t === 'list' && lt.of.t !== 'struct' && lt.of.t !== 'list' && lt.of.t !== 'instance'}
				<input
					type="text"
					class="listlit"
					placeholder="comma-separated (one per reel)"
					value={formatListLiteral(src.value)}
					onchange={(e) =>
						commit({
							kind: 'literal',
							type: lt,
							value: parseListLiteral(e.currentTarget.value, lt.of),
						})}
				/>
			{:else if lt.t === 'struct' || lt.t === 'list' || lt.t === 'instance'}
				<span class="note">{typeLabel(lt)} must be wired</span>
			{:else}
				<input
					type="number"
					value={unset ? '' : Number(src.value ?? 0)}
					placeholder={unset ? (optional ? 'default' : 'required') : ''}
					step={lt.t === 'float' ? 'any' : '1'}
					onchange={(e) =>
						commit({ kind: 'literal', type: lt, value: Number(e.currentTarget.value) })}
				/>
			{/if}
		{:else if src.kind === 'accessor'}
			{@render accessorEditor(src.path, (path) => commit({ kind: 'accessor', path }))}
		{/if}
	</div>
{/snippet}

{#snippet accessorEditor(acc: Accessor, commit: (a: Accessor) => void)}
	{@const collections = vocab.collections}
	<!-- `$engine` reads BOTH halves of the engine surface: the scalar VALUES a guard tests and the
		 COLLECTIONS a forEach walks. Values come first — a branch guard is the common case, and the
		 collections are only meaningful inside a loop. -->
	{@const engineValues = vocab.values}
	<div class="acc">
		<select
			class="acc-on"
			value={acc.on}
			onchange={(e) => {
				const on = e.currentTarget.value;
				if (on === 'item') commit({ on: 'item' });
				else if (on === 'index') commit({ on: 'index' });
				else if (on === 'engine')
					commit({ on: 'engine', key: engineValues[0]?.name ?? collections[0]?.name ?? '' });
				else if (on === 'trigger') commit({ on: 'trigger' });
				else if (on === 'context') commit({ on: 'context' });
				else if (on === 'var') commit({ on: 'var', id: variables[0]?.id ?? '' });
				else if (on === 'live') commit({ on: 'live', layer: spawnLayerList[0]?.layer ?? '' });
				else commit({ on: 'input', name: '' });
			}}
		>
			<option value="trigger">$trigger</option>
			<option value="item">$item</option>
			<option value="index">$index</option>
			<option value="engine">$engine</option>
			<option value="context">$context</option>
			<option value="input">$input</option>
			<option value="var">$var</option>
			{#if spawnLayerList.length > 0 || acc.on === 'live'}
				<option value="live">$live</option>
			{/if}
		</select>

		{#if acc.on === 'item'}
			<input
				class="acc-detail"
				type="text"
				placeholder="member (optional)"
				value={acc.member ?? ''}
				onchange={(e) => {
					const m = e.currentTarget.value.trim();
					commit(m ? { on: 'item', member: m } : { on: 'item' });
				}}
			/>
		{:else if acc.on === 'trigger'}
			<!-- The field of the payload of whichever event's chain this node is on. Empty = the WHOLE
					 payload (what an opaque mechanic effect like `revealBoard` consumes). A field that the
					 owning event doesn't declare is caught by the validator's `accessor-unresolved`. -->
			<input
				class="acc-detail"
				type="text"
				placeholder="payload field (empty = whole event)"
				value={acc.member ?? ''}
				onchange={(e) => {
					const m = e.currentTarget.value.trim();
					commit(m ? { on: 'trigger', member: m } : { on: 'trigger' });
				}}
			/>
		{:else if acc.on === 'context'}
			<input
				class="acc-detail"
				type="text"
				placeholder="context field (e.g. bookEvents)"
				value={acc.member ?? ''}
				onchange={(e) => {
					const m = e.currentTarget.value.trim();
					commit(m ? { on: 'context', member: m } : { on: 'context' });
				}}
			/>
		{:else if acc.on === 'engine'}
			<select
				class="acc-detail"
				value={acc.key}
				onchange={(e) => commit({ on: 'engine', key: e.currentTarget.value })}
			>
				{#each engineValues as v (v.name)}
					<option value={v.name} title={v.description ?? ''}>{v.name}</option>
				{/each}
				{#each collections as c (c.name)}
					<option value={c.name}>{c.name}</option>
				{/each}
			</select>
		{:else if acc.on === 'input'}
			<input
				class="acc-detail"
				type="text"
				placeholder="input name"
				value={acc.name}
				onchange={(e) => commit({ on: 'input', name: e.currentTarget.value.trim() })}
			/>
		{:else if acc.on === 'var'}
			<select
				class="acc-detail"
				value={acc.id}
				onchange={(e) => commit({ on: 'var', id: e.currentTarget.value })}
			>
				{#if !variables.some((v) => v.id === acc.id)}
					<option value={acc.id}>{acc.id || '(pick a variable)'}</option>
				{/if}
				{#each variables as v (v.id)}
					<option value={v.id}>{v.id} · {v.type}</option>
				{/each}
			</select>
		{:else if acc.on === 'live'}
			<select
				class="acc-detail"
				value={acc.layer}
				onchange={(e) => commit({ on: 'live', layer: e.currentTarget.value })}
			>
				{#if !spawnLayers[acc.layer]}
					<option value={acc.layer}>{acc.layer || '(pick a layer)'}</option>
				{/if}
				{#each spawnLayerList as l (l.layer)}
					<option value={l.layer}>{l.name}</option>
				{/each}
			</select>
		{/if}
	</div>
{/snippet}

<style>
	.inspector {
		display: flex;
		flex-direction: column;
		gap: 12px;
		font-size: 12px;
		color: #cbd5e1;
	}
	.summary {
		border: 1px solid #1f2937;
		border-radius: 8px;
		background: #11161d;
		padding: 8px 10px;
	}
	.head {
		display: flex;
		align-items: baseline;
		gap: 8px;
		margin-bottom: 6px;
	}
	.kind {
		font-size: 10px;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		font-weight: 700;
		color: #93c5fd;
	}
	.id {
		font-size: 11px;
		color: #94a3b8;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.pinlist {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	.pinlist li {
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: 10px;
	}
	.pdir {
		color: #64748b;
		width: 22px;
		flex: none;
	}
	.pkind {
		font-size: 9px;
		text-transform: uppercase;
		letter-spacing: 0.03em;
		padding: 0 4px;
		border-radius: 3px;
		border: 1px solid #2a323d;
		flex: none;
	}
	.pkind.exec {
		color: #e2e8f0;
	}
	.pkind.data {
		color: #38bdf8;
	}
	.pid {
		color: #cbd5e1;
	}
	.ptype {
		font-size: 9px;
		color: #fbbf24;
		margin-left: 4px;
	}
	.popt {
		font-size: 9px;
		color: #64748b;
		margin-left: 4px;
		font-style: italic;
	}
	.fields {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}
	.field {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}
	.flabel {
		font-size: 10px;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: #64748b;
	}
	.row2 {
		display: flex;
		gap: 8px;
	}
	.row2 .field {
		flex: 1;
	}
	.field.check {
		flex-direction: row;
		align-items: center;
		gap: 8px;
	}
	.field.check .flabel {
		text-transform: none;
		font-size: 11px;
		color: #cbd5e1;
		letter-spacing: 0;
	}
	.field.check input[type='checkbox'] {
		flex: none;
	}
	.jump {
		align-self: flex-start;
		padding: 4px 10px;
		font: inherit;
		font-size: 12px;
		color: #e2e8f0;
		background: #1f2937;
		border: 1px solid #2a323d;
		border-radius: 6px;
		cursor: pointer;
	}
	.jump:hover {
		border-color: #34d399;
	}
	.hint {
		margin: 0;
		font-size: 10px;
		line-height: 1.5;
		color: #94a3b8;
	}
	.hint code {
		color: #93c5fd;
	}
	.shader-link {
		font-size: 11px;
		color: #93c5fd;
	}
	.hint.warn {
		color: #fbbf24;
	}
	.pinname {
		font-size: 11px;
		color: #cbd5e1;
	}
	select,
	input[type='text'],
	input[type='number'],
	textarea {
		box-sizing: border-box;
		background: #14181f;
		border: 1px solid #2a323d;
		border-radius: 6px;
		color: #e2e8f0;
		font-size: 12px;
		padding: 4px 7px;
		width: 100%;
	}
	textarea.msg-text {
		resize: vertical;
		min-height: 40px;
		font-family: inherit;
		line-height: 1.4;
	}
	textarea:focus {
		outline: none;
		border-color: #2563eb;
	}
	/* Two normalized-anchor / style inputs side by side. */
	.place-row {
		display: flex;
		gap: 8px;
	}
	.place-row .field {
		flex: 1;
		min-width: 0;
	}
	input[type='checkbox'] {
		width: 16px;
		height: 16px;
		accent-color: #2563eb;
	}
	select:focus,
	input:focus {
		outline: none;
		border-color: #2563eb;
	}
	.datains {
		display: flex;
		flex-direction: column;
		gap: 8px;
		border-top: 1px solid #1f2937;
		padding-top: 10px;
	}
	.field.wired {
		flex-direction: row;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
	}
	.wiredtag {
		font-size: 9px;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: #7ee0c0;
		border: 1px solid #234038;
		border-radius: 999px;
		padding: 1px 7px;
	}
	.dse {
		display: flex;
		gap: 6px;
		align-items: center;
	}
	.dse-mode {
		width: auto;
		flex: none;
		min-width: 78px;
	}
	.note {
		font-size: 10px;
		color: #94a3b8;
		font-style: italic;
	}
	.acc {
		display: flex;
		gap: 6px;
		flex: 1;
		min-width: 0;
	}
	.acc-on {
		width: auto;
		flex: none;
		min-width: 72px;
	}
	.acc-detail {
		flex: 1;
		min-width: 0;
	}
	.guard {
		display: flex;
		flex-direction: column;
		gap: 8px;
		border-top: 1px solid #1f2937;
		padding-top: 10px;
	}
	.ghead {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}
	.empty {
		margin: 0;
		font-size: 11px;
		color: #64748b;
	}
	.empty code {
		color: #93c5fd;
	}
	.grow {
		display: flex;
		flex-direction: column;
		gap: 5px;
		border: 1px solid #1f2937;
		border-radius: 6px;
		padding: 7px;
		position: relative;
	}
	.grow .op {
		width: auto;
		align-self: flex-start;
		min-width: 64px;
	}
	.grow .side {
		width: 100%;
	}
	.mini {
		font-size: 10px;
		padding: 2px 8px;
		border-radius: 6px;
		border: 1px solid #2a323d;
		background: #14181f;
		color: #cbd5e1;
		cursor: pointer;
	}
	.mini:hover {
		border-color: #3a4655;
	}
	.mini.rm {
		position: absolute;
		top: 5px;
		right: 5px;
		padding: 1px 6px;
		color: #fca5a5;
	}
</style>
