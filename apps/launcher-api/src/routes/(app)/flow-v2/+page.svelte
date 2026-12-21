<script lang="ts">
	import { SvelteFlowProvider, type Connection, type Edge, type Node } from '@xyflow/svelte';
	import { onMount, untrack } from 'svelte';
	import {
		collapseToFunction,
		docVariables,
		collapseToGroup,
		dedupeGroupBodyIds,
		expandGroup,
		derivePins,
		deriveGraphPins,
		flowGraphs,
		parseInstanceNodeRef,
		graftAddOnSteps,
		respinTabIssues,
		spinsTabIssues,
		startupTapIssues,
		validateFlowDoc,
		vocabForTab,
		validateFunctionDef,
		assignable,
		type ContainerEventDecl,
		type FlowComment,
		type FlowDoc,
		type FlowInstanceDecl,
		type FunctionDef,
		type FunctionLibraryDoc,
		type Graph,
		type NodeKind,
		type Node as V2Node,
		type Pin,
		type PinContext,
		type PinDir,
	} from 'engine-flow-v2';
	import { askConfirm, askMessage } from '$lib/dialogs.svelte';
	import {
		editorHrefForComponent,
		flowDeepLink,
		hopRefusal,
		nodeNamingInstance,
		paletteInstanceGroups,
		stalePinsOf,
	} from '$lib/flowInstanceUi';
	import { composeFlowV2Vocab } from '$lib/flowV2Vocab';
	import { registerCustomElementFx } from '$lib/customElementFx.svelte';
	import { stageEffectIssues } from '$lib/flowScreenFx';
	import { flowFiresTransition } from '$lib/transitionCueFlow';
	import { CUSTOM_ELEMENT_FX_PREFIX } from 'constants-shared/elementFx';
	import { LIBRARY } from './sample';
	import {
		MODE_NODES,
		modeNodeRef,
		offeredInSection,
		spawnableComponents,
		spawnNodeRef,
		STATE_NODES,
		typeColor,
	} from './palette';
	import {
		addDataEdgeIn,
		addExecEdgeIn,
		addNodeIn,
		deleteFromGraphIn,
		freshNodeIdIn,
		makeNode,
		moveNodeIn,
		seedModeGraph,
		setGroupLabel,
		withModeGraph,
		withoutMode,
	} from './graphOps';
	import FlowV2Node from './FlowV2Node.svelte';
	import CommentNode from './CommentNode.svelte';
	import FlowCanvasV2 from './FlowCanvasV2.svelte';
	import AddNodePalette from './AddNodePalette.svelte';
	import ValidationPanelV2 from './ValidationPanelV2.svelte';
	import VariablesPanelV2 from './VariablesPanelV2.svelte';
	import PreviewPanelV2 from './PreviewPanelV2.svelte';
	import NodeInspector from './NodeInspector.svelte';
	import PinDropMenu, { type PinDropCandidate } from './PinDropMenu.svelte';
	import ToolTopBar from '$lib/ToolTopBar.svelte';
	import SaveStatusBadge from '$lib/SaveStatusBadge.svelte';
	import { SaveState } from '$lib/saveState.svelte';
	import { guardUnsavedWork } from '$lib/unsavedGuard';
	import { LeaseState } from '$lib/leaseState.svelte';
	import PresenceBanner from '$lib/PresenceBanner.svelte';
	import DocHistoryModal from '$lib/DocHistoryModal.svelte';
	import { UndoHistory } from '$lib/undoHistory';
	import { SHARED_LIBRARY_DENIED } from '$lib/roles';
	import InfoTip from '$lib/ui/InfoTip.svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	// The project's shader effects, so a transition's kinds are named and costed and an
	// `elementEffect` on the stage is judged by the runtime's own rule. Once: the page reloads with
	// its project.
	registerCustomElementFx(untrack(() => data.customElementFx));
	const canOpenShaders = untrack(() => data.tools.some((t) => t.id === 'shaders'));
	/** The `/shaders` query that opens a custom kind's graph (the shared library's with `shared=1`),
	 *  for the inspector's "Open in Shader Graph". */
	function shaderQuery(kind: string): string | undefined {
		if (!canOpenShaders || !kind.startsWith(CUSTOM_ELEMENT_FX_PREFIX)) return undefined;
		const id = kind.slice(CUSTOM_ELEMENT_FX_PREFIX.length);
		const graph = data.shaderGraphs.find((g) => g.id === id);
		if (!graph) return undefined;
		return (
			`graph=${encodeURIComponent(id)}` +
			(graph.shared ? '&shared=1' : '') +
			`&project=${encodeURIComponent(data.projectKey)}`
		);
	}

	// The FlowDoc is the single source of truth. The `(app)` route always resolves a real project,
	// so the server always sends a real `doc` (loaded from R2 at `flowV2DocKey`, or — for a project
	// with no stored doc yet — SEEDED with a deep clone of the canonical reference flow, flagged by
	// `data.seeded`). There is no throwaway sample: a fresh project opens on a working
	// loading→tap→basegame→win flow, and its first edit persists it. Every editing gesture
	// (wire/add/delete/move/drop) mutates this and triggers the debounced auto-save below.
	//
	// The template VOCABULARY (`BOOK_OF_VOCAB`) is the SHARED, single-source-of-truth contract
	// shipped from `engine-flow-v2` (Phase 4c) — the SAME vocab the apps/lines runtime backs —
	// re-exported through `sample.ts` so this import is unchanged. The shared FUNCTION LIBRARY
	// PERSISTS (Part 2c): it initializes from the GLOBAL `_shared/flow-v2/functions.json`
	// (`data.library`), falling back to the sample `LIBRARY` when absent, and grows via the
	// "Collapse to Function" gesture below.
	let doc = $state<FlowDoc>(JSON.parse(JSON.stringify(data.doc)) as FlowDoc);

	// The live function library — the single source of truth for the palette's Functions section,
	// the inspector's functionCall ref dropdown, and `derivePins` on functionCall nodes. Held in
	// `$state` and threaded through `ctx` (below) so collapsing a selection immediately surfaces
	// the new function everywhere.
	const initialLibrary = (data.library ?? LIBRARY) as FunctionLibraryDoc;
	let library = $state<FunctionLibraryDoc>(
		JSON.parse(JSON.stringify(initialLibrary)) as FunctionLibraryDoc,
	);
	// The library is every project's, so changing it needs the `componentPublish` capability (the
	// save route enforces it). Without it the library is read-only here: functions are placed,
	// called and opened, and nothing below edits one — an edit that could not be saved would leave
	// this project's flow calling a function no other session has.
	const canEditLibrary = $derived(data.canWriteSharedLibraries);

	// The template VOCABULARY is resolved from the doc's `templateId` via the shared registry
	// (Phase — per-project vocab loading), not hardcoded — so a future template is a data change.
	// Only `book-of` exists today; an unknown id falls back to it (registry-side).
	//
	// Its three sound enums are then widened with the project's OWN uploaded sounds, so a cue can be
	// pointed at one from the inspector. Options only: `validate.ts` tests an enum literal with
	// `typeof value === 'string'` and never checks a sound's membership, so a graph naming one was
	// always valid — it just could not be authored. A project with no library gets the vocabulary
	// back unchanged, object identity included.
	//
	// The CUE list is widened the same way, with the author-named cue signals harvested off this
	// project's scene rigs (`data.sceneCues`). Unlike the enums this one is load-bearing for
	// validation: `refResolves` requires a `fireCue` ref to BE in `vocab.cues`, so without this a
	// flow could never fire an asset the author placed. Each name becomes a payload-less CueDecl ⇒
	// exactly `[exec-in, exec-out]`. No author-named cues ⇒ the vocabulary is returned unchanged.
	//
	// First, the Game Config's OUTCOME (`data.outcome`): an RGS-decided game is not offered the
	// rules-only board actions (`withOutcome`). A slot is always RGS and has none, so nothing changes.
	//
	// Then the Game Config's ADD-ONS (`data.addOns`) compose their surfaces onto the kind's —
	// a Hold and Win bonus or the pots overlay on a Book-of project — exactly as the publish gate and
	// the game do. No add-on block ⇒ the kind's vocabulary, object identity included.
	//
	// Then the project's SYMBOLS (`data.symbols`): every symbol picker lists what Invisible Game Config
	// has in play, then the pots overlay's coins. The kind declares none of its own.
	//
	// `composeFlowV2Vocab` is the function the publish gate composes with too.
	const vocab = $derived(
		composeFlowV2Vocab(doc.templateId, {
			addOns: data.addOns,
			outcome: data.outcome,
			symbols: data.symbols,
			sounds: data.soundOptions,
			sceneCues: data.sceneCues ?? [],
			fxTargets: data.fxTargets ?? [],
			customFxKinds: data.customFxKinds ?? [],
			view3d: data.view3d ?? false,
		}),
	);

	// §6.1 — the container-event surface (ContainerId → its configured component-event decls). The
	// server projects the actual Scene-Editor scenes (`data.containerEvents`); an unsaved project with
	// no scenes yields an empty map. Threaded through `ctx` below so `derivePins` fuses them onto the
	// matching `showContainer` node, and into `validateFlowDoc` (4th arg) + the preview.
	const containerEvents = $derived<Record<string, ContainerEventDecl[]>>(
		data.containerEvents ?? {},
	);

	// HOLD SAFETY — ContainerId → does its backing scene carry a release surface (a tap-to-continue /
	// completeOnLoaded)? Only the validator reads it, to catch a `showContainer{awaitComplete}` nothing
	// can ever complete. A container the server could not resolve is ABSENT from the map (and an
	// unsaved project yields an empty one), which those checks treat as "unknown" and skip.
	const containerTaps = $derived<Record<string, boolean>>(data.containerTaps ?? {});

	// §6.3 — the placed, named component instances (Rive plan §6.2), keyed by placed node id. A
	// `componentInstance` node derives its pins from its entry; the validator judges every wire to one.
	// State, not derived: `refreshInstances` re-reads the projection when this tab is shown again, so
	// a component edited in `/editor` meanwhile updates the pins here (a wire to a pin that is gone
	// turns red) without a reload.
	let instances = $state<Record<string, FlowInstanceDecl>>(data.instances ?? {});
	// A failed re-read is said out loud (with a retry), or the pins would silently go stale.
	let instancesError = $state('');
	async function refreshInstances(): Promise<void> {
		try {
			const res = await fetch(
				`/api/flow-v2/instances?project=${encodeURIComponent(data.projectKey)}`,
			);
			if (!res.ok) {
				instancesError = `Could not load the component pins (HTTP ${res.status}).`;
				return;
			}
			const body = (await res.json()) as {
				projectKey?: string;
				instances?: Record<string, FlowInstanceDecl>;
			};
			// Another tab may have moved the session to another project: never take its instances.
			if (body.projectKey !== data.projectKey || !body.instances) return;
			instances = body.instances;
			instancesError = '';
			syncCanvas();
		} catch {
			instancesError = 'Could not load the component pins (offline?).';
		}
	}
	// The project's Scene-Editor screen ids (the keys of `sceneNames`), so Validation can flag a Show /
	// Hide of a screen the layout no longer has (`container-scene-missing`). An unsaved project has
	// none, and that check stays silent.
	const sceneIds = $derived(Object.keys(data.sceneNames ?? {}));

	// `ctx` reads the LIVE `library` state (a getter, not a snapshot), so every consumer —
	// `derivePins`, `validateFlowDoc`, the palette, the inspector — sees the current library. It also
	// carries the container-event surface so a `showContainer` node fuses its component events (§6.1).
	// It also carries the doc's game variables, which type the variable nodes' pins and `$var` reads.
	const ctx = $derived<PinContext>({
		vocab,
		library,
		containerEvents,
		containerTaps,
		instances,
		variables: docVariables(doc),
		outcome: data.outcome,
		spawnLayers: data.spawnLayers ?? {},
	});

	// --- The editing TARGET (2c.3) ---------------------------------------------
	// The canvas + all tools edit an "active graph": either the main `FlowDoc.graph` or a
	// `FunctionDef.body`. `view` names which; `activeGraph` resolves it. Every editing handler
	// reads/writes the active graph via `applyGraphEdit` (below), which routes the write back to
	// the right target + arms the matching autosave. Default is the main flow (`{ kind: 'flow' }`).
	//
	// GAME MODES (`docs/design/hold-and-win.md` §4.5): a `mode` view edits one section of
	// `doc.modes` — a mode's own graph, which the runtime asks first while that mode is on screen
	// before falling back to the global `doc.graph` (the "Global" tab, `{ kind: 'flow' }`).
	type FlowView =
		{ kind: 'flow' } | { kind: 'function'; functionId: string } | { kind: 'mode'; modeId: string };
	let view = $state<FlowView>({ kind: 'flow' });
	// The doc section (Global or a mode tab) the function crumb returns to.
	let lastSection = $state<FlowView>({ kind: 'flow' });

	// The FunctionDef currently open in function view (or null when in flow view / it vanished).
	const activeFn = $derived<FunctionDef | null>(
		view.kind === 'function'
			? (library.functions.find((f) => f.id === view.functionId) ?? null)
			: null,
	);

	// The graph the canvas + tools operate on. In flow view it is `doc.graph`; in function view it
	// is the open function's `body`. Falls back to the flow graph if the function is gone (guarded
	// by the effect below that snaps `view` back to flow when its function disappears).
	const activeGraph = $derived<Graph>(
		view.kind === 'function'
			? (activeFn?.body ?? doc.graph)
			: view.kind === 'mode'
				? (doc.modes?.[view.modeId]?.graph ?? doc.graph)
				: doc.graph,
	);

	// The open mode tab's id, or null on the Global tab / in a function body.
	const activeModeId = $derived(view.kind === 'mode' ? view.modeId : null);
	// A tab that is not a respin mode's is offered no respin-only event (`vocabForTab`).
	const tabVocab = $derived(vocabForTab(vocab, activeModeId, data.addOns));

	// If the open function or mode section is deleted (or otherwise vanishes), return to the flow
	// view so the canvas never edits a dangling graph.
	$effect(() => {
		if (view.kind === 'function' && !activeFn) view = { kind: 'flow' };
		if (view.kind === 'mode' && !doc.modes?.[view.modeId]) view = { kind: 'flow' };
	});

	// Every graph a node id must be unique across: the global graph, each mode section and each
	// function body (the validator's cross-section `duplicate-id`).
	const allGraphs = (): Graph[] => [
		doc.graph,
		...Object.values(doc.modes ?? {}).map((m) => m.graph),
		...library.functions.map((f) => f.body),
	];

	// The project's game modes (its Game Config registry) plus any mode tab the doc already carries
	// that the registry does not name — every id the "+ Mode" picker, the tabs and the mode nodes'
	// inspector can offer.
	const knownModes = $derived.by((): { id: string; label: string }[] => {
		const out = [...(data.gameModes ?? [])];
		for (const id of Object.keys(doc.modes ?? {})) {
			if (!out.some((m) => m.id === id)) out.push({ id, label: id });
		}
		return out;
	});
	const modeLabel = (id: string): string => knownModes.find((m) => m.id === id)?.label ?? id;
	const modeTabs = $derived(Object.keys(doc.modes ?? {}));

	// The palette's Modes group for the open section (none inside a function body).
	const paletteModeNodes = $derived(
		view.kind === 'function'
			? []
			: MODE_NODES.filter((m) => offeredInSection(m.kind, activeModeId)).map((m) => ({
					...m,
					ref: modeNodeRef(m.kind, activeModeId),
				})),
	);

	// A monotonically-bumped signal that tells the canvas to re-fit the view (on a target switch).
	let fitSignal = $state(0);

	// Write an edited `Graph` back to whichever target is active, and arm the matching autosave:
	//  - flow view     → replace `doc.graph`,               `markDirty()`.
	//  - mode view     → replace `doc.modes[id].graph`,      `markDirty()`.
	//  - function view → replace `library.functions[i].body`, `markLibraryDirty()`.
	// Then re-seed the canvas (derived pins / edge colors refresh). The single write-back path
	// that keeps main-flow editing byte-for-byte unchanged while enabling body editing.
	function applyGraphEdit(nextGraph: Graph, historyKey?: string): void {
		if (view.kind === 'function') {
			if (!canEditLibrary) {
				// Put the canvas back on the stored body: the gesture changed nothing.
				syncCanvas();
				return;
			}
			const fnId = view.functionId;
			library = {
				...library,
				functions: library.functions.map((f) => (f.id === fnId ? { ...f, body: nextGraph } : f)),
			};
			syncCanvas();
			markLibraryDirty(historyKey);
		} else if (view.kind === 'mode') {
			doc = withModeGraph(doc, view.modeId, nextGraph);
			syncCanvas();
			markDirty(historyKey);
		} else {
			doc = { ...doc, graph: nextGraph };
			syncCanvas();
			markDirty(historyKey);
		}
	}

	let selectedNodeId = $state<string | null>(null);

	// The selected node object (or null) — drives the inspector in the left panel. Reads the
	// ACTIVE graph so an inspector edit re-renders it with fresh fields in either view.
	const selectedNode = $derived<V2Node | null>(
		selectedNodeId ? (activeGraph.nodes.find((n) => n.id === selectedNodeId) ?? null) : null,
	);

	// The inspector is handed a SYNTHETIC doc whose `graph` is the active graph, so its existing
	// doc-level setters keep working in both views. Its `onchange(nextDoc)` hands back a full doc;
	// we extract `.graph` and route it through `applyGraphEdit` (which writes to the right target).
	const inspectorDoc = $derived<FlowDoc>({ ...doc, graph: activeGraph });

	// The palette reads `doc` only for its `containers` (the show/hide-container entries). A
	// function body has no containers, so in function view we hand it a container-less doc — a
	// body must not offer showContainer/hideContainer nodes (they'd never resolve there).
	const paletteDoc = $derived<FlowDoc>(
		view.kind === 'function' ? { ...inspectorDoc, containers: [] } : inspectorDoc,
	);

	// Inspector edits land on each field commit; keying them by node merges a quick run into one step.
	function applyDocEdit(next: FlowDoc): void {
		applyGraphEdit(next.graph, `inspector:${selectedNodeId ?? ''}`);
	}

	// The node types the canvas knows — the generic v2 node (derives its own pins) + the editor-only
	// comment/group box (a `FlowComment`, drawn behind the graph; the runtime ignores it).
	const nodeTypes = { v2: FlowV2Node, comment: CommentNode };

	// --- Comment / group boxes (editor-only annotations on `doc.comments`) -------
	// Mutating a comment re-seeds the canvas and arms the SAME autosave as a graph edit, so the boxes
	// persist in `editor/flow-v2.json` (which the runtime carries but never reads). Flow view only —
	// function bodies have no comments.
	function updateComment(id: string, patch: Partial<FlowComment>): void {
		doc = {
			...doc,
			comments: (doc.comments ?? []).map((c) => (c.id === id ? { ...c, ...patch } : c)),
		};
		syncCanvas();
		markDirty(`comment:${id}`);
	}

	function addComment(): void {
		if (view.kind !== 'flow') return;
		const id = `comment_${Date.now().toString(36)}_${(doc.comments ?? []).length}`;
		const PAD = 40;
		const HEAD = 46; // extra top room for the box's header bar
		// If nodes are selected, WRAP the selection: size the box to their bounding box + padding and
		// leave the nodes exactly where they are (the padded perimeter is empty ⇒ grabbable). Otherwise
		// drop a default box in OPEN SPACE above the graph, so a fresh box isn't buried under the nodes.
		const sel = nodes.filter((nd) => nd.selected && nd.type !== 'comment');
		let c: FlowComment;
		if (sel.length) {
			let minX = Infinity,
				minY = Infinity,
				maxX = -Infinity,
				maxY = -Infinity;
			for (const nd of sel) {
				const w = nd.measured?.width ?? nd.width ?? 200;
				const h = nd.measured?.height ?? nd.height ?? 120;
				minX = Math.min(minX, nd.position.x);
				minY = Math.min(minY, nd.position.y);
				maxX = Math.max(maxX, nd.position.x + w);
				maxY = Math.max(maxY, nd.position.y + h);
			}
			c = {
				id,
				label: '',
				x: Math.round(minX - PAD),
				y: Math.round(minY - PAD - HEAD),
				width: Math.round(maxX - minX + PAD * 2),
				height: Math.round(maxY - minY + PAD * 2 + HEAD),
			};
		} else {
			const ns = activeGraph.nodes;
			const x = ns.length ? Math.min(...ns.map((nd) => nd.pos.x)) : 200;
			const y = (ns.length ? Math.min(...ns.map((nd) => nd.pos.y)) : 160) - 300;
			c = { id, label: '', x: Math.round(x), y: Math.round(y), width: 360, height: 220 };
		}
		doc = { ...doc, comments: [...(doc.comments ?? []), c] };
		syncCanvas();
		markDirty();
	}

	function deleteComments(ids: string[]): void {
		if (!ids.length) return;
		const drop = new Set(ids);
		doc = { ...doc, comments: (doc.comments ?? []).filter((c) => !drop.has(c.id)) };
		syncCanvas();
		markDirty();
	}

	// Map a container ref → its Scene Editor friendly NAME (e.g. `hud_kv04zk3j` → "HUD - Bottom BAR"),
	// via the container's `sceneId`. Falls back to the raw id when the name is unknown (unsaved /
	// standalone project). The raw id still shows small in the node body (`refLine` in FlowV2Node).
	const containerLabel = (ref: string): string => {
		const sceneId = doc.containers.find((c) => c.id === ref)?.sceneId ?? ref;
		return data.sceneNames?.[sceneId] ?? data.sceneNames?.[ref] ?? ref;
	};

	// The palette's Components section: every named placement per screen, in the doc's order.
	const instanceGroups = $derived(
		paletteInstanceGroups(
			instances,
			doc.containers.map((c) => c.id),
			containerLabel,
		),
	);
	// A placed node id the Scene Editor's *Show in Flow* sent here that no node names yet.
	let highlightInstance = $state<string | null>(null);

	// The spawn layers on the flow's screens (game-families §3.3), for the palette, the titles and
	// the preview. A project placing none sees no spawning surface at all.
	const spawnLayers = $derived(data.spawnLayers ?? {});
	const spawnLayerName = (layer: string): string =>
		spawnLayers[layer]?.name ?? (layer || '(layer)');

	// A human title for a node (its ref, else its kind) shown in the node header.
	const nodeTitle = (n: V2Node): string => {
		switch (n.kind) {
			case 'event':
			case 'action':
			case 'fireCue':
				return n.ref;
			case 'functionCall': {
				const fn = library.functions.find((f) => f.id === n.ref);
				return fn?.name ?? n.ref;
			}
			case 'showContainer':
			case 'hideContainer':
				return containerLabel(n.ref);
			case 'functionEntry':
				return 'Entry';
			case 'functionResult':
				return 'Result';
			case 'gameSignals':
				return 'Game Signals';
			case 'group':
				return n.label;
			case 'modeTrigger':
				return 'Mode trigger';
			case 'allModesFinished':
				return 'On all modes finished';
			case 'enterMode':
				return 'Enter mode';
			case 'exitMode':
				return 'Exit mode';
			case 'componentInstance': {
				const decl = instances[n.instance];
				return decl && decl.container === n.container ? decl.name : n.instance;
			}
			case 'waitForState': {
				if (n.componentId !== undefined)
					return `Wait for ${n.componentId || '(component)'} (spawned)`;
				const decl = instances[n.instance];
				return `Wait for ${decl && decl.container === n.container ? decl.name : n.instance}`;
			}
			case 'spawn':
				return `Spawn ${n.componentId || '(component)'} → ${spawnLayerName(n.layer)}`;
			case 'despawn':
				return 'Despawn';
			case 'instanceRef':
				return `${n.componentId || '(component)'} (spawned)`;
			case 'setVariable':
			case 'changeVariable':
			case 'onVariable':
			case 'onTick':
			case 'startTimer':
			case 'stopTimer':
			case 'pauseTimer':
			case 'onTimer':
			case 'onInput':
				return STATE_NODES.find((m) => m.kind === n.kind)?.label ?? n.kind;
			default:
				return n.kind;
		}
	};

	// Validation runs reactively: the whole doc via `validateFlowDoc` on the Global and mode tabs
	// (every section at once — an issue in a mode section carries its `mode`, and clicking it opens
	// that tab), a function body via `validateFunctionDef` (entry/result are legal there).
	const issues = $derived(
		view.kind === 'function' && activeFn
			? validateFunctionDef(activeFn, vocab, library)
			: [
					...validateFlowDoc(
						doc,
						vocab,
						library,
						containerEvents,
						containerTaps,
						sceneIds,
						instances,
						data.outcome,
						data.spawnLayers ?? {},
					),
					...respinTabIssues(doc, data.addOns),
					...spinsTabIssues(doc, data.addOns, sceneIds),
					...startupTapIssues(doc, library, data.armedTaps ?? {}),
					...stageEffectIssues(doc),
				],
	);

	// The Screen FX transition cue row is on in the Scene Editor, but this flow never fires the cue
	// it answers (Shader Graph 8e, §9.2): said beside the issues, as Game Maker's chip says it.
	const transitionCueUnfired = $derived(
		data.transitionCueOn && flowFiresTransition(doc, library) === false,
	);

	// Issues per doc section, for the tab badges (`''` = the global graph).
	const issuesBySection = $derived.by((): Record<string, number> => {
		const counts: Record<string, number> = {};
		if (view.kind === 'function') return counts;
		for (const issue of issues) {
			const key = issue.mode ?? '';
			counts[key] = (counts[key] ?? 0) + 1;
		}
		return counts;
	});

	// The derived pins per node, indexed once — used to type-color data edges by the SOURCE pin's
	// `TypeRef` (the wire reads the same color as the dot it leaves), by the canvas nodes, and by the
	// connect gate. `deriveGraphPins` (not a bare `derivePins` map) so a pin whose type depends on the
	// GRAPH — a `forEach.item` whose list arrives by wire — is typed here exactly as the validator
	// types it: ONE typing path for the drag gate and the panel.
	const graphPins = $derived(deriveGraphPins(activeGraph, ctx));
	const pinsByNode = $derived(graphPins.pins);

	// xyflow owns these arrays for live drag/selection; we rebuild them from the doc on
	// structural changes (selection, doc replace). Reading the `$derived` at top-level init
	// would throw `state_unsafe_local_read` (Svelte 5), so seed on mount (mirrors /flow).
	let nodes = $state<Node[]>([]);
	let edges = $state<Edge[]>([]);

	// The function's entry/result nodes are the body's FIXED signature (§5) — they carry the
	// function's declared pins. Editing a body rewires INTERNAL logic only, so they are never
	// deletable. (Adding/removing function inputs/outputs — which WOULD change these — is a later
	// feature.)
	const isSignatureNode = (n: V2Node): boolean =>
		n.kind === 'functionEntry' || n.kind === 'functionResult';

	function buildNodes(): Node[] {
		const graphNodes: Node[] = activeGraph.nodes.map((n) => ({
			id: n.id,
			type: 'v2',
			position: n.pos,
			selected: n.id === selectedNodeId,
			deletable: !isSignatureNode(n),
			zIndex: 1,
			data: {
				node: n,
				ctx,
				// The node's resolved graph scope — without it the node would re-derive a `forEach.item`
				// fed by wire as UNTYPED (grey dot) while the connect gate types it (§ `deriveGraphPins`).
				scope: graphPins.scopes.get(n.id),
				title: nodeTitle(n),
				// Group nodes are renamable inline (double-click the header) — commit via the same
				// `setGroupLabel` + `applyGraphEdit` path the inspector uses, so the canvas + save stay in sync.
				onRename:
					n.kind === 'group'
						? (label: string) =>
								applyGraphEdit(setGroupLabel(inspectorDoc, n.id, label).graph, `label:${n.id}`)
						: undefined,
				// A placed instance's wires to pins its component no longer has: drawn as red pins so
				// the wire stays visible and reads as broken (the validator lists it too).
				stalePins:
					n.kind === 'componentInstance' ||
					n.kind === 'instanceRef' ||
					n.kind === 'spawn'
						? stalePinsOf(activeGraph, n.id, graphPins.pins.get(n.id) ?? [])
						: undefined,
			},
		}));
		// Comment/group boxes. Flow view only — function bodies carry no comments. Listed FIRST so at
		// the SAME zIndex as the graph nodes they paint BEHIND them (DOM order) while still sitting
		// ABOVE the selection pane (which is also z 1) so the box is clickable. NodeResizer mutates the
		// size; `updateComment` persists it on resize-end.
		const commentNodes: Node[] =
			view.kind === 'flow'
				? (doc.comments ?? []).map((c) => ({
						id: c.id,
						type: 'comment',
						position: { x: c.x, y: c.y },
						// Track selection like the graph nodes — `onNodeClick` rebuilds the whole array via
						// buildNodes, so WITHOUT this a click rebuilds the box DESELECTED (the "can't select the
						// box" bug that only surfaces in the full page, not an isolated probe).
						selected: c.id === selectedNodeId,
						// Size via `style` ONLY. Setting BOTH `width`/`height` AND `style` fights xyflow's
						// controlled-dimensions logic and spins an infinite measure loop that FREEZES the whole
						// canvas (nothing grabbable) — the bug behind "can't select/drag the box". Verified in a
						// live probe: style-only is fully selectable / draggable / resizable.
						style: `width:${c.width}px;height:${c.height}px`,
						draggable: true,
						selectable: true,
						deletable: true,
						// z 1 (like the graph nodes) keeps the box above the z-1 selection pane so clicks land
						// on it; first-in-array keeps it painted behind the nodes. Selecting elevates it (xyflow
						// default); the translucent fill keeps the nodes visible through it.
						zIndex: 1,
						data: {
							comment: c,
							onchange: (patch: Partial<FlowComment>) => updateComment(c.id, patch),
						},
					}))
				: [];
		return [...commentNodes, ...graphNodes];
	}

	// Exec wires: white, thicker control edges with an arrowhead. Data wires: thin, colored
	// by the SOURCE data pin's `TypeRef` (mirroring the spike's type palette).
	const EXEC_COLOR = '#e2e8f0';

	function dataEdgeColor(fromNode: string, fromPin: string): string {
		const pin = pinsByNode.get(fromNode)?.find((p) => p.id === fromPin && p.dir === 'out');
		return pin?.dataType ? typeColor(pin.dataType) : '#94a3b8';
	}

	// A wire the validator reports as broken (an endpoint that no longer exists — a stale instance
	// pin, a deleted node) is drawn red and dashed, so the error is on the canvas, not only in the list.
	const BAD_EDGE_COLOR = '#f87171';
	const edgeKey = (from: { node: string; pin: string }, to: { node: string; pin: string }) =>
		`${from.node}\u0000${from.pin}\u0000${to.node}\u0000${to.pin}`;
	const badEdges = (): Set<string> =>
		new Set(
			issues.flatMap((i) =>
				i.at.on === 'execEdge' || i.at.on === 'dataEdge' ? [edgeKey(i.at.from, i.at.to)] : [],
			),
		);

	function buildEdges(): Edge[] {
		const bad = badEdges();
		const exec: Edge[] = activeGraph.exec.map((e, i) => {
			const broken = bad.has(edgeKey(e.from, e.to));
			const color = broken ? BAD_EDGE_COLOR : EXEC_COLOR;
			return {
				id: `exec-${i}`,
				source: e.from.node,
				target: e.to.node,
				sourceHandle: e.from.pin,
				targetHandle: e.to.pin,
				deletable: true,
				style: `stroke:${color}; stroke-width:2.25${broken ? '; stroke-dasharray:6 4' : ''}`,
				class: broken ? 'v2-exec v2-bad' : 'v2-exec',
				markerEnd: { type: 'arrowclosed', color },
			};
		});
		const data: Edge[] = activeGraph.data.map((e, i) => {
			const broken = bad.has(edgeKey(e.from, e.to));
			const color = broken ? BAD_EDGE_COLOR : dataEdgeColor(e.from.node, e.from.pin);
			return {
				id: `data-${i}`,
				source: e.from.node,
				target: e.to.node,
				sourceHandle: e.from.pin,
				targetHandle: e.to.pin,
				deletable: true,
				style: `stroke:${color}; stroke-width:1.25${broken ? '; stroke-dasharray:6 4' : ''}`,
				class: broken ? 'v2-data v2-bad' : 'v2-data',
			};
		});
		return [...exec, ...data];
	}

	function syncCanvas(): void {
		nodes = buildNodes();
		edges = buildEdges();
	}

	// Deep link (Rive plan §6.2 step 4): `?instance=<placed node id>` (the Scene Editor's *Show in
	// Flow*) opens on the first node naming the placement — in any section, a grouped one on its
	// group — or, with none yet, lights the placement in the palette so the author sees where to
	// drag from.
	function openDeepLink(): void {
		const link = flowDeepLink(new URLSearchParams(window.location.search));
		if (!link.instance) return;
		for (const { modeId, graph } of flowGraphs(doc)) {
			const hit = nodeNamingInstance(graph, link.instance);
			if (!hit) continue;
			focusNode(hit.group ?? hit.node, modeId);
			fitSignal += 1;
			return;
		}
		highlightInstance = link.instance;
	}
	// A component edited in `/editor` while this tab was away: re-read the projection on return.
	function onVisible(): void {
		if (document.visibilityState === 'visible') void refreshInstances();
	}

	onMount(() => {
		syncCanvas();
		openDeepLink();
		void lease.start();
		const onUnload = () => lease.release();
		window.addEventListener('pagehide', onUnload);
		window.addEventListener('keydown', onUndoKey);
		document.addEventListener('visibilitychange', onVisible);
		return () => {
			window.removeEventListener('pagehide', onUnload);
			window.removeEventListener('keydown', onUndoKey);
			document.removeEventListener('visibilitychange', onVisible);
			saveState.cancelAutosave();
			libraryState.cancelAutosave();
			lease.release();
		};
	});

	// --- Persistence: debounced auto-save to R2 (Phase 2a persistence) ----------
	// Mirrors the Scene Editor's autosave feel: a mutation marks the doc dirty, which (re)starts
	// an ~800ms debounce; when it fires we POST the current doc to `/api/flow-v2/save` (which
	// gates on the `flow` tool + session-bound project and writes `flowV2DocKey`). The `(app)`
	// route ALWAYS resolves a real project, so saving is always enabled — including for a fresh
	// project whose doc was SEEDED (no stored bytes yet): the first edit creates it in R2 (the
	// null `docEtag` becomes an `ifNoneMatch: '*'` create precondition server-side).
	const AUTOSAVE_MS = 800;
	const hasProject = data.projectKey.length > 0;
	// `true` once the doc exists in R2 — false only for a freshly SEEDED, never-stored doc, so the
	// status pill can say "new · unsaved" until the first autosave lands (then it flips true).
	let storedInR2 = $state(!data.seeded);

	/**
	 * Doc save-state machine (multi-user-concurrency Phase 2a). Trailing 800 ms debounce
	 * (resets on every edit — the default). The transport names the project THIS tab loaded so
	 * the server can refuse (`409 scope-mismatch`, non-forceable) rather than write to whatever
	 * project the session moved to; a plain 409 is a `conflict`. `force` = the explicit
	 * "overwrite theirs". Create encoding stays caller-side (JSON `null` baseEtag).
	 */
	/**
	 * Soft edit lease (multi-user-concurrency Phase 2c) over this project's flow doc
	 * (`docKey:'flow'`). When another author holds it, `lease.readOnly` gates the DOC
	 * `saveState` (its `blockWhen`) so a not-held tab neither autosaves nor saves, the Save
	 * pill/actions hide behind `<PresenceBanner>`, and Take over is always reachable. The
	 * shared function LIBRARY (`libraryState`) is deliberately left UNLEASED — its key is the
	 * GLOBAL `_shared/flow-v2/functions.json`, which a per-project lease can't cover; its
	 * `If-Match` CAS is the floor there.
	 */
	const lease = new LeaseState({
		toolId: 'flow',
		clientKey: data.clientKey,
		projectKey: data.projectKey,
		docKey: 'flow',
		enabled: hasProject,
	});

	const saveState = new SaveState({
		autosaveMs: AUTOSAVE_MS,
		initialEtag: data.docEtag,
		blockWhen: () => lease.readOnly,
		save: async ({ baseEtag, force }) => {
			const res = await fetch('/api/flow-v2/save', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					doc,
					projectKey: data.projectKey,
					...(force ? { force: true } : { baseEtag }),
				}),
			});
			if (res.status === 409) {
				const out = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
				return {
					ok: false,
					reason: out.error === 'scope-mismatch' ? 'scope-mismatch' : 'conflict',
					message: out.message ?? '',
				};
			}
			if (!res.ok) return { ok: false, reason: 'error', message: `save failed (${res.status})` };
			const out = (await res.json()) as { etag?: string | null };
			storedInR2 = true; // a seeded doc is now persisted — the pill drops "new".
			return { ok: true, etag: out.etag ?? null };
		},
	});
	const saveDoc = (force = false) => void saveState.save({ force });
	// An edit made while read-only armed no autosave; taking the lease over re-arms it, so the
	// doc saves (and a hop is allowed) without another edit.
	let wasReadOnly = untrack(() => lease.readOnly);
	$effect(() => {
		const readOnly = lease.readOnly;
		untrack(() => {
			if (wasReadOnly && !readOnly && saveState.dirty) saveState.rearmAutosave();
			wasReadOnly = readOnly;
		});
	});

	// Every editing gesture calls this after mutating `doc`. It arms the trailing debounce; a
	// fresh gesture within the window resets it (coalescing a burst of edits into one save). The
	// helper won't re-arm from a sticky conflict / scope-mismatch — edits are kept.
	function markDirty(historyKey?: string): void {
		recordHistory(historyKey);
		if (!hasProject) return; // no project bound — nothing to persist to.
		saveState.markDirty();
	}

	// --- Persistence: debounced auto-save for the shared FUNCTION LIBRARY --------
	// The library is GLOBAL (not project-scoped), but we still only persist when a project scope
	// exists (`hasProject`). A mutation (only "Collapse to Function" today) calls `markLibraryDirty`,
	// which debounces a POST to `/api/flow-v2/library/save` writing `_shared/flow-v2/functions.json`.
	/**
	 * Library save-state machine — a SEPARATE instance for the GLOBAL `_shared/flow-v2/
	 * functions.json`. Same trailing 800 ms debounce. It has no scope-mismatch (the key is
	 * global, not project-scoped) and no "new" state. `libraryEtag` is the only guard against an
	 * author on another project erasing these functions — a project lease cannot cover a shared key.
	 */
	// Set by a 403 from the library save: the role lost the capability since the page loaded. The
	// answer cannot change without a reload, so the autosave stops asking.
	let libraryRefused = $state(false);
	const libraryState = new SaveState({
		autosaveMs: AUTOSAVE_MS,
		initialEtag: data.libraryEtag,
		blockWhen: () => libraryRefused,
		save: async ({ baseEtag, force }) => {
			const res = await fetch('/api/flow-v2/library/save', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(force ? { library, force: true } : { library, baseEtag }),
			});
			if (res.status === 409) return { ok: false, reason: 'conflict', message: '' };
			if (res.status === 403) {
				libraryRefused = true;
				return {
					ok: false,
					reason: 'error',
					message: `${SHARED_LIBRARY_DENIED}. Your function changes are not saved.`,
				};
			}
			if (!res.ok) {
				return { ok: false, reason: 'error', message: `library save failed (${res.status})` };
			}
			const out = (await res.json()) as { etag?: string | null };
			return { ok: true, etag: out.etag ?? null };
		},
	});
	const saveLibrary = (force = false) => void libraryState.save({ force });

	function markLibraryDirty(historyKey?: string): void {
		recordHistory(historyKey);
		if (!hasProject) return; // no project bound — never persist the shared library.
		libraryState.markDirty();
	}

	// Both docs autosave, but an edit inside the debounce — or one held by a failed save, a
	// conflict or someone else's lease — lives only in this tab: ask before a tool-bar switch,
	// Back, a reload or a tab close throws it away.
	guardUnsavedWork(() => {
		const flow = saveState.dirty;
		const shared = libraryState.dirty;
		if (!flow && !shared) return null;
		const what = flow
			? shared
				? 'this flow and the shared function library'
				: 'this flow'
			: 'the shared function library';
		return {
			title: `You have unsaved changes to ${what}`,
			message: 'They have not been saved yet (see the save pill). Leaving this page discards them.',
			confirmLabel: 'Leave anyway',
			danger: true,
		};
	});

	// --- Undo / redo ------------------------------------------------------------
	// Every edit already funnels through `markDirty` / `markLibraryDirty`, so that is where the
	// history records. A step is the PAIR `[doc, library]`: "Collapse to Function" edits both in
	// one gesture and must undo as one, and undo inside a function body has to reach the library.
	// An undo/redo re-applies the snapshot and then calls the same `markDirty`s an edit would, so it
	// saves through the normal conditional (`baseEtag`) path — there is no special undo write. That
	// re-entry is a no-op for the history (the snapshot already equals its present).
	// Read-only under a lease held elsewhere: those edits could never save, so undo is disabled too.
	const snapshotPair = (): string => JSON.stringify([doc, library]);
	const undoHistory = new UndoHistory(snapshotPair(), { limit: 100, coalesceMs: 800 });
	let historyRev = $state(0);
	const canUndo = $derived(historyRev >= 0 && undoHistory.canUndo && !lease.readOnly);
	const canRedo = $derived(historyRev >= 0 && undoHistory.canRedo && !lease.readOnly);

	// Set while one gesture makes several edits (spawn + wire, delete nodes + comments), so it
	// records ONE step when it finishes instead of one per edit.
	let historyHeld = false;

	function recordHistory(key?: string): void {
		if (historyHeld) return;
		undoHistory.commit(snapshotPair(), key);
		historyRev++;
	}

	function asOneStep(gesture: () => void): void {
		historyHeld = true;
		try {
			gesture();
		} finally {
			historyHeld = false;
		}
		recordHistory();
	}

	function applyHistory(snap: string | null): void {
		historyRev++;
		if (snap === null) return;
		const [nextDoc, nextLibrary] = JSON.parse(snap) as [FlowDoc, FunctionLibraryDoc];
		const docChanged = JSON.stringify(doc) !== JSON.stringify(nextDoc);
		const libraryChanged = JSON.stringify(library) !== JSON.stringify(nextLibrary);
		const landed = viewOfChange(docChanged, libraryChanged, nextDoc, nextLibrary);
		doc = nextDoc;
		library = nextLibrary;
		// Show the graph the step changed — an undo must never rewrite something off-screen, least
		// of all the shared library from the main flow.
		if (landed && JSON.stringify(landed) !== JSON.stringify(view)) {
			view = landed;
			if (landed.kind !== 'function') lastSection = landed;
			selectedNodeId = null;
			fitSignal += 1;
		}
		if (selectedNodeId && !activeGraph.nodes.some((n) => n.id === selectedNodeId)) {
			selectedNodeId = null;
		}
		syncCanvas();
		if (docChanged) markDirty();
		if (libraryChanged) markLibraryDirty();
	}

	// Where a step's change lives: the doc section it edited when the doc changed (a collapse edits
	// both, and its visible half is the flow), else the one function body it edited. `null` = stay
	// put (e.g. only a function NAME changed, which the current view already shows).
	function viewOfChange(
		docChanged: boolean,
		libraryChanged: boolean,
		nextDoc: FlowDoc,
		nextLibrary: FunctionLibraryDoc,
	): FlowView | null {
		if (docChanged) return sectionOfDocChange(nextDoc);
		if (!libraryChanged) return null;
		const before = new Map(library.functions.map((f) => [f.id, JSON.stringify(f.body)]));
		const edited = nextLibrary.functions.filter((f) => before.get(f.id) !== JSON.stringify(f.body));
		const openFn = view.kind === 'function' ? view.functionId : null;
		if (edited.some((f) => f.id === openFn)) return null;
		return edited.length ? { kind: 'function', functionId: edited[0].id } : null;
	}

	// The doc section a step changed: a mode tab when ONLY mode sections changed (the open one if it
	// is among them, else the first that still exists), else the Global tab. A step that only
	// removed mode tabs leaves the view alone unless it removed the open one.
	function sectionOfDocChange(nextDoc: FlowDoc): FlowView | null {
		const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
		const { modes: modesBefore, ...restBefore } = doc;
		const { modes: modesAfter, ...restAfter } = nextDoc;
		if (!same(restBefore, restAfter)) return { kind: 'flow' };
		const ids = new Set([...Object.keys(modesBefore ?? {}), ...Object.keys(modesAfter ?? {})]);
		const changed = [...ids].filter((id) => !same(modesBefore?.[id], modesAfter?.[id]));
		const openMode = view.kind === 'mode' ? view.modeId : null;
		if (openMode && changed.includes(openMode)) {
			return modesAfter?.[openMode] ? null : { kind: 'flow' };
		}
		const shown = changed.find((id) => modesAfter?.[id]);
		return shown ? { kind: 'mode', modeId: shown } : null;
	}

	const NON_TEXT_INPUTS = new Set(['checkbox', 'radio', 'button', 'submit', 'range', 'color']);
	function isTextEntry(target: EventTarget | null): boolean {
		if (!(target instanceof HTMLElement)) return false;
		if (target.isContentEditable || target instanceof HTMLTextAreaElement) return true;
		return target instanceof HTMLInputElement && !NON_TEXT_INPUTS.has(target.type);
	}

	function undo(): void {
		if (!canUndo) return;
		applyHistory(undoHistory.undo());
	}

	function redo(): void {
		if (!canRedo) return;
		applyHistory(undoHistory.redo());
	}

	// --- Version history (rolling server-side backups of `flow-v2.json`) ---------
	// Restore goes through `/api/flow-v2/backups`, which writes via the SAME guarded save: it
	// carries this tab's ETag (a stale tab loses with a 409 instead of reverting a colleague's work)
	// and the project it loaded (the scope-mismatch guard). The pending autosave is cancelled first,
	// or it would fire the pre-restore doc straight back over the restore. On success the page
	// reloads — the restored doc needs the whole load (ETag, seeded flag, containers) re-run.
	let historyOpen = $state(false);
	const historyUrl = `/api/flow-v2/backups?project=${encodeURIComponent(data.projectKey)}`;

	async function restoreBackup(id: string): Promise<string | null> {
		if (lease.readOnly) return 'Another author is editing this flow — take over before restoring.';
		if (saveState.busy) return 'A save is in progress — try again in a moment.';
		saveState.cancelAutosave();
		const res = await fetch(historyUrl, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ id, baseEtag: saveState.etag, projectKey: data.projectKey }),
		});
		if (res.ok) {
			// The history dialog already warned that restoring discards unsaved edits (of both
			// docs); settle them so the leave guard does not ask again over an applied restore.
			libraryState.cancelAutosave();
			saveState.setDirty(false);
			libraryState.setDirty(false);
			location.reload();
			return null;
		}
		if (saveState.dirty) saveState.rearmAutosave();
		const out = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
		return out.message ?? out.error ?? `Restore failed (${res.status}).`;
	}

	// Ctrl/Cmd+Z undo, Ctrl/Cmd+Shift+Z or Ctrl+Y redo. A focused text field keeps its own native
	// undo; a checkbox/select has none, so the graph's applies there. Inert behind any open dialog.
	function onUndoKey(e: KeyboardEvent): void {
		if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
		if (document.querySelector('dialog[open]')) return;
		if (isTextEntry(e.target)) return;
		const k = e.key.toLowerCase();
		if (k === 'z' && !e.shiftKey) {
			e.preventDefault();
			undo();
		} else if ((k === 'z' && e.shiftKey) || (k === 'y' && !e.shiftKey)) {
			e.preventDefault();
			redo();
		}
	}

	// xyflow 1.6 has no node-double-click event, so detect it (mirrors v1 /flow): two clicks on
	// the SAME node within 350ms of a `functionCall` OPENS its body for editing (2c.3); of a
	// `componentInstance` / `waitForState` it offers *Edit component* in the Scene Editor (Rive plan
	// §6.2 step 4), keeping the project pin.
	let lastClickId: string | null = null;
	let lastClickAt = 0;
	// Leave for another tool page — only from a clean, idle doc (`hopRefusal`): otherwise say what
	// the pill's way out is and stay.
	const refuseHop = async (): Promise<boolean> => {
		const why = hopRefusal(
			{ what: 'flow', status: saveState.status, dirty: saveState.dirty, readOnly: lease.readOnly },
			{ what: 'function library', status: libraryState.status, dirty: libraryState.dirty },
		);
		if (!why) return false;
		await askMessage({ title: 'Not yet', message: why });
		return true;
	};
	async function hopTo(href: string): Promise<void> {
		if (await refuseHop()) return;
		window.location.assign(href);
	}
	async function editComponentOf(instanceId: string): Promise<void> {
		const decl = instances[instanceId];
		if (!decl) return;
		if (await refuseHop()) return;
		const ok = await askConfirm({
			title: `Edit component '${decl.componentId}'?`,
			message: `Opens ${decl.name}'s component in the Scene Editor, in place.`,
			confirmLabel: 'Edit component',
		});
		if (ok) await hopTo(editorHrefForComponent(data.projectKey, decl.componentId));
	}
	function onNodeClick({ node }: { node: Node }): void {
		const now = Date.now();
		if (node.id === lastClickId && now - lastClickAt < 350) {
			lastClickId = null;
			const model = activeGraph.nodes.find((n) => n.id === node.id);
			if (model?.kind === 'functionCall') {
				openFunction(model.ref);
				return;
			}
			if (model?.kind === 'componentInstance' || model?.kind === 'waitForState') {
				void editComponentOf(model.instance);
				return;
			}
		}
		lastClickId = node.id;
		lastClickAt = now;
		selectedNodeId = node.id;
		nodes = buildNodes();
	}
	function onPaneClick(): void {
		selectedNodeId = null;
		nodes = buildNodes();
	}

	// --- View navigation (2c.3): open a function body / return to the flow -------
	// Switch the editing TARGET. Clearing the selection + bumping `fitSignal` re-frames the new
	// graph; `syncCanvas` re-seeds the canvas arrays from the now-active graph.
	function openFunction(functionId: string): void {
		if (!library.functions.some((f) => f.id === functionId)) return;
		view = { kind: 'function', functionId };
		selectedNodeId = null;
		lastClickId = null;
		fitSignal += 1;
		syncCanvas();
	}
	// Open a doc section: the Global tab (`flow`) or a mode tab.
	function openSection(next: { kind: 'flow' } | { kind: 'mode'; modeId: string }): void {
		view = next;
		lastSection = next;
		selectedNodeId = null;
		lastClickId = null;
		fitSignal += 1;
		syncCanvas();
	}
	// Leave a function body for the section it was opened from (Global if that tab is gone).
	function backToFlow(): void {
		const back = lastSection;
		openSection(back.kind === 'mode' && doc.modes?.[back.modeId] ? back : { kind: 'flow' });
	}

	// --- Game-mode tabs -------------------------------------------------------------
	const MODE_ID = /^[A-Za-z][A-Za-z0-9_-]*$/;
	let modeMenuOpen = $state(false);
	let customModeId = $state('');
	let modeError = $state<string | null>(null);
	// The project's modes that have no tab yet.
	const addableModes = $derived(knownModes.filter((m) => !doc.modes?.[m.id]));

	// Add a mode tab seeded with an On Enter trigger for that mode, and open it.
	function addMode(rawId: string): void {
		const id = rawId.trim();
		if (!MODE_ID.test(id)) {
			modeError = 'A mode id is a letter, then letters, digits, _ or -.';
			return;
		}
		if (doc.modes?.[id]) {
			modeError = `'${id}' already has a tab.`;
			return;
		}
		const triggerId = freshNodeIdIn(allGraphs(), 'modeTrigger');
		doc = withModeGraph(doc, id, seedModeGraph(id, triggerId));
		modeMenuOpen = false;
		customModeId = '';
		modeError = null;
		markDirty();
		openSection({ kind: 'mode', modeId: id });
	}

	// A tab still holding only its seed (one On Enter trigger, no wires) is removed without asking.
	function isSeedOnly(g: Graph): boolean {
		return (
			g.exec.length === 0 &&
			g.data.length === 0 &&
			g.nodes.length <= 1 &&
			g.nodes.every((n) => n.kind === 'modeTrigger')
		);
	}

	async function removeMode(id: string): Promise<void> {
		const section = doc.modes?.[id];
		if (!section) return;
		if (
			!isSeedOnly(section.graph) &&
			!(await askConfirm({
				title: `Remove the '${modeLabel(id)}' tab?`,
				message: `Its ${section.graph.nodes.length} node(s) go with it. Undo brings it back.`,
				confirmLabel: 'Remove',
				danger: true,
			}))
		) {
			return;
		}
		const wasOpen = view.kind === 'mode' && view.modeId === id;
		doc = withoutMode(doc, id);
		markDirty();
		if (wasOpen) openSection({ kind: 'flow' });
		else syncCanvas();
	}

	// Issue click → open the issue's section, then select + re-seed so the node highlights
	// (best-effort focus). An issue with no `mode` (the global graph, or a cross-section
	// `duplicate-id`) opens the section that holds the node. If the id isn't a TOP-LEVEL canvas node
	// it's buried in a collapsed group body (the `duplicate-id` case): fall back to selecting the
	// containing group so the click still surfaces where the offending node lives.
	function focusNode(nodeId: string, mode?: string): void {
		if (view.kind !== 'function') {
			const target = mode ?? sectionHolding(nodeId);
			const want: { kind: 'flow' } | { kind: 'mode'; modeId: string } =
				target && doc.modes?.[target] ? { kind: 'mode', modeId: target } : { kind: 'flow' };
			if (JSON.stringify(want) !== JSON.stringify(view)) openSection(want);
		}
		const onCanvas = activeGraph.nodes.some((n) => n.id === nodeId);
		selectedNodeId = onCanvas ? nodeId : (groupContaining(nodeId) ?? nodeId);
		nodes = buildNodes();
	}

	// Whether `g` (or a group body in it, recursively) holds `nodeId`.
	function graphHolds(g: Graph, nodeId: string): boolean {
		return g.nodes.some(
			(n) => n.id === nodeId || (n.kind === 'group' && graphHolds(n.body, nodeId)),
		);
	}

	// The mode section holding `nodeId`, or undefined when the global graph does (or nothing does).
	function sectionHolding(nodeId: string): string | undefined {
		if (graphHolds(doc.graph, nodeId)) return undefined;
		return Object.entries(doc.modes ?? {}).find(([, m]) => graphHolds(m.graph, nodeId))?.[0];
	}

	// The id of the top-level group whose body (recursively) holds `nodeId`, or null if not nested.
	function groupContaining(nodeId: string): string | null {
		for (const n of activeGraph.nodes) {
			if (n.kind === 'group' && graphHolds(n.body, nodeId)) return n.id;
		}
		return null;
	}

	// --- Editing (Phase 2b.1) ---------------------------------------------------
	// Every gesture mutates the `doc` `$state` (the single source of truth) via a pure
	// `graphOps` op, then `syncCanvas()` re-seeds the xyflow arrays. `derivePins` +
	// the `$derived` `validateFlowDoc` react for free — the panel updates live.

	// The pins of a node — the SAME scope-aware derivation the validator + canvas use, so the connect
	// gate rejects exactly what the panel would flag. Reads the ACTIVE graph so wiring works
	// identically inside a function body.
	function pinsOf(nodeId: string): Pin[] {
		return graphPins.pins.get(nodeId) ?? [];
	}

	// A node's exec-in and exec-out share the id `exec`; a lookup must disambiguate by
	// direction (mirrors the validator's `pinOf`). `handle` may be null on a bare-node drop.
	function pinByHandle(nodeId: string, handle: string | null, dir: PinDir): Pin | undefined {
		if (handle === null) return undefined;
		return pinsOf(nodeId).find((p) => p.id === handle && p.dir === dir);
	}

	// True iff any data edge already feeds the given (node,pin) data-in (fan-in = 1).
	function dataInTaken(nodeId: string, pin: string): boolean {
		return activeGraph.data.some((e) => e.to.node === nodeId && e.to.pin === pin);
	}
	// True iff any exec edge already feeds the given (node,pin) exec-in (fan-in = 1).
	function execInTaken(nodeId: string, pin: string): boolean {
		return activeGraph.exec.some((e) => e.to.node === nodeId && e.to.pin === pin);
	}

	// The graph-agnostic compatibility of an out-pin → in-pin pairing: kind must match, and for
	// data the source type must be `assignable` to the target type. The SINGLE source of truth for
	// pin compatibility — `isValidConnection` layers the live-graph fan-in checks on top, and the
	// drag-off-pin menu (§9.1) reuses it to filter candidate nodes.
	function pinsCompatible(outPin: Pin, inPin: Pin): boolean {
		if (outPin.kind !== inPin.kind) return false; // exec↔data mismatch.
		if (outPin.kind === 'data' && outPin.dataType && inPin.dataType) {
			return assignable(outPin.dataType, inPin.dataType);
		}
		return true;
	}

	// Strict connect-time gate (Unreal-style: an incompatible wire simply won't drop). Rejects
	// exec↔data mismatch, wrong direction, non-assignable data types, and fan-in violations.
	// `validateFlowDoc` stays the backstop for any doc loaded with pre-existing issues.
	function isValidConnection(edge: Edge | Connection): boolean {
		const source = edge.source;
		const target = edge.target;
		const sourceHandle = edge.sourceHandle ?? null;
		const targetHandle = edge.targetHandle ?? null;
		if (!source || !target) return false;

		const out = pinByHandle(source, sourceHandle, 'out');
		const inn = pinByHandle(target, targetHandle, 'in');
		if (!out || !inn) return false; // wrong direction or unknown handle.
		if (!pinsCompatible(out, inn)) return false; // exec↔data mismatch / non-assignable types.

		// Fan-in = 1 on inputs (exec or data). A data-out fans out freely; a second wire from an
		// exec-out is allowed to DROP because `addExecEdgeIn` replaces the one already there.
		return out.kind === 'exec' ? !execInTaken(target, inn.id) : !dataInTaken(target, inn.id);
	}

	// A new connection → push the matching edge class, then re-seed. Guarded again by the same
	// checks (isValidConnection already ran, but stay defensive against direct-call paths).
	function onConnect(c: Connection): void {
		const sourceHandle = c.sourceHandle ?? null;
		const targetHandle = c.targetHandle ?? null;
		if (!c.source || !c.target || sourceHandle === null || targetHandle === null) return;
		const out = pinByHandle(c.source, sourceHandle, 'out');
		const inn = pinByHandle(c.target, targetHandle, 'in');
		if (!out || !inn || out.kind !== inn.kind) return;

		const next =
			out.kind === 'exec'
				? addExecEdgeIn(
						activeGraph,
						{ node: c.source, pin: sourceHandle },
						{ node: c.target, pin: targetHandle },
					)
				: addDataEdgeIn(
						activeGraph,
						{ node: c.source, pin: sourceHandle },
						{ node: c.target, pin: targetHandle },
					);
		applyGraphEdit(next);
	}

	// --- Drag-off-pin contextual node spawner (§9.1) ----------------------------
	// Unreal-Blueprint's release-on-empty-canvas gesture: drag a wire off a pin, drop on empty
	// canvas, and a filtered popup offers ONLY the node types that pin could legally connect to;
	// picking one spawns it at the drop point already wired. `onConnectStart` records the dragged
	// pin; `onConnectEnd` (fired by `FlowCanvasV2` with the flow-space drop position) opens the
	// menu iff the drop landed on empty canvas. Reuses `pinsCompatible` (the connect-time rule) and
	// the same catalog `AddNodePalette` projects, so there is no forked compatibility/catalog logic.

	// The pin the user is dragging a wire off, or null when no drag is in flight.
	let dragPin = $state<{ node: string; pin: string; dir: PinDir } | null>(null);

	// The open drag-off menu (null when closed): the DRAGGED endpoint (stashed here because
	// `onConnectEnd` clears `dragPin`), the flow-space position to place the spawned node, the
	// screen-space position to anchor the popup DOM, and the pre-filtered compatible candidates.
	let pinMenu = $state<{
		dragged: { node: string; pin: string; dir: PinDir };
		flowPos: { x: number; y: number };
		screenX: number;
		screenY: number;
		candidates: PinDropCandidate[];
	} | null>(null);

	// The catalog the menu draws from — the SAME surface `AddNodePalette` shows, as {kind, ref?}
	// descriptors. `showContainer`/`hideContainer` use the doc's containers; a function body offers
	// no containers (they'd never resolve there — mirrors `paletteDoc`). Control kinds carry no ref.
	function candidateSpecs(): { kind: NodeKind; ref?: string; section: string }[] {
		const specs: { kind: NodeKind; ref?: string; section: string }[] = [];
		for (const e of vocab.events) specs.push({ kind: 'event', ref: e.name, section: 'event' });
		if (!activeGraph.nodes.some((n) => n.kind === 'gameSignals')) {
			specs.push({ kind: 'gameSignals', section: 'source' });
		}
		for (const a of vocab.actions) specs.push({ kind: 'action', ref: a.name, section: 'action' });
		for (const c of vocab.cues) specs.push({ kind: 'fireCue', ref: c.name, section: 'cue' });
		for (const f of library.functions) {
			specs.push({ kind: 'functionCall', ref: f.id, section: 'function' });
		}
		if (view.kind === 'flow') {
			for (const c of doc.containers) {
				specs.push({ kind: 'showContainer', ref: c.id, section: 'container' });
				specs.push({ kind: 'hideContainer', ref: c.id, section: 'container' });
			}
		}
		for (const kind of ['delay', 'branch', 'forEach', 'sequence', 'parallel', 'compute'] as const) {
			specs.push({ kind, section: 'control' });
		}
		for (const m of paletteModeNodes) specs.push({ kind: m.kind, ref: m.ref, section: 'mode' });
		if (view.kind !== 'function') {
			for (const l of Object.values(spawnLayers)) {
				for (const s of l.spawnable) {
					specs.push({
						kind: 'spawn',
						ref: spawnNodeRef(l.layer, s.componentId),
						section: 'spawn',
					});
				}
			}
			for (const c of spawnableComponents(spawnLayers)) {
				specs.push({ kind: 'instanceRef', ref: c, section: 'spawn' });
			}
			if (Object.keys(spawnLayers).length > 0) specs.push({ kind: 'despawn', section: 'spawn' });
		}
		return specs;
	}

	// A display label for a catalog spec (mirrors the palette entry captions + `nodeTitle`).
	function specLabel(spec: { kind: NodeKind; ref?: string }): string {
		switch (spec.kind) {
			case 'gameSignals':
				return 'Game Signals';
			case 'functionCall':
				return library.functions.find((f) => f.id === spec.ref)?.name ?? spec.ref ?? 'function';
			case 'showContainer':
				return `show ${containerLabel(spec.ref ?? '')}`;
			case 'hideContainer':
				return `hide ${containerLabel(spec.ref ?? '')}`;
			case 'event':
			case 'action':
			case 'fireCue':
				return spec.ref ?? spec.kind;
			case 'modeTrigger':
			case 'allModesFinished':
			case 'enterMode':
			case 'exitMode': {
				const label = MODE_NODES.find((m) => m.kind === spec.kind)?.label ?? spec.kind;
				return spec.ref ? `${label} · ${spec.ref}` : label;
			}
			case 'spawn':
			case 'despawn':
			case 'instanceRef':
				return nodeTitle(makeNode(spec.kind, '', { x: 0, y: 0 }, spec.ref));
			default:
				return STATE_NODES.find((m) => m.kind === spec.kind)?.label ?? spec.kind;
		}
	}

	// Build the compatible-candidate list for a dragged pin. For each catalog spec, probe a node
	// with `makeNode` + `derivePins(node, ctx)` (ctx carries `containerEvents`, so a `showContainer`
	// probe exposes its event pins), and keep it iff it has an OPPOSITE-direction pin passing
	// `pinsCompatible`. `pinType` is that matched pin's data type — it accents the menu entry.
	function compatibleCandidates(dragged: Pin, dir: PinDir): PinDropCandidate[] {
		const out: PinDropCandidate[] = [];
		for (const spec of candidateSpecs()) {
			const probe = makeNode(spec.kind, `__probe__${spec.kind}`, { x: 0, y: 0 }, spec.ref);
			const pins = derivePins(probe, ctx);
			// dragged=out → find a candidate IN pin; dragged=in → find a candidate OUT pin.
			const match =
				dir === 'out'
					? pins.find((p) => p.dir === 'in' && pinsCompatible(dragged, p))
					: pins.find((p) => p.dir === 'out' && pinsCompatible(p, dragged));
			if (!match) continue;
			out.push({
				kind: spec.kind,
				ref: spec.ref,
				label: specLabel(spec),
				pinType: match.dataType,
				section: spec.section,
			});
		}
		return out;
	}

	// Record the dragged pin at drag-start. `handleType` is xyflow's ('source' = out, 'target' =
	// in); resolve the actual `Pin` (disambiguating exec-in/out, which share the id 'exec').
	function onConnectStart(params: {
		nodeId: string | null;
		handleId: string | null;
		handleType: 'source' | 'target' | null;
	}): void {
		const dir: PinDir = params.handleType === 'source' ? 'out' : 'in';
		if (!params.nodeId) {
			dragPin = null;
			return;
		}
		const pin = pinByHandle(params.nodeId, params.handleId, dir);
		dragPin = pin ? { node: params.nodeId, pin: pin.id, dir } : null;
	}

	// At drag-end: if the wire was dropped on EMPTY canvas (`droppedOnHandle` false) and a drag is
	// stashed, open the menu at the drop point. Otherwise (dropped on a real handle → normal
	// `onConnect` already ran, or no stash) just clear the stash.
	function onConnectEnd(
		droppedOnHandle: boolean,
		flowPos: { x: number; y: number },
		screenX: number,
		screenY: number,
	): void {
		const stashed = dragPin;
		dragPin = null;
		if (droppedOnHandle || !stashed) return;
		const dragged = pinByHandle(stashed.node, stashed.pin, stashed.dir);
		if (!dragged) return;
		pinMenu = {
			dragged: stashed,
			flowPos,
			screenX,
			screenY,
			candidates: compatibleCandidates(dragged, stashed.dir),
		};
	}

	function closePinMenu(): void {
		pinMenu = null;
	}

	// Pick a candidate → spawn the node at the drop position, then auto-wire the dragged pin to the
	// new node's matched pin via the SAME edge path `onConnect` uses. Orientation follows the
	// dragged pin's `dir`: dragged-out → new-node-in, or new-node-out → dragged-in. The new node's
	// pins are re-derived (the probe used a placeholder id) to find the pin to wire.
	function pickPinCandidate(candidate: PinDropCandidate): void {
		const menu = pinMenu;
		pinMenu = null;
		if (!menu) return;
		const dragged = menu.dragged;
		const draggedPin = pinByHandle(dragged.node, dragged.pin, dragged.dir);
		if (!draggedPin) return;

		asOneStep(() => spawnAndWire(dragged, draggedPin, candidate, menu.flowPos));
	}

	function spawnAndWire(
		dragged: { node: string; pin: string; dir: PinDir },
		draggedPin: Pin,
		candidate: PinDropCandidate,
		flowPos: { x: number; y: number },
	): void {
		const newId = addNodeAt(candidate.kind, candidate.ref, flowPos);
		const newNode = activeGraph.nodes.find((n) => n.id === newId);
		if (!newNode) return;
		const newPins = derivePins(newNode, ctx);
		const target =
			dragged.dir === 'out'
				? newPins.find((p) => p.dir === 'in' && pinsCompatible(draggedPin, p))
				: newPins.find((p) => p.dir === 'out' && pinsCompatible(p, draggedPin));
		if (!target) return;

		const from =
			dragged.dir === 'out'
				? { node: dragged.node, pin: dragged.pin }
				: { node: newId, pin: target.id };
		const to =
			dragged.dir === 'out'
				? { node: newId, pin: target.id }
				: { node: dragged.node, pin: dragged.pin };
		const next =
			target.kind === 'exec'
				? addExecEdgeIn(activeGraph, from, to)
				: addDataEdgeIn(activeGraph, from, to);
		applyGraphEdit(next);
	}

	// Delete (Delete/Backspace on selection): remove nodes + their incident edges + any
	// explicitly-deleted edges, in one change, then re-seed. Clears a stale selection. Signature
	// nodes (functionEntry/functionResult) are non-deletable (their canvas node carries
	// `deletable: false`), so xyflow never includes them here.
	function onGraphDelete({ nodes: dn, edges: de }: { nodes: Node[]; edges: Edge[] }): void {
		if (!dn?.length && !de?.length) return;
		asOneStep(() => deleteSelection(dn, de));
	}

	function deleteSelection(dn: Node[], de: Edge[]): void {
		// Comment boxes delete off `doc.comments`; graph nodes/edges through the graph path.
		const commentIds = dn.filter((n) => n.type === 'comment').map((n) => n.id);
		if (commentIds.length) deleteComments(commentIds);
		const nodeIds = dn.filter((n) => n.type !== 'comment').map((n) => n.id);
		const edgeIds = de.map((e) => e.id);
		if (!nodeIds.length && !edgeIds.length) return;
		if (selectedNodeId && nodeIds.includes(selectedNodeId)) selectedNodeId = null;
		applyGraphEdit(deleteFromGraphIn(activeGraph, nodeIds, edgeIds));
	}

	// Move (drag-stop only — kept cheap, not per-frame): write the new position(s) back. A marquee /
	// group drag moves EVERY selected node at once; xyflow updates them all in the bound `nodes`, so we
	// persist every graph node whose position changed — not just the grabbed one, or the rest snap back
	// on the next canvas sync. (Canvas-only nodes like comment boxes aren't in the graph, so they're
	// skipped here and persist through their own path.)
	function onNodeDragStop(): void {
		let g = activeGraph;
		let graphChanged = false;
		const shifted = new Set<string>(); // graph nodes a comment box just carried — don't re-persist below
		let comments = doc.comments ?? [];
		let commentsChanged = false;

		// 1. Comment boxes (flow view): a moved box carries the graph nodes inside its OLD rect by the
		//    same delta (Unreal-style grouping). Compute each box's delta from its stored position.
		if (view.kind === 'flow') {
			for (const fn of nodes) {
				if (fn.type !== 'comment') continue;
				const c = comments.find((x) => x.id === fn.id);
				if (!c) continue;
				const dx = Math.round(fn.position.x) - c.x;
				const dy = Math.round(fn.position.y) - c.y;
				if (dx === 0 && dy === 0) continue;
				for (const gn of g.nodes) {
					const inside =
						gn.pos.x >= c.x &&
						gn.pos.x <= c.x + c.width &&
						gn.pos.y >= c.y &&
						gn.pos.y <= c.y + c.height;
					if (!inside) continue;
					g = moveNodeIn(g, gn.id, { x: gn.pos.x + dx, y: gn.pos.y + dy });
					shifted.add(gn.id);
					graphChanged = true;
				}
				comments = comments.map((x) =>
					x.id === c.id ? { ...x, x: Math.round(fn.position.x), y: Math.round(fn.position.y) } : x,
				);
				commentsChanged = true;
			}
		}

		// 2. Graph nodes the user dragged directly (single / marquee). Skip any a box just carried —
		//    their canvas position is stale (they weren't the dragged node), so persisting it reverts them.
		for (const fn of nodes) {
			if (fn.type === 'comment' || shifted.has(fn.id)) continue;
			const dn = g.nodes.find((n) => n.id === fn.id);
			if (dn && (dn.pos.x !== fn.position.x || dn.pos.y !== fn.position.y)) {
				g = moveNodeIn(g, fn.id, fn.position);
				graphChanged = true;
			}
		}

		// A function body or a mode section has no comment boxes: only its graph moved.
		if (view.kind !== 'flow') {
			if (graphChanged) applyGraphEdit(g);
			return;
		}
		if (!graphChanged && !commentsChanged) return;
		doc = { ...doc, graph: g, comments };
		syncCanvas();
		markDirty();
	}

	// Add a node at an explicit doc-space position — the PRIMARY path: the palette entry is
	// dragged onto the canvas, whose `drop` handler maps the cursor via `screenToFlowPosition`
	// (only reachable inside the flow's own context, hence `FlowCanvasV2` + `SvelteFlowProvider`)
	// and calls this with the resolved position. Reuses `graphOps` for the actual creation, over
	// whichever graph is active.
	function addNodeAt(
		kind: NodeKind,
		ref: string | undefined,
		pos: { x: number; y: number },
	): string {
		const id = freshNodeIdIn(allGraphs(), kind);
		selectedNodeId = id;
		applyGraphEdit(addNodeIn(activeGraph, makeNode(kind, id, pos, ref)));
		// The palette light from a *Show in Flow* deep link goes out once the placement has a node.
		if (
			kind === 'componentInstance' &&
			highlightInstance &&
			ref &&
			parseInstanceNodeRef(ref).instance === highlightInstance
		)
			highlightInstance = null;
		return id;
	}

	// Place an added node in doc-space near the CENTROID of the existing graph, nudged by a
	// small staggered offset so successive adds don't stack exactly. Used by the click FALLBACK
	// (clicking a palette entry, when there's no drop point to map). Over the active graph.
	function placementPos(): { x: number; y: number } {
		const ns = activeGraph.nodes;
		if (ns.length === 0) return { x: 200, y: 160 };
		const cx = ns.reduce((s, n) => s + n.pos.x, 0) / ns.length;
		const cy = ns.reduce((s, n) => s + n.pos.y, 0) / ns.length;
		const k = ns.length % 6;
		return { x: Math.round(cx + 40 + k * 28), y: Math.round(cy + 40 + k * 28) };
	}

	function addNodeOfKind(kind: NodeKind, ref?: string): void {
		addNodeAt(kind, ref, placementPos());
	}

	// --- Collapse to Function (Part 2c) -----------------------------------------
	// xyflow owns the live selection: marquee-drag and shift-click set each node's `selected`
	// flag directly on the bound `nodes` array. We READ that set reactively (the array is
	// `$state`), so no selection-change wiring is needed — the toolbar enables the moment ≥2
	// nodes are selected.
	const selectedIds = $derived(nodes.filter((n) => n.selected).map((n) => n.id));
	// Collapse operates on the top-level `doc.graph` (it mints a functionCall there), so it is
	// only offered in the flow view — a nested body cannot itself be collapsed here, and a mode tab
	// cannot either: the pure collapse mints its call/group ids against `doc.graph` alone, which
	// could collide with an id in another section.
	const canCollapse = $derived(view.kind === 'flow' && selectedIds.length >= 2);
	// A function goes into the shared library; a group stays in this flow.
	const canCollapseToFunction = $derived(canCollapse && canEditLibrary);
	const MODE_TAB_ONLY_GLOBAL = 'Comments, Collapse and Group work on the Global tab only';

	// "＋ Add overlay steps" — graft the add-on steps this flow lacks (the pots' filling beat, the
	// Hold and Win mode tab) without touching an authored node. Offered only to a project whose Game
	// Config carries an add-on block; one undo step, saved like any edit.
	const hasAddOns = $derived(
		Boolean(data.addOns?.holdAndWin || data.addOns?.potsOverlay || data.addOns?.spinsModes?.length),
	);
	const graftable = $derived(hasAddOns ? graftAddOnSteps(doc, data.addOns).added : []);
	function addOverlaySteps(): void {
		const { doc: next, added } = graftAddOnSteps(doc, data.addOns);
		if (!added.length) return;
		doc = next;
		syncCanvas();
		markDirty();
	}

	// The inline "name this function" prompt (shown by the toolbar button) + a non-blocking
	// error surfaced when the pure `collapseToFunction` rejects a selection.
	let collapsing = $state(false);
	let collapseName = $state('');
	let collapseError = $state<string | null>(null);

	function beginCollapse(): void {
		if (!canCollapseToFunction) return;
		collapseError = null;
		collapseName = `Function ${library.functions.length + 1}`;
		collapsing = true;
	}
	function cancelCollapse(): void {
		collapsing = false;
		collapseName = '';
		collapseError = null;
	}

	// Mint a `functionId` from the name that does not collide with an existing function id.
	function mintFunctionId(name: string): string {
		const base = name
			.trim()
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/^-+|-+$/g, '');
		const stem = `fn.${base || 'function'}`;
		const taken = new Set(library.functions.map((f) => f.id));
		if (!taken.has(stem)) return stem;
		let i = 2;
		while (taken.has(`${stem}-${i}`)) i += 1;
		return `${stem}-${i}`;
	}

	// Run the (pure) collapse: on error surface it and mutate NOTHING; on success adopt the new
	// doc + library, persist BOTH, and select the freshly-minted functionCall node (the one node
	// in the result graph absent from the pre-collapse graph).
	function confirmCollapse(): void {
		if (!canCollapseToFunction) return;
		const name = collapseName.trim();
		if (!name) {
			collapseError = 'Enter a function name.';
			return;
		}
		const selection = [...selectedIds];
		const functionId = mintFunctionId(name);
		const before = new Set(doc.graph.nodes.map((n) => n.id));

		const result = collapseToFunction(
			{ doc, library, selection, functionId, functionName: name },
			ctx,
		);
		if ('error' in result) {
			collapseError = result.error;
			return;
		}

		doc = result.doc;
		library = result.library;
		const callNode = result.doc.graph.nodes.find((n) => !before.has(n.id));
		selectedNodeId = callNode?.id ?? null;
		syncCanvas();
		markDirty();
		markLibraryDirty();
		collapsing = false;
		collapseName = '';
		collapseError = null;
	}

	// --- Collapse to Group (Part 2) ---------------------------------------------
	// A group is an INLINE, non-reusable fold (§5.2): unlike a function it never touches the shared
	// library, so no name-prompt is needed — auto-name `Group N` (the lighter option) and collapse in
	// one click. Same selection source as collapse-to-function; flow-view only.
	const groupCount = $derived(doc.graph.nodes.filter((n) => n.kind === 'group').length);
	// Exactly-one-group selection enables "Expand group" (the un-collapse).
	const selectedGroupId = $derived(
		view.kind === 'flow' &&
			selectedIds.length === 1 &&
			doc.graph.nodes.find((n) => n.id === selectedIds[0])?.kind === 'group'
			? selectedIds[0]
			: null,
	);
	// A non-blocking error surfaced when a group collapse/expand is rejected.
	let groupError = $state<string | null>(null);

	// Fold the current selection into ONE group node. On error surface it and mutate NOTHING; on
	// success adopt the new doc and select the freshly-minted group node (the one node absent from the
	// pre-collapse graph). The library is untouched (groups aren't library functions).
	function confirmCollapseToGroup(): void {
		if (!canCollapse) return;
		groupError = null;
		const selection = [...selectedIds];
		const label = `Group ${groupCount + 1}`;
		const before = new Set(doc.graph.nodes.map((n) => n.id));

		const result = collapseToGroup({ doc, selection, label }, ctx);
		if ('error' in result) {
			groupError = result.error;
			return;
		}

		doc = result.doc;
		const groupNode = result.doc.graph.nodes.find((n) => !before.has(n.id));
		selectedNodeId = groupNode?.id ?? null;
		syncCanvas();
		markDirty();
	}

	// Un-collapse: re-inline the selected group's body and remove the group. Exact inverse of
	// `collapseToGroup`; the library is untouched.
	function expandSelectedGroup(): void {
		if (!selectedGroupId) return;
		groupError = null;
		const result = expandGroup(doc, selectedGroupId);
		if ('error' in result) {
			groupError = result.error;
			return;
		}
		doc = result.doc;
		selectedNodeId = null;
		syncCanvas();
		markDirty();
	}

	// How many `duplicate-id` warnings the active graph carries (a colliding group-body id — see
	// `dedupeGroupBodyIds`). Drives the one-click "Fix duplicate ids" repair in the validation panel.
	const duplicateIdCount = $derived(issues.filter((iss) => iss.code === 'duplicate-id').length);

	// One-shot repair: re-mint every colliding group-body id so the raw doc carries no duplicate. The
	// runtime already re-namespaces the collision at flatten, so this only clears the editor warning
	// (behaviour is unchanged). Routes through `applyGraphEdit` so it works in flow OR function view.
	function fixDuplicateIds(): void {
		const { graph: next, renamed } = dedupeGroupBodyIds(activeGraph);
		if (renamed === 0) return;
		selectedNodeId = null;
		applyGraphEdit(next);
	}

	// --- Library management (2c.3): rename + delete a function -------------------
	// Rename the OPEN function. The `id` stays stable (call sites resolve by id), so only the
	// display `name` changes; every functionCall's header re-reads it live via `nodeTitle`.
	function renameActiveFunction(name: string): void {
		if (view.kind !== 'function' || !canEditLibrary) return;
		const fnId = view.functionId;
		library = {
			...library,
			functions: library.functions.map((f) => (f.id === fnId ? { ...f, name } : f)),
		};
		markLibraryDirty(`fnname:${fnId}`);
	}

	// How many call sites reference `functionId` — the top-level flow graph, every game-mode section
	// AND every OTHER function body (a function may call another). Used to guard delete.
	function callSiteCount(functionId: string): number {
		let n = 0;
		const scan = (g: Graph): void => {
			for (const node of g.nodes) {
				if (node.kind === 'functionCall' && node.ref === functionId) n += 1;
			}
		};
		scan(doc.graph);
		for (const m of Object.values(doc.modes ?? {})) scan(m.graph);
		for (const f of library.functions) {
			if (f.id === functionId) continue; // its own body's entry/result don't count as calls.
			scan(f.body);
		}
		return n;
	}

	// A non-blocking message shown when a delete is blocked (function in use).
	let deleteError = $state<string | null>(null);

	// Delete a function. Guard: block if any functionCall (in the flow or any other body) still
	// references it. If currently viewing it, return to the flow first so the canvas never edits a
	// dangling graph. Id-stable removal keeps the remaining call sites resolving.
	function deleteFunction(functionId: string): void {
		if (!canEditLibrary) return;
		deleteError = null;
		const uses = callSiteCount(functionId);
		if (uses > 0) {
			deleteError = `in use by ${uses} call${uses === 1 ? '' : 's'}`;
			return;
		}
		if (view.kind === 'function' && view.functionId === functionId) backToFlow();
		library = {
			...library,
			functions: library.functions.filter((f) => f.id !== functionId),
		};
		markLibraryDirty();
	}
