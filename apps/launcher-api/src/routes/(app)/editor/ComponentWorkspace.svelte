<script lang="ts">
	import Emblem from '$lib/Emblem.svelte';
	import { SaveState } from '$lib/saveState.svelte';
	import SaveStatusBadge from '$lib/SaveStatusBadge.svelte';
	import DocHistoryModal from '$lib/DocHistoryModal.svelte';
	import { LeaseState } from '$lib/leaseState.svelte';
	import PresenceBanner from '$lib/PresenceBanner.svelte';
	import { pickSheetsFrom } from '$lib/pickSheets';
	import {
		boundComponentSkin,
		BUILTIN_COMPONENTS,
		BUILTIN_LIBRARY_TIMELINES,
		BUTTON_STATE_PARAMS,
		collectComponentIds,
		CELL_TILE_DEF,
		ENGINE_ACTION_CATALOG,
		fontParamKeysOf,
		FREE_SPIN_COUNTER_DEF,
		HUD_READOUT_DEF,
		isManifestAssetKey,
		kindCapabilities,
		JACKPOT_BAR_DEF,
		JACKPOT_TILE_DEF,
		LETTER_TILE_DEF,
		LETTERS_STRIP_DEF,
		LINE_OVERLAY_DEF,
		MAX_COMPONENT_DEPTH,
		componentEvents,
		componentInputs,
		copyNewParamKeys,
		followBuiltin,
		guessCopiedFrom,
		POT_METER_DEF,
		RESPIN_CELLS_DEF,
		RESPIN_COUNTER_DEF,
		parseScopedFrameRef,
		pruneOrphanParamBindings,
		resolveComponentParams,
		scopedFrameRef,
		STANDARD_MAIN_SIZES_MAP,
		TOTAL_WIN_BAR_DEF,
		WHEEL_DEF,
		POT_PIECE_LIGHT_PARAM,
		lightOrderThresholds,
		mergeBuiltinCodedParams,
		normalizeEditorGuides,
		potPieces,
	} from 'engine-layout';
	import type {
		CinematicDoc,
		CinematicHost,
		ComponentCategory,
		ComponentDef,
		ComponentInput,
		ComponentInstanceNode,
		ComponentParam,
		ContainerNode,
		EditorGuides,
		LayoutNode,
		LayoutType,
		Scene,
	} from 'engine-layout';
	import { onMount, untrack } from 'svelte';
	import { askConfirm, askMessage, askText, dialogQueue } from '$lib/dialogs.svelte';
	import { guardUnsavedWork } from '$lib/unsavedGuard';
	import { isEditorSelfNavigation } from '$lib/componentLinks';
	import ComponentList from './ComponentList.svelte';
	import EditorAssetLibrary from './EditorAssetLibrary.svelte';
	import EditorCanvas from './EditorCanvas.svelte';
	import EditorCopyOf from './EditorCopyOf.svelte';
	import EditorPropStage from './EditorPropStage.svelte';
	import { propBandOf } from '$lib/editor/propEdit';
	import ComponentFinder from './ComponentFinder.svelte';
	import EditorElementsPalette from './EditorElementsPalette.svelte';
	import EditorOutline from './EditorOutline.svelte';
	import EditorDataPanel from './EditorDataPanel.svelte';
	import EditorProperties from './EditorProperties.svelte';
	import EditorTimelinePanel from './EditorTimelinePanel.svelte';
	import EditorAnimationsList from './EditorAnimationsList.svelte';
	import { keyingActive, keyStageTransform } from './animateKeying.client.svelte';
	import EditorStateMachinePanel from './EditorStateMachinePanel.svelte';
	import {
		addInput,
		inputUsage,
		removeInput,
		renameInput,
		setInputDefault,
		setInputSource,
	} from '$lib/timeline/stateMachineEdit';
	import {
		eventUsage,
		inputReads,
		removeEvent,
		removeEventRefusal,
		renameEvent,
		addEvent,
		eventNameRefusal,
		firstEventCues,
		rowIds,
		timelinesRaising,
		unsavableRows,
		type EventUsage,
	} from '$lib/timeline/listenerEdit';
	import { componentTimelineSignals, componentTimelinesOf } from '$lib/timeline/screenTimeline';
	import type { RigMeta } from './rigRuntime.client';
	import PanelResizers from '$lib/ui/PanelResizers.svelte';
	import DetachableDock from './DetachableDock.svelte';
	import PanelSection from './PanelSection.svelte';
	import { CATEGORIES } from './componentList.client';
	import { componentSaveError, componentSaveRequest } from '$lib/componentSave.client';
	import {
		componentOwnTimelines,
		duplicateComponent,
		duplicateComponentName,
		writeComponentDuplicate,
	} from './componentDuplicate.client';
	import {
		canRenameComponent,
		componentRenameProblem,
		renamedSnapshot,
		writeComponentRename,
	} from './componentRename.client';
	import { findById, genComponentId, removeNode } from './layoutTree.client';
	import { setViewHidden } from './valuePreview.client.svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { isTypingTarget } from '$lib/editor/stageShortcuts';
	import {
		ComponentDraftHistory,
		editJsonOf,
		withManagedFields,
	} from '$lib/editor/componentDraftHistory';
	import {
		effectiveHiddenIds,
		groupNodes,
		lockedInTree,
		moveNode,
		slotHostRigOf,
		type DropZone,
	} from '$lib/editor/hierarchy';
	import {
		copyNodes,
		pasteNodes,
		topLevelSelected,
		type NodeClipboard,
	} from '$lib/editor/nodeClipboard';
	import {
		canEnterNested,
		etagAdoption,
		etagKnown,
		placeableComponents,
		type ComponentOpenRequest,
	} from './componentWorkspace';
	import { componentEditorNest, defaultSegmentComponent } from './editorCanvas.helpers';
	import { invalidateSegmentTimelines } from './segmentTimelines.client.svelte';
	import {
		exposeInstanceParam,
		linkInstanceParam,
		unlinkInstanceParam,
		writeInstanceParam,
	} from './instanceParamForwarding';
	import {
		setInstanceCueSignal,
		setInstanceRigRest,
		setInstanceStateAnim,
		setInstanceStateAnimOption,
	} from './instanceOverrides';
	import type { PageData } from './$types';

	/**
	 * The Components side of `/editor` (Rive plan Phase 4): everything the standalone Component
	 * Editor did, mounted on the editor's stage. The editor page owns the Screens; this owns the
	 * open component, its draft, its saves and the breadcrumb of nested defs edited in place.
	 */
	interface Props {
		data: Pick<
			PageData,
			| 'clientKey'
			| 'projectKey'
			| 'components'
			| 'componentEtags'
			| 'assets'
			| 'componentDefaults'
			| 'gameName'
			| 'addOns'
			| 'canPublishShared'
			| 'flowVariables'
			| 'cueLists'
		> & {
			gameType: string;
			mainSizesMap: PageData['doc']['mainSizesMap'];
		};
		/** The editor's screens, listed above the components so either is one click away. */
		screens: { id: string; name: string }[];
		/** What to open next; a new `seq` is a new request. */
		openRequest: ComponentOpenRequest | null;
		/** False while the Screens side is shown — keyboard shortcuts stay off. */
		active: boolean;
		/** Back to the Screens side. */
		onExit: () => void;
		onOpenScreen: (id: string) => void;
		/** The component list (and the ETags known for it) after a save, create or delete, so
		 *  placed instances redraw and a later remount starts from the same list. */
		onComponentsChange: (components: ComponentDef[], etags: Record<string, string | null>) => void;
		/** This game's defaults for component `id` as just saved or read, so placed instances on the
		 *  Screens side show them without a reload. */
		onDefaultsChange: (id: string, params: Record<string, unknown>) => void;
		/** The page's data drifted to another project: no write may run. */
		writesBlocked: boolean;
		/** The open component changed (`null` = the components home), for the page URL. */
		onOpenedChange: (id: string | null) => void;
	}

	let {
		data,
		screens,
		openRequest,
		active,
		onExit,
		onOpenScreen,
		onComponentsChange,
		onDefaultsChange,
		onOpenedChange,
		writesBlocked,
	}: Props = $props();

	/** Atlas/sheet manifests an `image`-kind param can pick frames from (region picker). */
	const pickSheets = $derived(pickSheetsFrom(data.assets));

	/** Components the project can use (shared + project shadow). Mutable so a save
	 * reflects in the sidebar without a reload. */
	let components = $state<ComponentDef[]>(structuredClone(data.components));
	/** id → ETag its next save must match (`null` = built-in / never stored ⇒ create). Mutable
	 * so a save adopts the server's new etag without a reload (Phase 1 of
	 * `docs/design/multi-user-concurrency.md`). */
	let componentEtags = $state<Record<string, string | null>>({ ...data.componentEtags });
	/** The component currently open for editing, or null (sidebar-only home state). */
	let componentDraft = $state<ComponentDef | null>(null);
	/** Bumped on every properties-panel edit to force the shared `EditorCanvas` to
	 * repaint. The canvas redraw effects track a field whitelist + this nonce, never a
	 * deep node mutation — so without it a transform/anchor/param edit here would mutate
	 * the draft but never redraw (the Scene Editor bumps its own nonce the same way). */
	let editNonce = $state(0);
	// A count-mode repeater previews its segments with their saved timelines: opening another
	// component (returning from editing a segment) reads them again.
	$effect(() => {
		void componentDraft?.id;
		untrack(invalidateSegmentTimelines);
	});
	/** Save state for the component POST (header pill). */
	let saveStatus = $state<{ kind: 'ok' | 'error'; message: string } | null>(null);
	/** Promote-to-shared spinner (a DIFFERENT global key than the draft's), unioned into `busy`. */
	let promoting = $state(false);

	/**
	 * Draft save-state machine (multi-user-concurrency Phase 2a). Manual save. `state.etag` is
	 * the open draft's precondition (the id→etag map `componentEtags` seeds it on open via
	 * `adoptEtag`; re-adopted from each save response). Conflict UX is DELIBERATELY bespoke — a
	 * versioned ask ("save as a NEW version on top of theirs") rather than a banner,
	 * since components are versioned and the other author's work survives as its own immutable
	 * snapshot; it's driven off `state.status`/`state.message`, not the shared badge. Create
	 * encoding stays caller-side (JSON `null`). Promote-to-shared is a separate operation (its
	 * own key + confirm), so it does NOT go through this instance — it would clobber the draft etag.
	 */
	/**
	 * Soft edit lease (multi-user-concurrency Phase 2c-rest batch B) over the OPEN component. The
	 * Component Editor edits ONE component at a time and each component is its OWN R2 object, so the
	 * lease `docKey` is the open component's id and switching components re-keys it
	 * (`lease.switchDoc`, hooked into `openComponent`). A never-saved draft has no persisted key ⇒
	 * `null` ⇒ inert ⇒ freely editable (until its first save). `lease.readOnly` gates the draft
	 * `saveState` (its `blockWhen`) + shows the banner; the `If-Match` CAS stays the correctness
	 * floor. PROMOTE-TO-SHARED writes a GLOBAL `_shared/` key a per-project lease can't cover, so it
	 * is deliberately NOT leased — its own `If-Match` is its floor (as flow-v2's library was left).
	 */
	const lease = new LeaseState({
		toolId: 'componentEditor',
		clientKey: data.clientKey,
		projectKey: data.projectKey,
		docKey: '',
		enabled: data.projectKey.length > 0,
	});

	const saveState = new SaveState({
		initialEtag: null,
		blockWhen: () => lease.readOnly || writesBlocked || renaming,
		conflictMessage: 'Someone else saved this component while you were editing it.',
		save: async ({ baseEtag, force }) => {
			if (!componentDraft) return { ok: false, reason: 'error', message: 'No component open.' };
			const unsavable = unsavableRowsMessage(componentDraft);
			if (unsavable) return { ok: false, reason: 'error', message: unsavable };
			// Snapshot BEFORE the request: the draft open when it lands may be another component,
			// or this one edited mid-flight — neither is what this write stored.
			const saved = $state.snapshot(componentDraft) as ComponentDef;
			const { body, copiesToProject } = componentSaveRequest(saved, data.projectKey, {
				baseEtag,
				force,
			});
			const res = await fetch('/api/editor/component', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(body),
			});
			if (res.status === 409) {
				const b = (await res.json().catch(() => ({}))) as { message?: string };
				return { ok: false, reason: 'conflict', message: b.message };
			}
			if (!res.ok) return { ok: false, reason: 'error', message: await componentSaveError(res) };
			const stillOpen = componentDraft?.id === saved.id;
			if (copiesToProject) {
				saved.scope = 'project';
				if (stillOpen && componentDraft) componentDraft.scope = 'project';
				copiedToProject = saved.id;
			}
			const out = (await res.json().catch(() => ({}))) as {
				version?: number;
				etag?: string | null;
			};
			// Adopt the SERVER's reconciled version — it may have bumped past the posted one.
			if (typeof out.version === 'number') {
				saved.version = out.version;
				if (stillOpen && componentDraft) componentDraft.version = out.version;
			}
			const newEtag = out.etag ?? null;
			componentEtags = { ...componentEtags, [saved.id]: newEtag };
			if (stillOpen) savedSnapshot = JSON.stringify(saved);
			const i = components.findIndex((c) => c.id === saved.id);
			if (i === -1) {
				components = [...components, saved];
				// A never-saved draft just reached the store — acquire its lease now (a re-save of
				// an already-open component is `i !== -1`, so this fires once, on first save).
				if (stillOpen) void lease.switchDoc(saved.id);
			} else components = components.map((c) => (c.id === saved.id ? saved : c));
			// A save may bump the version + write a new snapshot — refresh the browser.
			if (stillOpen) void loadVersionList(saved);
			return { ok: true, etag: newEtag };
		},
	});
	/** Id of the shared/built-in component the last draft save copied into this project. */
	let copiedToProject: string | null = null;
	/** Union of the draft-save and promote spinners — every shared `disabled`/pill uses it. */
	const busy = $derived(saveState.busy || promoting);

	// ---- Per-project component DEFAULTS (§13.3 sidecar) ------------------------------------------
	/**
	 * The open component's per-project defaults — the `params` map of
	 * `editor/<projectKey>/component-defaults/<id>.json`. A key PRESENT overrides the def's own
	 * default for THIS project only; a key ABSENT inherits it, so a cleared field must delete the
	 * key rather than store `undefined`/`''` (the sidecar is a sparse overlay, not a full copy).
	 * `{}` when no component is open.
	 */
	let projectDefaults = $state<Record<string, unknown>>({});
	/**
	 * PAINT-ONLY seed so re-opening a component doesn't flash empty while its GET is in flight.
	 * Starts from the page load and is refreshed by every successful load AND save — the page
	 * `data` is never re-fetched, so the load's map goes stale the moment this tab saves, and
	 * using it as a save BASE would then force-write pre-save values over the author's own work.
	 * The ETag, never this map, is what a save CASes against.
	 */
	const seededDefaults: Record<string, Record<string, unknown>> = { ...data.componentDefaults };
	/** Keep the seed, and the page's copy the Screens side draws placed instances with, on the
	 * values this tab just saved or read. */
	function rememberDefaults(id: string, params: Record<string, unknown>): void {
		const seeded = seededDefaults[id];
		const unchanged = !!seeded && defaultsSignature(seeded) === defaultsSignature(params);
		seededDefaults[id] = { ...params };
		if (!unchanged) onDefaultsChange(id, { ...params });
	}
	/** Signature of the defaults as last loaded/saved — the dirty baseline. */
	let projectDefaultsBaseline = $state('[]');
	/** Order-independent signature, so clearing a key then re-setting it doesn't read as dirty. */
	function defaultsSignature(map: Record<string, unknown>): string {
		return JSON.stringify(Object.entries(map).sort(([a], [b]) => a.localeCompare(b)));
	}
	const defaultsDirty = $derived(
		defaultsSignature($state.snapshot(projectDefaults)) !== projectDefaultsBaseline,
	);

	/**
	 * The defaults sidecar's OWN save machine — deliberately not folded into the draft's
	 * `saveState`. It writes a different R2 key with its own ETag, and its conflict UX is the
	 * ORDINARY shared badge (the draft's is a bespoke versioned ask, since components are
	 * versioned and this sidecar is not). Same reasoning as promote-to-shared keeping its own
	 * state. Manual save; NOT gated on the component `lease` — that lease covers the def object,
	 * and this is a separate key whose `If-Match` CAS is its own floor (as promote-to-shared is).
	 */
	const defaultsSave = new SaveState({
		initialEtag: null,
		blockWhen: () => writesBlocked,
		conflictMessage: 'Someone else saved this game’s defaults while you were editing them.',
		save: async ({ baseEtag, force }) => {
			if (!componentDraft) return { ok: false, reason: 'error', message: 'No component open.' };
			// Snapshot BEFORE the request: an edit landing mid-flight must stay dirty, not be
			// silently adopted as saved by the baseline below.
			const params = $state.snapshot(projectDefaults);
			const id = componentDraft.id;
			const res = await fetch('/api/editor/component-defaults', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					project: data.projectKey,
					id: componentDraft.id,
					params,
					...(force ? { force: true } : { baseEtag }),
				}),
			});
			if (res.status === 409) {
				const b = (await res.json().catch(() => ({}))) as { message?: string };
				return { ok: false, reason: 'conflict', message: b.message };
			}
			if (!res.ok) {
				let message = 'Saving this game’s defaults failed';
				try {
					const b = (await res.json()) as { message?: string };
					if (b?.message) message = b.message;
				} catch {
					/* non-JSON error body */
				}
				return { ok: false, reason: 'error', message };
			}
			const out = (await res.json().catch(() => ({}))) as { etag?: string | null };
			// Only the component this write was for: another one may be open by now.
			if (componentDraft?.id === id) projectDefaultsBaseline = defaultsSignature(params);
			// Keep the paint-only seed in step, so re-opening this component in the same tab shows
			// what we just saved rather than the (never-refetched) page-load values.
			rememberDefaults(id, params);
			return { ok: true, etag: out.etag ?? null };
		},
	});
	// The sidecar's dirty flag is a signature compare, so push it in (the helper's own
	// `markDirty` edge-tracking is for edit-driven tools).
	$effect(() => {
		defaultsSave.setDirty(defaultsDirty);
	});

	/**
	 * Load `id`'s stored defaults + the ETag its next save must CAS against.
	 *
	 * The etag is adopted ONLY on the branch that also adopts the VALUES. A save replaces the map
	 * WHOLESALE (`saveComponentDefaults` writes `{ id, params }` over the key), so adopting
	 * someone else's version marker while keeping our own values would let that write sail through
	 * `If-Match` and delete every key we never saw — a silent lost update with no 409 and no
	 * banner. Holding the `null` etag instead makes the save assert create, which 412s and
	 * surfaces a real conflict the author can resolve. `adoptEtag` also resets the status machine
	 * to `idle`, so calling it here would additionally clear an already-raised conflict.
	 *
	 * `replace` forces the values in regardless (the conflict banner's "reload theirs").
	 */
	async function loadProjectDefaults(id: string, replace = false): Promise<void> {
		const params = new URLSearchParams({ project: data.projectKey, id });
		try {
			const res = await fetch(`/api/editor/component-defaults?${params.toString()}`);
			if (!res.ok) {
				// Never silent: from "reload theirs" a swallowed failure leaves the sticky conflict
				// pill with nothing to clear it, so the button reads as a no-op.
				saveStatus = {
					kind: 'error',
					message: `Could not read this game’s defaults (${res.status})`,
				};
				return;
			}
			const body = (await res.json()) as {
				params?: Record<string, unknown>;
				etag?: string | null;
			};
			if (componentDraft?.id !== id) return; // a different component was opened meanwhile
			if (!replace && defaultsDirty) return;
			defaultsSave.adoptEtag(body.etag ?? null);
			projectDefaults = { ...(body.params ?? {}) };
			projectDefaultsBaseline = defaultsSignature(projectDefaults);
			rememberDefaults(id, projectDefaults);
		} catch {
			saveStatus = { kind: 'error', message: 'Could not read this game’s defaults.' };
		}
	}

	/**
	 * Version history of the open component's defaults sidecar (rolling server-side backups, one
	 * folder per component). The restore is the same guarded write as a save — this sidecar's
	 * ETag, so a stale tab gets a 409 rather than reverting someone's defaults — and it keeps a
	 * copy of what it replaces. Afterwards only the SIDECAR's values + ETag are adopted, never a
	 * page reload: that would throw away an unsaved component draft to restore a separate key.
	 */
	let defaultsHistoryOpen = $state(false);
	const defaultsHistoryUrl = $derived(
		componentDraft
			? `/api/editor/component-defaults/backups?${new URLSearchParams({
					project: data.projectKey,
					component: componentDraft.id,
				})}`
			: '',
	);

	async function restoreDefaultsBackup(backupId: string): Promise<string | null> {
		const id = componentDraft?.id;
		if (!id) return 'No component open.';
		if (writesBlocked) return 'This tab’s project changed — reload before restoring.';
		if (defaultsSave.busy) return 'A save is in progress — try again in a moment.';
		const res = await fetch(defaultsHistoryUrl, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ id: backupId, baseEtag: defaultsSave.etag }),
		});
		const out = (await res.json().catch(() => ({}))) as {
			message?: string;
			error?: string;
			etag?: string | null;
			params?: Record<string, unknown>;
		};
		if (res.status === 409 && !defaultsDirty) {
			// Someone saved these defaults since this tab read them. Nothing here is unsaved, so take
			// their version (which also clears the stale ETag) instead of leaving a full page reload —
			// and the unsaved component draft with it — as the only way forward.
			await loadProjectDefaults(id, true);
			return 'Someone else saved these defaults since you opened them — their version is now loaded. Pick a version again to restore over it.';
		}
		if (!res.ok || !out.params)
			return out.message ?? out.error ?? `Restore failed (${res.status}).`;
		// Adopt the restore's OWN answer — the values and the ETag of the same write — rather than
		// a second read that could fail and leave the panel on the pre-restore pair.
		defaultsSave.adoptEtag(out.etag ?? null);
		projectDefaults = { ...out.params };
		projectDefaultsBaseline = defaultsSignature(projectDefaults);
		rememberDefaults(id, projectDefaults);
		editNonce += 1;
		defaultsHistoryOpen = false;
		return null;
	}

	/** Set (or clear) one per-project default. `undefined` REMOVES the key — an inherited param
	 * must be absent from the saved map, never a stored `undefined`/`''`. */
	function setProjectParamDefault(key: string, value: unknown): void {
		const next: Record<string, unknown> = { ...projectDefaults };
		if (value === undefined || value === '') delete next[key];
		else next[key] = value;
		projectDefaults = next;
		// The canvas repaints off a field whitelist + this nonce, so a param change needs it.
		editNonce += 1;
	}

	/**
	 * Version browser (§8.9 v2). `versionList` = the retained `<id>.v<N>.json` snapshots
	 * + the latest version, fetched read-only when a component opens. `inspectingVersion`
	 * is the historical version currently loaded into the canvas for INSPECTION — when
	 * non-null the draft is the immutable snapshot of that version, Save/Promote/editing
	 * are blocked, and "Back to latest" reloads the editable latest. Browsing NEVER writes
	 * to R2: a historical version is read via `GET …&version=<N>`, shown, and discarded.
	 */
	let versionList = $state<{ versions: number[]; latest: number | undefined } | null>(null);
	let versionBusy = $state(false);
	let inspectingVersion = $state<number | null>(null);
	/** Open-version dropdown selection (the picker value); applied on "Inspect". */
	let pickVersion = $state<number | ''>('');

	/** True while a historical version is loaded read-only — gates editing + save. */
	const isInspecting = $derived(inspectingVersion !== null);

	/** The defaults panel's subtitle — and its GATE (`null` hides the panel). Null with no active
	 * project (nothing to key a sidecar by) and while INSPECTING a historical version (the canvas
	 * is a read-only snapshot; editing the project's live defaults from it would mislead). */
	const defaultsPanelLabel = $derived(
		data.projectKey && !isInspecting ? (data.gameName ?? data.projectKey) : null,
	);

	/**
	 * The versions the browser dropdown offers, newest first: every retained snapshot
	 * plus the latest pointer's version (a pre-v2 def has no snapshots, so the latest is
	 * the only entry — shown so the author at least sees the current version). Deduped.
	 */
	const historyVersions = $derived.by<number[]>(() => {
		if (!versionList) return [];
		const set = new Set(versionList.versions);
		if (versionList.latest !== undefined) set.add(versionList.latest);
		return [...set].sort((a, b) => b - a);
	});

	/** Hoisted active selection — bound from the canvas, read by Properties.
	 * `selectedIds` is the source of truth (shift-click multi-select); `selectedId` is
	 * the primary (last-picked) id the Properties panel reads. */
	let selectedIds = $state<string[]>([]);
	const selectedId = $derived(selectedIds.at(-1) ?? null);
	/** Per-`assetKey` animation + skin lists for every loaded rig bundle, reported by
	 * the canvas's WebGL sublayers — lets the Properties panel offer dropdowns. */
	let rigMeta = $state<Map<string, RigMeta>>(new Map());
	/** Components author in the fixed `desktop` design box — no per-layoutType
	 * override switcher here (a component is one design; the scene editor owns
	 * responsive overrides when the instance is placed). */
	const currentLayoutType: LayoutType = 'desktop';
	/** Left sidebar tab (when a component is open): the asset Library to drag from,
	 * or the Outline of the open component's tree. Properties always show on the
	 * right, so selecting a node never needs a tab switch. */
	let leftTab = $state<'library' | 'outline' | 'browse' | 'data'>('outline');
	// Resizable sidebars — shared behaviour via <PanelResizers> (same as the
	// Scene Editor); widths persist under this tool's own key.
	let leftWidth = $state(280);
	let rightWidth = $state(320);
	let leftCollapsed = $state(false);
	let rightCollapsed = $state(false);
	let panelColumns = $state('280px minmax(0, 1fr) 320px');
	let resizing = $state<'left' | 'right' | null>(null);
	/** What the docked Animate panel takes from the stage's bottom edge (0 floating or in Design). */
	let dockHeight = $state(0);

	/** id → def map, so the canvas resolves a nested `componentInstance` without the
	 * engine registry (the editor canvas is its own renderer). */
	const componentMap = $derived.by(() => {
		const m = new Map<string, ComponentDef>();
		for (const c of components) m.set(c.id, c);
		return m;
	});

	/**
	 * The coded parts of the open draft an author can skin (Phase 12c — a `bind` container whose
	 * catalog entry declares a `skin`, e.g. the Pot Meter's `Pot`): the parts the editor bar offers
	 * to step inside.
	 */
	const skinnableParts = $derived.by<ContainerNode[]>(() => {
		const out: ContainerNode[] = [];
		const walk = (nodes: LayoutNode[]): void => {
			for (const n of nodes) {
				if (n.kind !== 'container') continue;
				if (n.bind && boundComponentSkin(n.bind.component)) out.push(n);
				else walk(n.children);
			}
		};
		if (componentDraft) walk(componentDraft.root.children);
		return out;
	});
	/**
	 * The skinnable part the author stepped inside, by node id. The canvas, outline and spawns then
	 * edit ITS children — the nodes the game draws in place of the part's coded drawing, in the
	 * part's own space. `null` (or a part this draft no longer has) = the component's root.
	 */
	let insidePartId = $state<string | null>(null);
	const insidePart = $derived(skinnableParts.find((part) => part.id === insidePartId) ?? null);
	/** The node list the editor is editing: the open part's children, else the root's. */
	const editedNodes = $derived(insidePart?.children ?? componentDraft?.root.children ?? []);
	function setEditedNodes(nodes: LayoutNode[]): void {
		if (insidePart) insidePart.children = nodes;
		else if (componentDraft) componentDraft.root.children = nodes;
	}
	function enterPart(id: string | null): void {
		insidePartId = id;
		selectedIds = [];
	}

	/** The pot pieces (instances of a component with a `lightAt` param) among the edited nodes. */
	const lightPieces = $derived.by(() => {
		void editNonce;
		const root: LayoutNode = {
			id: '_edited',
			kind: 'container',
			x: 0,
			y: 0,
			children: editedNodes,
		};
		return potPieces(
			root,
			(id) =>
				!!components.find((c) => c.id === id)?.params?.some((p) => p.key === POT_PIECE_LIGHT_PARAM),
		);
	});
	/** Number every piece's `lightAt` from its height: the lowest lights first, the top at a full pot.
	 * A piece that takes its `lightAt` from this component gets it as that param's default. */
	function setLightOrder(): void {
		if (!componentDraft) return;
		const draft = componentDraft;
		const thresholds = lightOrderThresholds(lightPieces.map((p) => p.y));
		lightPieces.forEach(({ node }, i) => {
			writeInstanceParam(draft, node, POT_PIECE_LIGHT_PARAM, thresholds[i]);
		});
		editNonce += 1;
	}

	/** The open component's ruler guides for this device layout changed (editor-only). A skinnable
	 * part's stage is the part's, not the component's, so it offers none. */
	function setComponentGuides(next: EditorGuides): void {
		const draft = componentDraft;
		if (!draft) return;
		const guides = normalizeEditorGuides({ ...draft.guides, [currentLayoutType]: next });
		if (guides) draft.guides = guides;
		else delete draft.guides;
		editNonce += 1;
	}

	/** Synthetic scene wrapping the edited node list (the draft's `root.children`, or a skinnable
	 * part's children), so the reused editor canvas/outline/properties machinery edits the sub-tree
	 * in place (the array IS that list). The exact pattern from `/editor`'s component mode. */
	const componentScene = $derived.by<Scene | undefined>(() =>
		componentDraft
			? {
					id: insidePart ? `s_part_${insidePart.id}` : 's_component',
					name: componentDraft.name,
					nodes: editedNodes,
					// Preview in the component's authoring space (default 'game' → mapped
					// through the project's MAIN box like the runtime; 'canvas' → full-window
					// overlay). This is what makes the Component Editor WYSIWYG with the game.
					space: componentDraft.space ?? 'game',
				}
			: undefined,
	);

	// ---- Outline: Lock / Isolate / Hide, drag, menu (Rive plan Phase 9a) ----
	// Hide and Isolate are editor view state (as on the Screens side): never written into a node.
	const outlineHidden = new SvelteSet<string>();
	let isolatedId = $state<string | null>(null);
	const stageHidden = $derived(effectiveHiddenIds(editedNodes, outlineHidden, isolatedId));
	$effect(() => {
		if (active) setViewHidden(stageHidden);
	});
	let revealRequest = $state<{ id: string; seq: number } | null>(null);
	let revealSeq = 0;

	function toggleOutlineHidden(id: string): void {
		if (outlineHidden.has(id)) outlineHidden.delete(id);
		else outlineHidden.add(id);
	}
	function toggleIsolate(id: string): void {
		isolatedId = isolatedId === id ? null : id;
	}
	function toggleNodeLock(id: string): void {
		const node = findById(editedNodes, id);
		if (!node) return;
		if (node.locked) delete node.locked;
		else node.locked = true;
		editNonce += 1;
	}
	function moveOutlineNode(dragId: string, overId: string, zone: DropZone): void {
		if (moveNode(editedNodes, dragId, overId, zone)) editNonce += 1;
	}
	function groupFromOutline(id: string): void {
		const groupId = genComponentId();
		if (!groupNodes(editedNodes, selectedIds.includes(id) ? selectedIds : [id], groupId)) return;
		selectedIds = [groupId];
		editNonce += 1;
	}
	function deleteFromOutline(id: string): void {
		const ids = selectedIds.includes(id) ? selectedIds : [id];
		for (const x of ids.filter((x) => !lockedInTree(editedNodes, x))) onDeleteNode(x);
	}
	/** `Tab` on the stage — the Design / Animate toggle; a historical snapshot stays in Design. */
	function toggleEditorMode(): void {
		if (animating) editorMode = 'design';
		else if (componentDraft && !isInspecting) {
			editorMode = 'animate';
			animateVisited = true;
		}
	}
	function revealInOutline(id: string): void {
		leftTab = 'outline';
		revealRequest = { id, seq: ++revealSeq };
	}

	/** The preview FRAME is the standard window (its aspect comfortably contains the
	 * project's main box at `mainScale`) — same choice the Scene Editor makes. The
	 * game-space mapping below scales the project's real main box into this window. */
	const frameSize = $derived(STANDARD_MAIN_SIZES_MAP.desktop);

	/** The project's real MAIN box (e.g. 1422×800 for Borut) — game-space component
	 * nodes are mapped through THIS box (exactly as `<MainContainer>` / the Scene
	 * Editor do), so placement matches the game instead of a neutral 1920×1080 box. */
	const projectMainSizes = $derived(data.mainSizesMap ?? STANDARD_MAIN_SIZES_MAP);

	/**
	 * Resolved params fed to the canvas preview (§13.4): the def's own param defaults
	 * (`def.param.default`) with THIS project's defaults sidecar (§13.3) layered on top, so the
	 * preview is WYSIWYG with the game the author is working on and updates live as they type in
	 * the "This game's defaults" panel. No instance override here — the Component Editor edits the
	 * def itself; an instance's per-placement overrides are the scene editor's job. Reused,
	 * Svelte-free helper from `engine-layout`. Empty when no component is open.
	 */
	const resolvedParams = $derived<Record<string, unknown>>(
		componentDraft
			? resolveComponentParams(componentDraft, undefined, $state.snapshot(projectDefaults))
			: {},
	);

	/** Param keys of the draft that drive a FONT — so the Properties panel renders their
	 * default as a font dropdown (not free text). Covers bound `style.fontFamily` params
	 * and the engine's canonical `fontFamily` key. See `fontParamKeysOf`. */
	const fontParamKeys = $derived(fontParamKeysOf(componentDraft));

	const selectedNode = $derived(
		selectedId && componentScene ? findById(componentScene.nodes, selectedId) : null,
	);

	/** Open `def` for editing. `$state.snapshot` (NOT `structuredClone`): `def` may be
	 * a reactive proxy (a `components` list entry), which `structuredClone` rejects
	 * with DataCloneError — snapshot returns a plain, detached deep copy. */
	async function openComponent(def: ComponentDef, confirmed = false): Promise<void> {
		// Switching components in the sidebar is the MOST common way to leave one, and it bypasses
		// every other guard (the navigation guard sees no navigation, `closeComponent` isn't called).
		// The defaults panel is a second, separately-saved store, so it needs asking about here.
		if (!confirmed && defaultsDirty && componentDraft?.id !== def.id) {
			const ok = await askConfirm({
				title: 'Discard the unsaved defaults?',
				message:
					'You have unsaved changes to this game’s defaults for the open component. ' +
					'Opening another component discards them.',
				confirmLabel: 'Discard and open',
				danger: true,
			});
			if (!ok) return;
		}
		componentDraft = $state.snapshot(def) as ComponentDef;
		resetDraftHistory();
		// The save precondition for this def's scope key. An entry absent from the map (a
		// never-saved draft, or a built-in with no stored object) ⇒ `null` ⇒ the first save
		// creates. A stored def carries the etag it was listed at, so a save CASes against it.
		saveState.adoptEtag(componentEtags[def.id] ?? null);
		// Re-key the edit lease onto the opened item. A never-saved draft (created via
		// `createComponent`, not yet in `components`) has no persisted key ⇒ `null` ⇒ inert until
		// its first save re-keys the lease; a stored def leases its id.
		void lease.switchDoc(components.some((c) => c.id === def.id) ? def.id : null);
		// Baseline for the unsaved-changes guard. A NEWLY CREATED component is
		// deliberately dirty from the start (`null` baseline): it exists ONLY as this
		// draft until "Save component", so leaving without saving must warn.
		savedSnapshot = components.some((c) => c.id === def.id)
			? JSON.stringify($state.snapshot(componentDraft))
			: null;
		selectedIds = [];
		insidePartId = null;
		saveStatus = null;
		leftTab = 'outline';
		// Seed this project's defaults from the page load so the panel + canvas paint without a
		// flash, then re-read for the ETag the save must CAS against (the load carries no etags).
		projectDefaults = { ...(seededDefaults[def.id] ?? {}) };
		projectDefaultsBaseline = defaultsSignature(projectDefaults);
		defaultsSave.adoptEtag(null);
		void loadProjectDefaults(def.id);
		// Reset + (re)load the version history for the newly opened component. A
		// never-saved draft (no stored def) has no history; skip the fetch.
		inspectingVersion = null;
		pickVersion = '';
		versionList = null;
		if (components.some((c) => c.id === def.id)) void loadVersionList(def);
		if (components.some((c) => c.id === def.id) && !etagKnown(componentEtags, def.id)) {
			void loadEtag(def);
		}
		onOpenedChange(def.id);
	}

	/**
	 * Read the ETag of a def this tab never got one for (one the page refreshed from the listing):
	 * without it the first save would assert a create and conflict with the def it is editing.
	 * Adopted only while that def is still open and unsaved.
	 */
	async function loadEtag(def: ComponentDef): Promise<void> {
		const openedFrom = $state.snapshot(def);
		const project =
			def.scope === 'project' ? `&project=${encodeURIComponent(data.projectKey)}` : '';
		try {
			const res = await fetch(`/api/editor/component?id=${encodeURIComponent(def.id)}${project}`);
			if (!res.ok) return;
			const body = (await res.json()) as { def?: ComponentDef; etag?: string | null };
			if (!body.def || componentDraft?.id !== def.id) return;
			const etag = body.etag ?? null;
			const action = etagAdoption({
				openedFrom,
				stored: body.def,
				dirty: draftDirty,
				blocked:
					saveState.busy ||
					saveState.status === 'conflict' ||
					saveState.etag !== null ||
					writesBlocked ||
					isInspecting,
			});
			if (action === 'keep') return;
			if (action === 'reseed') {
				const stored = body.def;
				componentDraft = structuredClone(stored);
				resetDraftHistory();
				savedSnapshot = JSON.stringify(componentDraft);
				components = components.map((c) => (c.id === stored.id ? stored : c));
				// Their version is a different tree: nothing selected or stepped into survives it.
				selectedIds = [];
				insidePartId = null;
				editNonce += 1;
				void loadVersionList(stored);
			}
			componentEtags = { ...componentEtags, [def.id]: etag };
			saveState.adoptEtag(etag);
		} catch {
			/* the save's own conflict path still covers it */
		}
	}

	/**
	 * Fetch the retained version history for `def` (read-only, §8.9 v2). Populates
	 * `versionList` so the top-bar browser can list every `<id>.v<N>.json` snapshot and
	 * mark the latest. Never mutates anything; a failure just leaves the browser empty.
	 */
	async function loadVersionList(def: ComponentDef): Promise<void> {
		versionBusy = true;
		try {
			const params = new URLSearchParams({ id: def.id, list: 'versions', scope: def.scope });
			if (def.scope === 'project') params.set('project', data.projectKey);
			const res = await fetch(`/api/editor/component?${params.toString()}`);
			if (!res.ok) {
				versionList = null;
				return;
			}
			versionList = (await res.json()) as { versions: number[]; latest: number | undefined };
		} catch {
			versionList = null;
		} finally {
			versionBusy = false;
		}
	}

	/**
	 * Load a historical version of the open component into the canvas for INSPECTION
	 * (§8.9 v2 version browser). Non-destructive: it GETs the immutable `<id>.v<N>.json`
	 * snapshot, swaps it into `componentDraft` read-only, and sets `inspectingVersion`
	 * so Save/Promote/editing are blocked and a banner shows. It does NOT overwrite the
	 * stored latest and does NOT become the next save — "Back to latest" restores the
	 * editable current def. A prior unsaved edit is confirmed away first (returning to
	 * latest after inspecting reloads the stored latest, so the edit would be lost).
	 */
	async function inspectVersion(version: number): Promise<void> {
		if (!componentDraft || versionBusy) return;
		// Only warn about losing edits when we're leaving an EDITABLE (latest) draft with
		// unsaved changes — inspecting one snapshot then another discards nothing of value.
		if (!isInspecting && (draftDirty || defaultsDirty)) {
			const ok = await askConfirm({
				title: 'Discard your unsaved edits?',
				message:
					'Inspecting an older version replaces the canvas with that read-only snapshot — ' +
					'your unsaved edits to the current version will be lost.',
				confirmLabel: 'Discard and inspect',
				danger: true,
			});
			if (!ok) return;
		}
		// Inspecting HIDES the defaults panel (its label gates on `!isInspecting`), and the
		// "Save for this game" button lives inside it — so dirty defaults carried in would be
		// unsavable AND unreachable, with only the leave-guards left nagging. The confirm above
		// covers them, so drop them back to the last loaded values here.
		if (!isInspecting && defaultsDirty) {
			projectDefaults = { ...(seededDefaults[componentDraft.id] ?? {}) };
			projectDefaultsBaseline = defaultsSignature(projectDefaults);
		}
		versionBusy = true;
		saveStatus = null;
		try {
			const params = new URLSearchParams({ id: componentDraft.id, version: String(version) });
			if (componentDraft.scope === 'project') params.set('project', data.projectKey);
			const res = await fetch(`/api/editor/component?${params.toString()}`);
			if (!res.ok) {
				saveStatus = { kind: 'error', message: `Version ${version} not available` };
				return;
			}
			const def = (await res.json()) as ComponentDef;
			componentDraft = def;
			inspectingVersion = version;
			selectedIds = [];
			insidePartId = null;
			// Baseline = this snapshot, so the read-only draft never reads as "dirty".
			savedSnapshot = JSON.stringify(def);
		} catch (e) {
			saveStatus = {
				kind: 'error',
				message: e instanceof Error ? e.message : `Failed to load version ${version}`,
			};
		} finally {
			versionBusy = false;
		}
	}

	/**
	 * Leave inspection: reload the EDITABLE latest def from the local list (the source of
	 * truth the sidebar holds) back into the canvas. Purely a UI restore — nothing was
	 * written while inspecting, so there is nothing to undo.
	 */
	function backToLatest(): void {
		if (!componentDraft) return;
		const latest = components.find((c) => c.id === componentDraft?.id);
		if (!latest) {
			inspectingVersion = null;
			return;
		}
		componentDraft = $state.snapshot(latest) as ComponentDef;
		resetDraftHistory();
		// Restore the editable latest's precondition — inspecting a snapshot never changed it.
		saveState.adoptEtag(componentEtags[latest.id] ?? null);
		savedSnapshot = JSON.stringify($state.snapshot(componentDraft));
		inspectingVersion = null;
		pickVersion = '';
		selectedIds = [];
		insidePartId = null;
		saveStatus = null;
	}

	/** JSON of the draft as last saved/opened — `null` = never persisted. */
	let savedSnapshot = $state<string | null>(null);
	/** True when the open draft has edits (or was never saved at all). */
	const draftDirty = $derived(
		componentDraft !== null && JSON.stringify($state.snapshot(componentDraft)) !== savedSnapshot,
	);
	/** Unsaved work of EITHER store — the draft def, or this game's defaults sidecar (its own
	 * save, so it needs its own place in every leave guard). */
	const unsavedWork = $derived(draftDirty || defaultsDirty);
	// Unsaved work is ONLY in memory — ask before a tool-bar switch, Back, a reload or a tab close
	// discards the draft and the defaults.
	guardUnsavedWork(
		() => {
			if (!unsavedWork) return null;
			const what = draftDirty
				? defaultsDirty
					? 'this component and this game’s defaults for it'
					: 'this component'
				: 'this game’s defaults for this component';
			return {
				title: `You have unsaved changes to ${what}`,
				message: 'Leaving this page discards them.',
				confirmLabel: 'Leave anyway',
				danger: true,
			};
		},
		// A link to `/editor` itself is cancelled by the page and applied in place, where closing
		// the component asks; asking here too would ask twice.
		isEditorSelfNavigation,
	);

	let newName = $state('');
	let newCategory = $state<ComponentCategory>('overlay');
	/** What the new component starts as: a blank shell, or a from-scratch BUTTON —
	 * same blank root (the author drops their own art), but pre-declared with the
	 * `action` param. That single param is the whole button contract: a placed
	 * instance picks its action from the registered-action dropdown, and the engine
	 * provides the hit surface for an action-bound def with no coded part (§18.4) —
	 * the authored art becomes clickable with zero extra wiring. */
	/**
	 * The built-ins a create type copies for this project (fresh node ids, project scope): the
	 * Free-Spin Counter, and the Hold and Win parts a game skins with its own nodes (12c) without
	 * changing the shared built-in every other project draws.
	 */
	const COPY_TYPES = {
		counter: FREE_SPIN_COUNTER_DEF,
		pot: POT_METER_DEF,
		respin: RESPIN_COUNTER_DEF,
		jackpotTile: JACKPOT_TILE_DEF,
		jackpotBar: JACKPOT_BAR_DEF,
		totalWinBar: TOTAL_WIN_BAR_DEF,
		lettersStrip: LETTERS_STRIP_DEF,
		letterTile: LETTER_TILE_DEF,
		wheel: WHEEL_DEF,
		respinCells: RESPIN_CELLS_DEF,
		cellTile: CELL_TILE_DEF,
		lineOverlay: LINE_OVERLAY_DEF,
	} satisfies Record<string, ComponentDef>;
	type CopyType = keyof typeof COPY_TYPES;
	const isCopyType = (type: string): type is CopyType => type in COPY_TYPES;
	let newType = $state<'blank' | 'button' | 'readout' | CopyType>('blank');

	/**
	 * Create a component + open it. `blank` = empty root; `button` = empty root pre-wired
	 * with the `action` param; `readout` = empty root pre-wired with the value-feed
	 * CONTRACT only — the `source` selector, the engine-fed `value`, and the `countUp`
	 * toggle. The engine feeds ANY component carrying a `source`+`value` pair (it keys on
	 * the source NAME, not the component id), so the author just drops their own art + text
	 * on the empty root and binds a text node's `text` to `value`. No coded parts to delete.
	 */
	function createComponent(): void {
		const name = newName.trim();
		if (!name || duplicating) return;
		let def: ComponentDef;
		if (newType === 'readout') {
			// Reuse the built-in's exact `source` (with its options) + engine `value` +
			// `countUp` params; drop the coded-part style params (the author styles their
			// own text) and ship an empty root.
			const keep = new Set(['source', 'value', 'countUp']);
			const params = (structuredClone(HUD_READOUT_DEF).params ?? []).filter((p) => keep.has(p.key));
			const root: ContainerNode = {
				id: genComponentId() + '_root',
				kind: 'container',
				x: 0,
				y: 0,
				children: [],
			};
			def = {
				id: genComponentId(),
				name,
				version: 1,
				scope: 'project',
				category: 'ui',
				root,
				params,
			};
		} else if (isCopyType(newType)) {
			// Project-scoped clone of a built-in (`COPY_TYPES`), fresh node ids so two copies never
			// collide. The Free-Spin Counter: the full frame + "FREE SPIN" caption + "X OF Y" value
			// structure, pre-wired with `source` (the engine value feed) + the engine-fed string
			// `value` + `visibleSource` + `label` + font/fill params, so the author only swaps the
			// art + text. A Hold and Win part keeps its coded part and params.
			const clone = structuredClone(COPY_TYPES[newType]);
			const root = clone.root;
			const reid = (n: LayoutNode): void => {
				n.id = genComponentId();
				if (n.kind === 'container') n.children.forEach(reid);
			};
			root.children.forEach(reid);
			root.id = genComponentId() + '_root';
			def = {
				id: genComponentId(),
				name,
				version: 1,
				scope: 'project',
				category: 'ui',
				root,
				params: clone.params,
				// A pot hears only its own meter's signals, a jackpot tile its own tier's (Phase 12a),
				// and a part-backed def stands for its coded part (12c), so the copy does too.
				...(clone.signalScope
					? { signalScope: clone.signalScope, signalScopeKind: clone.signalScopeKind }
					: {}),
				...(clone.standsFor ? { standsFor: clone.standsFor } : {}),
			};
		} else {
			const root: ContainerNode = {
				id: genComponentId() + '_root',
				kind: 'container',
				x: 0,
				y: 0,
				children: [],
			};
			def = {
				id: genComponentId(),
				name,
				version: 1,
				scope: 'project',
				category: newType === 'button' ? 'ui' : newCategory,
				root,
			};
			if (newType === 'button') {
				def.params = [{ key: 'action', kind: 'string', options: ENGINE_ACTION_CATALOG }];
			}
		}
		void openComponent(def);
		newName = '';
	}

	/** Close the open component, back to the sidebar home. Confirms first when the draft OR this
	 * game's defaults have unsaved edits (a never-saved component would vanish entirely; the
	 * defaults sidecar is a separate save, so a dirty panel must be warned about too). */
	async function closeComponent(confirmed = false): Promise<boolean> {
		if (!confirmed && duplicating) return false;
		if (!confirmed && !(await confirmLeaveDraft('Discard and close'))) return false;
		componentDraft = null;
		resetDraftHistory();
		trail = [];
		savedSnapshot = null;
		projectDefaults = {};
		projectDefaultsBaseline = defaultsSignature({});
		defaultsSave.adoptEtag(null);
		selectedIds = [];
		insidePartId = null;
		saveStatus = null;
		inspectingVersion = null;
		pickVersion = '';
		versionList = null;
		// No component open ⇒ nothing to lease; release + go inert.
		void lease.switchDoc(null);
		onOpenedChange(null);
		return true;
	}

	/** Ask before the open draft or this game's defaults are discarded; true = go ahead. */
	async function confirmLeaveDraft(confirmLabel: string): Promise<boolean> {
		if (!draftDirty && !defaultsDirty) return true;
		return askConfirm({
			title:
				draftDirty && savedSnapshot === null
					? 'This component has never been saved'
					: draftDirty
						? 'Discard the unsaved changes to this component?'
						: 'Discard the unsaved changes to this game’s defaults for this component?',
			message: draftDirty && savedSnapshot === null ? 'Leaving discards it entirely.' : undefined,
			confirmLabel,
			danger: true,
		});
	}

	// ---- Animate mode: the open component's timelines (Rive plan Phase 4) ----------------------
	/** Design edits the def; Animate keys its nodes on a Timeline the placed instances play. */
	let editorMode = $state<'design' | 'animate'>('design');
	/** A historical snapshot is read-only, and so is everything keyed against it. */
	const animating = $derived(editorMode === 'animate' && !!componentDraft && !isInspecting);
	/** The Outline may change the def: not a historical snapshot, and not Animate (the stage keys there). */
	const treeEditable = $derived(!!componentDraft && !isInspecting && !animating);
	/** The Timeline panel mounts on the first visit to Animate and then stays (hidden in Design, and
	 *  across components), so leaving Animate or the component never drops an unsaved timeline — the
	 *  panel saves it when the host changes, as on a screen. */
	let animateVisited = $state(false);
	/** Animate's two panels, Rive-style tabs: the Timeline, or the State Machine (Phase 5b). */
	let animateTab = $state<'timeline' | 'stateMachine'>('timeline');

	// ---------- undo / redo ----------
	// Every change to the open draft is a step, wherever it was made (stage, Outline, Properties,
	// the bar, the State machine): the draft is watched, not each edit. A save or a rename is not a
	// step, and a step never carries a name or a version (`componentDraftHistory.ts`).
	const draftHistory = new ComponentDraftHistory();
	/** Bumped whenever the history changes: its stacks are not reactive. */
	let historyRev = $state(0);
	const draftEditJson = $derived(
		componentDraft ? editJsonOf($state.snapshot(componentDraft) as ComponentDef) : null,
	);
	/** The Timeline tab keys a timeline, which is not the draft, and a stage drag there moves the
	 *  draft's nodes only until it lets go: nothing is recorded or stepped while it is shown. */
	const historyHeld = $derived(animating && animateTab === 'timeline');
	const historyUsable = $derived(
		!!componentDraft && !isInspecting && !historyHeld && !lease.readOnly && !saveState.busy,
	);
	const canUndo = $derived(historyRev >= 0 && historyUsable && draftHistory.canUndo);
	const canRedo = $derived(historyRev >= 0 && historyUsable && draftHistory.canRedo);
	$effect(() => {
		const json = draftEditJson;
		const skip = isInspecting || historyHeld;
		untrack(() => {
			if (json === null || skip) return;
			draftHistory.record(json);
			historyRev += 1;
		});
	});
	/** A different draft is on the stage (opened, reloaded, back from a version): no steps yet. */
	function resetDraftHistory(): void {
		draftHistory.reset(componentDraft ? ($state.snapshot(componentDraft) as ComponentDef) : null);
		historyRev += 1;
	}
	function stepDraft(direction: 'undo' | 'redo'): void {
		if (!componentDraft || !historyUsable) return;
		const live = $state.snapshot(componentDraft) as ComponentDef;
		// An edit not yet seen by the watcher is the newest step, not one to lose.
		draftHistory.record(editJsonOf(live));
		const next = direction === 'undo' ? draftHistory.undo(live) : draftHistory.redo(live);
		historyRev += 1;
		if (!next) return;
		componentDraft = next;
		// What the step removed can be neither selected nor stepped into.
		const kept = selectedIds.filter((id) => findById(next.root.children, id) !== null);
		if (kept.length !== selectedIds.length) selectedIds = kept;
		if (insidePartId !== null && findById(next.root.children, insidePartId) === null) {
			insidePartId = null;
		}
		saveStatus = null;
		editNonce += 1;
	}
	function undoDraft(): void {
		stepDraft('undo');
	}
	function redoDraft(): void {
		stepDraft('redo');
	}
	// ---------- clipboard: copy / cut / paste / duplicate ----------
	// Kept while another component is opened, so nodes also move between components. Apart from the
	// Screens side's own clipboard. Each action is one undo step (the draft is watched).
	let clipboard: NodeClipboard | null = null;
	const clipboardWritable = $derived(treeEditable && !lease.readOnly);

	function copySelection(ids: string[] = selectedIds, cut = false): boolean {
		if (!componentDraft || animating) return false;
		const copied = copyNodes(componentDraft, editedNodes, ids, {
			cut,
			projectDefaults: $state.snapshot(projectDefaults),
		});
		if (!copied) return false;
		clipboard = copied;
		return true;
	}
	/** Cut takes what Delete would: a locked node stays, and is not copied. */
	function cutSelection(): boolean {
		if (!clipboardWritable) return false;
		const ids = topLevelSelected(editedNodes, selectedIds)
			.map((n) => n.id)
			.filter((id) => !lockedInTree(editedNodes, id));
		if (!copySelection(ids, true)) return false;
		for (const id of ids) onDeleteNode(id);
		return true;
	}
	function insertCopies(clip: NodeClipboard, beside: (sourceId: string) => string | null): boolean {
		if (!componentDraft || !clipboardWritable) return false;
		const placeable = new Set(placeableComponents(components, componentDraft.id).map((c) => c.id));
		const looping = collectComponentIds(clip.nodes).find(
			(id) => id === componentDraft?.id || (componentMap.has(id) && !placeable.has(id)),
		);
		if (looping) {
			const name = componentMap.get(looping)?.name ?? looping;
			saveStatus = {
				kind: 'error',
				message: `Can't paste "${name}" here: a component can't contain itself`,
			};
			return true;
		}
		const { ids, addedParams, missing } = pasteNodes(componentDraft, editedNodes, clip, beside);
		selectedIds = ids;
		editNonce += 1;
		const added = addedParams.length ? `Pasted with its params: ${addedParams.join(', ')}` : '';
		if (missing.length) {
			saveStatus = {
				kind: 'error',
				message: `${added || 'Pasted'}. This component has no input or event named ${missing.join(', ')}: add it, or fix the ⚠ rows`,
			};
		} else saveStatus = added ? { kind: 'ok', message: added } : null;
		return true;
	}
	function pasteClipboard(): boolean {
		return clipboard ? insertCopies(clipboard, () => selectedId) : false;
	}
	/** Each copy goes right above its own original; the clipboard is left alone. */
	function duplicateSelection(): boolean {
		if (!componentDraft) return false;
		const copied = copyNodes(componentDraft, editedNodes, selectedIds);
		return copied ? insertCopies(copied, (sourceId) => sourceId) : false;
	}
	/** Ctrl/⌘+C, X, V and D, as on the Screens side. */
	function onClipboardKeyDown(e: KeyboardEvent): void {
		if (!active || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
		if (isTypingTarget(e.target) || dialogQueue.current || defaultsHistoryOpen) return;
		const actions: Record<string, () => boolean> = {
			c: () => copySelection(),
			x: cutSelection,
			v: pasteClipboard,
			d: duplicateSelection,
		};
		const key = e.key.toLowerCase();
		if (Object.hasOwn(actions, key) && actions[key]()) e.preventDefault();
	}

	/** Ctrl/⌘+Z, Ctrl/⌘+Shift+Z and Ctrl+Y. A text field keeps its own undo. */
	function onHistoryKeyDown(e: KeyboardEvent): void {
		if (!active || !(e.ctrlKey || e.metaKey) || e.altKey || isTypingTarget(e.target)) return;
		if (dialogQueue.current || defaultsHistoryOpen) return;
		const key = e.key.toLowerCase();
		const redo = (key === 'z' && e.shiftKey) || (key === 'y' && !e.shiftKey);
		if (!redo && !(key === 'z' && !e.shiftKey)) return;
		if (!componentDraft || isInspecting || historyHeld) return;
		e.preventDefault();
		stepDraft(redo ? 'redo' : 'undo');
	}

	// ---------- Copy of: the built-in the open component follows ----------
	const copyOfBuiltins = BUILTIN_COMPONENTS.map((b) => ({ id: b.id, name: b.name })).sort((a, b) =>
		a.name.localeCompare(b.name),
	);
	/** A project component under its own id: one under a built-in's id already follows it. */
	const copyOfShown = $derived(
		componentDraft?.scope === 'project' &&
			!BUILTIN_COMPONENTS.some((b) => b.id === componentDraft?.id),
	);
	/** The built-in a link-less copy looks copied from, and how many options following it adds. */
	const copyOfGuess = $derived.by(() => {
		if (!componentDraft || !copyOfShown) return null;
		const builtin = guessCopiedFrom(componentDraft);
		if (!builtin) return null;
		return {
			id: builtin.id,
			name: builtin.name,
			added: copyNewParamKeys(componentDraft, builtin).length,
		};
	});
	/**
	 * Follow the built-in `id` (`null` = stop following): the link goes on the draft, with the
	 * options that built-in has gained since the copy, as one undoable edit that Save component
	 * stores. Stopping keeps what was already added.
	 */
	function setCopyOf(id: string | null): void {
		if (!componentDraft || !copyOfShown || !treeEditable || lease.readOnly || writesBlocked) return;
		const draft = $state.snapshot(componentDraft) as ComponentDef;
		if (id === null) {
			if (!draft.copiedFrom) return;
			delete draft.copiedFrom;
			componentDraft = draft;
			saveStatus = null;
		} else {
			const builtin = BUILTIN_COMPONENTS.find((b) => b.id === id);
			if (!builtin || draft.copiedFrom?.id === id) return;
			const added = copyNewParamKeys(draft, builtin).length;
			componentDraft = followBuiltin(draft, builtin);
			saveStatus = {
				kind: 'ok',
				message:
					`Following ${builtin.name}` +
					(added ? ` · ${added} new option${added === 1 ? '' : 's'}` : '') +
					' — Save component to keep it',
			};
		}
		editNonce += 1;
	}

	/**
	 * Make the version being inspected the open, editable draft. Nothing is written: the draft
	 * reads as unsaved against the latest, and Save stores it as a NEW version on top, so every
	 * version in between stays in the list. One undo step takes the latest back.
	 */
	function restoreInspectedVersion(): void {
		if (!componentDraft || inspectingVersion === null || lease.readOnly) return;
		const latest = components.find((c) => c.id === componentDraft?.id);
		if (!latest) return;
		const version = inspectingVersion;
		const latestDef = $state.snapshot(latest) as ComponentDef;
		const restored = withManagedFields($state.snapshot(componentDraft) as ComponentDef, latestDef);
		draftHistory.reset(latestDef);
		draftHistory.recordStep(editJsonOf(restored));
		historyRev += 1;
		componentDraft = restored;
		saveState.adoptEtag(componentEtags[latest.id] ?? null);
		savedSnapshot = JSON.stringify(latestDef);
		inspectingVersion = null;
		pickVersion = '';
		selectedIds = [];
		insidePartId = null;
		editNonce += 1;
		saveStatus = draftDirty
			? { kind: 'ok', message: `v${version} is on the stage — Save component to keep it` }
			: { kind: 'ok', message: `v${version} is the same as the latest` };
	}
	/** A prop's view on the stage (`EditorPropStage`), its collider over it and the stand-in:
	 *  editor view state, never saved. */
	let propView = $state(true);
	let propCollider = $state(true);
	let propStandIn = $state(false);
	const isProp = $derived(!!componentDraft?.prop);
	/** The prop view shows in Design, and beside the State machine tab (the stand-in drives its
	 *  preview); the Timeline keys nodes on the node canvas. */
	const propStageShown = $derived(
		isProp && propView && (!animating || animateTab === 'stateMachine'),
	);
	/** The stand-in moved: what it does to the prop's inputs reaches the State machine preview. */
	function onPropStandIn(occupied: number, fired: string[]): void {
		stateMachinePanel?.previewProp(occupied, fired);
	}
	/** The Outline's band chip per node, on a prop. */
	const outlineBandOf = $derived.by(() => {
		void editNonce;
		const def = componentDraft;
		return def?.prop ? (id: string) => propBandOf(def.root, id) : undefined;
	});
	/** The State Machine panel: the stage's pointer drives its listener preview (Phase 6b). */
	let stateMachinePanel = $state<ReturnType<typeof EditorStateMachinePanel>>();
	/** A state card asked for its timeline: the Timeline tab opens it. */
	let timelineOpenRequest = $state<{ id: string; nonce: number } | undefined>(undefined);
	function openTimelineFromStateMachine(id: string): void {
		animateTab = 'timeline';
		timelineOpenRequest = { id, nonce: (timelineOpenRequest?.nonce ?? 0) + 1 };
	}
	/** The host the panel animates: the open component, kept after it closes so the panel can still
	 *  save what it holds. */
	let timelineScene = $state<Scene | undefined>(undefined);
	let timelineComponent = $state<
		| {
				id: string;
				name: string;
				signals: string[];
				events: string[];
				others: { id: string; name: string; nodes: LayoutNode[] }[];
		  }
		| undefined
	>(undefined);
	$effect(() => {
		if (!componentDraft || !componentScene) return;
		const draftId = componentDraft.id;
		// The WHOLE def, even while editing inside a skinnable part: the game resolves a timeline's
		// node names across all of `root`, so naming and duplicate checks must too.
		timelineScene = {
			id: 's_component',
			name: componentDraft.name,
			nodes: componentDraft.root.children,
			space: componentDraft.space ?? 'game',
		};
		timelineComponent = {
			id: draftId,
			name: componentDraft.name,
			signals: componentTimelineSignals(componentDraft),
			events: (componentDraft.events ?? []).map((e) => e.id),
			others: components
				.filter((c) => c.id !== draftId)
				.map((c) => ({ id: c.id, name: c.name, nodes: c.root.children })),
		};
	});

	// ---- Edit in place: the breadcrumb of nested defs (Rive plan Phase 4) ----------------------
	/** The screen the author came from (the breadcrumb's first crumb), or null from the list. */
	let rootLabel = $state<string | null>(null);
	/** Ids of the defs enclosing the open one, outermost first: `Win banner › Coin` is `['win…']`
	 * while Coin is open. Empty for a component opened at the top. */
	let trail = $state<string[]>([]);
	let navStatus = $state<string | null>(null);

	/** Open `def` at a breadcrumb position, asking first about unsaved work. */
	async function navigateTo(
		def: ComponentDef,
		nextTrail: string[],
		nextRoot: string | null,
	): Promise<boolean> {
		// A duplicate in flight opens its copy itself.
		if (duplicating) {
			navStatus = 'Duplicating a component… try again in a moment.';
			return false;
		}
		navStatus = null;
		if (componentDraft?.id === def.id && !isInspecting) {
			// Already open: only where it sits in the breadcrumb changes, never its draft.
			trail = nextTrail;
			rootLabel = nextRoot;
			return true;
		}
		if (!(await confirmLeaveDraft('Discard and open'))) return false;
		trail = nextTrail;
		rootLabel = nextRoot;
		await openComponent(def, true);
		return true;
	}

	/** Double-click on a placed instance inside the open def: open ITS def in place. */
	async function enterInstance(node: ComponentInstanceNode): Promise<void> {
		if (!componentDraft || insidePart) return;
		const def = componentMap.get(node.componentId);
		if (!def) {
			navStatus = `Component "${node.componentId}" is not in this project.`;
			return;
		}
		if (!canEnterNested(trail.length)) {
			navStatus = `The game draws components ${MAX_COMPONENT_DEPTH} levels deep at most, so ${def.name} is not opened here. Open it from the list instead.`;
			return;
		}
		await navigateTo(def, [...trail, componentDraft.id], rootLabel);
	}

	/** Go to breadcrumb position `depth` (0 = the outermost def in the trail). */
	async function goToCrumb(depth: number): Promise<void> {
		const id = trail[depth];
		const def = id ? componentMap.get(id) : undefined;
		if (def) await navigateTo(def, trail.slice(0, depth), rootLabel);
	}

	/** Leave the components side entirely, back to the screen the author came from. */
	async function exitToScreens(): Promise<void> {
		if (duplicating) return;
		if (componentDraft && !(await closeComponent())) return;
		rootLabel = null;
		onExit();
	}

	/** Up one level: out of a skinnable part, out of a nested def, out of the component. */
	async function goUp(): Promise<void> {
		if (insidePart) enterPart(null);
		else if (trail.length > 0) await goToCrumb(trail.length - 1);
		else if (componentDraft && rootLabel === null) await closeComponent();
		else await exitToScreens();
	}

	/** Esc goes up a level. Runs in the capture phase, before the canvas's own Escape (which
	 * clears a selection), so a press that clears a selection never also leaves the level. */
	function onKeyDownCapture(e: KeyboardEvent): void {
		if (!active || e.key !== 'Escape' || isTypingTarget(e.target)) return;
		if (dialogQueue.current || defaultsHistoryOpen || selectedIds.length > 0) return;
		// An open popover answers Escape itself: a frame list in THIS side (one left open on the
		// hidden Screens side does not count), or a colour picker, which `ColorField` portals onto
		// <body> wherever it was opened from (and closes on any click elsewhere).
		if (workspaceEl?.querySelector('[data-esc-owner]')) return;
		if (document.querySelector('body > [data-esc-owner]')) return;
		e.preventDefault();
		void goUp();
	}

	let workspaceEl = $state<HTMLDivElement | undefined>(undefined);
	let handledRequest = -1;
	$effect(() => {
		const request = openRequest;
		if (!request || request.seq === handledRequest) return;
		handledRequest = request.seq;
		untrack(() => void handleOpenRequest(request));
	});

	async function handleOpenRequest(request: ComponentOpenRequest): Promise<void> {
		if (request.def) {
			// The page just created it: its ETag is the save precondition, whether or not the def
			// already reached this list.
			const created = request.def;
			if (!components.some((c) => c.id === created.id)) components = [...components, created];
			componentEtags = { ...componentEtags, [created.id]: request.etag ?? null };
		}
		if (request.exit) {
			await exitToScreens();
			return;
		}
		if (request.id === null) {
			if (componentDraft && !(await closeComponent())) return;
			rootLabel = request.rootLabel;
			return;
		}
		const def = components.find((c) => c.id === request.id);
		if (!def) {
			navStatus = `Component "${request.id}" is not in this project.`;
			return;
		}
		await navigateTo(def, [], request.rootLabel);
	}

	$effect(() => {
		onComponentsChange($state.snapshot(components) as ComponentDef[], { ...componentEtags });
	});

	/**
	 * Delete a component from R2 + the local list (with a confirm). Stops the row's
	 * open-on-click from also firing. Closes the draft if the deleted one was open.
	 *
	 * Conditional on the version this list holds (`baseEtag`), like a save: when someone saved the
	 * component since, the server answers a 409 `conflict` and the author decides. `force` is that
	 * decision.
	 */
	async function deleteComponentDef(e: MouseEvent, def: ComponentDef): Promise<void> {
		e.stopPropagation();
		if (writesBlocked || duplicating || renaming) return;
		const ok = await askConfirm({
			title: `Delete component "${def.name}"?`,
			message: 'Every version of it goes with it. This cannot be undone.',
			confirmLabel: 'Delete component',
			danger: true,
			requireText: def.name,
		});
		if (!ok) return;
		navStatus = null;
		const send = (guard: { baseEtag: string } | { force: '1' }) => {
			const params = new URLSearchParams({ id: def.id, scope: def.scope, ...guard });
			if (def.scope === 'project') params.set('project', data.projectKey);
			return fetch(`/api/editor/component?${params.toString()}`, { method: 'DELETE' });
		};
		const failure = async (res: Response): Promise<{ error?: string; message?: string }> =>
			(await res.json().catch(() => ({}))) as { error?: string; message?: string };
		// The typed-name confirm above already guards a delete with no version to compare against.
		const etag = componentEtags[def.id];
		let res = await send(etag ? { baseEtag: etag } : { force: '1' });
		if (res.status === 409) {
			const out = await failure(res);
			const msg = out.message ?? 'Someone saved this component after your list loaded.';
			if (out.error !== 'conflict') {
				navStatus = `Could not delete "${def.name}": ${msg}`;
				return;
			}
			const anyway = await askConfirm({
				title: `Delete component "${def.name}" anyway?`,
				message: `${msg}\n\nDeleting now removes their newer version too.`,
				confirmLabel: 'Delete anyway',
				danger: true,
			});
			if (!anyway) return;
			res = await send({ force: '1' });
		}
		if (!res.ok) {
			const reason = (await failure(res)).message ?? `HTTP ${res.status}`;
			navStatus = `Could not delete "${def.name}": ${reason}`;
			return;
		}
		components = components.filter((c) => c.id !== def.id);
		if (componentDraft?.id === def.id) await closeComponent();
	}

	let duplicating = $state(false);
	/** What leaving the open component would discard, to tell whether it changed since asked. */
	const leaveSignature = (): string =>
		`${JSON.stringify($state.snapshot(componentDraft))}|${defaultsSignature($state.snapshot(projectDefaults))}`;
	/**
	 * ⧉ Duplicate: a new project component copied from `def` as this project shows it (its own
	 * copy, else the shared one, else the built-in, at its latest version), with its timelines and
	 * this game's defaults (`duplicateComponent`), created and opened. Every write is create-only
	 * (`writeComponentDuplicate`); the list is held still while it runs.
	 */
	async function duplicateComponentDef(e: MouseEvent, def: ComponentDef): Promise<void> {
		e.stopPropagation();
		if (writesBlocked || busy || duplicating || renaming || !data.projectKey) return;
		if (!(await confirmLeaveDraft('Discard and duplicate'))) return;
		let asked = leaveSignature();
		navStatus = null;
		duplicating = true;
		try {
			const read = await fetch(
				`/api/editor/component?id=${encodeURIComponent(def.id)}&project=${encodeURIComponent(data.projectKey)}`,
			);
			const source = read.ok ? ((await read.json()) as { def?: ComponentDef }).def : undefined;
			if (!source) {
				navStatus = `Could not read "${def.name}" (${read.status}).`;
				return;
			}
			const listed: { id: string; host?: CinematicHost }[] = [];
			const projectDocs = await componentTimelineDocs(source.id, listed);
			// A listed timeline that read back empty would leave a state playing the source's.
			if (componentTimelinesOf(listed, source.id).length !== projectDocs.length) {
				navStatus = `Could not read every timeline of "${def.name}". Try again.`;
				return;
			}
			const defaults = await fetch(
				`/api/editor/component-defaults?${new URLSearchParams({ project: data.projectKey, id: source.id })}`,
			);
			if (!defaults.ok) {
				navStatus = `Could not read this game’s defaults for "${def.name}" (${defaults.status}).`;
				return;
			}
			let id = genComponentId();
			while (components.some((c) => c.id === id)) id = genComponentId();
			const copy = duplicateComponent(source, {
				id,
				name: duplicateComponentName(
					source.name,
					components.map((c) => c.name),
				),
				mintNodeId: genComponentId,
				timelines: componentOwnTimelines(source.id, BUILTIN_LIBRARY_TIMELINES, projectDocs),
				takenTimelineIds: [...listed, ...BUILTIN_LIBRARY_TIMELINES].map((d) => d.id),
				projectDefaults: ((await defaults.json()) as { params?: Record<string, unknown> }).params,
			});
			// Edited while the reads ran: what opening the copy discards is no longer what was asked.
			if (
				unsavedWork &&
				leaveSignature() !== asked &&
				!(await confirmLeaveDraft('Discard and duplicate'))
			) {
				return;
			}
			asked = leaveSignature();
			const cinematic = (path: string, body: Record<string, unknown>) =>
				fetch(`/api/cinematics/${path}`, {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({ ...body, projectKey: data.projectKey }),
				});
			const problem = await writeComponentDuplicate(copy, {
				createTimeline: async (doc) => {
					const res = await cinematic('save', { doc, baseEtag: null });
					return res.ok ? null : componentSaveError(res);
				},
				deleteTimeline: async (timeline) => (await cinematic('delete', { id: timeline })).ok,
				saveDef: async (copyDef) => {
					// Edited while the timelines were written: opening the copy would discard that.
					if (leaveSignature() !== asked && unsavedWork) {
						return {
							refused: 'the open component changed while copying. Save it, then try again.',
						};
					}
					trail = [];
					rootLabel = null;
					await openComponent(copyDef, true);
					// Not `saveComponent`: its conflict answer stacks on top, and a copy only creates.
					await saveState.save({ force: false });
					// The save records the server's ETag the moment it answers, even when the tab moved on.
					if (componentEtags[copyDef.id] !== undefined) return 'saved';
					const stored = await fetch(
						`/api/editor/component?id=${encodeURIComponent(copyDef.id)}&project=${encodeURIComponent(data.projectKey)}`,
					).catch(() => null);
					if (stored?.status !== 404) return 'unknown';
					const refused = saveState.message || 'the save failed.';
					if (componentDraft?.id === copyDef.id) await closeComponent(true);
					return { refused };
				},
			});
			if (problem) navStatus = problem;
			else saveStatus = { kind: 'ok', message: `Duplicated from "${source.name}"` };
		} catch (err) {
			navStatus = `Could not duplicate "${def.name}": ${err instanceof Error ? err.message : String(err)}`;
		} finally {
			duplicating = false;
		}
	}

	let renaming = $state(false);
	/**
	 * ✎ Rename one of the project's own components (`writeComponentRename`): only its `name`
	 * changes, through the conditional component save, so its id, version and every reference stay.
	 * The open draft takes the new name and keeps any unsaved edits, which stay unsaved; it adopts
	 * the new ETag only when it was based on the object the rename read, else its next save still
	 * conflicts as it would have.
	 */
	async function renameComponentDef(e: MouseEvent, def: ComponentDef): Promise<void> {
		e.stopPropagation();
		if (writesBlocked || busy || duplicating || renaming || !data.projectKey) return;
		if (!canRenameComponent(def) || (componentDraft?.id === def.id && lease.readOnly)) return;
		// Open, but its ETag is still being read (`loadEtag`): that read would land on top.
		if (componentDraft?.id === def.id && !isInspecting && saveState.etag === null) {
			navStatus = 'This component is still loading. Try again in a moment.';
			return;
		}
		let name: string | null = def.name;
		let message: string | undefined;
		for (;;) {
			name = await askText({
				title: `Rename "${def.name}"`,
				message,
				label: 'Name',
				value: name,
				confirmLabel: 'Rename',
			});
			if (name === null || name.trim() === def.name) return;
			message = componentRenameProblem(name, def.id, components) ?? undefined;
			if (!message) break;
		}
		navStatus = null;
		renaming = true;
		try {
			const project = encodeURIComponent(data.projectKey);
			const result = await writeComponentRename(def.id, name, {
				read: async (id) => {
					const res = await fetch(
						`/api/editor/component?id=${encodeURIComponent(id)}&project=${project}&stored=project`,
					);
					if (!res.ok) return { status: res.status };
					const body = (await res.json()) as { def: ComponentDef; etag?: string | null };
					return { def: body.def, etag: body.etag ?? null };
				},
				save: async (renamed, baseEtag) => {
					const res = await fetch('/api/editor/component', {
						method: 'POST',
						headers: { 'content-type': 'application/json' },
						body: JSON.stringify({ ...renamed, project: data.projectKey, baseEtag }),
					});
					if (!res.ok) return { status: res.status, message: await componentSaveError(res) };
					const out = (await res.json()) as { version: number; etag?: string | null };
					return { version: out.version, etag: out.etag ?? null };
				},
			});
			if ('problem' in result) {
				navStatus = `Could not rename "${def.name}": ${result.problem}`;
				return;
			}
			// Listed as every other entry is: a built-in's copy with its coded twin's newer params.
			const renamed = mergeBuiltinCodedParams(result.def);
			components = components.map((c) => (c.id === renamed.id ? renamed : c));
			componentEtags = { ...componentEtags, [renamed.id]: result.etag };
			if (componentDraft?.id === renamed.id && !isInspecting) {
				componentDraft.name = renamed.name;
				if (savedSnapshot !== null) savedSnapshot = renamedSnapshot(savedSnapshot, renamed.name);
				if (saveState.etag === result.readEtag) saveState.adoptEtag(result.etag);
				saveStatus = { kind: 'ok', message: `Renamed to "${renamed.name}"` };
			}
		} catch (err) {
			navStatus = `Could not rename "${def.name}": ${err instanceof Error ? err.message : String(err)}`;
		} finally {
			renaming = false;
		}
	}

	/** Spawn a node into the edited list (the array the synthetic scene exposes). The
	 * component has its own save — no autosave here. Blocked while inspecting a historical
	 * version (read-only). */
	function onSpawn(node: LayoutNode): void {
		if (!componentDraft || isInspecting) return;
		setEditedNodes([...editedNodes, node]);
	}

	function onDeleteNode(id: string): void {
		if (!componentDraft || isInspecting) return;
		const nodes = editedNodes.slice();
		if (!removeNode(nodes, id)) return;
		setEditedNodes(nodes);
		if (selectedIds.includes(id)) selectedIds = selectedIds.filter((x) => x !== id);
	}

	/** Set a node's outline `label` (or clear it to fall back to the node id). Walks
	 * the open draft's tree to find the node; mutates in place (reactive proxy). */
	function renameNode(id: string, label: string): void {
		if (!componentDraft) return;
		const walk = (nodes: LayoutNode[]): boolean => {
			for (const n of nodes) {
				if (n.id === id) {
					if (label) n.label = label;
					else delete n.label;
					return true;
				}
				if (n.kind === 'container' && walk(n.children)) return true;
			}
			return false;
		};
		walk(componentDraft.root.children);
	}

	/**
	 * Save the open draft via POST (§8.3); refresh the local list on success.
	 *
	 * `force` retries after a conflict. This is NOT destructive the way the other tools'
	 * "overwrite" is: components are VERSIONED, so re-saving on top of the other author's
	 * v(N+1) lands as v(N+2) and theirs survives as its own immutable snapshot. Be precise
	 * about what that buys, though — the LATEST pointer is what the canvas, the picker and
	 * `loadComponent` all resolve, so their work is RECOVERABLE (via the version browser,
	 * by a human who knows to look), not un-lost. Hence "stack on top", not "overwrite".
	 */
	async function saveComponent(force = false): Promise<void> {
		// Inspecting a historical version is read-only — a save here would re-pin/overwrite
		// the latest with an old snapshot, defeating the non-destructive guarantee.
		if (!componentDraft || busy || isInspecting) return;
		saveStatus = null;
		const id = componentDraft.id;
		// This game's defaults are a separate file with their own Save, but this is the button people
		// press: it writes them too, so "Component saved" never leaves a value set there unsaved.
		// A defaults save already in flight reports through its own badge, not this pill.
		const defaults = defaultsDirty && !defaultsSave.busy ? defaultsSave.save() : null;
		// With only the defaults changed the component itself is left alone, so a stale ETag can't
		// offer to stack an untouched draft on top of someone else's version.
		// An untouched shared or built-in def saves nothing: its save would fork this project's copy,
		// which then stops following the shared one.
		const forksUnchanged = !draftDirty && componentDraft.scope !== 'project' && !!data.projectKey;
		if (forksUnchanged && defaults === null) {
			saveStatus = { kind: 'ok', message: 'Nothing changed — no copy made' };
			return;
		}
		const savesDraft = !forksUnchanged && (draftDirty || defaults === null);
		copiedToProject = null;
		const ok = savesDraft ? await saveState.save({ force }) : true;
		const copied = copiedToProject === id;
		const defaultsFailed =
			defaults !== null &&
			!(await defaults) &&
			(defaultsSave.status === 'error' || defaultsSave.blocked);
		// Another component was opened mid-save: this outcome is not about the one on screen.
		if (componentDraft?.id !== id) return;
		if (ok) {
			const reason = defaultsSave.message || 'the save failed.';
			saveStatus = defaultsFailed
				? {
						kind: 'error',
						message: savesDraft
							? `Component saved, but this game’s defaults were not: ${reason}`
							: `This game’s defaults were not saved: ${reason}`,
					}
				: {
						kind: 'ok',
						message: copied
							? `Saved as this project’s copy — other games keep the shared one${defaults ? ', and this game’s defaults saved' : ''}`
							: !defaults
								? 'Component saved'
								: savesDraft
									? 'Component and this game’s defaults saved'
									: 'This game’s defaults saved',
					};
			return;
		}
		if (!force && saveState.status === 'conflict') {
			// Non-destructive: components are VERSIONED, so re-saving on top lands as v(N+2) and
			// theirs survives as its own immutable snapshot. Offer the stack-on-top choice.
			const msg = saveState.message;
			saveStatus = { kind: 'error', message: msg };
			const stack = await askConfirm({
				title: 'Save yours as a NEW version on top of theirs?',
				message: msg,
				confirmLabel: 'Save on top',
			});
			if (stack) await saveComponent(true);
			return;
		}
		saveStatus = { kind: 'error', message: saveState.message || 'Component save failed' };
	}

	/**
	 * Promote the open draft to the SHARED library (`_shared/editor-components/<id>.json`,
	 * §8.3): POST with `scope:'shared'` and NO `project` key. Gated in the UI on
	 * `data.canPublishShared` (the `componentPublish` capability) — the API enforces the
	 * same capability server-side. The local draft stays `scope:'project'`: the saved
	 * shared copy is a SNAPSHOT, and a project component of the same id still shadows it
	 * everywhere it loads, so we keep editing/saving the project copy here (the confirm
	 * spells this out). Reuses the same status pill as a project save.
	 */
	async function promoteToShared(): Promise<void> {
		if (!componentDraft || busy || !data.canPublishShared || isInspecting || writesBlocked) return;
		const unsavable = unsavableRowsMessage(componentDraft);
		if (unsavable) {
			saveStatus = { kind: 'error', message: unsavable };
			return;
		}
		// A stored project def whose ETag is still being read (`loadEtag`) would promote without
		// `promotedFrom`, dropping the fields a newer launcher wrote into it.
		const draftId = componentDraft.id;
		if (
			componentDraft.scope === 'project' &&
			saveState.etag === null &&
			components.some((c) => c.id === draftId && c.scope === 'project')
		) {
			saveStatus = {
				kind: 'error',
				message: 'Still reading this component’s saved version. Try Promote again in a moment.',
			};
			return;
		}
		const ok = await askConfirm({
			title: `Promote "${componentDraft.name}" to the SHARED library?`,
			message:
				'This writes a repo-wide copy every project inherits. The project component ' +
				'of the same id still SHADOWS the shared one wherever it exists — promoting ' +
				'does not move or delete your project copy.',
			confirmLabel: 'Promote',
		});
		if (!ok) return;
		promoting = true;
		saveStatus = null;
		try {
			// A shared write carries no `project` and a `scope:'shared'` def, so the API
			// routes it to `_shared/editor-components/` behind the `componentPublish` gate.
			// The project def this copies, at the ETag the draft was loaded from: the shared copy keeps
			// the fields that def holds and this build does not know (it never received them).
			const source =
				componentDraft.scope === 'project' && saveState.etag !== null
					? { promotedFrom: data.projectKey, sourceEtag: saveState.etag }
					: {};
			const body = { ...$state.snapshot(componentDraft), ...source, scope: 'shared' };
			// Resolve the SHARED key's current etag (this project draft never loaded it) so the
			// promote CASes against the global key rather than writing unconditionally. `id` with
			// no `project`/`version` returns `{ def, etag }` for the shared/built-in layer; a 404
			// (or built-in `etag: null`) ⇒ `null` ⇒ create (`ifNoneMatch: '*'`).
			let sharedBaseEtag: string | null = null;
			try {
				const g = await fetch(`/api/editor/component?id=${encodeURIComponent(componentDraft.id)}`);
				if (g.ok) {
					const gd = (await g.json()) as { etag?: string | null };
					sharedBaseEtag = gd.etag ?? null;
				}
			} catch {
				// Leave `null` (create); a genuine collision still surfaces as a 409 below.
			}
			const post = (extra: Record<string, unknown> = { baseEtag: sharedBaseEtag }) =>
				fetch('/api/editor/component', {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({ ...body, ...extra }),
				});
			let res = await post();
			if (res.status === 409) {
				// This is the GLOBAL `_shared/` key — no project lease could ever cover it, so
				// this refusal is the only thing standing between two authors. Offer the same
				// stack-on-top choice the normal save does, rather than dead-ending.
				const b = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
				const msg = b.message ?? 'Someone else changed this shared component.';
				saveStatus = { kind: 'error', message: msg };
				if (b.error === 'source-conflict') return;
				const stack = await askConfirm({
					title: 'Promote yours as a NEW version on top of theirs?',
					message: msg,
					confirmLabel: 'Promote on top',
				});
				if (!stack) return;
				res = await post({ force: true });
			}
			if (res.ok) {
				saveStatus = { kind: 'ok', message: 'Promoted to shared library' };
			} else {
				let message = 'Promote to shared failed';
				try {
					const b = (await res.json()) as { message?: string };
					if (b?.message) message = b.message;
				} catch {
					/* non-JSON error body */
				}
				saveStatus = { kind: 'error', message };
			}
		} catch (e) {
			saveStatus = {
				kind: 'error',
				message: e instanceof Error ? e.message : 'Promote to shared failed',
			};
		} finally {
			promoting = false;
		}
	}

	/** Toggle the component PARAM identified by a catalog entry on the draft. */
	function toggleComponentParam(key: string, kind: ComponentParam['kind']): void {
		if (!componentDraft) return;
		const params = componentDraft.params ?? [];
		const has = params.some((p) => p.key === key);
		componentDraft.params = has
			? params.filter((p) => p.key !== key)
			: [...params, { key, kind, engineProvided: true }];
		if (componentDraft.params.length === 0) delete componentDraft.params;
	}

	/** Toggle a button STATE-IMAGE param (the "Show button params" picker) — adds/removes
	 * the full `BUTTON_STATE_PARAMS` entry (kind/group/label/author) so the runtime state
	 * cascade and the region pickers wire up exactly like the built-in button. Removing
	 * prunes any node binding that pointed at it. */
	function toggleButtonStateParam(key: string): void {
		if (!componentDraft) return;
		const params = componentDraft.params ?? [];
		if (params.some((p) => p.key === key)) {
			componentDraft.params = params.filter((p) => p.key !== key);
			if (componentDraft.params.length === 0) delete componentDraft.params;
			pruneOrphanParamBindings(componentDraft);
			return;
		}
		const def = BUTTON_STATE_PARAMS.find((p) => p.key === key);
		if (!def) return;
		componentDraft.params = [...params, { ...def }];
	}

	/** Declare a custom (author-defined) PARAM on the draft — bindable per instance.
	 * No `engineProvided` flag, so it shows in the Defaults panel + every instance's
	 * override panel. Deduped by key. */
	function addCustomParam(key: string, kind: ComponentParam['kind']): void {
		if (!componentDraft) return;
		const k = key.trim();
		if (!k) return;
		// Reserve the button STATE-IMAGE keys — they're owned by the "Show button params"
		// picker, so a hand-typed `image`/`imageHover`/… can't shadow or be clobbered by it.
		if (BUTTON_STATE_PARAMS.some((p) => p.key === k)) return;
		const params = componentDraft.params ?? [];
		if (params.some((p) => p.key === k)) return;
		componentDraft.params = [...params, { key: k, kind, author: true }];
	}

	/** Remove a declared PARAM from the draft by key — and any node bindings that
	 * pointed at it, so we never leave an orphan binding behind (the bound field reverts
	 * to its own static value). */
	function removeComponentParam(key: string): void {
		if (!componentDraft?.params) return;
		componentDraft.params = componentDraft.params.filter((p) => p.key !== key);
		if (componentDraft.params.length === 0) delete componentDraft.params;
		if (componentDraft.signalScope === key) setComponentSignalScope(undefined);
		pruneOrphanParamBindings(componentDraft);
	}

	/** The selected nested instance and its def, when the open component may edit its forwards. */
	function forwardTarget(): { node: ComponentInstanceNode; def: ComponentDef } | null {
		if (!componentDraft || isInspecting || selectedNode?.kind !== 'componentInstance') return null;
		const def = componentMap.get(selectedNode.componentId);
		return def ? { node: selectedNode, def } : null;
	}
	/** "⇡ Expose on ‹this component›": the nested instance's `key` param becomes a new param here. */
	function exposeNestedParam(key: string): void {
		const target = forwardTarget();
		if (!target || !componentDraft) return;
		const projectDefaults = seededDefaults[target.def.id];
		if (exposeInstanceParam(componentDraft, target.node, target.def, key, projectDefaults))
			editNonce += 1;
	}
	/** Take the nested instance's `key` param from this component's `parentKey` param. */
	function linkNestedParam(key: string, parentKey: string): void {
		const target = forwardTarget();
		if (!target || !componentDraft) return;
		if (linkInstanceParam(componentDraft, target.node, target.def, key, parentKey)) editNonce += 1;
	}
	/** Stop taking the nested instance's `key` param from this component (the param stays). */
	function unlinkNestedParam(key: string): void {
		const target = forwardTarget();
		if (target && unlinkInstanceParam(target.node, key)) editNonce += 1;
	}

	/** Set (or clear) a param's DEFAULT — the value the preview + every placed instance
	 * use until overridden. Reassigns `params` so the preview's `resolveComponentParams`
	 * re-derives. */
	function setParamDefault(key: string, value: unknown): void {
		if (!componentDraft?.params) return;
		componentDraft.params = componentDraft.params.map((p) =>
			p.key === key ? (value === undefined ? omitDefault(p) : { ...p, default: value }) : p,
		);
	}
	/** A param with its `default` cleared. */
	function omitDefault(p: ComponentParam): ComponentParam {
		const next = { ...p };
		delete next.default;
		return next;
	}

	/** Set (or clear) a custom `string` param's closed enum — a placed instance then renders
	 * it as a dropdown of these options (the `paramField` options branch). An empty list
	 * drops the field so the param reverts to free text (kept sparse). */
	function setParamOptions(key: string, options: string[]): void {
		if (!componentDraft?.params) return;
		componentDraft.params = componentDraft.params.map((p) => {
			if (p.key !== key) return p;
			if (options.length === 0) {
				const next = { ...p };
				delete next.options;
				return next;
			}
			return { ...p, options };
		});
	}

	/** "Expose as params" for a text node: create grouped author params for its
	 * text / font / size / colour and bind the node's fields to them, so every placed
	 * instance can edit this text. Keys are namespaced (group slug + field) to stay
	 * globally unique; the editor shows them as plain fields under a collapsible group
	 * titled with the node's name. Idempotent — skips a field that's already bound. */
	/**
	 * Expose a text node's content/font/size/colour as per-instance params, GROUPED
	 * under the node's name. Re-runnable: if the node was already exposed (then
	 * renamed), clicking again re-groups its existing params under the current node
	 * name — so two distinct text nodes never share one "Text" group (which would
	 * merge them into a single section in the instance properties). Only the param
	 * `group`/`label` are re-synced, never the `key` — a key rename would orphan the
	 * per-instance overrides scenes store by key.
	 */
	/** Map each param key → the set of node ids that bind it anywhere in the tree, so
	 * expose can tell a node's OWN params (bound only by it) from ones it merely shares
	 * because the node was duplicated/copied off another (which carried the bindings). */
	function bindingOwners(root: LayoutNode): Map<string, Set<string>> {
		const map = new Map<string, Set<string>>();
		const walk = (n: LayoutNode): void => {
			if (n.paramBindings) {
				for (const key of Object.values(n.paramBindings)) {
					let set = map.get(key);
					if (!set) {
						set = new Set();
						map.set(key, set);
					}
					set.add(n.id);
				}
			}
			if (n.kind === 'container') for (const c of n.children) walk(c);
		};
		walk(root);
		return map;
	}

	function exposeTextParams(node: LayoutNode): void {
		if (!componentDraft || node.kind !== 'text') return;
		const params = componentDraft.params ?? [];
		// A param is THIS node's own only if it's bound solely by this node — a binding
		// shared with another node (a duplicated text node carries the original's
		// bindings) must NOT be re-grouped/stolen; this node gets its own fresh param.
		const owners = bindingOwners(componentDraft.root);
		const ownedByThis = (key: string): boolean => {
			const set = owners.get(key);
			return !!set && set.size === 1 && set.has(node.id);
		};
		// Each text node gets a DISTINCT group, even when two nodes share the label
		// ("Text"): if the base group is already used by params this node doesn't own,
		// suffix it ("Text 2") so the instance editor keeps them in separate sections.
		const baseGroup = node.label?.trim() || 'Text';
		const otherGroups = new Set(
			params.filter((p) => p.group && !ownedByThis(p.key)).map((p) => p.group),
		);
		let group = baseGroup;
		for (let i = 2; otherGroups.has(group); i++) group = `${baseGroup} ${i}`;
		const slug = group.toLowerCase().replace(/[^a-z0-9]+/g, '') || 'text';
		const keys = new Set(params.map((p) => p.key));
		const uniqueKey = (base: string): string => {
			let k = base;
			let i = 2;
			while (keys.has(k)) k = `${base}${i++}`;
			keys.add(k);
			return k;
		};
		const bindings: Record<string, string> = { ...(node.paramBindings ?? {}) };
		const added: ComponentParam[] = [];
		let changed = false;
		const expose = (
			fieldPath: string,
			suffix: string,
			kind: ComponentParam['kind'],
			label: string,
			def: unknown,
		): void => {
			const existingKey = bindings[fieldPath];
			if (existingKey && ownedByThis(existingKey)) {
				// Genuinely this node's own param — re-group/re-label it under the current node
				// name (handles a node renamed after its first expose). Key stays put. Skip
				// engine-provided binds (e.g. a value node bound to `value`): those aren't
				// author params and don't belong in a node group.
				const existing = params.find((p) => p.key === existingKey);
				if (
					existing &&
					!existing.engineProvided &&
					(existing.group !== group || existing.label !== label)
				) {
					existing.group = group;
					existing.label = label;
					changed = true;
				}
				return;
			}
			// Unbound, OR bound to a param shared with another node (copied) — give THIS
			// node its own fresh param and rebind the field to it, so the two stay separate.
			const key = uniqueKey(slug + suffix);
			const p: ComponentParam = { key, kind, group, label, author: true };
			if (def !== undefined) p.default = def;
			added.push(p);
			bindings[fieldPath] = key;
			changed = true;
		};
		expose('text', 'Text', 'string', 'text', node.text);
		expose('style.fontFamily', 'Font', 'string', 'font', node.style?.fontFamily);
		expose('style.fontSize', 'Size', 'number', 'size', node.style?.fontSize);
		expose('style.fill', 'Colour', 'color', 'colour', node.style?.fill);
		if (!changed) return;
		node.paramBindings = bindings;
		componentDraft.params = [...params, ...added];
	}

	/**
	 * Un-expose a text node: drop its AUTHOR-param bindings + the params they created,
	 * restoring each field's static value from the removed param's default. Engine/other
	 * binds (e.g. a value node's `text` → `value`) are left untouched. The inverse of
	 * {@link exposeTextParams}.
	 */
	function unexposeTextParams(node: LayoutNode): void {
		if (!componentDraft || node.kind !== 'text' || !node.paramBindings) return;
		const params = componentDraft.params ?? [];
		const byKey = new Map(params.map((p) => [p.key, p]));
		const bindings: Record<string, string> = { ...node.paramBindings };
		const removed = new Set<string>();
		const unbind = (field: string): ComponentParam | undefined => {
			const key = bindings[field];
			if (!key) return undefined;
			const p = byKey.get(key);
			if (!p?.author) return undefined; // leave engine/other binds (e.g. text → value)
			delete bindings[field];
			removed.add(key);
			return p;
		};
		const textParam = unbind('text');
		const fontParam = unbind('style.fontFamily');
		const sizeParam = unbind('style.fontSize');
		const fillParam = unbind('style.fill');
		if (removed.size === 0) return;
		if (textParam && typeof textParam.default === 'string') node.text = textParam.default;
		const style = { ...(node.style ?? {}) };
		if (fontParam && typeof fontParam.default === 'string') style.fontFamily = fontParam.default;
		if (sizeParam && typeof sizeParam.default === 'number') style.fontSize = sizeParam.default;
		if (fillParam && typeof fillParam.default === 'number') style.fill = fillParam.default;
		node.style = style;
		node.paramBindings = Object.keys(bindings).length ? bindings : undefined;
		componentDraft.params = params.filter((p) => !removed.has(p.key));
		if (componentDraft.params.length === 0) delete componentDraft.params;
	}

	/**
	 * "Expose rig as param" for a rig node: create ONE `spine`-kind author param and
	 * bind the node's SOURCE bundle (`assetKey`) to it, so every placed instance can swap
	 * this rig node's bundle from a bundle picker — the rig analogue of {@link exposeTextParams}.
	 * The default is the rig's current bundle NAME (what the instance picker stores + the
	 * runtime resolves), so an un-overridden instance renders exactly what the def shows.
	 * Idempotent — a rig already exposing its own param is left alone.
	 */
	function exposeRigParam(node: LayoutNode): void {
		if (!componentDraft || node.kind !== 'spine') return;
		const params = componentDraft.params ?? [];
		// A param is THIS node's own only if bound solely by it — a binding shared with
		// another node (a duplicated rig carries the original's bindings) must not be stolen.
		const owners = bindingOwners(componentDraft.root);
		const ownedByThis = (key: string): boolean => {
			const set = owners.get(key);
			return !!set && set.size === 1 && set.has(node.id);
		};
		const existingKey = node.paramBindings?.['assetKey'];
		if (
			existingKey &&
			ownedByThis(existingKey) &&
			params.some((p) => p.key === existingKey && p.author)
		) {
			return; // already exposed to its own param
		}
		const label = node.label?.trim() || 'spine';
		const slug = label.toLowerCase().replace(/[^a-z0-9]+/g, '') || 'spine';
		const keys = new Set(params.map((p) => p.key));
		let key = `${slug}Spine`;
		for (let i = 2; keys.has(key); i++) key = `${slug}Rig${i}`;
		// Default = the current bundle NAME, matched by the node's assetKey against the
		// project rig list (the same `name` the instance picker + runtime key off).
		const defaultName = data.assets.spines.find((s) => s.key === node.assetKey)?.name;
		const p: ComponentParam = { key, kind: 'spine', label, author: true };
		if (defaultName) p.default = defaultName;
		node.paramBindings = { ...(node.paramBindings ?? {}), assetKey: key };
		componentDraft.params = [...params, p];
	}

	/**
	 * Un-expose a rig node: drop its `assetKey` binding + the author param it created,
	 * restoring the static bundle from the removed param's default. Leaves engine/other
	 * binds untouched. The inverse of {@link exposeRigParam}.
	 */
	function unexposeRigParam(node: LayoutNode): void {
		if (!componentDraft || node.kind !== 'spine' || !node.paramBindings) return;
		const params = componentDraft.params ?? [];
		const key = node.paramBindings['assetKey'];
		const p = params.find((cp) => cp.key === key);
		if (!key || !p?.author) return; // not an author-exposed rig bind
		const bindings = { ...node.paramBindings };
		delete bindings['assetKey'];
		// Restore the static bundle from the param default, resolving the bundle NAME back
		// to its full key so the fixed rig renders exactly as before exposure.
		if (typeof p.default === 'string' && p.default) {
			const restored = data.assets.spines.find((s) => s.name === p.default)?.key;
			if (restored) node.assetKey = restored;
		}
		node.paramBindings = Object.keys(bindings).length ? bindings : undefined;
		componentDraft.params = params.filter((cp) => cp.key !== key);
		if (componentDraft.params.length === 0) delete componentDraft.params;
	}

	/**
	 * "Expose image as param" for a sprite node: create ONE `image`-kind author param and bind
	 * the node's FRAME (`region`) to it, so every placed instance picks this sprite's art from
	 * a region picker — the sprite analogue of {@link exposeRigParam}, and the one-click form
	 * of the "Bind to param" dropdowns.
	 *
	 * This is the gap that makes a FORKED component's art un-swappable per instance. A def that
	 * replaces a coded part with its OWN sprite (the HUD Readout whose `HudTicker` background
	 * was swapped for a project frame) still surfaces the coded params through
	 * `mergeBuiltinCodedParams` — but nothing in that def READS them, so the instance control
	 * appears and does nothing. Binding the sprite is what makes a picker live, and text and
	 * rig nodes each had a one-click for it while images had only the dropdown.
	 *
	 * The default is the node's current SCOPED frame ref (`<assetKey>::<region>` — what the
	 * picker stores and `LayoutNodeView` resolves), so an un-overridden instance renders exactly
	 * what the def shows. Idempotent — a sprite already exposing its own param is left alone.
	 */
	function exposeImageParam(node: LayoutNode): void {
		if (!componentDraft || node.kind !== 'sprite') return;
		const params = componentDraft.params ?? [];
		// A param is THIS node's own only if bound solely by it — a binding shared with another
		// node (a duplicated sprite carries the original's bindings) must not be stolen.
		const owners = bindingOwners(componentDraft.root);
		const ownedByThis = (key: string): boolean => {
			const set = owners.get(key);
			return !!set && set.size === 1 && set.has(node.id);
		};
		const existingKey = node.paramBindings?.['region'];
		if (
			existingKey &&
			ownedByThis(existingKey) &&
			params.some((p) => p.key === existingKey && p.author)
		) {
			return; // already exposed to its own param
		}
		const label = node.label?.trim() || 'image';
		const slug = label.toLowerCase().replace(/[^a-z0-9]+/g, '') || 'image';
		const keys = new Set(params.map((p) => p.key));
		let key = `${slug}Image`;
		for (let i = 2; keys.has(key); i++) key = `${slug}Image${i}`;
		const p: ComponentParam = { key, kind: 'image', label, author: true };
		// Scope the default when the frame comes from an R2 manifest — it pins the atlas, so a
		// name two sheets both pack cannot resolve to the wrong one. A game-bundled sheet has no
		// manifest key to pin with, so it keeps the bare frame name (parity with old bindings).
		const ref = isManifestAssetKey(node.assetKey)
			? scopedFrameRef(node.assetKey, node.region ?? '')
			: node.region;
		if (ref) p.default = ref;
		node.paramBindings = { ...(node.paramBindings ?? {}), region: key };
		componentDraft.params = [...params, p];
	}

	/**
	 * Un-expose a sprite node: drop its `region` binding + the author param it created,
	 * restoring the static frame from the removed param's default. Leaves engine/other binds
	 * untouched. The inverse of {@link exposeImageParam}.
	 */
	function unexposeImageParam(node: LayoutNode): void {
		if (!componentDraft || node.kind !== 'sprite' || !node.paramBindings) return;
		const params = componentDraft.params ?? [];
		const key = node.paramBindings['region'];
		const p = params.find((cp) => cp.key === key);
		if (!key || !p?.author) return; // not an author-exposed image bind
		const bindings = { ...node.paramBindings };
		delete bindings['region'];
		// Restore the static frame from the param default, splitting a scoped ref back into its
		// atlas + frame so the fixed sprite renders exactly as it did before exposure.
		if (typeof p.default === 'string' && p.default) {
			const scoped = parseScopedFrameRef(p.default);
			node.region = scoped.region;
			if (scoped.assetKey) node.assetKey = scoped.assetKey;
		}
		node.paramBindings = Object.keys(bindings).length ? bindings : undefined;
		componentDraft.params = params.filter((cp) => cp.key !== key);
		if (componentDraft.params.length === 0) delete componentDraft.params;
	}

	/** The draft's trigger inputs as the Signals block shows them: its declared `signals` plus
	 *  every `trigger` input (one concept — Rive plan §12 #4), each with its note. */
	const draftSignals = $derived(
		componentInputs(componentDraft)
			.filter((input) => input.kind === 'trigger')
			.map((input) => (input.note ? { key: input.id, note: input.note } : { key: input.id })),
	);

	/** Toggle the component SIGNAL identified by a catalog entry on the draft. Off removes it from
	 *  `signals` and from a `trigger` input of that id alike; on declares it in `signals`. */
	async function toggleComponentSignal(key: string): Promise<void> {
		if (!componentDraft || isInspecting) return;
		const componentId = componentDraft.id;
		const signals = componentDraft.signals ?? [];
		const inputs = componentDraft.inputs ?? [];
		const has =
			signals.some((s) => s.key === key) ||
			inputs.some((i) => i.id === key && i.kind === 'trigger');
		// Un-ticking is removing the input: the same warning × gives.
		if (has && !(await confirmInputRemoval(componentDraft, key))) return;
		if (!componentDraft || componentDraft.id !== componentId || isInspecting) return;
		componentDraft.signals = has ? signals.filter((s) => s.key !== key) : [...signals, { key }];
		if (componentDraft.signals.length === 0) delete componentDraft.signals;
		if (has && inputs.length) {
			componentDraft.inputs = inputs.filter((i) => !(i.id === key && i.kind === 'trigger'));
			if (componentDraft.inputs.length === 0) delete componentDraft.inputs;
		}
	}

	// ---- Inputs (Rive plan Phase 5b; plan §12 #4): bool / number inputs live in `inputs`, a
	// trigger is a declared signal (the catalog picker above) or an `inputs` row of kind trigger.
	const draftInputs = $derived(componentInputs(componentDraft));
	/** The component as last loaded or saved — the State Machine panel never reuses its ids. */
	const savedDef = $derived(savedSnapshot ? (JSON.parse(savedSnapshot) as ComponentDef) : null);
	function addComponentInput(id: string, kind: ComponentInput['kind']): void {
		if (!componentDraft || isInspecting) return;
		if (!addInput(componentDraft, id, kind)) {
			void askMessage({ title: 'Input not added', message: `"${id}" is already an input.` });
			return;
		}
		editNonce += 1;
	}
	/** True to go ahead: nothing reads the input, or the author confirmed knowing what does. */
	async function confirmInputRemoval(draft: ComponentDef, id: string): Promise<boolean> {
		const used = inputUsage(draft, id);
		const reads = inputReads(draft, id);
		if (!used.length && !reads.length) return true;
		return askConfirm({
			title: `Remove input "${id}"?`,
			message: [
				used.length
					? `${used.length} state-machine transition(s) or blend state(s) read it. Those transitions never fire, and those blends read 0, until you fix them (flagged ⚠ in the State machine tab).`
					: '',
				reads.length
					? `Also read by ${reads.join(', ')} — those stay, flagged ⚠, until you repoint them.`
					: '',
			]
				.filter(Boolean)
				.join(' '),
			confirmLabel: 'Remove',
			danger: true,
		});
	}
	async function removeComponentInput(id: string): Promise<void> {
		if (!componentDraft || isInspecting) return;
		const componentId = componentDraft.id;
		if (!(await confirmInputRemoval(componentDraft, id))) return;
		// The dialog awaited: the removal lands only on the component it was asked on.
		if (!componentDraft || componentDraft.id !== componentId || isInspecting) return;
		removeInput(componentDraft, id);
		editNonce += 1;
	}
	/** The timelines of component `componentId` that play on `signal` (4b `playOn`), by name — a
	 *  rename breaks them. Throws when any read fails, so the dialog never under-reports. */
	async function timelinesPlayingOn(componentId: string, signal: string): Promise<string[]> {
		const project = encodeURIComponent(data.projectKey);
		const res = await fetch(`/api/cinematics/list?projectKey=${project}`);
		if (!res.ok) throw new Error(`list: ${res.status}`);
		const rows = componentTimelinesOf(
			((await res.json()) as { cinematics: { id: string; name: string; host?: CinematicHost }[] })
				.cinematics,
			componentId,
		);
		const docs = await Promise.all(
			rows.map(async (row) => {
				const r = await fetch(
					`/api/cinematics/get?id=${encodeURIComponent(row.id)}&projectKey=${project}`,
				);
				if (!r.ok) throw new Error(`"${row.name || row.id}": ${r.status}`);
				const body = (await r.json()) as { doc: { playOn?: string } | null };
				return body.doc?.playOn === signal ? row.name || row.id : null;
			}),
		);
		return docs.filter((name): name is string => !!name);
	}
	async function renameComponentInput(id: string): Promise<void> {
		if (!componentDraft || isInspecting) return;
		const componentId = componentDraft.id;
		// An input's id IS its wire contract — the name the game, a Flow fireCue, a rig completeSignal
		// and the timelines' Plays on fire — so a rename is a delete + add of that contract.
		const wires: string[] = [];
		if (componentDraft.signals?.some((sg) => sg.key === id)) wires.push('a declared signal');
		let playOn: string[];
		try {
			playOn = await timelinesPlayingOn(componentId, id);
		} catch (e) {
			void askMessage({
				title: 'Could not check the timelines',
				message: `The timelines that play on "${id}" could not be listed: ${e instanceof Error ? e.message : String(e)}. Try again.`,
			});
			return;
		}
		if (playOn.length) wires.push(`Plays on of ${playOn.map((n) => `"${n}"`).join(', ')}`);
		const conditions = inputUsage(componentDraft, id).length;
		const reads = inputReads(componentDraft, id);
		const next = await askText({
			title: 'Rename input',
			label: 'Name',
			value: id,
			message: [
				`"${id}" is the name the game and Flow fire it as. Renaming it is a delete + add: whatever fires "${id}" today stops reaching this component until it fires the new name.`,
				wires.length ? `In use as ${wires.join(' and ')}.` : '',
				conditions
					? `${conditions} state-machine transition(s) or blend state(s) will follow the rename.`
					: '',
				reads.length ? `${reads.join(', ')} will follow it too.` : '',
			]
				.filter(Boolean)
				.join(' '),
		});
		if (next === null || next.trim() === id) return;
		// The dialogs awaited: the rename lands only on the component it was asked on.
		if (!componentDraft || componentDraft.id !== componentId || isInspecting) return;
		if (!renameInput(componentDraft, id, next)) {
			void askMessage({
				title: 'Input not renamed',
				message: `"${next.trim()}" is empty or already an input.`,
			});
			return;
		}
		editNonce += 1;
	}
	function setComponentInputDefault(id: string, value: boolean | number): void {
		if (!componentDraft || isInspecting) return;
		setInputDefault(componentDraft, id, value);
		editNonce += 1;
	}
	// ---- Events (Rive plan Phase 6b, §6.1): what the component tells Flow. An event's id is its
	// wire contract, like an input's, so a rename is a replace; what raises it inside the def
	// follows, a timeline's `event:` cue (another document) does not and is listed instead.
	/** Ids of the last-saved component's listeners and on-enter rows: a new row never takes one. */
	const savedRowIds = $derived(rowIds(savedDef));
	/** Why the draft cannot be saved (rows the server would drop), or null. */
	function unsavableRowsMessage(draft: ComponentDef): string | null {
		const rows = unsavableRows(draft);
		return rows.length
			? `Not saved: ${rows.join(', ')} would be lost — a row needs its target picked, a text key a letter, and an int or ms value a whole number. Fix ${rows.length === 1 ? 'it' : 'them'} (flagged ⚠) and save again.`
			: null;
	}
	/** The saved timelines of component `componentId`. Throws when any read fails, so a dialog
	 *  never under-reports. `listed` collects every listed timeline of the project. */
	async function componentTimelineDocs(
		componentId: string,
		listed?: { id: string; host?: CinematicHost }[],
	): Promise<CinematicDoc[]> {
		const project = encodeURIComponent(data.projectKey);
		const res = await fetch(`/api/cinematics/list?projectKey=${project}`);
		if (!res.ok) throw new Error(`list: ${res.status}`);
		const all = (
			(await res.json()) as { cinematics: { id: string; name: string; host?: CinematicHost }[] }
		).cinematics;
		listed?.push(...all);
		const rows = componentTimelinesOf(all, componentId);
		const docs = await Promise.all(
			rows.map(async (row) => {
				const r = await fetch(
					`/api/cinematics/get?id=${encodeURIComponent(row.id)}&projectKey=${project}`,
				);
				if (!r.ok) throw new Error(`"${row.name || row.id}": ${r.status}`);
				return ((await r.json()) as { doc: CinematicDoc | null }).doc;
			}),
		);
		return docs.filter((d): d is CinematicDoc => !!d);
	}
	/** "raised by …" for a dialog: the listeners, the states and the timeline cues. */
	function usageText(used: EventUsage, cues: string[]): string {
		const parts = [
			...used.listeners.map((l) => `a listener on "${l.node}"`),
			...used.states.map((st) => `entering "${st.state}" (${st.layer})`),
			...cues.map((name) => `an event: cue in timeline "${name}" (as last saved)`),
		];
		return parts.length ? `It is raised by ${parts.join(', ')}.` : 'Nothing raises it yet.';
	}
	async function renameComponentEvent(id: string): Promise<void> {
		if (!componentDraft || isInspecting) return;
		const componentId = componentDraft.id;
		let docs: CinematicDoc[];
		try {
			docs = await componentTimelineDocs(componentId);
		} catch (e) {
			void askMessage({
				title: 'Could not check the timelines',
				message: `The timelines that raise "${id}" could not be listed: ${e instanceof Error ? e.message : String(e)}. Try again.`,
			});
			return;
		}
		const cues = timelinesRaising(docs, id);
		if (!componentDraft || componentDraft.id !== componentId || isInspecting) return;
		const next = await askText({
			title: 'Rename event',
			label: 'Name',
			value: id,
			message: [
				`"${id}" is the name Flow will hear it by. Renaming it is a replace: whatever Flow wired to "${id}" stops hearing it.`,
				usageText(eventUsage(componentDraft, id), []),
				'The listeners and states follow the rename.',
				cues.length
					? `Timeline cue(s) event:${id} in ${cues.map((n) => `"${n}"`).join(', ')} do NOT follow — change them in the Timeline tab.`
					: '',
				'A listener or On enter row this build cannot read keeps the old name.',
			]
				.filter(Boolean)
				.join(' '),
		});
		if (next === null || next.trim() === id) return;
		if (!componentDraft || componentDraft.id !== componentId || isInspecting) return;
		const refused = eventNameRefusal(componentDraft, next);
		if (refused) {
			void askMessage({ title: 'Event not renamed', message: refused });
			return;
		}
		const name = next.trim();
		const connects = timelinesRaising(docs, name);
		if (connects.length) {
			const ok = await askConfirm({
				title: `Rename "${id}" to "${name}"?`,
				message: `Cue(s) event:${name} in ${connects.map((n) => `"${n}"`).join(', ')} (as last saved) will now raise it.`,
				confirmLabel: 'Rename',
			});
			if (!ok || !componentDraft || componentDraft.id !== componentId || isInspecting) return;
			const late = eventNameRefusal(componentDraft, name);
			if (late) {
				void askMessage({ title: 'Event not renamed', message: late });
				return;
			}
		}
		renameEvent(componentDraft, id, name);
		editNonce += 1;
	}
	/** Add an event: null when added, else why not ('' when the author cancelled). The FIRST
	 *  event re-routes the timelines' `event:` cues from screen-wide broadcasts to the component's
	 *  events, so that one is confirmed — listing this project's cues, and for a shared component
	 *  always, since other projects' timelines may have some. */
	async function addComponentEvent(raw: string): Promise<string | null> {
		const id = raw.trim();
		if (!componentDraft || isInspecting) return '';
		const componentId = componentDraft.id;
		const refused = eventNameRefusal(componentDraft, id);
		if (refused) return refused;
		if (!componentEvents(componentDraft).length) {
			let docs: CinematicDoc[];
			try {
				docs = await componentTimelineDocs(componentId);
			} catch (e) {
				return `The timelines could not be checked: ${e instanceof Error ? e.message : String(e)}. Try again.`;
			}
			if (!componentDraft || componentDraft.id !== componentId || isInspecting) return '';
			const cues = firstEventCues(componentDraft, docs);
			const shared = componentDraft.scope !== 'project';
			if (cues.length || shared) {
				const list = cues.map((c) => `event:${c.event} in "${c.timeline}"`).join(', ');
				const ok = await askConfirm({
					title: `Add the first event, "${id}"?`,
					message: [
						cues.length
							? `This project's timelines (as last saved) have event cues that today are messages to the whole screen: ${list}.`
							: '',
						shared
							? "This is a shared component: other projects' timelines may have event cues too."
							: '',
						"With an event declared, each such cue raises the component's event of that name instead — and one naming no declared event raises nothing.",
					]
						.filter(Boolean)
						.join(' '),
					confirmLabel: 'Add',
				});
				if (!ok || !componentDraft || componentDraft.id !== componentId || isInspecting) return '';
			}
		}
		const again = eventNameRefusal(componentDraft, id);
		if (again) return again;
		addEvent(componentDraft, id);
		editNonce += 1;
		return null;
	}
	async function removeComponentEvent(id: string): Promise<void> {
		if (!componentDraft || isInspecting) return;
		const componentId = componentDraft.id;
		let docs: CinematicDoc[];
		try {
			docs = await componentTimelineDocs(componentId);
		} catch (e) {
			void askMessage({
				title: 'Could not check the timelines',
				message: `The timelines that raise "${id}" could not be listed: ${e instanceof Error ? e.message : String(e)}. Try again.`,
			});
			return;
		}
		if (!componentDraft || componentDraft.id !== componentId || isInspecting) return;
		const refused = removeEventRefusal(componentDraft, id, docs);
		if (refused) {
			void askMessage({ title: 'Event not removed', message: refused });
			return;
		}
		const cues = timelinesRaising(docs, id);
		const used = eventUsage(componentDraft, id);
		if (used.listeners.length || used.states.length || cues.length) {
			const ok = await askConfirm({
				title: `Remove event "${id}"?`,
				message: `${usageText(used, cues)} Those raises stay and do nothing in game until you fix them: the listeners and states are flagged ⚠ in Properties and the State machine tab, a timeline cue in the State machine tab's Events.`,
				confirmLabel: 'Remove',
				danger: true,
			});
			if (!ok || !componentDraft || componentDraft.id !== componentId || isInspecting) return;
		}
		removeEvent(componentDraft, id);
		editNonce += 1;
	}

	function setComponentInputSource(id: string, source: string): void {
		if (!componentDraft || isInspecting) return;
		setInputSource(componentDraft, id, source);
		editNonce += 1;
	}

	/** Name the param each placed instance takes its SIGNAL SCOPE from, and the kind of part it
	 * names (Phase 12a) — the pot's `meter` as a meter, a tile's `source` as a tier — or `undefined`
	 * for none (every instance hears every fire). */
	function setComponentSignalScope(scope: { param: string; kind: string } | undefined): void {
		if (!componentDraft) return;
		if (scope) {
			componentDraft.signalScope = scope.param;
			componentDraft.signalScopeKind = scope.kind;
		} else {
			delete componentDraft.signalScope;
			delete componentDraft.signalScopeKind;
		}
	}

	/** Set the component's authoring/preview SPACE. 'game' is the default → store it
	 * as absent (cleaner doc); 'canvas' marks a full-window overlay. Changes the
	 * preview frame immediately and is persisted on the next Save. */
	function setComponentSpace(space: 'game' | 'canvas'): void {
		if (!componentDraft) return;
		if (space === 'canvas') componentDraft.space = 'canvas';
		else delete componentDraft.space;
	}

	/** Set one side of the component's box (`root.width` / `root.height`), the size a Repeat (count)
	 * lays a segment out by when both are set; empty or not a positive number clears it (measured
	 * instead). Returns what the field should show. */
	function setComponentSize(axis: 'width' | 'height', raw: string): string {
		if (!componentDraft) return '';
		const value = Number(raw);
		if (raw.trim() === '' || !Number.isFinite(value) || value <= 0) {
			delete componentDraft.root[axis];
			return '';
		}
		componentDraft.root[axis] = value;
		return String(value);
	}

	/** Drag payload for a palette ELEMENT (Text/Container/Rect) — the canvas spawns
	 * the matching kind. Same wire format as a Library asset drag. */
	function onElementDragStart(
		e: DragEvent,
		payload: { kind: string; key: string; name: string },
	): void {
		if (!e.dataTransfer) return;
		e.dataTransfer.setData('application/x-iw-asset', JSON.stringify(payload));
		e.dataTransfer.effectAllowed = 'copy';
	}

	// Lease teardown — `openComponent` acquires per item; a tab close / navigation must release
	// so the item isn't wedged until expiry.
	onMount(() => {
		const onUnload = () => lease.release();
		window.addEventListener('pagehide', onUnload);
		return () => {
			window.removeEventListener('pagehide', onUnload);
			lease.release();
		};
	});
</script>

<svelte:window
	onkeydowncapture={onKeyDownCapture}
	onkeydown={(e) => {
		onHistoryKeyDown(e);
		onClipboardKeyDown(e);
	}}
/>

<div class="workspace" bind:this={workspaceEl}>
	<!-- The component action row: the breadcrumb of where the author is (Esc goes up one crumb),
	     then the open component's identity, version and save controls. -->
	<div class="editor-bar">
		<div class="eb-group">
			<nav class="crumbs" aria-label="Where you are">
				<button
					class="crumb back"
					type="button"
					title={`Back to ${rootLabel === null ? 'the screens' : `the ${rootLabel} screen`} (Esc goes up one level)`}
					onclick={() => void exitToScreens()}
				>
					← {rootLabel ?? 'Screens'}
				</button>
				<span class="crumb-sep" aria-hidden="true">›</span>
				{#if componentDraft}
					{#if rootLabel === null}
						<button
							class="crumb"
							type="button"
							title="All components"
							onclick={() => void closeComponent()}
						>
							Components
						</button>
						<span class="crumb-sep" aria-hidden="true">›</span>
					{/if}
					{#each trail as id, depth (depth)}
						<button
							class="crumb"
							type="button"
							title="Back up to this component"
							onclick={() => void goToCrumb(depth)}
						>
							{componentMap.get(id)?.name ?? id}
						</button>
						<span class="crumb-sep" aria-hidden="true">›</span>
					{/each}
					{#if insidePart}
						<button
							class="crumb"
							type="button"
							title="Back to the component's own nodes"
							onclick={() => enterPart(null)}
						>
							{componentDraft.name}
						</button>
						<span class="crumb-sep" aria-hidden="true">›</span>
						<span class="crumb current">{insidePart.label ?? insidePart.id}</span>
					{:else}
						<span
							class="crumb current"
							title="The component open for editing. Double-click a component placed inside it to edit that one in place."
						>
							◇ {componentDraft.name}
						</span>
					{/if}
				{:else}
					<span class="crumb current">Components</span>
					<span class="counter">
						{components.length}
						{components.length === 1 ? 'component' : 'components'}
					</span>
				{/if}
			</nav>
			{#if navStatus}
				<span class="save-pill error" title={navStatus}>{navStatus}</span>
			{/if}
			{#if componentDraft}
				{#if insidePart}
					<button
						class="save-btn"
						type="button"
						title="Back to the component's own nodes"
						onclick={() => enterPart(null)}
					>
						↩ Back to {componentDraft.name}
					</button>
				{:else}
					{#each skinnableParts as part (part.id)}
						<button
							class="save-btn"
							type="button"
							title="Put your own nodes inside this coded part. They draw in place of its coded drawing, and the part keeps its behaviour — its value, size steps, pulse and the anchor its flights aim at."
							onclick={() => enterPart(part.id)}
						>
							Edit inside {part.label ?? part.id} ›
						</button>
					{/each}
				{/if}
				{#if lightPieces.length > 1 && !isInspecting}
					<button
						class="save-btn"
						type="button"
						title={`Set each piece's "${POT_PIECE_LIGHT_PARAM}" from its height: the lowest lights first, the highest at a full pot (${lightPieces.length} pieces)`}
						onclick={setLightOrder}
					>
						🔥 Light order: bottom → top
					</button>
				{/if}
				<label
					class="space-toggle"
					title="Game = positioned in the game's main box (board-relative; WYSIWYG against this project's layout). Canvas = a full-window overlay (free-spin intro dim, modal scrim) authored in raw window pixels. A Canvas component must be mounted in a Canvas-space screen for editor↔game parity."
				>
					Space
					<select
						value={componentDraft.space ?? 'game'}
						disabled={isInspecting}
						onchange={(e) =>
							setComponentSpace(e.currentTarget.value === 'canvas' ? 'canvas' : 'game')}
					>
						<option value="game">Game (main box)</option>
						<option value="canvas">Canvas (full-window overlay)</option>
					</select>
				</label>
				<label
					class="space-toggle"
					title="The component's size when a Repeat (count) lays it out as a segment, from its origin (0, 0) right and down. Set both for a segment drawn from rigs or text — those can't be measured, so without a size such segments stack. Empty = measured from what it draws."
				>
					Size
					<input
						type="number"
						min="1"
						placeholder="auto"
						aria-label="Component width"
						value={componentDraft.root.width ?? ''}
						disabled={isInspecting}
						onchange={(e) =>
							(e.currentTarget.value = setComponentSize('width', e.currentTarget.value))}
					/>
					×
					<input
						type="number"
						min="1"
						placeholder="auto"
						aria-label="Component height"
						value={componentDraft.root.height ?? ''}
						disabled={isInspecting}
						onchange={(e) =>
							(e.currentTarget.value = setComponentSize('height', e.currentTarget.value))}
					/>
				</label>
				{#if isInspecting}
					<span
						class="save-pill inspecting"
						title="A saved version is loaded read-only. It does not replace the latest. Go back to the latest, or restore this version to edit it and save it as a new one."
					>
						◷ Inspecting v{inspectingVersion} (read-only)
					</span>
					<button class="save-btn" type="button" onclick={backToLatest}>← Back to latest</button>
					<button
						class="save-btn"
						type="button"
						disabled={lease.readOnly}
						title={lease.readOnly
							? 'Another author holds this component — take over to restore a version.'
							: `Put v${inspectingVersion} back on the stage to edit. Nothing is saved until you press Save component, which stores it as a new version on top of the latest. Undo takes the latest back.`}
						onclick={restoreInspectedVersion}
					>
						↺ Restore this version
					</button>
				{:else if versionList && (versionList.versions.length > 0 || versionList.latest !== undefined)}
					<label
						class="space-toggle"
						title="Browse this component's saved version history. Inspect shows an older version read-only on the canvas. From there, Restore this version puts it back on the stage to edit and save as a new version; the versions in between are kept."
					>
						Version
						<select bind:value={pickVersion} disabled={versionBusy} aria-label="Version history">
							<option value="">history…</option>
							{#each historyVersions as v (v)}
								<option value={v}>
									v{v}{v === versionList.latest ? ' (latest)' : ''}
								</option>
							{/each}
						</select>
					</label>
					<button
						class="save-btn"
						type="button"
						disabled={versionBusy || pickVersion === '' || pickVersion === versionList.latest}
						title="Look at the selected version on the canvas. You can then restore it."
						onclick={() => {
							if (typeof pickVersion === 'number') void inspectVersion(pickVersion);
						}}
					>
						Inspect
					</button>
				{/if}
			{/if}
		</div>

		{#if componentDraft}
			<div class="eb-group">
				<div class="mode-toggle" role="group" aria-label="Component mode">
					<button
						type="button"
						class:on={!animating}
						aria-pressed={!animating}
						title="Design — build the component's nodes."
						onclick={() => (editorMode = 'design')}
					>
						Design
					</button>
					<button
						type="button"
						class:on={animating}
						aria-pressed={animating}
						disabled={isInspecting}
						title={isInspecting
							? 'Read-only — return to latest to animate.'
							: 'Animate — key the component\'s nodes on a Timeline. Every placed instance plays it when its "Plays on" signal fires. The canvas only selects in this mode.'}
						onclick={() => {
							editorMode = 'animate';
							animateVisited = true;
						}}
					>
						Animate
					</button>
				</div>
				{#if isProp && (!animating || animateTab === 'stateMachine')}
					<div class="mode-toggle" role="group" aria-label="Prop view">
						<button
							type="button"
							class:on={propView}
							aria-pressed={propView}
							title="Prop view: the prop drawn as the game draws it on its preview zone. Off: its nodes, to arrange them."
							onclick={() => (propView = !propView)}>Prop view</button
						>
						<button
							type="button"
							class:on={propCollider}
							aria-pressed={propCollider}
							disabled={!propView}
							title="The collider over the prop: deck, ramps, snap band, hole and solids, with their handles"
							onclick={() => (propCollider = !propCollider)}>Collider</button
						>
						<button
							type="button"
							class:on={propStandIn}
							aria-pressed={propStandIn}
							disabled={!propView}
							title="Show a character: a stand-in fisherman to drag under, onto and over the prop"
							onclick={() => (propStandIn = !propStandIn)}>Show a character</button
						>
					</div>
				{/if}
				<!-- Another author (or your own other tab) holds this component's lease → read-only
				     here. The draft saveState refuses to save (its blockWhen); Take over is always
				     offered. Promote-to-shared is a SEPARATE global key and is not lease-gated. -->
				<PresenceBanner {lease} />
				{#if busy}
					<span class="save-pill busy">Saving…</span>
				{:else if saveStatus?.kind === 'error'}
					<span class="save-pill error" title={saveStatus.message}>{saveStatus.message}</span>
				{:else if saveStatus?.kind === 'ok'}
					<span class="save-pill ok">{saveStatus.message}</span>
				{/if}
				<button
					class="save-btn primary"
					type="button"
					disabled={isInspecting || lease.readOnly}
					title={isInspecting
						? 'Read-only — return to latest to edit and save.'
						: lease.readOnly
							? 'Another author holds this component — take over to edit.'
							: 'Save this component, and this game’s defaults for it'}
					onclick={() => void saveComponent()}
				>
					Save component
				</button>
				{#if data.canPublishShared}
					<button
						class="save-btn"
						type="button"
						disabled={busy || isInspecting}
						title="Save a repo-wide copy to the shared library (_shared/editor-components). A project component of the same id still shadows it."
						onclick={() => void promoteToShared()}
					>
						Promote to shared
					</button>
				{/if}
				<button class="save-btn" type="button" onclick={() => void closeComponent()}>
					← All components
				</button>
			</div>
		{/if}
	</div>

	<div
		class="layout"
		class:resizing={resizing !== null}
		style="grid-template-columns: {panelColumns}"
	>
		<aside class="left" class:collapsed={leftCollapsed} inert={leftCollapsed}>
			{#snippet duplicateButton(def: ComponentDef)}
				{#if data.projectKey}
					<button
						type="button"
						class="cmp-dup"
						title={`Duplicate "${def.name}" as a new component of this project`}
						aria-label={`Duplicate component "${def.name}"`}
						disabled={writesBlocked || busy || duplicating || renaming}
						onclick={(e) => void duplicateComponentDef(e, def)}
					>
						⧉
					</button>
				{/if}
			{/snippet}
			{#snippet renameButton(def: ComponentDef)}
				{#if data.projectKey}
					<button
						type="button"
						class="cmp-dup"
						title={canRenameComponent(def)
							? `Rename "${def.name}"`
							: 'Duplicate it first to rename your copy'}
						aria-label={`Rename component "${def.name}"`}
						aria-disabled={!canRenameComponent(def)}
						disabled={writesBlocked ||
							busy ||
							duplicating ||
							renaming ||
							(componentDraft?.id === def.id && lease.readOnly)}
						onclick={(e) => void renameComponentDef(e, def)}
					>
						✎
					</button>
				{/if}
			{/snippet}
			{#snippet screensSection()}
				<PanelSection id="cmp-screens" title="Screens" count={screens.length}>
					<ul class="nav-list">
						{#each screens as screen (screen.id)}
							<li>
								<button
									type="button"
									class="nav-row"
									title="Back to the screens with this one open"
									onclick={async () => {
										if (componentDraft && !(await closeComponent())) return;
										rootLabel = null;
										onOpenScreen(screen.id);
									}}
								>
									{screen.name}
								</button>
							</li>
						{:else}
							<li class="muted">No screens yet.</li>
						{/each}
					</ul>
				</PanelSection>
			{/snippet}
			{#if !componentDraft}
				<div class="tab-body">
					{@render screensSection()}

					<PanelSection id="cmp-create" title="New component">
						<div class="create">
							<div class="create-row">
								<input
									type="text"
									placeholder="Component name…"
									bind:value={newName}
									onkeydown={(e) => {
										if (e.key === 'Enter') createComponent();
									}}
								/>
							</div>
							<div class="create-row">
								<select
									bind:value={newType}
									aria-label="Component type"
									title="Button = pre-wired clickable component: drop your art, then pick the Action on each placed instance"
								>
									<option value="blank">Blank</option>
									<option value="button">Button</option>
									<option value="readout">HUD readout</option>
									<option value="counter">Free-Spin Counter</option>
									{#if kindCapabilities(data.gameType, data.addOns).pots}
										<option value="pot">Pot Meter (Hold and Win)</option>
									{/if}
									{#if kindCapabilities(data.gameType, data.addOns).holdAndWin}
										<option value="respin">Respin Counter (Hold and Win)</option>
										<option value="jackpotTile">Jackpot Tile (Hold and Win)</option>
										<option value="jackpotBar">Jackpot Bar (Hold and Win)</option>
										<option value="totalWinBar">Total Win Bar (Hold and Win)</option>
										<option value="lettersStrip">Letters Strip (Hold and Win)</option>
										<option value="letterTile">Letter Tile (Hold and Win)</option>
										<option value="wheel">Wheel (Hold and Win)</option>
										<option value="respinCells">Respin Cell Tiles (Hold and Win)</option>
										<option value="cellTile">Cell Tile (Hold and Win)</option>
										<option value="lineOverlay">Line Overlay (Hold and Win coin board)</option>
									{/if}
								</select>
								{#if newType === 'blank'}
									<select bind:value={newCategory} aria-label="Component category">
										{#each CATEGORIES as c (c.id)}
											<option value={c.id}>{c.label}</option>
										{/each}
									</select>
								{/if}
								<button
									type="button"
									class="create-btn"
									disabled={!newName.trim()}
									onclick={createComponent}
								>
									Create
								</button>
							</div>
							{#if newType === 'button'}
								<p class="muted small">
									Drop your art (atlas regions, text) on the canvas — the whole component becomes
									the click area. Pick the <strong>Action</strong> (spin, menu, turbo…) on each
									placed instance in the scene editor. Click <strong>Save component</strong> when
									done — it is listed under
									<strong>UI</strong>.
								</p>
							{:else if newType === 'readout'}
								<p class="muted small">
									Empty, but pre-wired as a value readout: declares <strong>source</strong> (balance
									/ win / bet…) + the engine-fed <strong>value</strong>. Drop your own background +
									text on the canvas, then on the text that shows the number set
									<strong>Bind to param → Text ← value</strong>. Pick the <strong>source</strong> on
									each placed instance. Listed under <strong>UI</strong>.
								</p>
							{:else if newType === 'counter'}
								<p class="muted small">
									A project copy of the built-in <strong>Free-Spin Counter</strong>: frame +
									<strong>FREE SPIN</strong> caption + <strong>X OF Y</strong> value, already wired
									to the engine (<strong>source</strong> feed → <strong>value</strong>,
									<strong>visibleSource</strong> show/hide). Swap the frame art, restyle the text,
									or edit the <strong>label</strong> — then <strong>Save component</strong>. Listed
									under
									<strong>UI</strong>.
								</p>
							{:else if newType === 'pot'}
								<p class="muted small">
									A project copy of the built-in <strong>Pot Meter</strong>: the coded pot of the
									meter its <strong>meter</strong> param names. Click
									<strong>Edit inside Pot</strong> and drop your own nodes (a rig, an effect, art):
									they replace the coded drawing, and the pot still follows its level, grows, pulses
									and catches its flights. Place it on the <strong>Pots</strong> screen in place of
									the Pot Meter. Listed under <strong>UI</strong>.
								</p>
							{:else if newType === 'respin'}
								<p class="muted small">
									A project copy of the built-in <strong>Respin Counter</strong>: its frame, caption
									and value sit inside the coded <strong>Counter</strong> part. Click
									<strong>Edit inside Counter</strong> to restyle them or add your own nodes; the
									part pulses them on a reset or "+N" (<strong>pulseScale</strong>) and the "+N"
									still flies to it. Place it on the <strong>Respin counter</strong> screen in place
									of the Respin Counter. Listed under <strong>UI</strong>.
								</p>
							{:else if newType === 'jackpotTile'}
								<p class="muted small">
									A project copy of the built-in <strong>Jackpot Tile</strong>: its frame, caption
									and value sit inside the coded <strong>Tile</strong> part. Click
									<strong>Edit inside Tile</strong> to restyle them or add your own nodes; the part
									pulses them when the tile's own tier is won (<strong>winPulseScale</strong>).
									Point a Jackpot Bar's tiles at it with <strong>Component</strong> in Properties.
									Listed under <strong>UI</strong>.
								</p>
							{:else if newType === 'jackpotBar'}
								<p class="muted small">
									A project copy of the built-in <strong>Jackpot Bar</strong>: MINI · MINOR · MAJOR
									· GRAND tiles. Add your own frame around them, restyle each tile on its placement,
									or select a tile and switch its <strong>Component</strong> to your own Jackpot
									Tile copy. Place it on the <strong>Jackpot bar</strong> screen in place of the
									Jackpot Bar. Listed under <strong>UI</strong>.
								</p>
							{:else if newType === 'totalWinBar'}
								<p class="muted small">
									A project copy of the built-in <strong>Total Win Bar</strong>: its frame, caption
									and value sit inside the coded <strong>Bar</strong> part. Click
									<strong>Edit inside Bar</strong> to restyle them or add your own nodes. Turn on
									<strong>catchesCoins</strong> and the feature end's coins fly into this bar
									instead of the win meter; <strong>landPulseScale</strong> pulses it on each one.
									Place it on the <strong>Total win bar</strong> screen in place of the Total Win
									Bar. Listed under <strong>UI</strong>.
								</p>
							{:else if newType === 'lettersStrip'}
								<p class="muted small">
									A project copy of the built-in <strong>Letters Strip</strong>: Grand's column
									letters, one per reel. Set its <strong>tile</strong> to your own Letter Tile copy
									to draw every letter that way; blank keeps the game's own letters. Place it on the
									<strong>Letters</strong> screen in place of the Letters Strip. Listed under
									<strong>UI</strong>.
								</p>
							{:else if newType === 'letterTile'}
								<p class="muted small">
									A project copy of the built-in <strong>Letter Tile</strong>: one column letter,
									its dim and lit art and letter inside the coded <strong>Letter</strong> part.
									Click
									<strong>Edit inside Letter</strong> to restyle them or add your own nodes; each
									shows while the letter is dim or lit through
									<strong>letter.{'{reel}'}.lit</strong>. The part pulses them as the letter lights.
									Pick it as a Letters Strip's
									<strong>tile</strong>. Listed under <strong>UI</strong>.
								</p>
							{:else if newType === 'wheel'}
								<p class="muted small">
									A project copy of the built-in <strong>Wheel</strong>. Pick its art on the
									placement: a <strong>faceImage</strong> that turns, a <strong>rimImage</strong>
									and a
									<strong>pointerImage</strong> that stay put. Click
									<strong>Edit inside Wheel</strong>
									to add nodes that turn with the face. The prize labels and the landed outline stay the
									game's (switch them off with <strong>showLabels</strong> /
									<strong>showLanded</strong>). Place it on the <strong>Wheel</strong> screen in
									place of the Wheel. Listed under <strong>UI</strong>.
								</p>
							{:else if newType === 'respinCells'}
								<p class="muted small">
									A project copy of the built-in <strong>Respin Cell Tiles</strong>: the tile under
									every respin cell and the <strong>gap</strong> between cells. Set its
									<strong>tile</strong> to your own Cell Tile copy to draw every cell on it; blank
									stamps <strong>tileImage</strong>. Place it on the <strong>Respin board</strong>
									screen in place of the Respin Cell Tiles. Listed under <strong>UI</strong>.
								</p>
							{:else if newType === 'cellTile'}
								<p class="muted small">
									A project copy of the built-in <strong>Cell Tile</strong>: one respin cell's tile
									and a <strong>held</strong> overlay inside the coded <strong>Cell</strong> part.
									Click
									<strong>Edit inside Cell</strong> to restyle them or add your own nodes, on one
									cell's box; the board fits it to every cell. Show a node only while a coin holds
									the cell with <strong>Bind to value</strong> on <strong>held</strong>. Pick it as
									the Respin Cell Tiles' <strong>tile</strong>. Listed under <strong>UI</strong>.
								</p>
							{:else if newType === 'lineOverlay'}
								<p class="muted small">
									A project copy of the built-in <strong>Line Overlay</strong>: a coin board's
									paying lines. Restyle them on the placement (<strong>lineWidth</strong>,
									<strong>lineAlpha</strong>, <strong>lineColor</strong>, the tabs), or delete its
									<strong>Lines</strong> part and draw them with your own nodes. Place it on the
									<strong>Coin board</strong> screen. Listed under <strong>UI</strong>.
								</p>
							{/if}
						</div>
					</PanelSection>

					<PanelSection id="cmp-library" title="Components" count={components.length}>
						{#if components.length === 0}
							<p class="muted">No components yet. Create one above to start authoring.</p>
						{:else}
							<ComponentFinder {components}>
								{#snippet children(found)}
									<ComponentList
										components={found}
										onRowClick={(def) => void navigateTo(def, [], null)}
									>
										{#snippet actions(def)}
											{@render renameButton(def)}
											{@render duplicateButton(def)}
											<button
												type="button"
												class="cmp-del"
												title={`Delete component "${def.name}"`}
												aria-label={`Delete component "${def.name}"`}
												onclick={(e) => void deleteComponentDef(e, def)}
											>
												✕
											</button>
										{/snippet}
									</ComponentList>
								{/snippet}
							</ComponentFinder>
						{/if}
					</PanelSection>
				</div>
			{:else}
				{#if animating}
					<PanelSection id="cmp-animations" title="Animations">
						<EditorAnimationsList
							stateMachine={{
								shown: animateTab === 'stateMachine',
								layers: componentDraft?.stateMachine?.layers.length ?? 0,
								onOpen: () => (animateTab = 'stateMachine'),
							}}
							onShowTimeline={() => (animateTab = 'timeline')}
						/>
					</PanelSection>
				{/if}
				<div class="tabs" role="tablist" aria-label="Left panel">
					<button
						role="tab"
						aria-selected={leftTab === 'library'}
						class="tab"
						class:active={leftTab === 'library'}
						onclick={() => (leftTab = 'library')}
					>
						Library
					</button>
					<button
						role="tab"
						aria-selected={leftTab === 'outline'}
						class="tab"
						class:active={leftTab === 'outline'}
						onclick={() => (leftTab = 'outline')}
					>
						Outline
					</button>
					<button
						role="tab"
						aria-selected={leftTab === 'browse'}
						class="tab"
						class:active={leftTab === 'browse'}
						title="The screens and every component, to jump to another"
						onclick={() => (leftTab = 'browse')}
					>
						Browse
					</button>
					<button
						role="tab"
						aria-selected={leftTab === 'data'}
						class="tab"
						class:active={leftTab === 'data'}
						title="Read-only: this component's inputs, events, params and bound values"
						onclick={() => (leftTab = 'data')}
					>
						Data
					</button>
				</div>

				<div class="tab-body">
					{#if leftTab === 'data'}
						<EditorDataPanel def={componentDraft} onSelect={(id) => (selectedIds = [id])} />
					{:else if leftTab === 'browse'}
						{@render screensSection()}
						<PanelSection id="cmp-browse" title="Components" count={components.length}>
							<ComponentFinder {components}>
								{#snippet children(found)}
									<ComponentList
										components={found}
										onRowClick={(def) => void navigateTo(def, [], null)}
									>
										{#snippet actions(def)}
											{@render renameButton(def)}
											{@render duplicateButton(def)}
										{/snippet}
									</ComponentList>
								{/snippet}
							</ComponentFinder>
						</PanelSection>
					{:else if leftTab === 'library'}
						<PanelSection id="cmp-lib-elements" title="Elements">
							<ul>
								<EditorElementsPalette
									{onElementDragStart}
									segments={componentDraft
										? {
												componentId: defaultSegmentComponent(
													placeableComponents(components, componentDraft.id),
												),
											}
										: undefined}
								/>
							</ul>
						</PanelSection>

						{#if componentDraft}
							{@const placeable = placeableComponents(components, componentDraft.id)}
							<PanelSection id="cmp-lib-components" title="Components" count={placeable.length}>
								<ComponentFinder components={placeable}>
									{#snippet children(found)}
										<ul>
											<EditorElementsPalette {onElementDragStart} components={found} />
										</ul>
									{/snippet}
								</ComponentFinder>
							</PanelSection>
						{/if}

						<EditorAssetLibrary assets={data.assets} />
					{:else}
						<EditorOutline
							scene={componentScene}
							template={undefined}
							{selectedId}
							{selectedIds}
							onSelect={(id, e) =>
								e && (e.shiftKey || e.metaKey || e.ctrlKey)
									? (selectedIds = selectedIds.includes(id)
											? selectedIds.filter((x) => x !== id)
											: [...selectedIds, id])
									: (selectedIds = [id])}
							onRename={renameNode}
							onToggleLock={treeEditable ? toggleNodeLock : undefined}
							hiddenIds={outlineHidden}
							onToggleHide={toggleOutlineHidden}
							{isolatedId}
							onToggleIsolate={toggleIsolate}
							{stageHidden}
							onMove={treeEditable ? moveOutlineNode : undefined}
							{revealRequest}
							onCopy={animating
								? undefined
								: (id) => {
										if (!selectedIds.includes(id)) selectedIds = [id];
										copySelection();
									}}
							onPaste={clipboardWritable ? () => void pasteClipboard() : undefined}
							onDelete={treeEditable ? deleteFromOutline : undefined}
							onGroup={treeEditable ? groupFromOutline : undefined}
							bandOf={outlineBandOf}
						/>
					{/if}
				</div>
			{/if}
		</aside>

		<main class="canvas-area">
			{#if componentDraft && componentScene && propStageShown}
				<div class="canvas-slot" style="bottom: {dockHeight}px">
					<EditorPropStage
						def={componentDraft}
						version={editNonce}
						{componentMap}
						showCollider={propCollider}
						showStandIn={propStandIn}
						readOnly={isInspecting || lease.readOnly}
						onChanged={() => (editNonce += 1)}
						onStandIn={onPropStandIn}
					/>
				</div>
			{:else if componentDraft && componentScene}
				<div class="canvas-slot" style="bottom: {dockHeight}px">
					<EditorCanvas
						scene={componentScene}
						scenes={[componentScene]}
						mainSizesMap={projectMainSizes}
						frameWidth={frameSize.width}
						frameHeight={frameSize.height}
						layoutType={currentLayoutType}
						assets={data.assets}
						{componentMap}
						{onSpawn}
						bind:selectedIds
						onDelete={onDeleteNode}
						projectGameName={null}
						componentParams={resolvedParams}
						componentNest={componentEditorNest(trail, componentDraft)}
						guides={insidePart ? undefined : componentDraft.guides?.[currentLayoutType]}
						onGuidesChange={animating || insidePart ? undefined : setComponentGuides}
						redrawNonce={editNonce}
						onRigMeta={(meta) => (rigMeta = meta)}
						onEditInstance={animating ? undefined : (node) => void enterInstance(node)}
						animate={animating}
						onAnimateTransform={animating && keyingActive() ? keyStageTransform : undefined}
						onToggleMode={toggleEditorMode}
						{canUndo}
						{canRedo}
						onUndo={undoDraft}
						onRedo={redoDraft}
						onRevealSelection={revealInOutline}
						onStagePointer={animating && animateTab === 'stateMachine'
							? (kind, id) => stateMachinePanel?.stagePointer(kind, id)
							: undefined}
					/>
				</div>
			{:else}
				<div class="empty">
					<Emblem height={48} />
					<h2>Components</h2>
					<p>
						Author reusable game components — overlays, UI groups and scenery you place on your
						screens. Create one on the left, or open an existing component, then build its element
						tree on this stage. On a screen, double-click a placed component to edit it in place.
					</p>
				</div>
			{/if}
			{#if animateVisited}
				<DetachableDock
					storageKey="iw-editor-dock:components"
					shown={animating}
					sizeKey={animateTab}
					defaultHeight={animateTab === 'stateMachine' ? 380 : 305}
					title={animateTab === 'stateMachine' ? 'State machine' : 'Timeline'}
					bind:dockHeight
				>
					{#snippet tabs()}
						<div class="animate-tabs" role="tablist" aria-label="Animate panels">
							<button
								type="button"
								role="tab"
								class:on={animateTab === 'timeline'}
								aria-selected={animateTab === 'timeline'}
								onclick={() => (animateTab = 'timeline')}>Timeline</button
							>
							<button
								type="button"
								role="tab"
								class:on={animateTab === 'stateMachine'}
								aria-selected={animateTab === 'stateMachine'}
								title="Which timeline plays when: states, transitions and the inputs that move between them."
								onclick={() => (animateTab = 'stateMachine')}>State machine</button
							>
						</div>
					{/snippet}
					<div class="animate-pane" class:hidden={animateTab !== 'timeline'}>
						<EditorTimelinePanel
							scene={timelineScene}
							component={timelineComponent}
							selectedId={selectedIds.at(-1) ?? null}
							projectKey={data.projectKey}
							active={active && animating && animateTab === 'timeline'}
							listed={active && animating}
							openRequest={timelineOpenRequest}
							{rigMeta}
							componentParams={resolvedParams}
							cueLists={data.cueLists}
						/>
					</div>
					<div class="animate-pane" class:hidden={animateTab !== 'stateMachine'}>
						<EditorStateMachinePanel
							bind:this={stateMachinePanel}
							editVersion={editNonce}
							def={componentDraft}
							{savedDef}
							scene={timelineScene}
							projectKey={data.projectKey}
							active={active && animating && animateTab === 'stateMachine'}
							onChanged={() => (editNonce += 1)}
							onOpenTimeline={openTimelineFromStateMachine}
							componentParams={resolvedParams}
							onAddInput={isInspecting ? undefined : addComponentInput}
							onRenameInput={isInspecting ? undefined : (id) => void renameComponentInput(id)}
							onRemoveInput={isInspecting ? undefined : (id) => void removeComponentInput(id)}
						/>
					</div>
				</DetachableDock>
			{/if}
		</main>

		<aside class="properties" class:collapsed={rightCollapsed} inert={rightCollapsed}>
			<div class="right-body">
				{#if !componentDraft}
					<p class="muted hint">Open a component to edit its elements.</p>
				{:else}
					{#if copyOfShown}
						<EditorCopyOf
							current={componentDraft.copiedFrom?.id ?? null}
							builtins={copyOfBuiltins}
							guess={copyOfGuess}
							disabled={!treeEditable || lease.readOnly || writesBlocked}
							onChoose={setCopyOf}
						/>
					{/if}
					<EditorProperties
						node={selectedNode}
						layoutType={currentLayoutType}
						componentMode={true}
						onDirty={() => (editNonce += 1)}
						{rigMeta}
						spines={data.assets.spines}
						{pickSheets}
						componentParams={componentDraft.params ?? []}
						componentRoot={componentDraft.root}
						slotHostRig={selectedNode
							? slotHostRigOf(componentDraft.root.children, selectedNode.id)
							: null}
						componentSignals={draftSignals}
						componentInputs={draftInputs}
						onAddInput={addComponentInput}
						onRemoveInput={(id) => void removeComponentInput(id)}
						onRenameInput={(id) => void renameComponentInput(id)}
						onSetInputDefault={setComponentInputDefault}
						onSetInputSource={setComponentInputSource}
						flowVariables={data.flowVariables}
						{componentDraft}
						draftVersion={editNonce}
						componentReservedIds={savedRowIds}
						componentReadOnly={isInspecting}
						onRenameEvent={(id) => void renameComponentEvent(id)}
						onRemoveEvent={(id) => void removeComponentEvent(id)}
						onAddEvent={addComponentEvent}
						componentSignalScope={componentDraft.signalScope}
						componentSignalScopeKind={componentDraft.signalScopeKind}
						gameType={data.gameType}
						componentDefs={components
							.filter((c) => c.id !== componentDraft?.id)
							.map((c) => ({
								id: c.id,
								name: c.name,
								params: (c.params ?? []).map((p) => p.key),
							}))}
						addOns={data.addOns}
						instanceComponent={selectedNode?.kind === 'componentInstance'
							? (componentMap.get(selectedNode.componentId) ?? null)
							: null}
						repeaterSegmentDef={selectedNode?.kind === 'repeater'
							? (componentMap.get(selectedNode.componentId) ?? null)
							: null}
						onToggleParam={toggleComponentParam}
						onToggleStateParam={toggleButtonStateParam}
						onAddParam={addCustomParam}
						onRemoveParam={removeComponentParam}
						onSetParamDefault={setParamDefault}
						onSetParamOptions={setParamOptions}
						{fontParamKeys}
						onExposeTextParams={exposeTextParams}
						onUnexposeTextParams={unexposeTextParams}
						onExposeRigParam={exposeRigParam}
						onUnexposeRigParam={unexposeRigParam}
						onExposeImageParam={exposeImageParam}
						onUnexposeImageParam={unexposeImageParam}
						onToggleSignal={(key) => void toggleComponentSignal(key)}
						onSetSignalScope={setComponentSignalScope}
						projectParamDefaults={projectDefaults}
						onSetProjectParamDefault={setProjectParamDefault}
						projectLabel={defaultsPanelLabel}
						onOpenComponentEditor={() => {
							if (selectedNode?.kind === 'componentInstance') void enterInstance(selectedNode);
						}}
						onSetInstanceParam={(key, value) => {
							if (!selectedNode || selectedNode.kind !== 'componentInstance') return;
							const params = { ...(selectedNode.params ?? {}) };
							if (value === undefined) delete params[key];
							else params[key] = value;
							selectedNode.params = Object.keys(params).length ? params : undefined;
							editNonce += 1;
						}}
						onSetInstanceStateAnim={(nodeId, state, animation) => {
							if (!selectedNode || selectedNode.kind !== 'componentInstance') return;
							setInstanceStateAnim(selectedNode, nodeId, state, animation);
							editNonce += 1;
						}}
						onSetInstanceStateAnimOption={(nodeId, state, option, on) => {
							if (!selectedNode || selectedNode.kind !== 'componentInstance') return;
							if (setInstanceStateAnimOption(selectedNode, nodeId, state, option, on))
								editNonce += 1;
						}}
						onSetInstanceRigRest={(nodeId, patch) => {
							if (!selectedNode || selectedNode.kind !== 'componentInstance') return;
							setInstanceRigRest(selectedNode, nodeId, patch);
							editNonce += 1;
						}}
						onSetInstanceCueSignal={(nodeId, origSignal, signal) => {
							if (!selectedNode || selectedNode.kind !== 'componentInstance') return;
							setInstanceCueSignal(selectedNode, nodeId, origSignal, signal);
							editNonce += 1;
						}}
						onExposeInstanceParam={exposeNestedParam}
						onLinkInstanceParam={linkNestedParam}
						onUnlinkInstanceParam={unlinkNestedParam}
					>
						<!-- Save control + status for the per-project defaults SIDECAR (its own R2 key +
						     ETag, hence its own SaveState), rendered by the panel that edits it. Declared
						     here so the page keeps owning the transport — and its style scope. -->
						{#snippet projectDefaultsActions()}
							<span class="defaults-actions">
								<SaveStatusBadge
									state={defaultsSave}
									savedLabel="Saved"
									dirtyLabel="Unsaved"
									titles={{
										dirty: 'These values are not written to this game yet',
										saved: 'This game’s defaults for this component are up to date',
									}}
									overwritable
									onReloadTheirs={() => {
										if (componentDraft) void loadProjectDefaults(componentDraft.id, true);
									}}
									onOverwrite={() => void defaultsSave.save({ force: true })}
								/>
								<button
									class="save-btn"
									type="button"
									disabled={defaultsSave.busy || defaultsSave.blocked || !defaultsDirty}
									title="Write these values to this game's defaults for the open component"
									onclick={() => void defaultsSave.save()}
								>
									Save for this game
								</button>
								<button
									class="save-btn"
									type="button"
									title="Browse and restore earlier saved versions of this game's defaults for the open component"
									onclick={() => (defaultsHistoryOpen = true)}
								>
									History…
								</button>
							</span>
						{/snippet}
					</EditorProperties>
				{/if}
			</div>

			{#if componentDraft}
				<p class="muted hint foot">
					Component: <strong>{componentDraft.name}</strong> ·
					{#if insidePart}
						{insidePart.children.length} nodes inside {insidePart.label ?? insidePart.id} — they replace
						its coded drawing
					{:else}
						{componentDraft.root.children.length} nodes
					{/if}
				</p>
			{/if}
		</aside>

		<PanelResizers
			storageKey="iw-components-panels"
			bind:leftWidth
			bind:rightWidth
			bind:leftCollapsed
			bind:rightCollapsed
			bind:columns={panelColumns}
			bind:resizing
			leftLabel="Library and Outline panel"
			rightLabel="Properties panel"
		/>
	</div>
</div>

{#if componentDraft}
	<DocHistoryModal
		open={defaultsHistoryOpen}
		listUrl={defaultsHistoryUrl}
		docLabel={`defaults for ${componentDraft.name}`}
		dirty={defaultsDirty}
		onRestore={restoreDefaultsBackup}
		onclose={() => (defaultsHistoryOpen = false)}
	/>
{/if}

<style>
	.workspace {
		position: relative;
		display: flex;
		flex-direction: column;
		min-height: 0;
		color: #e8e8ee;
		background: #0b0b10;
	}
	/* The component action row, below the shared ToolTopBar chrome. Two groups
	   (breadcrumb/history · save/exit) pushed apart; wraps to a second line before
	   anything clips on a narrow window. */
	.editor-bar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: 8px 12px;
		flex: none;
		padding: 8px 24px;
		border-bottom: 1px solid #1c1c24;
		background: #0d0d12;
	}
	.eb-group {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 10px;
	}
	.crumbs {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 4px;
	}
	.crumb {
		font-size: 12px;
		padding: 3px 8px;
		border-radius: 999px;
		border: 1px solid transparent;
		background: none;
		color: #9a9aa6;
		white-space: nowrap;
	}
	button.crumb {
		cursor: pointer;
	}
	button.crumb:hover {
		color: #e8e8ee;
		border-color: #2a2a33;
	}
	/* The way out to the screens: drawn as a button, not as plain crumb text. */
	button.crumb.back {
		border-color: #2a2a33;
		background: #14141a;
		color: #c8c8d0;
	}
	button.crumb.back:hover {
		border-color: #7ee0c0;
		color: #7ee0c0;
	}
	.crumb.current {
		font-weight: 600;
		border-color: #2b6f5a;
		background: #14241d;
		color: #7ee0c0;
	}
	.crumb-sep {
		color: #55555f;
		font-size: 12px;
	}
	.nav-list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	.nav-row {
		width: 100%;
		text-align: left;
		font-size: 12px;
		padding: 4px 8px;
		border-radius: 6px;
		border: 1px solid transparent;
		background: none;
		color: #c8c8d0;
		cursor: pointer;
	}
	.nav-row:hover {
		background: #16161d;
		border-color: #2a2a33;
	}
	.counter {
		font-size: 11px;
		color: #888;
	}
	.save-pill {
		font-size: 11px;
		padding: 3px 9px;
		border-radius: 999px;
		border: 1px solid #2a2a33;
		color: #c8c8d0;
		white-space: nowrap;
	}
	.space-toggle {
		display: flex;
		align-items: center;
		gap: 5px;
		font-size: 11px;
		color: #888;
		white-space: nowrap;
	}
	.space-toggle input {
		width: 52px;
		font-size: 11px;
		padding: 2px 4px;
		border-radius: 6px;
		border: 1px solid #2a2a33;
		background: #14141a;
		color: #c8c8d0;
	}
	.space-toggle select {
		font-size: 11px;
		padding: 2px 6px;
		border-radius: 6px;
		border: 1px solid #2a2a33;
		background: #14141a;
		color: #c8c8d0;
	}
	.save-pill.busy {
		color: #d8c0ff;
		border-color: #3a2a4a;
	}
	.save-pill.ok {
		color: #7ee0c0;
		border-color: #234038;
	}
	.save-pill.error {
		color: #ff9a9a;
		border-color: #4a2a30;
		white-space: normal;
		max-width: 36rem;
		border-radius: 8px;
	}
	.save-pill.inspecting {
		color: #f0c674;
		border-color: #4a3a1f;
		background: #1a1408;
	}
	.save-btn:disabled {
		opacity: 0.4;
		cursor: default;
	}
	/* Badge + "Save for this game", rendered inside EditorProperties' defaults panel. */
	.defaults-actions {
		display: flex;
		align-items: center;
		gap: 6px;
		flex-wrap: wrap;
	}
	.save-btn {
		background: #14141a;
		border: 1px solid #2a2a33;
		color: #c8c8d0;
		font-size: 11px;
		padding: 5px 12px;
		border-radius: 6px;
		cursor: pointer;
		font-family: inherit;
	}
	.save-btn:hover {
		border-color: #7ee0c0;
		color: #7ee0c0;
	}
	.save-btn.primary {
		border-color: #6b5bff;
		color: #c8a3ff;
	}
	.save-btn.primary:hover {
		border-color: #7ee0c0;
		color: #7ee0c0;
	}

	.layout {
		position: relative;
		display: grid;
		grid-template-columns: 280px 1fr 320px;
		flex: 1 1 auto;
		min-height: 0;
	}
	.layout.resizing {
		cursor: col-resize;
		user-select: none;
	}
	/* While dragging, stop the canvas from swallowing the pointer so the drag tracks. */
	.layout.resizing .canvas-area {
		pointer-events: none;
	}
	.left,
	.properties {
		display: flex;
		flex-direction: column;
		min-height: 0;
		background: #0d0d12;
		overflow: hidden;
	}
	.left {
		min-width: 0;
		border-right: 1px solid #1c1c24;
	}
	.properties {
		min-width: 0;
		border-left: 1px solid #1c1c24;
	}
	.left.collapsed,
	.properties.collapsed {
		visibility: hidden;
		border: none;
	}
	.tabs {
		display: flex;
		gap: 2px;
		padding: 8px 8px 0;
		border-bottom: 1px solid #1c1c24;
	}
	.tab {
		background: transparent;
		border: 1px solid transparent;
		border-bottom: none;
		color: #888;
		font-size: 12px;
		padding: 6px 12px;
		border-radius: 6px 6px 0 0;
		cursor: pointer;
		font-family: inherit;
	}
	.tab.active {
		background: #14141a;
		border-color: #1f1f28;
		color: #e8e8ee;
	}
	.tab:disabled {
		opacity: 0.4;
		cursor: default;
	}
	.tab-body,
	.right-body {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		padding: 12px;
	}
	.canvas-area {
		min-height: 0;
		min-width: 0;
		background: #08080c;
		overflow: hidden;
		position: relative;
	}
	/* The canvas fills the area; a docked Animate panel lifts its bottom edge (inline `bottom`). */
	.canvas-slot {
		position: absolute;
		inset: 0;
	}
	.animate-pane.hidden {
		display: none;
	}
	.animate-pane {
		height: 100%;
		min-height: 0;
	}
	.animate-tabs {
		display: flex;
		gap: 2px;
		align-self: stretch;
		align-items: stretch;
	}
	.animate-tabs button {
		background: transparent;
		color: #8b93a1;
		border: none;
		border-bottom: 2px solid transparent;
		padding: 4px 10px;
		font: inherit;
		font-size: 12px;
		cursor: pointer;
	}
	.animate-tabs button.on {
		color: #7ee0c0;
		border-bottom-color: #7ee0c0;
	}
	.mode-toggle {
		display: inline-flex;
		border: 1px solid #2a2a36;
		border-radius: 6px;
		overflow: hidden;
	}
	.mode-toggle button {
		background: transparent;
		color: #a0a0b0;
		border: none;
		padding: 4px 12px;
		font-size: 12px;
		cursor: pointer;
	}
	.mode-toggle button.on {
		background: #24324a;
		color: #e8f2ff;
	}
	.mode-toggle button:disabled {
		opacity: 0.4;
		cursor: default;
	}
	.empty {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 14px;
		height: 100%;
		padding: 0 48px;
		text-align: center;
		color: #c8a3ff;
	}
	.empty h2 {
		font-size: 16px;
		margin: 0;
		color: #e8e8ee;
		letter-spacing: 0.02em;
	}
	.empty p {
		max-width: 460px;
		color: #888;
		font-size: 13px;
		line-height: 1.6;
		margin: 0;
	}

	.create {
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 10px;
		border: 1px solid #1f1f28;
		border-radius: 8px;
		background: #0b0b10;
		margin-bottom: 12px;
	}
	.create-row {
		display: flex;
		gap: 6px;
		align-items: center;
	}
	.create-row input {
		flex: 1;
		min-width: 0;
		background: #0b0b10;
		border: 1px solid #2a2a33;
		border-radius: 6px;
		padding: 6px 8px;
		color: #e8e8ee;
		font-size: 12px;
		font-family: inherit;
	}
	.create-row select {
		flex: 1;
		min-width: 0;
		background: #16131c;
		border: 1px solid #2a2433;
		border-radius: 6px;
		color: #c8a3ff;
		padding: 6px 8px;
		font-size: 12px;
		font-family: inherit;
	}
	.create-btn {
		background: #1a1622;
		border: 1px solid #6b5bff;
		color: #c8a3ff;
		padding: 6px 12px;
		font-size: 12px;
		border-radius: 6px;
		cursor: pointer;
		font-family: inherit;
	}
	.create-btn:hover:not(:disabled) {
		border-color: #7ee0c0;
		color: #7ee0c0;
	}
	.create-btn:disabled {
		opacity: 0.4;
		cursor: default;
	}

	.cmp-del {
		flex: 0 0 auto;
		background: transparent;
		border: 1px solid transparent;
		border-radius: 6px;
		color: #777;
		font-size: 12px;
		line-height: 1;
		padding: 5px 7px;
		cursor: pointer;
		font-family: inherit;
	}
	.cmp-dup {
		flex: 0 0 auto;
		background: transparent;
		border: 1px solid transparent;
		border-radius: 6px;
		color: #777;
		font-size: 12px;
		line-height: 1;
		padding: 5px 7px;
		cursor: pointer;
		font-family: inherit;
	}
	.cmp-dup:hover:not(:disabled, [aria-disabled='true']) {
		background: #16161c;
		border-color: #1f1f28;
		color: #c8a3ff;
	}
	.cmp-dup:disabled,
	.cmp-dup[aria-disabled='true'] {
		opacity: 0.4;
		cursor: default;
	}
	.cmp-del:hover {
		background: #2a161a;
		border-color: #4a2a30;
		color: #ff9a9a;
	}
	ul {
		list-style: none;
		padding: 0;
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	.muted {
		color: #777;
		font-size: 12px;
		line-height: 1.5;
	}
	.small {
		font-size: 11px;
	}
	.hint {
		margin: 0;
	}
	.foot {
		padding: 8px 12px;
		border-top: 1px solid #1c1c24;
	}
</style>