</script>

<svelte:head><title>Invisible Flow v2 · dev</title></svelte:head>

<div class="page">
	<ToolTopBar
		current="flow"
		tools={data.tools}
		clientKey={data.clientKey}
		projectKey={data.projectKey}
	/>

	<div class="subbar">
		<strong>Invisible Flow</strong>

		{#if view.kind === 'function' && activeFn}
			<!-- Breadcrumb while editing a function body: `<section> ↳ <FunctionName>` with a back
			     button + inline rename. The name field renames the OPEN function (id stays stable, so
			     call sites keep resolving). -->
			<span class="crumb">
				<button
					class="crumb-link"
					type="button"
					onclick={backToFlow}
					title="Back to the tab this function was opened from"
				>
					{lastSection.kind === 'mode' ? modeLabel(lastSection.modeId) : 'Global'}
				</button>
				<span class="crumb-sep">↳</span>
				<input
					class="fn-name"
					type="text"
					value={activeFn.name}
					readonly={!canEditLibrary}
					title={canEditLibrary
						? 'Rename this function (its id stays stable)'
						: SHARED_LIBRARY_DENIED}
					onchange={(e) => renameActiveFunction(e.currentTarget.value.trim() || activeFn.name)}
				/>
				<button class="back-btn" type="button" onclick={backToFlow} title="Return to the flow"
					>← Back to flow</button
				>
			</span>
		{:else}
			<!-- Doc sections: the Global graph plus one tab per game mode (`doc.modes`). The runtime
			     hands a signal to the ON-SCREEN mode's graph first and falls back to Global. -->
			<span class="mode-tabs" role="tablist" aria-label="Flow sections">
				{#snippet badge(key: string)}
					{#if issuesBySection[key]}<span class="tab-issues">{issuesBySection[key]}</span>{/if}
				{/snippet}
				<button
					class="mode-tab"
					class:active={view.kind === 'flow'}
					type="button"
					role="tab"
					aria-selected={view.kind === 'flow'}
					onclick={() => openSection({ kind: 'flow' })}
					title="The global graph — handles every signal a mode tab does not"
					>Global{@render badge('')}</button
				>
				{#each modeTabs as id (id)}
					<span class="mode-tab" class:active={activeModeId === id}>
						<button
							class="tab-name"
							type="button"
							role="tab"
							aria-selected={activeModeId === id}
							onclick={() => openSection({ kind: 'mode', modeId: id })}
							title="Mode '{id}' — asked first while this mode is on screen"
							>{modeLabel(id)}{@render badge(id)}</button
						>
						<button
							class="tab-close"
							type="button"
							onclick={() => removeMode(id)}
							title="Remove the {modeLabel(id)} tab"
							aria-label="Remove the {modeLabel(id)} tab">✕</button
						>
					</span>
				{/each}
				<span class="mode-add">
					<button
						class="mode-tab add"
						type="button"
						aria-expanded={modeMenuOpen}
						onclick={() => {
							modeMenuOpen = !modeMenuOpen;
							modeError = null;
						}}
						title="Add a tab for one of this project's game modes">＋ Mode</button
					>
					{#if modeMenuOpen}
						<div class="mode-menu" role="dialog" aria-label="Add a game mode tab">
							{#each addableModes as m (m.id)}
								<button class="mode-pick" type="button" onclick={() => addMode(m.id)}>
									{m.label}<code>{m.id}</code>
								</button>
							{:else}
								<p class="mode-none">Every mode of this project has a tab.</p>
							{/each}
							<form
								class="mode-custom"
								onsubmit={(e) => {
									e.preventDefault();
									addMode(customModeId);
								}}
							>
								<input
									type="text"
									placeholder="other mode id"
									bind:value={customModeId}
									title="A mode id the Game Config does not list yet"
								/>
								<button type="submit">Add</button>
							</form>
							{#if modeError}<p class="mode-error">{modeError}</p>{/if}
						</div>
					{/if}
				</span>
			</span>
		{/if}

		<span class="legend">
			<span class="key exec">▷ exec</span>
			<span class="key data">● data</span>
		</span>
		{#if view.kind !== 'function'}
			<button
				class="collapse-btn"
				type="button"
				disabled={view.kind === 'mode'}
				onclick={addComment}
				title={view.kind === 'mode'
					? MODE_TAB_ONLY_GLOBAL
					: 'Add a labelled comment box to group + annotate part of the flow'}
			>
				＋ Comment
			</button>
			{#if hasAddOns}
				<button
					class="collapse-btn"
					type="button"
					disabled={view.kind === 'mode' || !graftable.length}
					onclick={addOverlaySteps}
					title={view.kind === 'mode'
						? 'Add overlay steps from the Global tab: they go into the Global graph'
						: graftable.length
							? `Add the add-on steps this flow does not have yet (${graftable.join(', ')}). Nothing you authored changes.`
							: 'Nothing to add: this flow already has every add-on step.'}
				>
					＋ Add overlay steps
				</button>
			{/if}
			<button
				class="collapse-btn"
				type="button"
				disabled={!canCollapseToFunction}
				onclick={beginCollapse}
				title={view.kind === 'mode'
					? MODE_TAB_ONLY_GLOBAL
					: !canEditLibrary
						? `${SHARED_LIBRARY_DENIED}. Use Group to fold nodes in this flow.`
						: canCollapse
							? 'Collapse the selected nodes into a reusable function'
							: 'Select 2 or more nodes (marquee-drag or shift-click) to collapse'}
			>
				⤵ Collapse{canCollapseToFunction ? ` ${selectedIds.length} nodes` : ''}
			</button>
			<button
				class="collapse-btn"
				type="button"
				disabled={!canCollapse}
				onclick={confirmCollapseToGroup}
				title={view.kind === 'mode'
					? MODE_TAB_ONLY_GLOBAL
					: canCollapse
						? 'Collapse the selected nodes into an inline group'
						: 'Select 2 or more nodes (marquee-drag or shift-click) to group'}
			>
				▣ Group{canCollapse ? ` ${selectedIds.length} nodes` : ''}
			</button>
			{#if selectedGroupId}
				<button
					class="collapse-btn"
					type="button"
					onclick={expandSelectedGroup}
					title="Un-collapse: inline this group's body back into the flow"
				>
					⤴ Expand group
				</button>
			{/if}
			{#if groupError}
				<span class="warn" title={groupError}>⚠ {groupError}</span>
			{/if}
		{/if}
		<span class="spacer"></span>
		<button
			class="collapse-btn"
			type="button"
			disabled={!canUndo}
			onclick={undo}
			title={lease.readOnly ? 'Read-only — another author holds this flow' : 'Undo (Ctrl+Z)'}
			aria-label="Undo">↶ Undo</button
		>
		<button
			class="collapse-btn"
			type="button"
			disabled={!canRedo}
			onclick={redo}
			title={lease.readOnly
				? 'Read-only — another author holds this flow'
				: 'Redo (Ctrl+Shift+Z / Ctrl+Y)'}
			aria-label="Redo">↷ Redo</button
		>
		{#if hasProject}
			<button
				class="collapse-btn"
				type="button"
				onclick={() => (historyOpen = true)}
				title="Browse and restore earlier saved versions of this flow">History…</button
			>
		{/if}
		{#if instancesError}
			<span class="save-pill dirty" role="alert"
				>{instancesError}
				<button class="collapse-btn" type="button" onclick={() => void refreshInstances()}
					>Retry</button
				></span
			>
		{/if}
		{#if hasProject}
			{#if lease.readOnly}
				<!-- Another author (or your own other tab) holds the edit lease → read-only here.
				     The doc saveState refuses to save (its blockWhen); Take over is always offered. -->
				<PresenceBanner {lease} />
			{:else if saveState.status === 'idle' && !saveState.dirty && !storedInR2}
				<!-- Bespoke "seeded, never stored" state (between dirty and saved) the shared badge
				     doesn't model — kept here, amber like `dirty`. -->
				<span
					class="save-pill dirty"
					title="This project was seeded with the reference flow. It saves automatically on your first edit."
					>New — unsaved</span
				>
			{:else}
				<SaveStatusBadge
					state={saveState}
					okAccent
					overwritable
					dirtyLabel="Unsaved changes"
					savedLabel="Saved"
					conflictLabel="⚠ Someone else saved this"
					scopeMismatchLabel="⚠ Wrong project — not saved"
					titles={{
						conflict:
							'Someone else saved this flow while you were editing. Your changes are still here and autosave is paused.',
					}}
					onReloadTheirs={() => location.reload()}
					onOverwrite={() => saveDoc(true)}
					onRetry={() => saveDoc()}
				/>
			{/if}
		{/if}
		{#if hasProject && libraryState.status !== 'idle'}
			<SaveStatusBadge
				state={libraryState}
				okAccent
				overwritable
				savingLabel="Library…"
				dirtyLabel="Library unsaved"
				savedLabel="Library saved"
				conflictLabel="⚠ Library changed elsewhere"
				titles={{
					saving: 'Shared function library',
					dirty: 'Shared function library',
					saved: 'Shared function library saved',
					conflict:
						'Someone else changed the shared function library — possibly from another project, since the library is global. Your changes are still here and autosave is paused.',
				}}
				onReloadTheirs={() => location.reload()}
				onOverwrite={() => saveLibrary(true)}
				onRetry={() => saveLibrary()}
			/>
		{/if}
		<span class="count">
			{activeGraph.nodes.length} nodes · {activeGraph.exec.length} exec · {activeGraph.data.length}
			data
		</span>
		{#if issues.length > 0}
			<span class="warn" title="See the Validation panel"
				>⚠ {issues.length} issue{issues.length === 1 ? '' : 's'}</span
			>
		{:else}
			<span class="valid">✓ valid</span>
		{/if}
		{#if data.wrongKind}
			<span class="warn" role="alert" title={data.wrongKind}>⚠ Flow is for another kind</span>
		{/if}
	</div>

	<div class="body">
		<aside class="side">
			{#if selectedNode}
				<div class="inspector-head">
					<h3>Inspector</h3>
					<button class="close" type="button" onclick={onPaneClick} title="Deselect (show palette)"
						>✕</button
					>
				</div>
				<NodeInspector
					doc={inspectorDoc}
					node={selectedNode}
					{ctx}
					scope={graphPins.scopes.get(selectedNode.id)}
					modes={knownModes}
					cinematics={data.cinematicOptions}
					timelineIssues={data.timelineIssues}
					onchange={applyDocEdit}
					oneditcomponent={(instanceId) => void editComponentOf(instanceId)}
					{shaderQuery}
				/>
			{:else if view.kind === 'function' && activeFn}
				<h3>Function body</h3>
				<InfoTip label="Editing the body">
					Editing <strong>{activeFn.name}</strong>'s body. Wire between the
					<strong>Entry</strong> and <strong>Result</strong> nodes to define its logic — the signature
					(its inputs/outputs) is fixed here; Entry/Result can't be deleted. Drag nodes from the palette;
					Delete removes internal nodes.
				</InfoTip>
				{#if canEditLibrary}
					<AddNodePalette
						{vocab}
						{library}
						doc={paletteDoc}
						onadd={addNodeOfKind}
						{containerLabel}
					/>
				{:else}
					<p class="library-locked" role="note">Read-only. {SHARED_LIBRARY_DENIED}.</p>
				{/if}
			{:else}
				{#if activeModeId}
					<h3>Mode · {modeLabel(activeModeId)}</h3>
					<InfoTip label="Mode graph">
						This graph runs while <code>{activeModeId}</code> is on screen: a signal is handed here
						first and falls back to the <strong>Global</strong> tab when nothing here handles it.
						Its
						<strong>Mode trigger</strong> fires when the mode starts, finishes or resumes.
					</InfoTip>
				{:else}
					<h3>Flow v2 · dev</h3>
					<InfoTip label="Canvas">
						Editable canvas (Phase 2b.2). Template <code>{doc.templateId}</code>. Pins are
						<strong>derived</strong> from the vocabulary — drag between them to wire; incompatible
						wires won't drop. Select a node to edit its fields; Delete removes selection.
						Double-click a <strong>function</strong> node to edit its body.
					</InfoTip>
				{/if}
				<VariablesPanelV2
					{doc}
					modeId={activeModeId}
					{modeLabel}
					onchange={(next) => {
						doc = next;
						syncCanvas();
						markDirty('variables');
					}}
				/>
				<AddNodePalette
					vocab={tabVocab}
					{library}
					doc={paletteDoc}
					onadd={addNodeOfKind}
					{containerLabel}
					onopen={openFunction}
					ondelete={canEditLibrary ? deleteFunction : undefined}
					{deleteError}
					modeNodes={paletteModeNodes}
					{instanceGroups}
					{highlightInstance}
					{spawnLayers}
				/>
			{/if}
			{#if transitionCueUnfired}
				<p class="cue-unfired" data-transition-cue-unfired>
					⚠ Game Settings → Screen FX plays a screen transition on the <code>transition</code> cue,
					but this flow never fires <code>transition</code>, so it never plays. Fire it where the
					screen changes (the starter flows do, into and out of the free spins), or set the row back
					to the wipe.
				</p>
			{/if}
			<ValidationPanelV2
				{issues}
				onfocus={focusNode}
				duplicateCount={duplicateIdCount}
				onfixduplicates={fixDuplicateIds}
				{modeLabel}
			/>
			{#if view.kind === 'flow'}
				<PreviewPanelV2
					{doc}
					{library}
					{vocab}
					{instances}
					{spawnLayers}
					projectKey={data.projectKey}
				/>
			{/if}
		</aside>

		<div class="canvas-wrap">
			<SvelteFlowProvider>
				<FlowCanvasV2
					bind:nodes
					bind:edges
					{nodeTypes}
					{fitSignal}
					{isValidConnection}
					{onConnect}
					{onConnectStart}
					{onConnectEnd}
					{onGraphDelete}
					{onNodeDragStop}
					{onNodeClick}
					{onPaneClick}
					ondropnode={addNodeAt}
				/>
			</SvelteFlowProvider>

			{#if pinMenu}
				<PinDropMenu
					candidates={pinMenu.candidates}
					screenX={pinMenu.screenX}
					screenY={pinMenu.screenY}
					onpick={pickPinCandidate}
					onclose={closePinMenu}
				/>
			{/if}

			{#if collapsing}
				<div class="collapse-prompt" role="dialog" aria-label="Name the new function">
					<h4>Collapse {selectedIds.length} nodes → function</h4>
					<!-- svelte-ignore a11y_autofocus -->
					<input
						class="collapse-input"
						type="text"
						autofocus
						placeholder="Function name"
						bind:value={collapseName}
						onkeydown={(e) => {
							if (e.key === 'Enter') confirmCollapse();
							else if (e.key === 'Escape') cancelCollapse();
						}}
					/>
					{#if collapseError}
						<p class="collapse-error">{collapseError}</p>
					{/if}
					<div class="collapse-actions">
						<button type="button" class="ghost" onclick={cancelCollapse}>Cancel</button>
						<button type="button" class="primary" onclick={confirmCollapse}>Collapse</button>
					</div>
				</div>
			{/if}
		</div>
	</div>
</div>

<DocHistoryModal
	open={historyOpen}
	listUrl={historyUrl}
	docLabel="flow"
	readOnly={lease.readOnly}
	dirty={saveState.dirty || libraryState.dirty}
	onRestore={restoreBackup}
	onclose={() => (historyOpen = false)}
/>

<style>
	.page {
		display: flex;
		flex-direction: column;
		height: 100vh;
		background: #0b0e13;
	}
	.subbar {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 8px 16px;
		border-bottom: 1px solid #1f2937;
		color: #cbd5e1;
		font-size: 13px;
	}
	.subbar strong {
		color: #e2e8f0;
	}
	.crumb {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}
	.crumb-link {
		font-size: 12px;
		padding: 3px 8px;
		border-radius: 6px;
		border: 1px solid #2a323d;
		background: #14181f;
		color: #cbd5e1;
		cursor: pointer;
	}
	.crumb-link:hover:not(:disabled) {
		border-color: #3a4655;
		color: #e2e8f0;
	}
	.crumb-link:disabled {
		opacity: 0.85;
		cursor: default;
		color: #93c5fd;
		border-color: #2a4a6a;
	}
	.crumb-sep {
		color: #64748b;
	}
	.mode-tabs {
		display: inline-flex;
		align-items: center;
		gap: 4px;
	}
	.mode-tab {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		font-size: 12px;
		padding: 3px 8px;
		border-radius: 6px;
		border: 1px solid #2a323d;
		background: #14181f;
		color: #cbd5e1;
		cursor: pointer;
	}
	.mode-tab.active {
		color: #93c5fd;
		border-color: #2a4a6a;
		background: #10233a;
	}
	.mode-tab:hover:not(.active) {
		border-color: #3a4655;
		color: #e2e8f0;
	}
	.mode-tab.add {
		color: #94a3b8;
		border-style: dashed;
	}
	.tab-name,
	.tab-close {
		background: none;
		border: none;
		padding: 0;
		color: inherit;
		font: inherit;
		cursor: pointer;
	}
	.tab-close {
		font-size: 10px;
		color: #64748b;
	}
	.tab-close:hover {
		color: #fca5a5;
	}
	.tab-issues {
		margin-left: 5px;
		padding: 0 5px;
		border-radius: 999px;
		background: #4a3a1c;
		color: #fdba74;
		font-size: 10px;
	}
	.mode-add {
		position: relative;
	}
	.mode-menu {
		position: absolute;
		top: calc(100% + 4px);
		left: 0;
		z-index: 30;
		width: 220px;
		padding: 8px;
		border-radius: 8px;
		border: 1px solid #2a4a6a;
		background: #0d1420;
		box-shadow: 0 10px 30px rgba(0, 0, 0, 0.55);
		display: flex;
		flex-direction: column;
		gap: 4px;
	}
	.mode-pick {
		display: flex;
		justify-content: space-between;
		gap: 6px;
		text-align: left;
		padding: 5px 8px;
		border-radius: 6px;
		border: 1px solid #2a323d;
		border-left: 3px solid #f43f5e;
		background: #14181f;
		color: #cbd5e1;
		font-size: 12px;
		cursor: pointer;
	}
	.mode-pick:hover {
		border-color: #3a4655;
	}
	.mode-pick code {
		color: #64748b;
		font-size: 10px;
	}
	.mode-none,
	.mode-error {
		margin: 0;
		font-size: 11px;
		color: #64748b;
	}
	.mode-error {
		color: #fca5a5;
	}
	.mode-custom {
		display: flex;
		gap: 4px;
		margin-top: 4px;
	}
	.mode-custom input {
		flex: 1;
		min-width: 0;
		background: #11161d;
		border: 1px solid #2a323d;
		border-radius: 6px;
		color: #e2e8f0;
		font-size: 12px;
		padding: 4px 6px;
	}
	.mode-custom button {
		font-size: 12px;
		padding: 4px 9px;
		border-radius: 6px;
		border: 1px solid #2563eb;
		background: #1d4ed8;
		color: #eff6ff;
		cursor: pointer;
	}
	.fn-name {
		box-sizing: border-box;
		background: #11161d;
		border: 1px solid #2a4a6a;
		border-radius: 6px;
		color: #eab308;
		font-size: 12px;
		font-weight: 600;
		padding: 3px 8px;
		width: 160px;
	}
	.fn-name:focus {
		outline: none;
		border-color: #eab308;
	}
	.back-btn {
		font-size: 12px;
		padding: 3px 9px;
		border-radius: 6px;
		border: 1px solid #2a4a6a;
		background: #10233a;
		color: #93c5fd;
		cursor: pointer;
	}
	.back-btn:hover {
		border-color: #3b82f6;
		color: #dbeafe;
	}
	/* The status pill now renders via `<SaveStatusBadge>` (its own scoped CSS). Only the
	   bespoke "New — unsaved" span still uses these, so just the base + dirty variant remain. */
	.save-pill {
		font-size: 11px;
		padding: 3px 9px;
		border-radius: 999px;
		border: 1px solid #1f2937;
		background: #16161c;
		color: #888;
		letter-spacing: 0.02em;
	}
	.save-pill.dirty {
		color: #f0c878;
		border-color: #3a3020;
	}
	.legend {
		display: inline-flex;
		gap: 6px;
	}
	.legend .key {
		font-size: 10px;
		padding: 1px 6px;
		border-radius: 4px;
		border: 1px solid #2a323d;
	}
	.legend .key.exec {
		color: #e2e8f0;
		border-color: #3a4655;
	}
	.legend .key.data {
		color: #38bdf8;
		border-color: #1e4a5f;
	}
	.spacer {
		flex: 1;
	}
	.count {
		color: #94a3b8;
	}
	.warn {
		color: #fdba74;
	}
	.valid {
		color: #86efac;
	}
	.body {
		flex: 1;
		min-height: 0;
		display: flex;
	}
	.side {
		width: 260px;
		flex: none;
		border-right: 1px solid #1f2937;
		padding: 12px;
		overflow-y: auto;
		color: #cbd5e1;
		font-size: 13px;
	}
	.side h3 {
		margin: 0 0 8px;
		font-size: 12px;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: #94a3b8;
	}
	.inspector-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin-bottom: 8px;
	}
	.inspector-head h3 {
		margin: 0;
	}
	.close {
		font-size: 11px;
		line-height: 1;
		padding: 3px 8px;
		border-radius: 6px;
		border: 1px solid #2a323d;
		background: #14181f;
		color: #94a3b8;
		cursor: pointer;
	}
	.close:hover {
		border-color: #3a4655;
		color: #e2e8f0;
	}
	/* The canvas + its flow-edge styling now live in FlowCanvasV2 (extracted so it can call
	   `useSvelteFlow` inside the provider). `.canvas-wrap` is the flex cell that sizes it and
	   positions the floating collapse prompt over it. */
	.canvas-wrap {
		position: relative;
		flex: 1;
		min-width: 0;
		display: flex;
	}
	.collapse-btn {
		font-size: 12px;
		padding: 4px 11px;
		border-radius: 6px;
		border: 1px solid #2a4a6a;
		background: #10233a;
		color: #93c5fd;
		cursor: pointer;
		letter-spacing: 0.02em;
	}
	.collapse-btn:hover:not(:disabled) {
		border-color: #3b82f6;
		background: #163150;
		color: #dbeafe;
	}
	.collapse-btn:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}
	.collapse-prompt {
		position: absolute;
		top: 16px;
		left: 50%;
		transform: translateX(-50%);
		z-index: 20;
		width: 320px;
		padding: 14px 16px;
		border-radius: 10px;
		border: 1px solid #2a4a6a;
		background: #0d1420;
		box-shadow: 0 10px 30px rgba(0, 0, 0, 0.55);
		display: flex;
		flex-direction: column;
		gap: 10px;
	}
	.collapse-prompt h4 {
		margin: 0;
		font-size: 12px;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: #93c5fd;
	}
	.collapse-input {
		width: 100%;
		box-sizing: border-box;
		background: #11161d;
		border: 1px solid #2a323d;
		border-radius: 6px;
		color: #e2e8f0;
		font-size: 13px;
		padding: 7px 9px;
	}
	.collapse-input:focus {
		outline: none;
		border-color: #2563eb;
	}
	.collapse-error {
		margin: 0;
		font-size: 12px;
		color: #ff9a9a;
	}
	.collapse-actions {
		display: flex;
		justify-content: flex-end;
		gap: 8px;
	}
	.collapse-actions button {
		font-size: 12px;
		padding: 5px 12px;
		border-radius: 6px;
		cursor: pointer;
	}
	.collapse-actions .ghost {
		border: 1px solid #2a323d;
		background: #14181f;
		color: #94a3b8;
	}
	.collapse-actions .ghost:hover {
		border-color: #3a4655;
		color: #e2e8f0;
	}
	.collapse-actions .primary {
		border: 1px solid #2563eb;
		background: #1d4ed8;
		color: #eff6ff;
	}
	.collapse-actions .primary:hover {
		background: #2563eb;
	}
	.cue-unfired {
		margin: 0 0 8px;
		font-size: 11px;
		line-height: 1.4;
		color: #fbbf24;
	}
	.cue-unfired code {
		color: #fde68a;
	}
	.library-locked {
		margin: 0 0 8px;
		font-size: 11px;
		line-height: 1.4;
		color: #fbbf24;
	}
</style>
