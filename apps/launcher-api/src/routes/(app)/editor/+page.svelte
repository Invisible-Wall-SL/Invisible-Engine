<script lang="ts">
	import { afterNavigate, beforeNavigate, invalidateAll, replaceState } from '$app/navigation';
	import { flowHrefForInstance, hopRefusal } from '$lib/flowInstanceUi';
	import { page } from '$app/state';
	import {
		componentsHref,
		componentsTarget,
		editorActionUrl,
		editorArrival,
		editorSelfNavigation,
		isEditorSelfNavigation,
	} from '$lib/componentLinks';
	import { guardUnsavedWork } from '$lib/unsavedGuard';
	import { SHARED_LIBRARY_DENIED } from '$lib/roles';
	import ToolTopBar from '$lib/ToolTopBar.svelte';
	import CanvasModeBar from '$lib/CanvasModeBar.svelte';
	import InfoTip from '$lib/ui/InfoTip.svelte';
	import { SaveState } from '$lib/saveState.svelte';
	import { LeaseState } from '$lib/leaseState.svelte';
	import PresenceBanner from '$lib/PresenceBanner.svelte';
	import DocHistoryModal from '$lib/DocHistoryModal.svelte';
	import { pickSheetsFrom } from '$lib/pickSheets';
	import { askConfirm, askMessage, askText } from '$lib/dialogs.svelte';
	import {
		addOnSceneIds,
		buttonBindToInstance,
		componentOfferedForKind,
		engineOwnedOnly,
		findUnfilledRequiredSlots,
		getFullSceneSet,
		isSelfMountedBannerScreen,
		missingHoldAndWinScreens,
		withRemovedScreen,
		mergeMissingScreens,
		expandingBoardReserved,
		reserveExpandingBoard,
		hudScenes,
		coversBackgroundWindow,
		isCoverFitKind,
		isHudScene,
		listFullSceneSets,
		listImportableKinds,
		referenceLoadsAs,
		mountAnchor,
		resolveAnchorPreviewArt,
		DEFAULT_WIN_TIERS,
		winTierPresentationParams,
		resolveBucketBox,
		normalizeLayoutProfile,
		normalizeEditorGuides,
		isSceneRole,
		SCENE_ROLES,
		SCENE_ROLE_LABELS,
		defaultBetMenuScene,
		defaultAutoSpinScene,
		missingInfoPageScenes,
		inGameViewSceneIds,
		viewableModeIds,
		hasWorldCamera,
		rescaleCanvas,
		adoptMainLayout,
		resolveComponentParams,
		normalizeResolutionTiers,
		type LayoutProfile,
		type ResolutionTierId,
		type StoredResolutionTierId,
	} from 'engine-layout';
	import { modelOnlyResolutionTiers } from '$lib/resolutionTierIds';
	import ColorField from '$lib/ColorField.svelte';
	import MenuButton, { type MenuGroup } from '$lib/MenuButton.svelte';
	import { SLOT_GAME_KINDS } from 'constants-shared/gameKinds';
	import { BASE_GAME_MODE, builtinGameModes, holdAndWinModeDecl } from 'game-config';
	import { SPAWN_DEFAULT_CAP } from 'constants-shared/spawn';
	import { newPathNode } from '$lib/editor/pathNodeEdit';
	import { spawnsPlaced } from '$lib/editor/placedInstance';
	import { newTilemapAt } from '$lib/editor/tilemapEdit';
	import {
		basegameSceneId,
		moveSceneAroundWinLines,
		removeSceneAroundWinLines,
		sceneMirrored,
		sceneProjection,
		winLineSlot,
		withWinLineSlot,
	} from 'engine-layout';
	import {
		BOOT_SPLASH_DEFAULT_BACKGROUND,
		BOOT_SPLASH_DEFAULT_SIZE,
		BOOT_SPLASH_MAX_SIZE,
		BOOT_SPLASH_MIN_SIZE,
		normalizeBootSplashRef,
	} from 'constants-shared/bootSplash';
	import LayoutProfileEditor from '$lib/LayoutProfileEditor.svelte';
	// The ONE generated sound-name list (from `apps/lines/src/game/sound.ts`), reused so the win
	// component's per-tier SFX / BGM dropdowns offer the game's real sounds — not a hand-copied list.
	// The win-tier sound pickers offer the engine's own sounds PLUS this project's uploads.
	import type {
		ComponentDef,
		ComponentInstanceNode,
		ContainerNode,
		EditorGuides,
		GameJurisdiction,
		GameSettings,
		GameTemplate,
		LayoutDoc,
		LayoutNode,
		LayoutType,
		Scene,
		SceneSetOptions,
		SlotKind,
		TemplateSlot,
	} from 'engine-layout';
	import { onMount, untrack } from 'svelte';
	import EditorAssetLibrary from './EditorAssetLibrary.svelte';
	import EditorCanvas from './EditorCanvas.svelte';
	import EditorTimelinePanel from './EditorTimelinePanel.svelte';
	import EditorAnimationsList from './EditorAnimationsList.svelte';
	import { animateDragging, keyingActive, keyStageTransform } from './animateKeying.client.svelte';
	import EditorComponentPanel from './EditorComponentPanel.svelte';
	import ComponentList from './ComponentList.svelte';
	import ComponentWorkspace from './ComponentWorkspace.svelte';
	import {
		setInstanceCueSignal,
		setInstanceRigRest,
		setInstanceStateAnim,
		setInstanceStateAnimOption,
	} from './instanceOverrides';
	import type { ComponentOpenRequest } from './componentWorkspace';
	import ComponentFinder from './ComponentFinder.svelte';
	import EditorElementsPalette from './EditorElementsPalette.svelte';
	import EditorOutline from './EditorOutline.svelte';
	import EditorProperties, { SIGNAL_SUGGESTIONS_ID } from './EditorProperties.svelte';
	import EditorElementFx from './EditorElementFx.svelte';
	import EditorScreenFx from './EditorScreenFx.svelte';
	import { screenFxSettings } from '$lib/screenFx';
	import EditorWorldCamera from './EditorWorldCamera.svelte';
	import EditorGeneratedLevel from './EditorGeneratedLevel.svelte';
	import { generatedNodeOf } from '$lib/editor/generatedLevel';
	import { setSceneWorldOn } from '$lib/editor/worldCameraEdit';
	import {
		playElementFxPreview,
		playScreenTransitionPreview,
	} from './elementFxPreview.client.svelte';
	import type { ElementFxEntry } from 'constants-shared/elementFx';
	import type { ScreenTransitionSpec } from 'constants-shared/screenTransition';
	import EditorTemplatePanel from './EditorTemplatePanel.svelte';
	import PanelResizers from '$lib/ui/PanelResizers.svelte';
	import DetachableDock from './DetachableDock.svelte';
	import PanelSection from './PanelSection.svelte';
	import type { RigMeta } from './rigRuntime.client';
	import { fetchClips } from './editorFlipbooks.client';
	import { bindEditorProject } from './editorProject.client';
	import { registerCustomElementFx } from '$lib/customElementFx.svelte';
	import {
		findById,
		flattenSceneIds,
		genComponentId,
		removeNode,
		withoutComponentVersions,
	} from './layoutTree.client';
	import { setViewHidden } from './valuePreview.client.svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { isTypingTarget } from '$lib/editor/stageShortcuts';
	import {
		effectiveHiddenIds,
		groupNodes,
		lockedInTree,
		moveNode,
		slotHostRigOf,
		type DropZone,
	} from '$lib/editor/hierarchy';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
	/**
	 * The project this page was loaded for — the target of EVERY write it makes (the layout save,
	 * leases, component and timeline saves), never the live `data.projectKey`: a load rerun that
	 * fell back to the session's project must not move where this tab's state is written.
	 */
	// svelte-ignore state_referenced_locally
	const loadedProjectKey = data.projectKey;
	/** The page's data now describes another project: every save is blocked and a reload asked. */
	const projectDrift = $derived(data.projectKey !== loadedProjectKey);
	bindEditorProject(loadedProjectKey);
	// The project's shader effects, so the Element FX pickers list them and an entry naming one reads
	// and plays. Once, like the project itself: a page whose project moved is reloaded, not re-bound.
	registerCustomElementFx(untrack(() => data.customElementFx));

	/** Scenes the canvas renders. Lazily seeded with a `'main'` scene when the
	 * doc has none — persistence is handled by the debounced autosave below. */
	let scenes: Scene[] = $state(
		data.doc.scenes.length > 0
			? withoutComponentVersions(structuredClone(data.doc.scenes))
			: [{ id: 's_main', name: 'main', nodes: [] }],
	);
	let activeSceneIdx = $state(0);
	/** Editor-only: scene ids hidden from the composite canvas (the eye toggles in
	 * the Screens list). Persisted per-project (see the UI-layout block below) so the
	 * authoring view restores on reopen. The active scene always renders; others render
	 * dimmed unless hidden here. */
	let hiddenScenes = $state(new Set<string>());
	function toggleSceneVisible(id: string): void {
		const next = new Set(hiddenScenes);
		if (next.has(id)) next.delete(id);
		else next.add(id);
		hiddenScenes = next; // reassign so the canvas $effect re-runs
	}
	/** Editor-only "In-game view": the canvas draws the idle base game plus the screen being
	 * edited (`inGameViewSceneIds`), as the game shows them, instead of every menu, takeover and
	 * feature screen at once. Persisted with the rest of the UI layout. */
	let gameView = $state(true);
	/** The game mode In-game view shows (`undefined` = the base game): its screens stay on the
	 * canvas whichever screen is edited. Editing a mode screen switches to its mode. Persisted with
	 * the rest of the UI layout. */
	let viewMode = $state<string | undefined>(undefined);
	/** The canvas's "Any screen" picking: a click selects whatever is drawn under it, switching to
	 * that node's screen. Persisted with the rest of the UI layout. */
	let pickAnyScreen = $state(false);
	/** Canvas frame sizes per layoutType — `$state` (not `data.doc`) so loading a
	 * game scene that ships its own `mainSizesMap` resizes the canvas. */
	let mainSizesMap = $state(structuredClone(data.doc.mainSizesMap));

	/**
	 * The per-project LAYOUT PROFILE override, or `undefined` when the project inherits the
	 * pipeline default (`data.inheritedLayoutProfile`). `$state` so the Layout settings modal
	 * edits it live and the device bar / preview frame react. Persisted sparsely: omitted from
	 * the save payload when it equals the inherited default.
	 */
	let docLayoutProfile = $state<LayoutProfile | undefined>(
		data.doc.layoutProfile ? structuredClone(data.doc.layoutProfile) : undefined,
	);
	/** Lower-resolution art copies to write at publish (`LayoutDoc.resolutionTiers`): a 4K game ticks
	 * "half" to ship desktops and phones its art at half size. Saved with the doc; not an undo step. */
	/** Deleted screens whose built-in stays off (`LayoutDoc.removedScreens`); one back drops out. */
	let removedScreens = $state<string[]>(data.doc.removedScreens ?? []);
	let resolutionTiers = $state<ResolutionTierId[]>(
		normalizeResolutionTiers(data.doc.resolutionTiers) ?? [],
	);
	/** A 3D project's model tiers (`ultra`, `quarter`) this page shows no box for: saved back as
	 *  loaded, so an editor save never drops them (`$lib/resolutionTierIds`). */
	const modelOnlyTiers = modelOnlyResolutionTiers(data.doc.resolutionTiers);
	function setResolutionTier(tier: ResolutionTierId, on: boolean): void {
		resolutionTiers = on
			? [...new Set([...resolutionTiers, tier])]
			: resolutionTiers.filter((t) => t !== tier);
		markDirty();
	}
	/** The profile actually in force: the project override, else the inherited default. */
	const activeProfile = $derived<LayoutProfile>(docLayoutProfile ?? data.inheritedLayoutProfile);
	/** The BASE bucket — edits here write the node's base transform; other buckets write a
	 * sparse `overrides[bucketId]`. Generalises the former hardcoded `'desktop'` base. */
	const baseLayoutType = $derived(activeProfile.fallbackBucketId);
	/** Whether the Layout settings modal is open. */
	let layoutModalOpen = $state(false);
	// Every active bucket needs a game box (`mainSizesMap[id]`) or the Canvas Size panel +
	// node placement helpers would read `undefined.width`. Seed a missing bucket's game box
	// from the profile's design box. Converges (no write once all ids exist). This does NOT
	// mark the doc dirty — an untouched project keeps its exact `mainSizesMap`.
	$effect(() => {
		for (const b of activeProfile.buckets) {
			if (!mainSizesMap[b.id]) mainSizesMap[b.id] = { ...b.box };
		}
	});

	/** Open the Layout modal, forking an editable per-project copy from the inherited
	 * default when the project is still inheriting (so edits have something to mutate).
	 * The copy is sparse-omitted on save until it actually differs (see `buildDocPayload`). */
	function openLayoutModal(): void {
		if (!docLayoutProfile) {
			docLayoutProfile = structuredClone(
				$state.snapshot(data.inheritedLayoutProfile),
			) as LayoutProfile;
		}
		layoutModalOpen = true;
	}
	/** The main layout the screens are laid out against. An edit that picks another one is seen in
	 * its handler, before this follows; an undo or a load brings both along, so it only follows. */
	let laidOutFor = untrack(() => baseLayoutType);
	$effect(() => {
		laidOutFor = baseLayoutType;
	});
	/** What a placed component's param is when the node sets none: the default the game applies. */
	const unsetParam = (node: LayoutNode, key: string): unknown => {
		if (node.kind !== 'componentInstance') return undefined;
		const def = componentMap.get(node.componentId);
		return def && resolveComponentParams(def, undefined, componentDefaults[def.id])[key];
	};
	/**
	 * The author picked another main layout: every node moves onto it (`adoptMainLayout`), so an edit
	 * there is the node's own value and each other layout, the former main one included, keeps its
	 * look as an override.
	 */
	function followMainLayout(): void {
		const main = activeProfile.fallbackBucketId;
		const former = laidOutFor;
		if (main === former) return;
		laidOutFor = main;
		const { unkept } = adoptMainLayout(scenes, main, [...layoutTypes, former], {
			paramDefault: unsetParam,
		});
		if (!unkept) return;
		const label = activeProfile.buckets.find((b) => b.id === main)?.label ?? main;
		void askMessage({
			title: `${label} is the main layout`,
			message:
				`${unkept} value${unkept === 1 ? '' : 's'} set only on ${label} (a size, a pivot, a text ` +
				`style or a component option with no default) now show on the other layouts too. ` +
				`Undo brings the former main layout back.`,
		});
	}
	/** A Layout-editor edit: persist through the normal autosave path. */
	function onLayoutProfileChange(): void {
		followMainLayout();
		markDirty();
	}
	/** Drop the per-project override — the project re-inherits the pipeline default. */
	function revertLayoutProfile(): void {
		docLayoutProfile = undefined;
		followMainLayout();
		markDirty();
	}
	/** True when the project is overriding (its profile differs from the inherited default). */
	const layoutProfileIsOverride = $derived(
		!!docLayoutProfile &&
			JSON.stringify(docLayoutProfile) !== JSON.stringify(data.inheritedLayoutProfile),
	);
	/** Which built-in game layout to load — bound to the scene-bar picker. */
	let loadChoice = $state('');
	/** Sets the "Import composed reference" group offers (lines, ways, the Book-of reference) —
	 * those shipping a FILLED, art-bearing reference layout. The import fetch
	 * (`GET /api/editor/import`) returns the filled doc with its bare board-frame
	 * names rewritten to THIS project's atlas region, so the frame renders (§19.6). */
	const importableKinds = listImportableKinds();
	/** Kinds the "New game from kind" group offers. Broader than `importableKinds`:
	 * the engine-owned scaffold drops the frame art, so the art-less engine-skeleton
	 * kinds (ways/cluster/scatter) are scaffoldable here too (§19.5). */
	const fullSceneSets = listFullSceneSets();
	/** Author-created custom game KINDS (§21) — engine-skeleton `LayoutDoc`s saved to
	 * R2 — joining the built-in `fullSceneSets` in the "New game from kind" picker.
	 * Local `$state` (seeded from the load) so "Save as new game kind…" can refresh
	 * the list in place without a full page reload. */
	let customKinds = $state<{ id: string; name: string }[]>(data.customKinds);
	/** Hoisted selection. `selectedIds` is the source of truth (multi-select via
	 * shift-click in the canvas + outliner); `<EditorCanvas>` binds it. `selectedId`
	 * is the PRIMARY (last-picked) id — what the properties panel + outline highlight
	 * read. Assigning `selectedId` is sugar for replacing the whole selection. */
	let selectedIds = $state<string[]>([]);
	const selectedId = $derived(selectedIds.at(-1) ?? null);
	/** Anchor for outliner range (Shift) selection — the last single-clicked row. */
	let selectionAnchorId = $state<string | null>(null);
	// Keep the range anchor in sync when the selection collapses to a single node —
	// crucially this also catches CANVAS clicks (which mutate `selectedIds` via the
	// binding but can't touch `selectionAnchorId`), so a following Shift-click in the
	// outliner ranges from what's actually selected, not a stale row.
	$effect(() => {
		if (selectedIds.length === 1) selectionAnchorId = selectedIds[0];
		else if (selectedIds.length === 0) selectionAnchorId = null;
	});
	/** Select exactly one node (or clear, with `null`) — the common single-pick path. */
	function selectOnly(id: string | null): void {
		selectedIds = id ? [id] : [];
		selectionAnchorId = id;
	}
	/** Clear the whole selection. */
	function clearSelection(): void {
		selectedIds = [];
		selectionAnchorId = null;
	}
	/** Outliner row click with modifiers: Shift = contiguous range from the anchor,
	 * Ctrl/Cmd = toggle this row, plain = select only this row. */
	function selectFromOutline(id: string, e?: MouseEvent): void {
		if (e?.shiftKey && selectionAnchorId && editScene) {
			const order = flattenSceneIds(editScene.nodes);
			const a = order.indexOf(selectionAnchorId);
			const b = order.indexOf(id);
			if (a !== -1 && b !== -1) {
				const [lo, hi] = a < b ? [a, b] : [b, a];
				const rangeIds = order.slice(lo, hi + 1);
				selectedIds = [...rangeIds.filter((x) => x !== id), id]; // id stays primary
				return;
			}
		}
		if (e?.metaKey || e?.ctrlKey) {
			selectedIds = selectedIds.includes(id)
				? selectedIds.filter((x) => x !== id)
				: [...selectedIds, id];
			selectionAnchorId = id;
			return;
		}
		selectOnly(id);
	}

	// ---------- clipboard: copy / cut / paste / duplicate ----------
	// In-memory clipboard of plain node clones. Paste/duplicate mint fresh ids and a
	// small offset, then drop the copies into the ACTIVE scene (so paste also moves a
	// node between screens). Each op is ONE markDirty -> one undo step.
	const PASTE_OFFSET = 24;
	let clipboard = $state<LayoutNode[]>([]);
	function freshNodeId(): string {
		return 'n_' + Math.random().toString(36).slice(2, 10);
	}
	/** Recursively give a (plain) node + its descendants new ids, and drop `slotId`
	 * (a clone can't fill the same template slot). Mutates in place. */
	function reassignNodeIds(node: LayoutNode): void {
		node.id = freshNodeId();
		delete node.slotId;
		if (node.kind === 'container') for (const c of node.children) reassignNodeIds(c);
	}
	/** A fresh-id deep clone of a node, optionally nudged by PASTE_OFFSET. */
	function cloneNodeFresh(node: LayoutNode, offset: boolean): LayoutNode {
		const copy = $state.snapshot(node) as LayoutNode;
		reassignNodeIds(copy);
		if (offset) {
			copy.x = (copy.x ?? 0) + PASTE_OFFSET;
			copy.y = (copy.y ?? 0) + PASTE_OFFSET;
		}
		return copy;
	}
	/** The selected nodes minus any nested UNDER another selected node (so a selected
	 * container + its child copies once, not twice), in tree order. */
	function topLevelSelectedNodes(): LayoutNode[] {
		const sc = scenes[activeSceneIdx];
		if (!sc) return [];
		const sel = new Set(selectedIds);
		const out: LayoutNode[] = [];
		const walk = (nodes: LayoutNode[], underSelected: boolean): void => {
			for (const n of nodes) {
				const isSel = sel.has(n.id);
				if (isSel && !underSelected) out.push(n);
				if (n.kind === 'container') walk(n.children, underSelected || isSel);
			}
		};
		walk(sc.nodes, false);
		return out;
	}
	/** Append fresh clones to the active scene + select them. Shared by paste/duplicate. */
	function addClonesToActive(sources: LayoutNode[]): boolean {
		const sc = scenes[activeSceneIdx];
		if (!sc || sources.length === 0) return false;
		const fresh = sources.map((n) => cloneNodeFresh(n, true));
		const next = scenes.slice();
		next[activeSceneIdx] = { ...sc, nodes: [...sc.nodes, ...fresh] };
		scenes = next;
		selectedIds = fresh.map((n) => n.id);
		selectionAnchorId = selectedIds.at(-1) ?? null;
		markDirty();
		return true;
	}
	function copySelection(): boolean {
		const nodes = topLevelSelectedNodes();
		if (nodes.length === 0) return false;
		clipboard = nodes.map((n) => $state.snapshot(n) as LayoutNode);
		return true;
	}
	function cutSelection(): boolean {
		const nodes = topLevelSelectedNodes();
		if (nodes.length === 0) return false;
		clipboard = nodes.map((n) => $state.snapshot(n) as LayoutNode);
		onDeleteNodes(nodes.map((n) => n.id));
		return true;
	}
	function pasteClipboard(): boolean {
		return addClonesToActive(clipboard);
	}
	function duplicateSelection(): boolean {
		return addClonesToActive(topLevelSelectedNodes());
	}

	/** Duplicate a whole screen (fresh scene + node ids), inserted right after it. */
	function duplicateScene(idx: number): void {
		const sc = scenes[idx];
		if (!sc) return;
		const copy = $state.snapshot(sc) as Scene;
		delete copy.winLines; // one screen holds the win lines' place
		copy.id = (isHudScene(sc) ? 'hud_' : 's_') + Math.random().toString(36).slice(2, 10);
		copy.name = `${sc.name || sc.id} copy`;
		for (const n of copy.nodes) reassignNodeIds(n);
		const next = scenes.slice();
		next.splice(idx + 1, 0, copy);
		scenes = next;
		activeSceneIdx = idx + 1;
		clearSelection();
		markDirty();
	}
	/** Hoisted active layoutType. The base bucket ({@link baseLayoutType}) is the base;
	 * anything else routes edits into `node.overrides[layoutType]` (override mode). */
	let currentLayoutType = $state<LayoutType>(untrack(() => baseLayoutType));
	// Keep the active bucket valid when the profile changes (custom buckets / removal):
	// an unknown id snaps back to the base bucket so the device bar + frame stay coherent.
	$effect(() => {
		if (!activeProfile.buckets.some((b) => b.id === currentLayoutType)) {
			currentLayoutType = baseLayoutType;
		}
	});
	/** Per-`assetKey` animation + skin lists for every loaded rig bundle, reported by
	 * the canvas's WebGL sublayers — lets the Properties panel offer dropdowns. */
	let rigMeta = $state<Map<string, RigMeta>>(new Map());
	/** Right sidebar tab: which panel the properties column shows. The left column is
	 * now purely the Screens list (each active screen expands to its outline tree), so
	 * the Library, Components and (mode-gated) Template panels live here on the right.
	 * `template` is only reachable in Template-editor mode. */
	let rightTab = $state<'properties' | 'library' | 'template'>('properties');

	// ---------- persisted editor UI layout (tab + layer visibility) ----------
	// Per-project workspace state in localStorage ONLY — pure view state, never written to
	// the doc. Restores the active right tab and which screens are hidden when you reopen
	// the same project. Panel WIDTHS are owned by the shared <PanelResizers> (its own
	// key), so the resizable-sidebar behaviour is inherited by every editor-family tool.
	const uiKey = `iw-editor-ui:${loadedProjectKey}`;
	let leftWidth = $state(280);
	let rightWidth = $state(320);
	let leftCollapsed = $state(false);
	let rightCollapsed = $state(false);
	let panelColumns = $state('280px minmax(0, 1fr) 320px');
	let resizing = $state<'left' | 'right' | null>(null);
	/** What the docked Timeline takes from the stage's bottom edge (0 floating or in Design). */
	let dockHeight = $state(0);
	let uiLoaded = false;
	function loadUiState(): void {
		if (typeof localStorage === 'undefined') return;
		try {
			const raw = localStorage.getItem(uiKey);
			if (!raw) return;
			const s = JSON.parse(raw) as {
				rightTab?: string;
				hiddenScenes?: string[];
				gameView?: boolean;
				viewMode?: string;
				pickAnyScreen?: boolean;
				libExpanded?: string[];
			};
			// Only the always-available right tabs — `template` is mode-gated.
			if (s.rightTab === 'properties' || s.rightTab === 'library') rightTab = s.rightTab;
			if (Array.isArray(s.hiddenScenes)) {
				hiddenScenes = new Set(s.hiddenScenes.filter((x): x is string => typeof x === 'string'));
			}
			if (typeof s.gameView === 'boolean') gameView = s.gameView;
			if (typeof s.viewMode === 'string' && !activeSceneModeId) viewMode = s.viewMode;
			if (typeof s.pickAnyScreen === 'boolean') pickAnyScreen = s.pickAnyScreen;
			// Restore the expanded Library atlases — <EditorAssetLibrary> hydrates each
			// open key's regions on mount.
			if (Array.isArray(s.libExpanded)) {
				const exp: Record<string, boolean> = {};
				for (const k of s.libExpanded) if (typeof k === 'string') exp[k] = true;
				expanded = exp;
			}
		} catch {
			/* corrupt prefs — ignore */
		}
	}
	$effect(() => {
		// Re-serialise whenever any tracked piece changes (after the initial load).
		const snapshot = JSON.stringify({
			rightTab,
			hiddenScenes: [...hiddenScenes],
			gameView,
			viewMode,
			pickAnyScreen,
			libExpanded: Object.keys(expanded).filter((k) => expanded[k]),
		});
		if (!uiLoaded || typeof localStorage === 'undefined') return;
		try {
			localStorage.setItem(uiKey, snapshot);
		} catch {
			/* quota / disabled — ignore */
		}
	});
	/** Whether the asset-warning detail list is expanded (from the header pill). */
	let showContentWarnings = $state(false);
	/** The template currently being viewed/edited — starts as the project's
	 * resolved template and is swapped by the game-type selector so you can load
	 * and see any game type's template (e.g. `holdAndWin`). Drives the slot panel. */
	let activeTemplate = $state<GameTemplate | undefined>(data.template);
	/** Required slots of {@link activeTemplate} left unfilled by the current
	 * scenes (§7.1) — derived live so it tracks both edits and template switches. */
	const warnings = $derived(
		activeTemplate ? findUnfilledRequiredSlots({ ...data.doc, scenes }, activeTemplate) : [],
	);

	/** Known asset keys + bundle prefixes from the project's asset list — used by
	 * the live content-warning check below. This is the single home for the check:
	 * it must run client-side so warnings track edits before any save, and
	 * `$lib/server` can't be imported into the browser bundle. */
	const knownAssets = $derived.by(() => {
		const keys = new Set<string>();
		const prefixes: string[] = [];
		for (const a of data.assets.atlases) keys.add(a.key);
		for (const s of data.assets.spines) {
			keys.add(s.key);
			prefixes.push(s.key.endsWith('/') ? s.key : `${s.key}/`);
		}
		for (const sh of data.assets.sheets) {
			keys.add(sh.key);
			prefixes.push(sh.key.endsWith('/') ? sh.key : `${sh.key}/`);
		}
		return { keys, prefixes };
	});

	function isKnownAsset(assetKey: string): boolean {
		if (knownAssets.keys.has(assetKey)) return true;
		return knownAssets.prefixes.some((p) => assetKey.startsWith(p));
	}

	/** Ids of the project's authored flipbook clips — `null` until the shared list resolves. Read
	 * ONLY by {@link contentWarnings}; the Library, the Properties picker and the canvas each read
	 * the same cached list for their own purposes. */
	let clipIds = $state<Set<string> | null>(null);
	void fetchClips().then((list) => {
		clipIds = new Set(list.map((c) => c.id));
	});

	/** Live, non-blocking content warnings (missing/unassigned asset references),
	 * surfaced next to the slot warnings. Recomputed as the author edits. */
	const contentWarnings = $derived.by(() => {
		const out: { sceneId: string; nodeId: string; message: string }[] = [];
		const walk = (nodes: LayoutNode[], sceneId: string): void => {
			for (const n of nodes) {
				if (!n.bind && (n.kind === 'sprite' || n.kind === 'spine')) {
					const key = n.assetKey?.trim();
					if (!key) {
						out.push({
							sceneId,
							nodeId: n.id,
							message: `${n.kind} "${n.label ?? n.id}" has no asset`,
						});
					} else if (!isKnownAsset(key)) {
						out.push({
							sceneId,
							nodeId: n.id,
							message: `${n.kind} "${n.label ?? n.id}" → missing asset "${key}"`,
						});
					}
				}
				// A `flipbook` node references a CLIP, not an asset key, so `isKnownAsset` can't see it —
				// and a dangling clip is the quietest failure in the editor: the node keeps its
				// transform and draws nothing at all in the game (no whole-sheet fallback, by design).
				// Only flagged once the clip list has actually landed, so the warning pill doesn't
				// blink "missing" for every placement during the first paint.
				if (n.kind === 'flipbook' && clipIds !== null && !clipIds.has(n.clipId)) {
					out.push({
						sceneId,
						nodeId: n.id,
						message: `flipbook "${n.label ?? n.id}" → missing clip "${n.clipId}"`,
					});
				}
				// A CUE's target clip is quieter still. The node keeps drawing its resting clip, so the
				// only symptom is a character that never reacts — no blank, no console error — and
				// nothing else in the doc references that clip, so a rename in Invisible Flipbook
				// breaks it invisibly. Same clip-list gate as above.
				if (n.kind === 'flipbook' && clipIds !== null) {
					for (const cue of n.cues ?? []) {
						if (!cue.clipId || clipIds.has(cue.clipId)) continue;
						out.push({
							sceneId,
							nodeId: n.id,
							message: `flipbook "${n.label ?? n.id}" → cue "${cue.signal}" missing clip "${cue.clipId}"`,
						});
					}
				}
				if (n.kind === 'container') walk(n.children, sceneId);
			}
		};
		for (const s of scenes) walk(s.nodes, s.id);
		return out;
	});
	/** Template-authoring mode (§7.5): tag nodes as slots + export a `GameTemplate`
	 * instead of just filling one. Normal mode is unchanged when this is off. */
	let templateMode = $state(false);
	/**
	 * Design (today's Scene Editor) or Animate (Rive plan Phase 3): Animate opens the active
	 * screen's timelines in the shared Timeline panel and makes the canvas select-only. While it is
	 * on, the Timeline owns Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y / Ctrl+S / Ctrl+D / Delete for the
	 * timeline, and the scene's own undo, clipboard and delete stand down (`onEditorKeyDown`, the
	 * canvas's `animate` prop) — so one key never edits two documents.
	 */
	let editorMode = $state<'design' | 'animate'>('design');
	const animating = $derived(editorMode === 'animate');
	/** The Timeline panel mounts on the first visit to Animate and then stays (hidden in Design),
	 *  so leaving Animate never drops an unsaved timeline. */
	let animateVisited = $state(false);

	// ---------- components (§8.4, Rive plan Phase 4) ----------
	// The Screens side places `componentInstance`s; the Components side
	// (`ComponentWorkspace`) authors the defs on the same stage. Double-click a placed instance,
	// or pick a component in the left pane, to edit it in place.

	/** Which side of the editor is on the stage. The Components side mounts on first visit and
	 * then stays (hidden on the Screens side) rather than rebuilding its canvas on every trip. */
	let workspaceView = $state<'screens' | 'components'>('screens');
	const componentsView = $derived(workspaceView === 'components');
	let workspaceMounted = $state(false);
	let componentRequest = $state<ComponentOpenRequest | null>(null);
	let componentRequestSeq = 0;

	/** Show the Components side on `id` (`null` = its home). `rootLabel` is the screen the author
	 * came from; `def`/`etag` carry a component this page just created. */
	function openComponents(
		id: string | null,
		rootLabel: string | null,
		created?: { def: ComponentDef; etag: string | null },
	): void {
		// The Screens canvas stays mounted underneath and listens for Delete — drop its selection
		// so a key meant for the component can never delete a screen node.
		clearSelection();
		componentRequest = {
			seq: ++componentRequestSeq,
			id,
			rootLabel,
			...(created ? { def: created.def, etag: created.etag } : {}),
		};
		workspaceMounted = true;
		workspaceView = 'components';
	}

	/** Ask the Components side to close its component (asking about unsaved work) and step back. */
	function requestExitComponents(): void {
		componentRequest = { seq: ++componentRequestSeq, id: null, rootLabel: null, exit: true };
	}

	function backToScreens(): void {
		workspaceView = 'screens';
		setEditorUrl(undefined);
	}

	function openScreenById(id: string): void {
		const idx = scenes.findIndex((s) => s.id === id);
		if (idx !== -1) selectScene(idx);
		backToScreens();
	}

	/** Double-click on a placed instance: edit its def in place, the active screen as the root. */
	function editInstanceInPlace(node: ComponentInstanceNode): void {
		openComponents(node.componentId, activeScene?.name || activeScene?.id || null);
	}

	/** *Show in Flow* (Rive plan §6.2 step 4): Invisible Flow on the node naming this placement, or
	 *  on its palette entry — always with this tab's project pinned, so the other tool opens on the
	 *  project this one was loaded for (the 4a lesson), whatever the session has moved to. A plain
	 *  navigation (not `goto`): the other tool is a full page load, and the `beforeunload` guard
	 *  below still asks about unsaved work.
	 *
	 *  Only from a clean, idle doc (`hopRefusal`): otherwise a dialog says the pill's way out and
	 *  the author stays. Never through `lastError`, which is the save pill's own. */
	async function showInFlow(nodeId: string): Promise<void> {
		const why = hopRefusal({
			what: 'layout',
			status: saveState.status,
			dirty: saveState.dirty,
			readOnly: lease.readOnly,
			// A dirty layout saves itself unless it is a cross-type preview (Save as / Discard), the
			// tab's project drifted (the banner's Reload), or the autosave failed (the pill's Save).
			manual: crossTypeLoaded
				? 'cross-type'
				: projectDrift
					? 'drift'
					: saveState.status === 'error'
						? 'save'
						: undefined,
		});
		if (why) {
			await askMessage({ title: 'Not yet', message: why });
			return;
		}
		window.location.assign(flowHrefForInstance(loadedProjectKey, nodeId));
	}

	/** Keep the address bar on what is open, so a reload or a shared link lands there. Shallow:
	 * no navigation, no reload of the page data. */
	function setEditorUrl(target: string | null | undefined): void {
		const params = new URLSearchParams(page.url.searchParams);
		// Always pinned to the loaded project, so a reload, a bookmark or a copied link of this tab
		// opens the project it shows. (Shallow: the URL a later load rerun uses is not guaranteed
		// to follow, which is why every write names `loadedProjectKey` itself.)
		if (loadedProjectKey) params.set('project', loadedProjectKey);
		const href =
			target === undefined
				? (() => {
						params.delete('component');
						params.delete('view');
						const q = params.toString();
						return `/editor${q ? `?${q}` : ''}`;
					})()
				: componentsHref(target, params);
		if (href !== `${page.url.pathname}${page.url.search}`) replaceState(href, {});
	}

	let arrived = false;
	afterNavigate(({ to }) => {
		const arrival = editorArrival(to, arrived);
		if (!arrival) return;
		arrived = true;
		// Pins `?project=` into the address bar too (`setEditorUrl`).
		setEditorUrl(arrival.target);
		if (arrival.target !== undefined) openComponents(arrival.target, null);
	});
	// A link to `/editor` followed from inside `/editor` (the tool bar's Component Editor card, a
	// deep link) does not remount this page, and the page holds ONE project's screens, components,
	// ETags and leases. So it never runs as a navigation: the same project is applied in place,
	// anything else is a full document load (`editorSelfNavigation`).
	beforeNavigate((navigation) => {
		const to = navigation.to?.url;
		if (navigation.willUnload || !to || !isEditorSelfNavigation(navigation)) return;
		navigation.cancel();
		if (editorSelfNavigation(to, loadedProjectKey) === 'reload') {
			window.location.assign(to.href);
			return;
		}
		const target = componentsTarget(to.searchParams);
		if (target !== undefined) openComponents(target, null);
		else if (componentsView) requestExitComponents();
	});
	// Should the data ever arrive for another project, reload rather than hold two projects'
	// state. The reload can be refused (the unsaved-work prompt), so `projectDrift` also blocks
	// every save until it happens.
	$effect(() => {
		if (projectDrift) window.location.reload();
	});

	/** The two editor modes. */
	let mode = $state<'scene' | 'template'>('scene');
	/** The game's real sounds for the win component's per-tier SFX / BGM dropdowns — the ONE generated
	 * enum (`engine-flow-v2`). BGM = the `bgm_*` beds; SFX = the non-bgm cues (`sfx_*` / `jng_*`). This
	 * is the SHIPPED (`apps/lines`) sound set — a game with its own `sounds.json` isn't reflected yet. */

	/**
	 * Rebuild the `win` component's per-tier PRESENTATION groups from the ACTIVE game config's big
	 * tiers (`data.winTiers`, else the built-in {@link DEFAULT_WIN_TIERS}), so its rig/animation/
	 * duration/sound groups mirror the config panel's authored tiers (keyed by alias) AND its SFX / BGM
	 * fields render as dropdowns of the game's real sounds. The base/shared params (before the first
	 * per-tier group) are kept verbatim; only the generated tail is replaced. Options are an editor-only
	 * hint (never saved to a placement / the runtime def), so this is byte-identical at runtime. Any
	 * other component passes through untouched.
	 */
	function withConfigWinTiers(defs: ComponentDef[]): ComponentDef[] {
		const tiers = data.winTiers ?? DEFAULT_WIN_TIERS;
		return defs.map((def) => {
			if (def.id !== 'win' || !def.params) return def;
			// Base/shared params carry no group or the shared "Animations (all tiers)" group; every
			// per-tier param lives under its tier's own group — so keep the former, regenerate the latter.
			const base = def.params.filter((p) => !p.group || p.group === 'Animations (all tiers)');
			return {
				...def,
				params: [...base, ...winTierPresentationParams(tiers)],
			};
		});
	}

	/** Components the project can use (shared + project shadow), as stored — what the Components
	 * side seeds from and saves. Kept apart from {@link components} because the `win` tier groups
	 * are an editor-only hint that must never reach a saved def. */
	let storedComponents = $state<ComponentDef[]>(structuredClone(data.components));
	/** id → the ETag a component's next save must match (`null` = create), for the defs this page
	 * knows one for. A def refreshed from the listing has none here: the Components side reads it
	 * when it opens that def. */
	let storedEtags = $state<Record<string, string | null>>({ ...data.componentEtags });
	/** componentId → this game's defaults, which placed instances draw and the instance panel reads.
	 * Seeded from the load, then kept on what the Components side saves or reads, so a default set
	 * there shows on the screen without a reload. */
	let componentDefaults = $state<Record<string, Record<string, unknown>>>({
		...data.componentDefaults,
	});
	/** The same list with the `win` tier groups rebuilt — drives the picker + the canvas's
	 * `componentInstance` resolution. */
	const components = $derived(withConfigWinTiers(storedComponents));
	/** Status pill for the "Edit as component" materialize→open-tool flow. */
	let componentBusy = $state(false);
	let componentStatus = $state<{ kind: 'ok' | 'error'; message: string } | null>(null);

	/** id → def map, so the canvas resolves a `componentInstance` without the engine
	 * registry (the editor canvas is its own renderer). Resolve a placement through `instanceDef`. */
	const componentMap = $derived(new Map<string, ComponentDef>(components.map((c) => [c.id, c])));

	/** The project's component ids + names — feeds the `repeater` node's `componentId`
	 * picker in Properties (reusing the SAME list the picker/canvas already resolve, not a
	 * re-fetch). */
	const componentDefs = $derived(
		components.map((c) => ({
			id: c.id,
			name: c.name,
			params: (c.params ?? []).map((p) => p.key),
		})),
	);

	/** Atlas/sheet manifests an `image`-kind param can pick frames from (the region
	 * picker source). Atlas pages aren't manifests, so only `atlas-manifest`s + sheets. */
	const pickSheets = $derived(pickSheetsFrom(data.assets));

	/**
	 * Normalise a container into a component `root`: identity placement, keeping only
	 * its children + box (id/kind/children/width/height/label). A component is authored
	 * in LOCAL space — the `componentInstance` node positions it — so the root must carry
	 * NO transform of its own. This keeps the engine path (which applies `root`'s
	 * transform via `LayoutNodeView`) and the editor canvas (which skips it) in agreement
	 * and stops a dropped instance from being offset by a baked-in scene transform.
	 * Enforced authoritatively on save by `componentStorage.normalizeComponent`.
	 */
	function toComponentRoot(container: ContainerNode): ContainerNode {
		// `$state.snapshot` (not `structuredClone`): `container` is the selected node,
		// a reactive proxy `structuredClone` can't clone (DataCloneError).
		const clone = $state.snapshot(container) as ContainerNode;
		const root: ContainerNode = {
			id: clone.id,
			kind: 'container',
			x: 0,
			y: 0,
			children: clone.children,
		};
		if (clone.width !== undefined) root.width = clone.width;
		if (clone.height !== undefined) root.height = clone.height;
		if (clone.label !== undefined) root.label = clone.label;
		return root;
	}

	/**
	 * Convert a top-level SCENE container into a `componentInstance` referencing
	 * `def`, IN PLACE by id so the selection + z-order survive (same discipline as
	 * `onConvertToReelGrid` / `onConvertToParametricButton`). The component root is
	 * authored in LOCAL space (no transform of its own — see `toComponentRoot` /
	 * `identityComponentRoot`), so the instance must carry the container's transform
	 * to sit exactly where the container did: the def children keep their local
	 * coordinates and are positioned by the instance. Returns `true` when the node
	 * was found + replaced.
	 */
	function linkContainerToComponentInstance(container: ContainerNode, def: ComponentDef): boolean {
		const next = scenes.slice();
		const sc = next[activeSceneIdx];
		const nodes = sc.nodes.slice();
		const idx = nodes.findIndex((n) => n.id === container.id);
		if (idx === -1 || nodes[idx].kind !== 'container') return false;
		const old = nodes[idx];
		const instance: ComponentInstanceNode = {
			id: old.id,
			kind: 'componentInstance',
			componentId: def.id,
			x: old.x,
			y: old.y,
		};
		// Carry the container's transform/placement so the instance lands in the same
		// spot. The def root is identity-placed, so these belong on the instance node.
		if (old.label !== undefined) instance.label = old.label;
		if (old.anchor !== undefined) instance.anchor = old.anchor;
		if (old.scale !== undefined) instance.scale = old.scale;
		if (old.rotation !== undefined) instance.rotation = old.rotation;
		if (old.alpha !== undefined) instance.alpha = old.alpha;
		if (old.zIndex !== undefined) instance.zIndex = old.zIndex;
		if (old.coverScale !== undefined) instance.coverScale = old.coverScale;
		if (old.fit !== undefined) instance.fit = old.fit;
		if (old.overrides !== undefined) instance.overrides = old.overrides;
		if (old.visibleFor !== undefined) instance.visibleFor = old.visibleFor;
		if (old.screenAnchor !== undefined) instance.screenAnchor = old.screenAnchor;
		if (old.slotId !== undefined) instance.slotId = old.slotId;
		if (old.locked !== undefined) instance.locked = old.locked;
		nodes[idx] = instance;
		next[activeSceneIdx] = { ...sc, nodes };
		scenes = next;
		return true;
	}

	/**
	 * "Edit as component" from Properties: turn the selected SCENE container into a
	 * reusable component and a `componentInstance` that REFERENCES it, then open the
	 * def in the standalone Component Editor in THIS window.
	 *
	 * Two cases, both non-destructive to an already-authored def:
	 *  - **First extraction** (no same-name project component yet): MATERIALISE the
	 *    container's sub-tree into a new project `ComponentDef` (identity root) and
	 *    POST it once. This is the ONLY path that writes a def from the container's
	 *    children.
	 *  - **Existing same-name def**: LINK the container to that def WITHOUT
	 *    re-POSTing — never overwrite a def the author already edited in the
	 *    Component Editor (the old "idempotent re-POST" clobbered the saved children
	 *    with the scene container's stale, sprite-less sub-tree).
	 *
	 * Either way the scene container becomes a `componentInstance`, so subsequent
	 * component edits flow back into the scene and the destructive re-extraction can
	 * no longer happen (the button is gated to plain `container` nodes; an instance
	 * uses "Edit in Component Editor", which only navigates). The conversion is
	 * persisted via `markDirty()` + an explicit save before navigation.
	 */
	async function editContainerAsComponent(container: ContainerNode): Promise<void> {
		if (componentBusy) return;
		if (projectDrift) {
			componentStatus = { kind: 'error', message: 'This tab’s project changed — reload first.' };
			return;
		}
		componentBusy = true;
		componentStatus = null;
		// Bail BEFORE creating the def if the scene can't be persisted (e.g. another
		// author saved first): pressing on would create a component in R2, fail to
		// persist the scene's link to it, then navigate away — orphaning the def and
		// losing the conversion. The save pill explains why nothing happened.
		if (saveState.dirty && !crossTypeLoaded && !(await save())) {
			componentStatus = { kind: 'error', message: 'Save the scene first — see the save status.' };
			componentBusy = false;
			return;
		}
		const name = container.label || 'Component';
		const existing = components.find((c) => c.scope === 'project' && c.name === name);
		let createdEtag: string | null = null;
		try {
			let def: ComponentDef;
			if (existing) {
				// Reuse the already-authored def as-is — DO NOT overwrite it with the
				// scene container's (possibly stale) children. Just link + open it.
				def = existing;
			} else {
				def = {
					id: genComponentId(),
					name,
					version: 1,
					scope: 'project',
					category: 'overlay',
					root: toComponentRoot(container),
				};
				const res = await fetch('/api/editor/component', {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					// A freshly-generated id ⇒ a create: `baseEtag: null` asserts it (`ifNoneMatch:'*'`)
					// so this never silently overwrites an existing def, and satisfies the required
					// precondition (Phase 1 of `docs/design/multi-user-concurrency.md`).
					body: JSON.stringify({ ...def, project: loadedProjectKey, baseEtag: null }),
				});
				if (!res.ok) {
					let message = 'Component save failed';
					try {
						const b = (await res.json()) as { message?: string };
						if (b?.message) message = b.message;
					} catch {
						/* non-JSON error body */
					}
					componentStatus = { kind: 'error', message };
					return;
				}
				const out = (await res.json().catch(() => ({}))) as { etag?: string | null };
				createdEtag = out.etag ?? null;
				// Reflect the new def locally so the picker + canvas resolve it immediately.
				storedComponents = [...storedComponents, def];
				storedEtags = { ...storedEtags, [def.id]: createdEtag };
			}
			// Link the scene container to the def (container → componentInstance), so
			// component edits reflect into the scene, and persist the conversion before
			// navigating away.
			const linked = linkContainerToComponentInstance(container, def);
			if (linked) {
				markDirty();
				// Refuse to navigate if the link didn't persist — the def now exists, so
				// leaving here would strand it unreferenced and drop the conversion.
				if (!crossTypeLoaded && !(await save())) {
					componentStatus = {
						kind: 'error',
						message:
							'Component created, but the scene link could not be saved — see the save status.',
					};
					return;
				}
			}
			componentStatus = {
				kind: 'ok',
				message: existing ? 'Linked to component' : 'Component created',
			};
			openComponents(
				def.id,
				activeScene?.name || activeScene?.id || null,
				existing ? undefined : { def, etag: createdEtag },
			);
		} catch (e) {
			componentStatus = {
				kind: 'error',
				message: e instanceof Error ? e.message : 'Component save failed',
			};
		} finally {
			componentBusy = false;
		}
	}

	/** Drop a `componentInstance` of `def` into the active SCENE at frame centre. */
	function placeComponentInstance(def: ComponentDef): void {
		// A background screen places in the frame's own box, not the game's main box.
		const main = activeScene?.space === 'background' ? frameSize : mainSizesMap[currentLayoutType];
		const node: ComponentInstanceNode = {
			id: 'n_' + Math.random().toString(36).slice(2, 10),
			kind: 'componentInstance',
			label: def.name,
			componentId: def.id,
			x: Math.round(main.width / 2),
			y: Math.round(main.height / 2),
			anchor: { x: 0.5, y: 0.5 },
		};
		// Seed any def-declared default instance params onto the placement (e.g. the
		// `loadingBar` def carries `tapToContinue: true`, so dropping it is a
		// flow-driven loading screen out of the box). Absent ⇒ a bare instance (parity).
		if (def.defaultInstanceParams) node.params = { ...def.defaultInstanceParams };
		onSpawn(node);
		selectOnly(node.id);
	}

	/**
	 * The doc's single `reelGrid` node, if any (scene index + node), scanning every
	 * scene's top-level nodes — matching the engine's `findReelGridNode`, which reads
	 * the FIRST one across all scenes to drive the live board. The editor enforces ONE
	 * reel grid: a second would be silently ignored in-game, so the "Reel" element is
	 * disabled while one exists and instead selects the existing one. */
	const existingReelGrid = $derived.by(() => {
		for (let s = 0; s < scenes.length; s++) {
			const idx = scenes[s].nodes.findIndex((n) => n.kind === 'reelGrid');
			if (idx !== -1) return { sceneIdx: s, node: scenes[s].nodes[idx] };
		}
		return null;
	});

	/**
	 * Insert a from-scratch `reelGrid` (the parametric board placeholder) into the
	 * active scene, centred, seeded from the game's real board shape (template `board`,
	 * default 5×3 @ 120) so a brand-new layout gets a board the engine can read via
	 * `findReelGridNode` + `setBoardOverride`. Mirrors `placeComponentInstance` (spawn
	 * at main centre → select). Single-reel guard: if one already exists, jump to it
	 * instead of creating a second (which the engine would ignore). */
	function insertReelGrid(): void {
		if (existingReelGrid) {
			activeSceneIdx = existingReelGrid.sceneIdx;
			selectOnly(existingReelGrid.node.id);
			return;
		}
		const main = mainSizesMap[currentLayoutType];
		const board = data.template?.board ?? { reels: 5, rows: 3, cellSize: 120 };
		const node: LayoutNode = {
			id: 'n_' + Math.random().toString(36).slice(2, 10),
			kind: 'reelGrid',
			label: 'Reel grid',
			x: Math.round(main.width / 2),
			y: Math.round(main.height / 2),
			anchor: { x: 0.5, y: 0.5 },
			reels: board.reels,
			rows: board.rows,
			cellSize: board.cellSize ?? 120,
			reelPadding: 0.5,
			rowPadding: 0.5,
			gapX: 0,
			gapY: 0,
		};
		onSpawn(node);
		selectOnly(node.id);
	}

	/**
	 * Insert a `repeater` node (the data-driven buy/select-feature primitive) into the active
	 * scene, centred, with sane defaults: the built-in `featureCard` component stamped once per
	 * `featureCards` source item, laid out in a row with a 24px gap. Unlike `reelGrid` there's no
	 * single-instance guard — a layout may carry several repeaters. Mirrors `placeComponentInstance`
	 * (spawn at main centre → select). The author retargets `source`/`componentId`/`layout` in the
	 * Properties panel; the editor draws a labelled placeholder (the live source can't run here).
	 */
	function insertRepeater(): void {
		const main = mainSizesMap[currentLayoutType];
		const node: LayoutNode = {
			id: 'n_' + Math.random().toString(36).slice(2, 10),
			kind: 'repeater',
			label: 'Repeater',
			x: Math.round(main.width / 2),
			y: Math.round(main.height / 2),
			anchor: { x: 0.5, y: 0.5 },
			source: 'featureCards',
			componentId: 'featureCard',
			layout: { direction: 'row', gap: 24 },
		};
		onSpawn(node);
		selectOnly(node.id);
	}

	/**
	 * Insert a `spawnLayer` node (game-families §3.3) into the active scene, at main centre: an
	 * empty field Flow spawns into at runtime, free placement, the default cap. The author picks its
	 * `spawnable` components and placement in Properties; the editor draws a labelled placeholder.
	 */
	function insertSpawnLayer(): void {
		const main = mainSizesMap[currentLayoutType];
		const node: LayoutNode = {
			id: 'n_' + Math.random().toString(36).slice(2, 10),
			kind: 'spawnLayer',
			label: 'Spawn layer',
			x: Math.round(main.width / 2),
			y: Math.round(main.height / 2),
			spawnable: [],
			placement: 'free',
			cap: SPAWN_DEFAULT_CAP,
		};
		onSpawn(node);
		selectOnly(node.id);
	}

	/**
	 * Insert a `path` node (game-families §4.3) into the active scene, at main centre: a line a
	 * character's brain patrols or follows. Its points are drawn and edited on the stage.
	 */
	function insertPath(): void {
		const main = mainSizesMap[currentLayoutType];
		const node = newPathNode(
			'n_' + Math.random().toString(36).slice(2, 10),
			Math.round(main.width / 2),
			Math.round(main.height / 2),
		);
		onSpawn(node);
		selectOnly(node.id);
	}

	/**
	 * Insert a `tilemap` node (game-families §4.4) into the active scene, centred on main: a grid
	 * of tiles painted on the stage, which the arcade loop also reads as the level's solid ground.
	 */
	function insertTilemap(): void {
		const main = mainSizesMap[currentLayoutType];
		const node = newTilemapAt(
			'n_' + Math.random().toString(36).slice(2, 10),
			main.width / 2,
			main.height / 2,
		);
		onSpawn(node);
		selectOnly(node.id);
	}

	/** Open the Components side from the component list (on `id`, or its home). The screens
	 * stay in memory and keep autosaving, so nothing is flushed first. */
	function openComponentEditor(id?: string): void {
		openComponents(id ?? null, null);
	}

	/** Per-slot authoring metadata not carried on `LayoutNode` (which has no
	 * `required` field). Keyed by `slotId`; only read when exporting the template.
	 * Seeded from the resolved template so existing `required` flags round-trip
	 * (re-saving the template preserves them instead of dropping them). */
	let slotMeta = $state<Record<string, { required: boolean }>>(seedSlotMeta(data.template));

	function seedSlotMeta(template: GameTemplate | undefined): Record<string, { required: boolean }> {
		const out: Record<string, { required: boolean }> = {};
		if (!template) return out;
		for (const scene of template.scenes) {
			for (const slot of scene.slots) out[slot.slotId] = { required: Boolean(slot.required) };
		}
		return out;
	}

	/** The game modes a `mode` screen can name, offered as suggestions — a project may add its own. */
	const MODE_SUGGESTIONS = [...builtinGameModes(), holdAndWinModeDecl()].filter(
		(mode) => mode.id !== BASE_GAME_MODE,
	);

	const activeScene = $derived(scenes[activeSceneIdx] ?? scenes[0]);
	/** The modes In-game view can show besides the base game: those the doc has screens for. */
	const viewModes = $derived(
		viewableModeIds(scenes).map((id) => ({
			id,
			label:
				data.gameModeLabels[id] ?? MODE_SUGGESTIONS.find((mode) => mode.id === id)?.label ?? id,
		})),
	);
	/** The mode on the canvas — a persisted pick whose screens are gone falls back to the base game. */
	const shownViewMode = $derived(viewModes.some((m) => m.id === viewMode) ? viewMode : undefined);
	/** Keyed on strings, not the scene object: a node edit replaces the active scene's object and
	 * must not undo a "Base game" pick. */
	const activeSceneId = $derived(activeScene?.id);
	const activeSceneModeId = $derived(activeScene?.role === 'mode' ? activeScene.modeId : undefined);
	$effect(() => {
		void activeSceneId;
		if (activeSceneModeId) viewMode = activeSceneModeId;
	});
	/** Screens In-game view leaves off the canvas right now (not on screen in the shown mode, not
	 * edited). */
	const offInGameView = $derived.by(() => {
		if (!gameView) return new Set<string>();
		const shown = inGameViewSceneIds(scenes, activeScene, shownViewMode);
		return new Set(scenes.filter((s) => !shown.has(s.id)).map((s) => s.id));
	});
	/** The board the canvas draws the reel grid at: a spins mode's own while In-game view shows it
	 * (the game's `boardDimensions` follows the mode on top), else the project's. */
	const shownGridDimensions = $derived(
		(gameView && shownViewMode ? data.modeGridDimensions[shownViewMode] : undefined) ??
			data.gridDimensions,
	);

	// ---------- Outline: Lock / Isolate / Hide, drag, menu (Rive plan Phase 9a) ----------
	// Hide and Isolate are editor view state: kept here, handed to the stage via `setViewHidden`,
	// never written into a node, so the saved doc (and the game) keeps every authored `visible`.
	const outlineHidden = new SvelteSet<string>();
	let isolatedId = $state<string | null>(null);
	const stageHidden = $derived(
		activeScene
			? effectiveHiddenIds(activeScene.nodes, outlineHidden, isolatedId)
			: new Set<string>(),
	);
	const isolating = $derived(
		isolatedId !== null && !!activeScene && !!findById(activeScene.nodes, isolatedId),
	);
	$effect(() => {
		if (!componentsView) setViewHidden(stageHidden);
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
		const node = activeScene ? findById(activeScene.nodes, id) : null;
		if (!node) return;
		if (node.locked) delete node.locked;
		else node.locked = true;
		scenes = scenes.slice();
		markDirty();
	}
	function moveOutlineNode(dragId: string, overId: string, zone: DropZone): void {
		if (!activeScene || !moveNode(activeScene.nodes, dragId, overId, zone)) return;
		scenes = scenes.slice();
		markDirty();
	}
	/** The row menu acts on the selection when the row is in it, else on that row alone. */
	function menuTargets(id: string): string[] {
		if (!selectedIds.includes(id)) selectOnly(id);
		return selectedIds;
	}
	function groupFromOutline(id: string): void {
		const groupId = genComponentId();
		if (!activeScene || !groupNodes(activeScene.nodes, menuTargets(id), groupId)) return;
		scenes = scenes.slice();
		selectOnly(groupId);
		markDirty();
	}
	function toggleEditorMode(): void {
		if (animating) {
			editorMode = 'design';
			return;
		}
		editorMode = 'animate';
		animateVisited = true;
	}

	/** The screen the transition cue's ▶ plays into (Game Settings → Screen FX). */
	let transitionPreviewScene = $state<string | null>(null);
	/** What the canvas hides: the eye toggles plus whatever In-game view leaves off — and, while
	 *  the Outline isolates a node, every other screen. */
	const screensOffStage = $derived(
		isolating
			? new Set(scenes.filter((s) => s.id !== activeScene?.id).map((s) => s.id))
			: offInGameView.size === 0
				? hiddenScenes
				: new Set([...hiddenScenes, ...offInGameView]),
	);
	/** …less the screen the transition cue's ▶ is playing into, shown for that play. */
	const canvasHiddenScenes = $derived(
		transitionPreviewScene && screensOffStage.has(transitionPreviewScene)
			? new Set([...screensOffStage].filter((id) => id !== transitionPreviewScene))
			: screensOffStage,
	);
	/** The scene the canvas/outline/properties edit (the active doc scene). */
	const editScene = $derived(activeScene);

	/** The edited screen's ruler guides for this device layout changed (editor-only; one undo step). */
	function setSceneGuides(next: EditorGuides): void {
		const target = activeScene;
		if (!target) return;
		target.guides = normalizeEditorGuides({ ...target.guides, [currentLayoutType]: next });
		if (!target.guides) delete target.guides;
		markDirty();
	}

	/** All scenes the canvas may composite. */
	const editScenes = $derived<Scene[]>(scenes);
	/** Template slots of the active scene — offered as the Properties slot dropdown. */
	const activeSceneSlots = $derived(
		activeTemplate?.scenes.find((s) => s.id === activeScene?.id)?.slots ?? [],
	);
	/** The active scene's placed top-level RIG nodes — the `effect` node's "attach to rig" targets
	 * (per-rig bone hosting; `LayoutScene` pairs top-level scene nodes, so only these are valid). */
	const activeSceneRigNodes = $derived(
		(activeScene?.nodes ?? [])
			.filter((n): n is Extract<LayoutNode, { kind: 'spine' }> => n.kind === 'spine')
			.map((n) => ({ id: n.id, label: n.label || n.assetKey || n.id })),
	);
	/** The window-reference the composite renders EVERY scene against (§10.2): the ACTIVE
	 * profile's design box for the current bucket (its aspect matches the viewport that
	 * drives bucket selection, and it comfortably contains the project's `mainSizesMap` box
	 * at `mainScale`). Profile-driven so authoring a bucket's resolution reshapes the frame;
	 * `resolveBucketBox` falls back safely for an unknown/removed bucket. */
	const frameSize = $derived(resolveBucketBox(activeProfile, currentLayoutType));
	const selectedNode = $derived(
		selectedId && editScene ? findById(editScene.nodes, selectedId) : null,
	);

	/**
	 * EDITOR-PREVIEW ONLY: while the author focuses a rig / spineAnimation param on the selected
	 * componentInstance (e.g. a Win Overlay tier's rig or intro/idle/outro), the canvas previews
	 * that bundle + animation on the instance's rig — WYSIWYG for the pick. Set by
	 * `EditorProperties.onPreviewRig`, forwarded to `EditorCanvas` → `EditorRigLayer`. Never
	 * written to the doc. Cleared when the selection changes so a new node starts from its default.
	 */
	let rigPreview = $state<{ bundle?: string; animation?: string } | null>(null);
	const rigPreviewNodeId = $derived(
		selectedNode?.kind === 'componentInstance' ? selectedNode.id : undefined,
	);
	$effect(() => {
		// Reset the preview when the selected node changes (tracks the id only, so focusing a param on
		// the SAME instance doesn't clear it).
		selectedId;
		rigPreview = null;
	});

	/** Is the selected node a full-bleed background COVER node (§10.3 step 4)? Mirrors
	 * `EditorCanvas.isBackgroundCover`: a node that covers a `background` screen, OR a
	 * `bind` anchor whose resolved preview art is a `cover` placement (the full-bleed
	 * Background). Drives the Properties "Background" cover section (scale + fit). */
	const isBackgroundCoverSelected = $derived.by(() => {
		const node = selectedNode;
		if (!node) return false;
		// A `bind` preview-art anchor whose default placement is `cover` (the full-bleed
		// Background). Also keep the section open once the author has switched its fit to
		// `contain` — that flips the resolved placement away from `cover`, so detect the
		// stored `preview.art.fit` too (else the control would vanish + trap the choice).
		const art = resolveAnchorPreviewArt(node, data.assets, undefined, undefined, currentLayoutType);
		if (art && art.placement === 'cover') return true;
		if (node.preview?.art?.fit) return true;
		// A `canvas`-space `coverFit` node covers the window with the SAME cover math — so it
		// needs the SAME cover controls (scale + fit + Transform stretch).
		if (activeScene?.space === 'canvas' && node.coverFit && isCoverFitKind(node)) {
			return true;
		}
		return (
			activeScene?.space === 'background' &&
			coversBackgroundWindow(
				node,
				activeScene.nodes.some((n) => n.id === node.id),
			)
		);
	});

	const sceneCount = $derived(scenes.length);
	// The Screens list groups the HUD screens (bottom bar + corners) into their own
	// section, apart from the game screens — they're the always-on-top UI layer.
	// Each entry keeps its ORIGINAL index into `scenes` (so `selectScene(i)` + the
	// active highlight stay correct).
	const gameSceneEntries = $derived(
		scenes.map((s, i) => ({ s, i })).filter(({ s }) => !isHudScene(s)),
	);
	const hudSceneEntries = $derived(
		scenes.map((s, i) => ({ s, i })).filter(({ s }) => isHudScene(s)),
	);
	const atlasCount = $derived(data.assets.atlases.length);
	const rigCount = $derived(data.assets.spines.length);
	const sheetCount = $derived(data.assets.sheets.length);

	// The active profile's bucket ids — the ONE source for every per-bucket loop (no more
	// hand-copied literal array). Base bucket first is not required; order follows the profile.
	const layoutTypes = $derived<LayoutType[]>(activeProfile.buckets.map((b) => b.id));
	// Options for the floating canvas device bar, labelled by the bucket's display name.
	// A non-base bucket is a layout OVERRIDE, flagged so the bar tints it (mirrors the old
	// `.pill.active.override` accent).
	const layoutOptions = $derived(
		activeProfile.buckets.map((b) => ({
			value: b.id,
			label: b.label,
			flagged: b.id !== baseLayoutType,
		})),
	);

	// ---------- expandable sheet/atlas region lists ----------
	// The Library sections + their drag/expand machinery live in <EditorAssetLibrary>;
	// this page only keeps the expanded set, persisted as workspace UI state below.

	/** Which sheet/atlas keys are currently expanded in the Library — bound into
	 * <EditorAssetLibrary>, restored + serialised by the UI-state block above. */
	let expanded = $state<Record<string, boolean>>({});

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

	function onSpawn(node: LayoutNode): void {
		const next = scenes.slice();
		const sc = next[activeSceneIdx];
		if (spawnsPlaced(node, sc.space)) node.coverFit = false;
		next[activeSceneIdx] = { ...sc, nodes: [...sc.nodes, node] };
		scenes = next;
		markDirty();
	}

	/** Switch the editor to a template scene so its slots can be filled — creating
	 * the scene in the doc on first visit (the document may predate the template,
	 * e.g. a generic `main` scene). */
	function goToTemplateScene(sceneId: string, sceneName: string): void {
		let idx = scenes.findIndex((s) => s.id === sceneId);
		if (idx === -1) {
			scenes = [...scenes, { id: sceneId, name: sceneName, nodes: [] }];
			idx = scenes.length - 1;
			markDirty();
		}
		activeSceneIdx = idx;
		clearSelection();
	}

	/** Bumped each drag-onto-a-slot so the canvas spawns the asset exactly once. */
	let fillRequest = $state<{ payload: unknown; slotId: string; seq: number } | null>(null);
	let fillSeq = 0;

	/** Drag-to-slot: switch to the slot's scene, then ask the canvas to spawn the
	 * dropped Library asset at frame centre, tagged with `slotId` (so it fills the
	 * slot). The canvas owns spawning so region-preview seeding still happens. */
	function onFillSlot(sceneId: string, sceneName: string, slotId: string, payload: unknown): void {
		goToTemplateScene(sceneId, sceneName);
		fillSeq += 1;
		fillRequest = { payload, slotId, seq: fillSeq };
	}

	/** Add an engine `mount` anchor for an empty mount slot so it shows as a
	 * visible, draggable box on the canvas (mount slots take no asset). Sizes +
	 * positions it over the board frame when the scene has one (slot `boardFrame`),
	 * else centres a default box in the frame. Game-agnostic — driven by the active
	 * template's slot, so it works for any game type. */
	function onAddMountAnchor(sceneId: string, sceneName: string, slotId: string): void {
		goToTemplateScene(sceneId, sceneName);
		const sc = scenes[activeSceneIdx];
		if (!sc) return;
		const slot = activeTemplate?.scenes
			.find((s) => s.id === sceneId)
			?.slots.find((s) => s.slotId === slotId && s.kind === 'mount');
		if (!slot) return;
		if (sc.nodes.some((n) => n.slotId === slotId)) return; // already anchored
		// Default box: the board frame's rect if the scene has one, else a centred
		// box in the main frame — so the anchor always lands somewhere visible.
		const board = sc.nodes.find((n) => n.slotId === 'boardFrame' && n.kind === 'sprite');
		const main = mainSizesMap[currentLayoutType];
		const init =
			board && board.kind === 'sprite' && board.width && board.height
				? { x: board.x, y: board.y, width: board.width, height: board.height }
				: {
						x: main.width / 2,
						y: main.height / 2,
						width: Math.round(main.width * 0.6),
						height: Math.round(main.height * 0.6),
					};
		const node = mountAnchor(sc.id, slot, init);
		onSpawn(node);
		selectOnly(node.id);
	}

	/** Switch the canvas to a screen (scene) by index — the screen list picker. */
	function selectScene(idx: number): void {
		if (idx < 0 || idx >= scenes.length) return;
		activeSceneIdx = idx;
		clearSelection();
	}

	/** The canvas's "Any screen" click on another screen's node: edit that screen, node selected. */
	function pickInScene(sceneId: string, nodeId: string): void {
		const idx = scenes.findIndex((s) => s.id === sceneId);
		if (idx === -1) return;
		selectScene(idx);
		selectOnly(nodeId);
	}

	/** Set the active scene's coordinate space. `'game'` is the default → omit it
	 * (keeps the doc clean); switching away from `'standard'` drops its `align`. */
	function setSceneSpace(value: string): void {
		const sc = scenes[activeSceneIdx];
		if (!sc) return;
		if (value === 'game') delete sc.space;
		else sc.space = value as NonNullable<Scene['space']>;
		if (sc.space !== 'standard') delete sc.align;
		if (sc.space !== 'canvas') delete sc.scaleWithWindow;
		// Only `game`-space screens ride the anticipation camera; leaving `game` space would strand an
		// unreachable `zoomWithAnticipation: true` (its checkbox is gated to game space), so clear it.
		if (sc.space) {
			delete sc.zoomWithAnticipation;
			setSceneWorldOn(sc, false, mainSizesMap[currentLayoutType]); // only a game screen has a world
		}
		scenes = [...scenes];
		markDirty();
	}

	/** Tag the active scene's engine ROLE — the id-independent identity the game boot resolves
	 * the loading splash / persistent base scene by (engine `Scene.role`), so scene ids stay
	 * free-form / renameable. `''` clears it. Expect ONE scene per role (the game resolves the
	 * first match). Sparse — an untouched scene carries no `role`, so it serializes as today. */
	function setSceneRole(value: string): void {
		const sc = scenes[activeSceneIdx];
		if (!sc) return;
		if (isSceneRole(value)) sc.role = value;
		else delete sc.role;
		if (sc.role !== 'mode') delete sc.modeId;
		if (sc.role !== 'infoPage') delete sc.infoSection;
		scenes = [...scenes];
		markDirty();
	}

	/** Name the info page the active `infoPage` screen draws (`Scene.infoSection`). `''` clears it. */
	function setSceneInfoSection(value: string): void {
		const sc = scenes[activeSceneIdx];
		if (!sc || sc.role !== 'infoPage') return;
		const id = value.trim();
		if (id) sc.infoSection = id;
		else delete sc.infoSection;
		scenes = [...scenes];
		markDirty();
	}

	/** Name the game mode the active `mode` screen belongs to (`Scene.modeId`). `''` clears it. */
	function setSceneModeId(value: string): void {
		const sc = scenes[activeSceneIdx];
		if (!sc || sc.role !== 'mode') return;
		const id = value.trim();
		if (id) sc.modeId = id;
		else delete sc.modeId;
		scenes = [...scenes];
		markDirty();
	}

	/** Pin the active screen ABOVE every doc-ordered layer, or hand it back to the screen-list
	 * order (engine `Scene.alwaysOnTop`). Ticked ⇒ the screen mounts at the fixed top band, so
	 * dragging it in the Screens list no longer moves it — for a transient overlay that must
	 * never be buried (splash / big-win). Sparse: cleared rather than stored false. */
	function setSceneAlwaysOnTop(value: boolean): void {
		const sc = scenes[activeSceneIdx];
		if (!sc) return;
		if (value) {
			sc.alwaysOnTop = true;
			delete sc.behindReels; // contradictory — a screen can't be both pinned on top and under the reels.
		} else delete sc.alwaysOnTop;
		scenes = [...scenes];
		markDirty();
	}

	/** Mount the active screen BEHIND the reel board (engine `Scene.behindReels`). The list band
	 * sits entirely above the board, so list position alone can never express this. Mutually
	 * exclusive with `alwaysOnTop`. Sparse: cleared rather than stored false. */
	function setSceneBehindReels(value: boolean): void {
		const sc = scenes[activeSceneIdx];
		if (!sc) return;
		if (value) {
			sc.behindReels = true;
			delete sc.alwaysOnTop;
		} else delete sc.behindReels;
		scenes = [...scenes];
		markDirty();
	}

	/** Make the active screen ZOOM + PAN in lockstep with the reel-anticipation camera (engine
	 * `Scene.zoomWithAnticipation`). For a `game`-space "base game top / bottom" screen that should
	 * ride the anticipation zoom toward the reel centre. No-op in-game unless anticipation is on +
	 * the screen is `game` space. Sparse: cleared rather than stored false. */
	function setSceneZoomWithAnticipation(value: boolean): void {
		const sc = scenes[activeSceneIdx];
		if (!sc) return;
		if (value) sc.zoomWithAnticipation = true;
		else delete sc.zoomWithAnticipation;
		scenes = [...scenes];
		markDirty();
	}

	/** Scale the active `canvas` screen with the window in game (engine `Scene.scaleWithWindow`).
	 * The canvas here already shows the design box, so the preview does not change. Sparse. */
	function setSceneScaleWithWindow(value: boolean): void {
		const sc = scenes[activeSceneIdx];
		if (!sc) return;
		if (value) sc.scaleWithWindow = true;
		else delete sc.scaleWithWindow;
		scenes = [...scenes];
		markDirty();
	}

	/** Set the active screen's Element FX (`Scene.elementFx`): effects played on everything it
	 * draws. `undefined` drops the field, so a screen without any serializes as before. */
	function setSceneElementFx(next: ElementFxEntry[] | undefined): void {
		const sc = scenes[activeSceneIdx];
		if (!sc) return;
		if (next) sc.elementFx = next;
		else delete sc.elementFx;
		scenes = [...scenes];
		markDirty();
	}

	/** Set an alignment axis on a `'standard'` scene; `''` clears that axis (and
	 * the whole `align` object once both axes are unset). */
	function setSceneAlign(axis: 'vertical' | 'horizontal', value: string): void {
		const sc = scenes[activeSceneIdx];
		if (!sc || sc.space !== 'standard') return;
		const align = { ...(sc.align ?? {}) };
		if (value) align[axis] = value as never;
		else delete align[axis];
		if (align.vertical || align.horizontal) sc.align = align;
		else delete sc.align;
		scenes = [...scenes];
		markDirty();
	}

	/**
	 * Set the moment a wholesale layout swap is accepted, cleared when the save that carries it
	 * lands. It rides on the next save as `backup=always` so the server preserves the layout
	 * being replaced no matter where the autosave coalescing window happens to be — the
	 * scaffold-load clobber is the exact scenario `scenes.json` had no recovery from.
	 * Deliberately NOT cleared by `discardCrossType` (a reload clears it anyway) and not by a
	 * failed save, so a retry still asks for the backup.
	 */
	let pendingDestructiveSave = $state(false);
	/** Bumped by every wholesale layout load, so a save can tell whether one landed mid-flight. */
	let layoutLoads = 0;

	/** Adopt a loaded `LayoutDoc`'s scenes (+ its game type and frame sizes) as the
	 * project's layout, after confirming if it would discard placed nodes. */
	async function adoptScenes(
		doc: { scenes: Scene[]; gameType?: string; mainSizesMap?: typeof mainSizesMap },
		gameType: string,
	): Promise<void> {
		if (doc.scenes.length === 0) return;
		const crossType = Boolean(projectGameType) && gameType !== projectGameType;
		const hasContent = scenes.some((s) => s.nodes.length > 0);
		// A cross-type load (e.g. `lines` into a `ways` project) is the clobber
		// case: confirm loudly AND suppress autosave afterwards so an edit can't
		// silently overwrite the project's real, different-type saved doc.
		const ok = await askConfirm({
			title: crossType
				? `This project is "${projectGameType}" — load a "${gameType}" layout?`
				: hasContent
					? `Load the ${gameType} scenes?`
					: `Load the ${gameType} scenes onto the canvas?`,
			message: crossType
				? `Loading the "${gameType}" layout REPLACES it on screen, and saving would overwrite ` +
					`your "${projectGameType}" layout.\n\nIt will NOT autosave — you must click "Save" ` +
					`deliberately (or "Discard").`
				: hasContent
					? `This replaces the current layout on screen.\n\nNothing is saved until you make an ` +
						`edit, so your project's saved layout is safe — but if you then edit, the load is ` +
						`what gets saved.`
					: 'Nothing is saved until you make an edit.',
			confirmLabel: 'Load it',
			danger: crossType,
		});
		if (!ok) return;
		layoutLoads += 1;
		pendingDestructiveSave = true;
		scenes = withoutComponentVersions(structuredClone(doc.scenes));
		if (doc.mainSizesMap) mainSizesMap = structuredClone(doc.mainSizesMap);
		authoringGameType = gameType;
		activeSceneIdx = 0;
		clearSelection();
		void loadTemplateFor(gameType);
		// A same-type load stays a non-destructive preview (the first edit commits it
		// via autosave). A cross-type load is held back from autosave entirely — only
		// an explicit Save persists it — so it can't clobber the project's saved doc.
		crossTypeLoaded = crossType;
		crossTypeFrom = crossType ? gameType : '';
		loadedPreview = !crossType;
		resetHistory(); // a deliberate layout swap is a clean new baseline
	}

	/** Load the game scene chosen in the scene-bar picker (§19.5 / §21). All
	 * branches derive from one slot-tagged source per kind:
	 * - `scaffold:<type>` — built-in "New game from kind": the engine-owned
	 *   projection (`engineOwnedOnly`) — correct screens + engine pieces, no art.
	 * - `kind:<id>` — author-created custom kind (§21): fetch its stored `doc` from
	 *   R2, then run the SAME `engineOwnedOnly` scaffold + `adoptScenes` clobber path.
	 * - `ref:<type>` — "Import composed reference": the FILLED layout (art kept),
	 *   fetched from `/api/editor/import` so the server rewrites its bare board-frame
	 *   names to THIS project's atlas region (§19.6) — NO `engineOwnedOnly`. */
	async function loadChosen(): Promise<void> {
		const choice = loadChoice;
		if (!choice) return;
		const sep = choice.indexOf(':');
		const kind = choice.slice(0, sep);
		const gameType = choice.slice(sep + 1);
		// Scaffold reads the full scene set; import fetches the project-aware FILLED reference
		// layout (§19.6). A reference set loads as its doc's kind (the Book-of set as lines), so in a
		// project of that kind it is the project's own layout, not a cross-type one.
		const loadsAs = referenceLoadsAs(gameType);
		if (kind === 'scaffold') {
			const full = getFullSceneSet(gameType, loadsAs === projectGameType ? sceneSetOptions : {});
			if (full) await adoptScenes(engineOwnedOnly(full), loadsAs);
		} else if (kind === 'kind') {
			try {
				const res = await fetch(`/api/editor/kind?id=${encodeURIComponent(gameType)}`);
				if (res.ok) {
					const { doc } = (await res.json()) as { doc: LayoutDoc };
					await adoptScenes(engineOwnedOnly(doc), gameType);
				} else {
					lastError = `Couldn't load that game kind (${res.status}).`;
				}
			} catch (e) {
				lastError = e instanceof Error ? e.message : "Couldn't load that game kind.";
			}
		} else if (kind === 'ref') {
			try {
				const res = await fetch(
					`/api/editor/import?gameType=${encodeURIComponent(gameType)}&projectKey=${encodeURIComponent(loadedProjectKey)}`,
				);
				if (res.ok) {
					const doc = (await res.json()) as LayoutDoc;
					await adoptScenes(doc, loadsAs);
				} else {
					lastError = `Couldn't import that reference layout (${res.status}).`;
				}
			} catch (e) {
				lastError = e instanceof Error ? e.message : "Couldn't import that reference layout.";
			}
		}
		loadChoice = '';
	}

	/** Discard a cross-type loaded layout and reload the project's saved doc. */
	async function discardCrossType(): Promise<void> {
		const ok = await askConfirm({
			title: 'Discard the loaded layout?',
			message: "Your project's saved layout is reloaded from R2.",
			confirmLabel: 'Discard it',
			danger: true,
		});
		if (!ok) return;
		location.reload();
	}

	/** Derive a kind-id slug from a human name (matches the server slug rule). */
	function slugifyKind(name: string): string {
		return name
			.toLowerCase()
			.replace(/[^a-z0-9_-]+/g, '-')
			.replace(/^-+|-+$/g, '')
			.slice(0, 64);
	}

	/** Save the current canvas (scenes + mainSizesMap) as a NEW shared game kind
	 * (§21.4). The server stores the doc and `engineOwnedOnly` scaffolds it on use,
	 * exactly like a built-in kind, so it appears in "New game from kind" with no
	 * code change. Prompts for a name, derives a slug, POSTs, then refreshes the
	 * picker list in place. The server re-validates (slug + non-collision); its 400
	 * message is surfaced. */
	function postKind(body: Record<string, unknown>): Promise<Response> {
		return fetch('/api/editor/kind', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(body),
		});
	}

	async function saveAsNewKind(): Promise<void> {
		const name = (
			await askText({
				title: 'Save as a new game kind',
				label: 'Name this new game kind (e.g. "Crash"):',
				placeholder: 'Crash',
				confirmLabel: 'Save kind',
			})
		)?.trim();
		if (!name) return;
		const id = slugifyKind(name);
		if (!id) {
			await askMessage({
				title: "That name can't become a kind id",
				message: 'It has no usable slug characters — try a different name.',
			});
			return;
		}
		const doc: LayoutDoc = {
			version: data.doc.version,
			projectKey: loadedProjectKey,
			gameType: id,
			mainSizesMap: JSON.parse(JSON.stringify(mainSizesMap)),
			scenes: JSON.parse(JSON.stringify(scenes)) as Scene[],
			updatedAt: '',
		};
		try {
			let res = await postKind({ id, name, doc });
			// The id is taken — kinds are GLOBAL and the id comes from the name, so this is very
			// likely someone ELSE's kind. Each confirm replaces only the version it was asked about
			// (the 409's `etag`); a kind saved again meanwhile asks again.
			while (res.status === 409) {
				const body = (await res.json().catch(() => ({}))) as {
					message?: string;
					etag?: string | null;
				};
				const msg = body.message ?? `A game kind "${id}" already exists.`;
				const overwrite = await askConfirm({
					title: 'Overwrite that game kind?',
					message: msg,
					confirmLabel: 'Overwrite it',
					danger: true,
				});
				if (!overwrite) return;
				res = await postKind({ id, name, doc, baseEtag: body.etag ?? null });
			}
			if (!res.ok) {
				let msg = `Save failed (${res.status}).`;
				try {
					const body = (await res.json()) as { message?: string };
					if (body.message) msg = body.message;
				} catch {
					/* keep the status fallback */
				}
				await askMessage({ title: "Couldn't save the game kind", message: msg });
				return;
			}
			// Refresh the picker list so the new kind appears immediately.
			try {
				const list = await fetch('/api/editor/kinds');
				if (list.ok) customKinds = (await list.json()) as { id: string; name: string }[];
			} catch {
				/* non-fatal: the kind saved; the list just won't refresh until reload */
			}
			lastError = '';
			await askMessage({
				title: `Saved "${name}" as a new game kind`,
				message: 'It now appears in "New game from kind".',
			});
		} catch (e) {
			await askMessage({
				title: "Couldn't save the game kind",
				message: e instanceof Error ? e.message : 'Save failed.',
			});
		}
	}

	/** Whether the HUD scenes (logo/name corners + bottom bar) are present. */
	const hasHud = $derived(scenes.some((s) => s.id === 'hudBar' || s.id === 'hudCorners'));

	/** Add the game HUD as editor scenes (non-destructive — keeps other scenes), or
	 * refresh existing HUD scenes to the latest engine version (e.g. to pick up the
	 * preview chips / positions). Lets a project opt its `<UI>` HUD into editor
	 * control without the clobber-prone "load a game scene" path.
	 *
	 * `{ readouts: true, buttons: true }` (§ default-HUD Phase 2b): emits the FULL
	 * parametric HUD — balance/win/bet as `componentInstance(hudReadout)` AND the button
	 * cluster as `componentInstance(button)` — matching the engine reference default. This
	 * is the flow-v2-safe HUD: the coded `UiLabel*`/`UiButton*` `bind` nodes render only
	 * through the coded `<UI>` chrome, which a flow-v2-driven game suppresses, so a "reset"
	 * that emitted them would go blank on such a game. The shared runtime (built from
	 * `apps/lines`) registers `hudReadout`/`button` + the value/
	 * action sources, so a published game renders these. */
	async function addHudLayer(): Promise<void> {
		const fresh = hudScenes({ readouts: true, buttons: true });
		if (hasHud) {
			const ok = await askConfirm({
				title: 'Reset the HUD to the default layout?',
				message:
					'This replaces the balance/win/bet readouts and the button cluster with the engine ' +
					'default (flow-safe) HUD — any position edits you made to the HUD elements will be ' +
					'reset.',
				confirmLabel: 'Reset the HUD',
				danger: true,
			});
			if (!ok) return;
			scenes = [...scenes.filter((s) => s.id !== 'hudBar' && s.id !== 'hudCorners'), ...fresh];
		} else {
			scenes = [...scenes, ...fresh];
		}
		activeSceneIdx = scenes.length - fresh.length; // focus the first HUD screen
		clearSelection();
		markDirty();
	}

	/** Screens in the game's canonical full set (per game type) that this doc is
	 * missing, matched by scene id OR engine role — e.g. a `loading`/logo scene added
	 * after the project was first seeded. A ref counts as present when a scene shares its
	 * id, OR (when the ref carries a `role`) when a scene fills that same role — so a
	 * role-tagged, custom-id loading/base scene is NOT falsely flagged as missing. The Hold
	 * and Win banner screens are left out: each is added for its own popup
	 * ({@link missingBannerScreens}). */
	const missingScreens = $derived.by(() => {
		const full = getFullSceneSet(projectGameType, sceneSetOptions);
		if (!full) return [] as Scene[];
		// `mode` is the one role with many screens per doc, so a mode screen is matched by id only.
		return full.scenes.filter(
			(ref) =>
				!isSelfMountedBannerScreen(ref) &&
				!scenes.some((cur) => cur.id === ref.id) &&
				!(ref.role && ref.role !== 'mode' && scenes.some((cur) => cur.role === ref.role)),
		);
	});
	/** The Hold and Win banner screens this doc lacks. Adding one gives that one popup its own art;
	 *  every popup without a screen keeps the built-in banner. */
	const missingBannerScreens = $derived.by(() =>
		(getFullSceneSet(projectGameType, sceneSetOptions)?.scenes ?? []).filter(
			(ref) => isSelfMountedBannerScreen(ref) && !scenes.some((cur) => cur.id === ref.id),
		),
	);

	/** The Hold and Win pieces and popups that show nowhere because this layout has no screen for
	 *  them (a screen the author deleted is left out). */
	const missingHwScreens = $derived.by(() =>
		missingHoldAndWinScreens(
			getFullSceneSet(projectGameType, sceneSetOptions)?.scenes ?? [],
			scenes,
			removedScreens,
		),
	);

	/** Those of them that are pieces, not popups: each can be added on its own. */
	const missingHwPieceScreens = $derived(
		missingHwScreens.filter((scene) => !isSelfMountedBannerScreen(scene)),
	);

	/** The project's Game Config expands a respin board ⇒ the scene set reserves the grown area; its
	 *  add-ons merge their screens in, one set per respin mode, with the config's pots on the pots
	 *  screen; with no jackpot tier it has no Jackpot bar; a coin board gets its own template; a respin
	 *  mode that draws enhancements gets the Enhancements screen and its banners. */
	const sceneSetOptions = $derived<SceneSetOptions>({
		...(data.expansionMaxRows ? { maxRows: data.expansionMaxRows } : {}),
		...(data.expansionMaxRows && data.expansionRowsAt ? { addRowsAt: data.expansionRowsAt } : {}),
		...(data.noJackpotTiers ? { jackpotBar: false as const } : {}),
		...(data.coinBoard ? { coinBoard: true as const } : {}),
		...(data.enhancements ? { enhancements: true as const } : {}),
		...(data.collectorRoll ? { collectorRoll: true as const } : {}),
		...(data.respinModes.length ? { respinModes: data.respinModes } : {}),
		...(data.spinsModes.length ? { spinsModes: data.spinsModes } : {}),
		...data.addOns,
		...(data.potIds ? { potIds: data.potIds } : {}),
	});
	/** The missing screens an add-on brings (the Pots screen, + each respin mode's screens, + each
	 *  spins mode's free-spin screens). */
	const missingOverlayScreens = $derived.by(() => {
		const ids = addOnSceneIds(projectGameType, sceneSetOptions);
		return missingScreens.filter((scene) => ids.includes(scene.id));
	});
	/** The game-type reference's canonical canvas box (plain JSON from the server), or
	 * `null` for a game type without a reference layout. */
	const referenceMainSizes = data.referenceMainSizes;
	/** How many times the game-type reference this canvas is, read off the current layout's width:
	 * 1 for a game authored at the reference size, 2 for one rescaled to twice it (a 4K game). A
	 * box at that multiple of the reference matches it — what a rescale is for. */
	const canvasFactor = $derived.by(() => {
		const ref = referenceMainSizes?.[currentLayoutType];
		const cur = mainSizesMap[currentLayoutType];
		return ref && cur && ref.width > 0 ? cur.width / ref.width : 1;
	});
	/** Every layout's {@link canvasFactor} (those with a reference box), so whether the reel grid is
	 * reserved does not depend on the open layout tab. */
	const canvasFactors = $derived(
		Object.entries(mainSizesMap).flatMap(([lt, cur]) => {
			const ref = referenceMainSizes?.[lt as LayoutType];
			return ref && ref.width > 0 ? [cur.width / ref.width] : [];
		}),
	);
	/**
	 * Does the reel grid still lack room for the rows an expanding respin board grows into? (The
	 * scaffold reserves them only for a config that expanded when the layout was seeded.)
	 */
	const expansionRowsAt = $derived(data.expansionRowsAt ?? 'below');
	const needsExpansionReserve = $derived(
		Boolean(data.expansionMaxRows) &&
			!expandingBoardReserved(
				{ ...data.doc, scenes, mainSizesMap },
				data.expansionMaxRows ?? 0,
				canvasFactors,
				expansionRowsAt,
			),
	);
	/** The canvas draws the reel grid grown to the respin board's `maxRows` (the reel grid's
	 *  Properties switch; view only, never saved). */
	let previewGrownBoard = $state(false);
	/** Shrink the reel grid's cells and lift the whole board by half its extra rows (its row nudge;
	 *  lower it, when they open above) so the respin board's extra rows fit — the node does not move;
	 *  undoable. */
	function reserveExpansionRows(): void {
		if (!data.expansionMaxRows) return;
		scenes = reserveExpandingBoard(
			{ ...data.doc, scenes, mainSizesMap },
			data.expansionMaxRows,
			canvasFactors,
			expansionRowsAt,
		).scenes;
		markDirty();
	}

	/** Append every screen the game has that this doc lacks (e.g. the logo/loading
	 * scene) — non-destructive: existing scenes + their edits are left untouched, so
	 * the author tops up the screen list without re-running the console seed. */
	function addMissingScreens(toAdd: Scene[] = missingScreens): void {
		const full = getFullSceneSet(projectGameType, sceneSetOptions);
		if (toAdd.length === 0 || !full) return;
		// Each lands right after the screen that precedes it in the game's own set (the list order is
		// the layer order), so a pot goes under the HUD rather than on top of every other screen.
		const next = mergeMissingScreens(
			scenes,
			full.scenes,
			toAdd.map((s) => s.id),
		);
		scenes = next;
		activeSceneIdx = next.findIndex((s) => s.id === toAdd[0].id); // focus the first added screen
		clearSelection();
		markDirty();
	}

	/** Create a fresh full-bleed background screen — a `background`-space scene whose
	 * sprites/spines are cover-fit to the window (§10.2). Empty to start: drag any atlas
	 * region onto it and it fills edge-to-edge (`coverScale 1`). Switches to the new
	 * screen so the author can drop art straight away. */
	function addBackgroundScreen(): void {
		const id = 's_' + Math.random().toString(36).slice(2, 10);
		const n = scenes.filter((s) => s.space === 'background').length;
		const name = n === 0 ? 'Background' : `Background ${n + 1}`;
		scenes = [...scenes, { id, name, space: 'background', nodes: [] }];
		activeSceneIdx = scenes.length - 1;
		clearSelection();
		markDirty();
	}

	/** Next free `"<prefix> NNN"` name (zero-padded), scanning existing scene names so
	 * it survives deletes — used for the auto-named "New screen" / "New HUD screen". */
	function nextScreenName(prefix: string): string {
		const re = new RegExp(`^${prefix} (\\d+)$`);
		let max = 0;
		for (const s of scenes) {
			const m = re.exec(s.name ?? '');
			if (m) max = Math.max(max, Number.parseInt(m[1], 10));
		}
		return `${prefix} ${String(max + 1).padStart(3, '0')}`;
	}

	/** Add a blank game-space screen (auto-named "Screen 001", …) and focus it — the
	 * generic counterpart to "New background screen". A fresh custom-id screen DOES ship:
	 * the game mounts it generically (`extraMountScenes`, PR #67) as an always-on overlay
	 * gated by its `visibleSource`, or as an exclusive Flow takeover when a FlowDoc authors
	 * it — no per-id code wiring needed (see docs/design/flow-driven-game.md §4). */
	function addEmptyScreen(): void {
		const id = 's_' + Math.random().toString(36).slice(2, 10);
		scenes = [...scenes, { id, name: nextScreenName('Screen'), nodes: [] }];
		activeSceneIdx = scenes.length - 1;
		clearSelection();
		markDirty();
	}

	/** Add a blank HUD-layer screen — a `standard`-space scene minted with a `hud_` id
	 * so `isHudScene()` groups it under the always-on-top HUD section. Drop atlas
	 * regions onto it to build a custom top-layer overlay. Minted `align.vertical:'bottom'`
	 * so `<LayoutScene>` bottom-frames it in-game exactly like the coded bottom bar (§16
	 * HUD generalization — without this the wooden bar renders top-anchored). Ships via the
	 * `authoredHudScenes` HUD-layer mount (full-replace: any `hud_*` content suppresses the
	 * coded `<UI>` chrome). */
	function addHudScreen(): void {
		const id = 'hud_' + Math.random().toString(36).slice(2, 10);
		scenes = [
			...scenes,
			{
				id,
				name: nextScreenName('HUD'),
				space: 'standard',
				align: { vertical: 'bottom' },
				nodes: [],
			},
		];
		activeSceneIdx = scenes.length - 1;
		clearSelection();
		markDirty();
	}

	/** Add one of the HUD MENU screens — the bet-amount menu or the auto-spin menu — seeded with the
	 * engine default (a dim backdrop + a repeater of option tiles, sized and centred), tagged with the
	 * matching `role` so the screen is findable under any id. A menu is SHOWN BY THE FLOW, not by this
	 * editor: wire the HUD bet readout's `onBetMenu` pin (or the auto-spin button's `onAutoSpin`) to a
	 * `Show` of this container in /flow-v2, and the tiles' `onSelect` to `setBetAmount`/`setAutoSpins`.
	 * Un-wired it simply never mounts and the coded HTML modal opens as before. Re-adding a menu that
	 * already exists just selects it, so the button can't silently mint a second copy of the role. */
	function addMenuScreen(kind: 'betMenu' | 'autoSpin'): void {
		const existing = scenes.findIndex((sc) => sc.role === kind || sc.id === kind);
		if (existing >= 0) {
			activeSceneIdx = existing;
			clearSelection();
			return;
		}
		scenes = [...scenes, kind === 'betMenu' ? defaultBetMenuScene() : defaultAutoSpinScene()];
		activeSceneIdx = scenes.length - 1;
		clearSelection();
		markDirty();
	}

	const hexNumber = (hex: string | undefined): number | undefined =>
		hex ? Number.parseInt(hex.slice(1), 16) : undefined;
	/** The info page screens this layout lacks — one per page of the project's game info. */
	const missingInfoScreens = $derived(
		missingInfoPageScenes(
			scenes,
			data.infoSections,
			{
				fontFamily: data.infoTheme.fontFamily,
				titleColor: hexNumber(data.infoTheme.titleColor),
				accentColor: hexNumber(data.infoTheme.accentColor),
				backgroundColor: hexNumber(data.infoTheme.backgroundColor),
				backgroundAlpha: data.infoTheme.backgroundAlpha,
				bottom: data.infoTheme.bottom,
				right: data.infoTheme.right,
			},
			activeProfile,
		),
	);

	/** Add a screen per info page not yet authored (`role: 'infoPage'`), each seeded with the engine
	 * default for its kind. The game shows each while the PAYTABLE / INFO modal is on its page; a page
	 * left without a screen keeps the built-in one. */
	function addInfoScreens(): void {
		if (missingInfoScreens.length === 0) return;
		scenes = [...scenes, ...missingInfoScreens];
		activeSceneIdx = scenes.length - missingInfoScreens.length;
		clearSelection();
		markDirty();
	}

	const missingScreenCount = $derived(missingScreens.length + missingOverlayScreens.length);

	/** The Screens panel's `＋ Add screen ▾` menu. */
	const addScreenGroups = $derived<MenuGroup[]>([
		{
			heading: 'New',
			items: [
				{
					label: 'Empty screen',
					title:
						'Create a new blank screen (auto-named). Drag atlas regions onto it to build a layer. Reorder it in the list to set its layer order.',
					onSelect: addEmptyScreen,
				},
				// A 3D game draws its world behind the HUD's canvas, so it draws no background screen.
				...(data.view3d
					? []
					: [
							{
								label: 'Background screen',
								title:
									'Create a new full-bleed background screen (cover-fit). Then drag any atlas region onto it — it fills the window edge-to-edge.',
								onSelect: addBackgroundScreen,
							},
						]),
				...(hasHud
					? []
					: [
							{
								label: 'HUD layer',
								title:
									'Add the game HUD (logo/name + bottom bar) as editable scenes, without replacing anything',
								onSelect: () => void addHudLayer(),
							},
						]),
				{
					label: 'HUD screen',
					title:
						'Create a new blank HUD-layer screen (always on top). Drag atlas regions onto it to build a custom overlay.',
					onSelect: addHudScreen,
				},
				{
					label: 'Bet menu screen',
					title:
						"Create the bet-amount menu as an editable screen — a grid of the game's bet amounts. Show it from the HUD bet readout's onBetMenu pin in /flow-v2.",
					onSelect: () => addMenuScreen('betMenu'),
				},
				{
					label: 'Auto spin screen',
					title:
						"Create the auto-spin menu as an editable screen — round counts, both limits and a START button. Show it from the auto-spin button's onAutoSpin pin in /flow-v2.",
					onSelect: () => addMenuScreen('autoSpin'),
				},
				...(missingInfoScreens.length > 0
					? [
							{
								label: 'Info pages',
								hint: String(missingInfoScreens.length),
								title: `Create the in-game info pages as editable screens — one per page of the game's info (Game Config → Game info) that has none yet: ${missingInfoScreens
									.map((s) => s.name)
									.join(
										', ',
									)}. The game shows each while the PAYTABLE / INFO button is on that page; a page without a screen keeps the built-in one.`,
								onSelect: addInfoScreens,
							},
						]
					: []),
			],
		},
		{
			heading: 'From template',
			items: [
				...(missingScreens.length > 0
					? [
							{
								label: 'Add missing screens',
								hint: String(missingScreens.length),
								title: `Add ${missingScreens.length} screen(s) this game has but the layout is missing (e.g. the logo/loading screen) — non-destructive, keeps your edits: ${missingScreens
									.map((s) => s.name || s.id)
									.join(', ')}`,
								onSelect: () => addMissingScreens(),
							},
						]
					: []),
				...(missingOverlayScreens.length > 0
					? [
							{
								label: 'Add overlay screens',
								hint: String(missingOverlayScreens.length),
								title: `Add the screens this game's add-ons bring — the overlay's Pots screen (its pots from Game Config), plus the Jackpot bar, each Hold and Win mode's own respin screens and each spins mode's own free-spin intro, counter and outro — each next to the screen it follows. Never touches an existing screen: ${missingOverlayScreens
									.map((s) => s.name || s.id)
									.join(', ')}`,
								onSelect: () => addMissingScreens(missingOverlayScreens),
							},
						]
					: []),
				...(missingHwPieceScreens.length > 0
					? [
							{
								label: 'Hold and Win piece',
								hint: String(missingHwPieceScreens.length),
								title:
									'Add the screen of one Hold and Win piece, such as the Dial roll, and leave the others as they are. Never touches an existing screen.',
								items: missingHwPieceScreens.map((scene) => ({
									label: scene.name || scene.id,
									onSelect: () => addMissingScreens([scene]),
								})),
							},
						]
					: []),
				...(missingBannerScreens.length > 0
					? [
							{
								label: 'Banner screen',
								hint: String(missingBannerScreens.length),
								title:
									'Give one Hold and Win popup its own screen, which then draws that popup instead of the built-in banner. Every other popup keeps the built-in banner.',
								items: missingBannerScreens.map((scene) => ({
									label: scene.name,
									onSelect: () => addMissingScreens([scene]),
								})),
							},
						]
					: []),
			],
		},
	]);

	/** The Screens panel's `⋯` overflow menu. */
	const moreScreenGroups = $derived<MenuGroup[]>([
		{
			items: [
				...(hasHud
					? [
							{
								label: '↻ Reset HUD to default',
								title: 'Refresh the HUD scenes to the latest version (resets HUD positions)',
								onSelect: () => void addHudLayer(),
							},
						]
					: []),
				...(needsExpansionReserve
					? [
							{
								label: `⇕ Reserve rows for board expansion (${data.expansionMaxRows})`,
								title: `This game's respin board grows to ${data.expansionMaxRows} rows ${data.expansionRowsAt === 'above' ? 'above' : data.expansionRowsAt === 'split' ? 'below and above' : 'below'} the base grid (Game Config → Board expansion; Respins → Rows added). Shrinks the reel grid's cells and ${data.expansionRowsAt === 'above' ? 'lowers' : 'lifts'} the board by half its extra rows (its board nudge rows, which follow each layout's scale) so the grown board fits where the base board was — the grid does not move; preview it with the reel grid's "preview rows" switch, and move the pieces ${data.expansionRowsAt === 'above' ? 'above' : data.expansionRowsAt === 'split' ? 'around' : 'below'} it if they still overlap.`,
								onSelect: reserveExpansionRows,
							},
						]
					: []),
				// A kind is every project's (`_shared/editor-kinds/`): offered only to a role that may
				// change the shared libraries, as the API enforces.
				...(data.canPublishShared
					? [
							{
								label: '⧉ Save as new game kind…',
								title:
									"Save the current screens + engine pieces on this canvas as a NEW reusable game kind. It joins the built-ins in 'New game from kind' (the scaffold drops your artist art — engine pieces only).",
								onSelect: () => void saveAsNewKind(),
							},
						]
					: []),
			],
		},
	]);

	/** Delete a screen (with its nodes) after confirmation, then re-resolve the active
	 * screen so the canvas keeps a valid selection. */
	async function deleteScene(idx: number): Promise<void> {
		const sc = scenes[idx];
		if (!sc) return;
		const label = sc.name || sc.id;
		const ok = await askConfirm({
			title:
				sc.nodes.length > 0
					? `Delete the "${label}" screen and its ${sc.nodes.length} item${sc.nodes.length === 1 ? '' : 's'}?`
					: `Delete the "${label}" screen?`,
			message: sc.nodes.length > 0 ? "This can't be undone." : undefined,
			confirmLabel: 'Delete screen',
			danger: true,
		});
		if (!ok) return;
		const activeId = activeScene?.id;
		removedScreens = withRemovedScreen(removedScreens, sc);
		const next = removeSceneAroundWinLines(scenes, idx);
		scenes = next;
		if (next.length === 0) {
			activeSceneIdx = 0;
		} else if (activeId === sc.id) {
			activeSceneIdx = Math.min(idx, next.length - 1);
		} else {
			const ni = next.findIndex((s) => s.id === activeId);
			activeSceneIdx = ni === -1 ? Math.min(activeSceneIdx, next.length - 1) : ni;
		}
		clearSelection();
		markDirty();
	}

	// ---------- inline screen rename ----------
	let renamingSceneIdx = $state<number | null>(null);
	let renameDraft = $state('');
	function startRenameScene(idx: number): void {
		if (!scenes[idx]) return;
		renamingSceneIdx = idx;
		renameDraft = scenes[idx].name ?? '';
	}
	function commitRenameScene(): void {
		if (renamingSceneIdx === null) return;
		const sc = scenes[renamingSceneIdx];
		const name = renameDraft.trim();
		if (sc && name && name !== sc.name) {
			sc.name = name;
			scenes = scenes.slice();
			markDirty();
		}
		renamingSceneIdx = null;
	}
	function cancelRenameScene(): void {
		renamingSceneIdx = null;
	}
	/** Focus + select an input on mount (the rename field). */
	function selectOnMount(node: HTMLInputElement): void {
		node.focus();
		node.select();
	}

	// ---------- drag-to-reorder screens ----------
	// The editor composites GAME scenes in doc-array order (EditorCanvas), so moving a
	// row changes its layer (top row = back, bottom = front). HUD scenes always draw on
	// the top-most layer, so reordering is constrained WITHIN a group (game ↔ game, HUD
	// ↔ HUD) — a cross-group drop is rejected (it wouldn't change rendering anyway).
	let dragSceneIdx = $state<number | null>(null);
	let dropInfo = $state<{ idx: number; after: boolean } | null>(null);
	function sameGroup(a: number, b: number): boolean {
		return (
			Boolean(scenes[a]) && Boolean(scenes[b]) && isHudScene(scenes[a]) === isHudScene(scenes[b])
		);
	}
	function onSceneDragStart(e: DragEvent, idx: number): void {
		dragSceneIdx = idx;
		if (e.dataTransfer) {
			e.dataTransfer.effectAllowed = 'move';
			e.dataTransfer.setData('text/plain', String(idx)); // Firefox needs a payload
		}
	}
	function dropAfter(e: DragEvent): boolean {
		const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
		return e.clientY > rect.top + rect.height / 2;
	}
	function onSceneDragOver(e: DragEvent, idx: number): void {
		if (!draggingWinLines && (dragSceneIdx === null || !sameGroup(dragSceneIdx, idx))) return;
		e.preventDefault(); // allow the drop
		if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
		const after = dropAfter(e);
		winLinesDrop = null;
		if (!dropInfo || dropInfo.idx !== idx || dropInfo.after !== after) dropInfo = { idx, after };
	}
	function onSceneDrop(e: DragEvent, idx: number): void {
		e.preventDefault();
		if (draggingWinLines) {
			setWinLineSlot(dropAfter(e) ? idx + 1 : idx);
		} else if (dragSceneIdx !== null && sameGroup(dragSceneIdx, idx)) {
			moveScene(dragSceneIdx, idx, dropAfter(e));
		}
		resetSceneDrag();
	}
	function resetSceneDrag(): void {
		dragSceneIdx = null;
		draggingWinLines = false;
		dropInfo = null;
		winLinesDrop = null;
	}
	// ---------- the "Win lines" row ----------
	// The win lines and their amounts hold a place in the list as a screen does (`winLineSlot`).
	// Dragging their row moves them; a screen dropped on the row lands just under or over them.
	let draggingWinLines = $state(false);
	let winLinesDrop = $state<'before' | 'after' | null>(null);
	const winLinesSlot = $derived(winLineSlot(scenes));
	/** Only a slot draws win lines, over its base game's screen. */
	const hasWinLines = $derived(
		SLOT_GAME_KINDS.some((kind) => kind === authoringGameType) &&
			scenes.some((s) => s.id === basegameSceneId(scenes)),
	);
	function setWinLineSlot(slot: number): void {
		if (slot === winLinesSlot) return;
		scenes = withWinLineSlot(scenes, slot);
		markDirty();
	}
	function onWinLinesDragStart(e: DragEvent): void {
		draggingWinLines = true;
		if (e.dataTransfer) {
			e.dataTransfer.effectAllowed = 'move';
			e.dataTransfer.setData('text/plain', 'win-lines'); // Firefox needs a payload
		}
	}
	/** Whether the dragged screen may land beside the row: next to a screen of its own group. */
	function dropsOnWinLines(): boolean {
		return (
			dragSceneIdx !== null &&
			(sameGroup(dragSceneIdx, winLinesSlot - 1) || sameGroup(dragSceneIdx, winLinesSlot))
		);
	}
	function onWinLinesDragOver(e: DragEvent): void {
		if (!dropsOnWinLines()) return;
		e.preventDefault();
		if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
		dropInfo = null;
		winLinesDrop = dropAfter(e) ? 'after' : 'before';
	}
	function onWinLinesDrop(e: DragEvent): void {
		e.preventDefault();
		if (dragSceneIdx !== null && dropsOnWinLines()) {
			reorderScene(dragSceneIdx, winLinesSlot, dropAfter(e));
		}
		resetSceneDrag();
	}
	function onWinLinesKey(e: KeyboardEvent): void {
		const step = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
		if (!step) return;
		e.preventDefault();
		setWinLineSlot(Math.min(Math.max(winLinesSlot + step, 0), scenes.length));
	}
	/** Move scene `from` to sit before/after `targetIdx`, keeping the active screen
	 * focused. */
	function moveScene(from: number, targetIdx: number, after: boolean): void {
		if (from < 0 || from >= scenes.length) return;
		// Dropped on the edge the win lines' row is at, the screen lands on this row's side of it.
		reorderScene(from, after ? targetIdx + 1 : targetIdx, !after);
	}
	/** Move scene `from` to the insert-before index `to`; `overLines` is its side of the win lines
	 * when it lands right at them. */
	function reorderScene(from: number, to: number, overLines: boolean): void {
		const crosses = to === winLinesSlot && overLines === from < winLinesSlot;
		if ((to === from || to === from + 1) && !crosses) return; // no-op
		const activeId = activeScene?.id;
		const next = moveSceneAroundWinLines(scenes, from, to, overLines);
		scenes = next;
		if (activeId) {
			const ni = next.findIndex((s) => s.id === activeId);
			if (ni !== -1) activeSceneIdx = ni;
		}
		markDirty();
	}

	function onDeleteNode(id: string): void {
		const next = scenes.slice();
		const sc = next[activeSceneIdx];
		const nodes = sc.nodes.slice();
		if (!removeNode(nodes, id)) return;
		next[activeSceneIdx] = { ...sc, nodes };
		scenes = next;
		if (selectedIds.includes(id)) selectedIds = selectedIds.filter((x) => x !== id);
		markDirty();
	}

	/** Delete several nodes (a multi-selection) in ONE transaction → a single undo
	 * step. Walks the active scene removing each id, then clears them from selection. */
	function onDeleteNodes(ids: string[]): void {
		const sc = scenes[activeSceneIdx];
		if (!sc) return;
		const nodes = sc.nodes.slice();
		let removed = false;
		for (const id of ids) if (removeNode(nodes, id)) removed = true;
		if (!removed) return;
		const next = scenes.slice();
		next[activeSceneIdx] = { ...sc, nodes };
		scenes = next;
		const set = new Set(ids);
		selectedIds = selectedIds.filter((x) => !set.has(x));
		markDirty();
	}

	/** Set a node's outline `label` (or clear it to fall back to the node id), walking
	 * the active scene's tree. Reassigns `scenes` so the change reacts + marks dirty. */
	function onRenameNode(id: string, label: string): void {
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
		if (!walk(scenes[activeSceneIdx].nodes)) return;
		scenes = scenes.slice();
		markDirty();
	}

	/**
	 * Replace the selected board mount-anchor (a `container` filling the `reelGrid`
	 * slot) with a parametric `reelGrid` node, dropping the container's `bind`/
	 * `width`/`height`/`children`/`locked` so the engine + editor treat it as the
	 * new kind. Seeded with the game's real board shape + cell size (template
	 * `board`, default 5×3 @ 120) at the board's NATURAL centre per layoutType — NOT
	 * the old anchor's possibly-offset rect — so the live board (which Phase 2 now
	 * reads) stays exactly where it is (centre, scale 1, zero offset = parity). The
	 * author then drags / tunes from there. In-place by id so selection survives.
	 */
	function onConvertToReelGrid(id: string): void {
		const next = scenes.slice();
		const sc = next[activeSceneIdx];
		const nodes = sc.nodes.slice();
		const idx = nodes.findIndex((n) => n.id === id);
		if (idx === -1 || nodes[idx].kind !== 'container') return;
		const old = nodes[idx];
		const board = data.template?.board ?? { reels: 5, rows: 3, cellSize: 120 };
		const centreOf = (lt: LayoutType) => {
			const box = mainSizesMap[lt] ?? resolveBucketBox(activeProfile, lt);
			return { x: box.width * 0.5, y: box.height * 0.5 };
		};
		// Base centre in the base bucket; a sparse override centring the board in EVERY other
		// bucket's box (generalises the former desktop-base + tablet/landscape/portrait overrides).
		const overrides: NonNullable<LayoutNode['overrides']> = {};
		for (const lt of layoutTypes) {
			if (lt !== baseLayoutType) overrides[lt] = centreOf(lt);
		}
		const grid: LayoutNode = {
			id: old.id,
			kind: 'reelGrid',
			label: old.label ?? 'Reel grid',
			...centreOf(baseLayoutType),
			anchor: { x: 0.5, y: 0.5 },
			reels: board.reels,
			rows: board.rows,
			cellSize: board.cellSize ?? 120,
			reelPadding: 0.53,
			overrides,
		};
		if (old.slotId) grid.slotId = old.slotId;
		if (old.zIndex !== undefined) grid.zIndex = old.zIndex;
		nodes[idx] = grid;
		next[activeSceneIdx] = { ...sc, nodes };
		scenes = next;
		markDirty();
	}

	/**
	 * "Convert to parametric button" (B6): flip a coded HUD button `bind` container
	 * into the parametric `componentInstance(button)` node, in-place by id so the
	 * selection survives. `buttonBindToInstance` (engine-layout, the single source)
	 * carries the transform byte-for-byte (id / label / x / y / anchor / scale /
	 * overrides / zIndex / slotId / preview) + maps the bound `UiButton*` to its
	 * `{ action, icon? }`, so the button lands in the same spot it sat — parity. The
	 * author then edits action / icon / style on the resulting instance.
	 */
	function onConvertToParametricButton(id: string): void {
		const next = scenes.slice();
		const sc = next[activeSceneIdx];
		const nodes = sc.nodes.slice();
		const idx = nodes.findIndex((n) => n.id === id);
		if (idx === -1) return;
		const old = nodes[idx];
		if (old.kind !== 'container') return;
		const instance = buttonBindToInstance(old);
		if (!instance) return;
		nodes[idx] = instance;
		next[activeSceneIdx] = { ...sc, nodes };
		scenes = next;
		markDirty();
	}

	// ---------- persistence ----------

	const AUTOSAVE_MS = 1200;
	const RELATIVE_TICK_MS = 15_000;

	/** True after loading a reference layout, until the first edit — signals the
	 * on-screen layout is an unsaved preview (autosave hasn't touched the doc). */
	let loadedPreview = $state(false);
	/** The project's OWN game type: its stored kind (what its config, mock and runtime follow),
	 * else — a legacy project with none — its saved doc's / resolved template's. A layout scaffolded
	 * from another kind's reference keeps that kind in `doc.gameType`, which must not hide this
	 * kind's components and screens. Also flags a cross-type reference load. */
	const projectGameType = data.projectKind ?? data.doc.gameType ?? data.template?.gameType ?? '';
	// The palette offers only what this project's kind and add-ons use (`ComponentDef.capability` —
	// the Hold and Win counter, jackpot bar and pots); every placed instance still resolves from
	// `components`.
	const paletteComponents = $derived(
		components.filter((def) => componentOfferedForKind(def, projectGameType, data.addOns)),
	);
	/** True after loading a reference/blank layout whose game type ≠ this project's.
	 * While set, AUTOSAVE is suppressed so an edit can't silently overwrite the
	 * project's real (different-type) saved doc — the user must Save or Discard.
	 * This is the guard against the "Lines layout clobbered my Book of project" bug. */
	let crossTypeLoaded = $state(false);
	/** The mismatched game type currently previewed (for the warning copy). */
	let crossTypeFrom = $state('');
	/** General error string for the tool bar — set by the save path AND by kind/import loads. */
	let lastError = $state('');
	let lastSavedAt = $state(data.doc.updatedAt || '');

	/**
	 * Doc save-state machine (multi-user-concurrency Phase 2a). LEADING 1200 ms debounce
	 * (`resetDebounceOnEveryEdit:false`): the timer arms only on the clean→dirty edge and later
	 * edits do NOT reset it — reproducing the old `$effect`-on-`dirty` idiom; undo/redo re-arms
	 * imperatively via `rearmAutosave()`. `canAutosave` suppresses autosave while a cross-type
	 * preview is loaded (Save/Discard only). Create encoding stays caller-side (form `''`). The
	 * pill stays BESPOKE (relative-time saved, span+Retry error, interleaved crossType/preview),
	 * driven off this machine's `status`/`dirty`/`busy`/`etag`/`message`.
	 */
	/**
	 * Soft edit lease (multi-user-concurrency Phase 2c) over this project's editor doc
	 * (`docKey:'editor'`). When another author holds it, `lease.readOnly` is true → the doc
	 * `saveState` refuses to autosave OR save (its `blockWhen`), the Save button disables, and
	 * `<PresenceBanner>` names the holder with a Take over. The TEMPLATE saveState below is left
	 * UNLEASED — its key is a GLOBAL `_shared/editor-templates/*` doc, not this project's, so a
	 * per-project lease can't cover it; its `If-Match` CAS is its floor.
	 */
	const lease = new LeaseState({
		toolId: 'editor',
		clientKey: data.clientKey,
		projectKey: loadedProjectKey,
		docKey: 'editor',
		enabled: loadedProjectKey.length > 0,
	});

	const saveState = new SaveState({
		autosaveMs: AUTOSAVE_MS,
		resetDebounceOnEveryEdit: false,
		initialEtag: data.docEtag,
		conflictMessage: 'Someone else saved this project while you were editing.',
		canAutosave: () => !crossTypeLoaded && !animateDragging(),
		blockWhen: () => lease.readOnly || projectDrift,
		save: async ({ baseEtag, force }) => {
			const fields: Record<string, string> = { doc: JSON.stringify(buildDocPayload()) };
			// '' encodes "no doc existed when I loaded" (FormData has no null); omitted when forcing.
			if (force) fields.force = '1';
			else fields.baseEtag = baseEtag ?? '';
			// This save is the one that COMMITS a wholesale layout swap to R2, so it must not
			// coalesce into the server's 5-minute backup window: it is precisely the write an
			// author asks to undo. Set on the `adoptScenes` clobber path and cleared only once
			// the save actually lands, so a refused/failed save keeps the flag for the retry.
			if (pendingDestructiveSave) fields.backup = 'always';
			const loads = layoutLoads;
			const out = (await postAction('save', fields)) as {
				saved?: boolean;
				updatedAt?: string;
				etag?: string | null;
				error?: string;
				conflict?: boolean;
			};
			if (out.conflict) return { ok: false, reason: 'conflict', message: out.error };
			if (out.error) return { ok: false, reason: 'error', message: out.error };
			lastSavedAt = out.updatedAt ?? new Date().toISOString();
			// A layout loaded while this write was in flight is not in it: keep its guards.
			if (layoutLoads === loads) {
				loadedPreview = false;
				crossTypeLoaded = false;
				crossTypeFrom = '';
				pendingDestructiveSave = false;
			}
			return { ok: true, etag: out.etag ?? null };
		},
	});

	// An edit made while read-only armed no autosave; taking the lease over re-arms it, so the
	// layout saves (and a hop is allowed) without another edit. Declared after `lease` and
	// `saveState`: the initializer reads `lease` while the component script runs.
	let wasReadOnly = untrack(() => lease.readOnly);
	$effect(() => {
		const readOnly = lease.readOnly;
		untrack(() => {
			if (wasReadOnly && !readOnly && saveState.dirty && !crossTypeLoaded && !projectDrift)
				saveState.rearmAutosave();
			wasReadOnly = readOnly;
		});
	});

	/** Bumped every `RELATIVE_TICK_MS` so the "Saved Ns ago" label refreshes. */
	let nowTick = $state(Date.now());

	// ---------- undo / redo history ----------
	// Snapshot-based: every edit funnels through `markDirty()`, so we record the doc
	// (scenes + mainSizesMap) there. Rapid edits within HISTORY_COALESCE_MS — one drag,
	// a burst of typing in a property field — collapse into ONE undo step. Canvas drags
	// already commit `onDirty` once on mouse-up, so they're naturally a single step.
	type DocSnapshot = {
		scenes: Scene[];
		mainSizesMap: typeof mainSizesMap;
		layoutProfile: LayoutProfile | undefined;
	};
	const HISTORY_MAX = 80;
	const HISTORY_COALESCE_MS = 350;
	/** A plain (non-proxied) deep clone of the current doc — safe to push on a stack. */
	function snapshotDoc(): DocSnapshot {
		return {
			scenes: $state.snapshot(scenes) as Scene[],
			mainSizesMap: $state.snapshot(mainSizesMap) as typeof mainSizesMap,
			layoutProfile: docLayoutProfile
				? ($state.snapshot(docLayoutProfile) as LayoutProfile)
				: undefined,
		};
	}
	let undoStack = $state<DocSnapshot[]>([]);
	let redoStack = $state<DocSnapshot[]>([]);
	/** Bumped on undo/redo to force the canvas to repaint (a position-only restore
	 * reassigns `scenes` but changes no node count, so the composite can stay stale). */
	let canvasRedrawNonce = $state(0);
	/** The last committed snapshot — the baseline a new burst is recorded against. */
	let historyBaseline: DocSnapshot = snapshotDoc();
	let burstActive = false;
	let burstTimer: ReturnType<typeof setTimeout> | null = null;
	const canUndo = $derived(undoStack.length > 0);
	const canRedo = $derived(redoStack.length > 0);

	/** Record one edit into history (called from `markDirty`). The first edit of a
	 * burst pushes the pre-burst baseline; the burst settles (committing the new
	 * baseline) once edits stop for HISTORY_COALESCE_MS. */
	function recordEdit(): void {
		if (!burstActive) {
			undoStack = [...undoStack, historyBaseline].slice(-HISTORY_MAX);
			redoStack = [];
			burstActive = true;
		}
		if (burstTimer) clearTimeout(burstTimer);
		burstTimer = setTimeout(settleBurst, HISTORY_COALESCE_MS);
	}
	/** Close the current burst: the live doc becomes the new baseline. */
	function settleBurst(): void {
		if (burstTimer) {
			clearTimeout(burstTimer);
			burstTimer = null;
		}
		if (!burstActive) return;
		// An Animate stage drag has the Design pose moved until it lets go: settle after it.
		if (animateDragging()) {
			burstTimer = setTimeout(settleBurst, HISTORY_COALESCE_MS);
			return;
		}
		historyBaseline = snapshotDoc();
		burstActive = false;
	}
	/** Reset history to a clean baseline (after a wholesale load that replaces the doc,
	 * so you can't "undo" past a deliberate layout swap). */
	function resetHistory(): void {
		settleBurst();
		undoStack = [];
		redoStack = [];
		historyBaseline = snapshotDoc();
	}
	function applySnapshot(snap: DocSnapshot): void {
		// A fresh detached copy so future in-place edits can't mutate the stack entry.
		// `structuredClone` throws `DataCloneError` on `$state`-derived values here; the
		// doc is pure JSON, so round-trip through JSON is the safe clone (see the /flow
		// undo/redo fix for the same trap).
		scenes = JSON.parse(JSON.stringify(snap.scenes)) as Scene[];
		mainSizesMap = JSON.parse(JSON.stringify(snap.mainSizesMap)) as typeof mainSizesMap;
		docLayoutProfile = snap.layoutProfile
			? (JSON.parse(JSON.stringify(snap.layoutProfile)) as LayoutProfile)
			: undefined;
		pruneSelection();
		activeSceneIdx = Math.min(activeSceneIdx, Math.max(0, scenes.length - 1));
		// The apply itself is not a new edit (don't recordEdit) — but it must persist.
		// A `true→true` dirty write arms nothing on its own (leading debounce), so re-arm the
		// autosave timer imperatively — the old `restartAutosave()`.
		saveState.setDirty(true);
		loadedPreview = false;
		lastError = '';
		saveState.rearmAutosave();
		canvasRedrawNonce += 1; // force the canvas to repaint the restored positions
	}
	function undo(): void {
		settleBurst();
		if (undoStack.length === 0) return;
		const prev = undoStack[undoStack.length - 1];
		undoStack = undoStack.slice(0, -1);
		redoStack = [...redoStack, snapshotDoc()];
		applySnapshot(prev);
		historyBaseline = snapshotDoc();
	}
	function redo(): void {
		settleBurst();
		if (redoStack.length === 0) return;
		const nextSnap = redoStack[redoStack.length - 1];
		redoStack = redoStack.slice(0, -1);
		undoStack = [...undoStack, snapshotDoc()].slice(-HISTORY_MAX);
		applySnapshot(nextSnap);
		historyBaseline = snapshotDoc();
	}
	/** Drop any selected ids that no longer exist (e.g. after an undo removed them). */
	function pruneSelection(): void {
		if (selectedIds.length === 0) return;
		const kept = selectedIds.filter((id) => scenes.some((sc) => findById(sc.nodes, id) !== null));
		if (kept.length !== selectedIds.length) selectedIds = kept;
	}

	// An Animate stage drag holds the autosave (`canAutosave`), cancelling a pending one; once it
	// lets go, a layout that is still dirty re-arms it.
	$effect(() => {
		const dragging = animateDragging();
		untrack(() => {
			if (dragging) saveState.cancelAutosave();
			else if (saveState.dirty) saveState.rearmAutosave();
		});
	});

	function markDirty(): void {
		recordEdit();
		// A node that arrives laid out for another main layout (a built-in screen, a paste) carries
		// `overrides[main]`, which the game plays over every edit made here: move it onto this one.
		adoptMainLayout(scenes, baseLayoutType, layoutTypes, { exact: true, paramDefault: unsetParam });
		saveState.markDirty();
		loadedPreview = false; // a real edit commits the (possibly loaded) layout
		// Editing clears a stale save error — but NOT a conflict, whose message is the
		// banner's only explanation and whose state must survive until the author
		// resolves it. Blanking it here would leave "⚠ Someone else saved this" with an
		// empty tooltip on the very next keystroke.
		if (saveState.status !== 'conflict') lastError = '';
		// Force the canvas to repaint after ANY property-panel edit. The canvas redraw
		// effects track a field whitelist (node COUNT, scene space/align, author param
		// defaults) + this nonce — they do NOT deep-track per-node `params`/`bind.props`/
		// `transform`, so an instance-param / HUD-text / colour edit would otherwise never
		// repaint. Bumping here (every edit routes through `markDirty`) makes every change
		// visible live, matching drag/undo which already bump the nonce.
		canvasRedrawNonce += 1;
	}

	// ---------- canvas size (MAIN box per layoutType) ----------
	// The doc's `mainSizesMap[layoutType]` IS the game's MAIN box the runtime scales to
	// the window (via `<MainContainer>`). Editing it here routes through `markDirty()` so
	// it coalesces into ONE undo step + autosaves; the canvas already reacts to the
	// `mainSizesMap` `$state`. A fresh project SEEDS this from the game-type reference
	// (server); the runtime ADOPTS whatever the doc ships (`setAuthoredMainSizesMap`), so a
	// drifted box no longer means "editor ≠ game" — it only moves the coded parts that are
	// laid out relative to the box (the reel board). See the mismatch warning below.
	function setCanvasDimension(dim: 'width' | 'height', value: number): void {
		if (!Number.isFinite(value) || value <= 0) return;
		const next = Math.round(value);
		if (mainSizesMap[currentLayoutType][dim] === next) return;
		mainSizesMap[currentLayoutType][dim] = next;
		markDirty();
	}

	/** The reference box at this canvas's multiple. */
	const referenceBoxAtFactor = (lt: LayoutType) => {
		const ref = referenceMainSizes?.[lt];
		return ref
			? {
					width: Math.round(ref.width * canvasFactor),
					height: Math.round(ref.height * canvasFactor),
				}
			: undefined;
	};
	/** The layoutTypes whose current box differs from the game-type reference (at the canvas's
	 * multiple) — drives the non-blocking mismatch warning. Empty when there's no reference or the
	 * doc matches. */
	const canvasMismatches = $derived.by(() => {
		if (!referenceMainSizes) return [] as LayoutType[];
		return layoutTypes.filter((lt) => {
			const ref = referenceBoxAtFactor(lt);
			const cur = mainSizesMap[lt];
			return !ref || !cur || ref.width !== cur.width || ref.height !== cur.height;
		});
	});
	/** Snap the WHOLE `mainSizesMap` to the game-type reference at this canvas's multiple (the
	 * one-click fix for an already-drifted doc). Built from the plain server JSON — never a
	 * `$state` proxy (`structuredClone` on a proxy throws here). */
	function matchGameBox(): void {
		if (!referenceMainSizes) return;
		const next = structuredClone(referenceMainSizes);
		for (const lt of Object.keys(next)) next[lt] = referenceBoxAtFactor(lt) ?? next[lt];
		mainSizesMap = next;
		markDirty();
	}

	/** Put the whole layout on a canvas N times larger or smaller (`rescaleCanvas`): every canvas
	 * box, the layout profile's bucket boxes, and each screen's nodes, so the game looks exactly as
	 * it did — the step from a 1920×1080 game to a 3840×2160 one. The profile becomes a project
	 * override (its boxes are this project's now). One undo step. */
	async function rescaleCanvasBy(): Promise<void> {
		const box = mainSizesMap[currentLayoutType];
		const typed = await askText({
			title: 'Rescale the canvas',
			message:
				`Multiplies every canvas size (now ${box.width}×${box.height} for this layout) and moves ` +
				'and scales every screen with it, so the game looks exactly as it did. 2 takes a ' +
				'1920×1080 game to 3840×2160; 0.5 takes it back.\n\nArt keeps its pixels, so it is ' +
				'drawn bigger: when you replace it with art made at the new size, set the scale of the ' +
				'nodes that show it back to 1.',
			label: 'Factor',
			value: '2',
			confirmLabel: 'Rescale',
		});
		if (typed === null) return;
		const factor = Number(typed);
		if (!Number.isFinite(factor) || factor <= 0 || factor === 1) {
			await askMessage({
				title: 'Not a factor',
				message: 'Enter a number above 0 other than 1: 2 doubles the canvas, 0.5 halves it.',
			});
			return;
		}
		const { doc, codedBoard } = rescaleCanvas(
			{
				mainSizesMap: $state.snapshot(mainSizesMap) as typeof mainSizesMap,
				scenes: $state.snapshot(scenes) as Scene[],
			},
			factor,
			$state.snapshot(activeProfile) as LayoutProfile,
		);
		if (
			codedBoard &&
			!(await askConfirm({
				title: 'This layout has no Reel Grid',
				message:
					"A slot's reel board without a Reel Grid is the coded default, which does not follow " +
					'the canvas: after the rescale it draws at its old size. Add a Reel Grid first if this ' +
					'game has reels.',
				confirmLabel: 'Rescale anyway',
			}))
		)
			return;
		mainSizesMap = doc.mainSizesMap;
		scenes = doc.scenes;
		docLayoutProfile = doc.layoutProfile;
		markDirty();
	}

	function buildDocPayload() {
		const settings = buildGameSettings();
		const payload: {
			version: number;
			projectKey: string;
			gameType: string;
			mainSizesMap: typeof mainSizesMap;
			scenes: Scene[];
			settings?: GameSettings;
			layoutProfile?: LayoutProfile;
			resolutionTiers?: StoredResolutionTierId[];
			removedScreens?: string[];
			updatedAt: string;
		} = {
			version: data.doc.version,
			projectKey: loadedProjectKey,
			gameType: authoringGameType,
			mainSizesMap,
			scenes,
			updatedAt: lastSavedAt,
		};
		if (settings) payload.settings = settings;
		// Sparse: persist the layout-profile override ONLY when it actually differs from the
		// inherited pipeline default — so a project that leaves it alone stays inheriting.
		if (
			docLayoutProfile &&
			JSON.stringify(docLayoutProfile) !== JSON.stringify(data.inheritedLayoutProfile)
		) {
			payload.layoutProfile = $state.snapshot(docLayoutProfile) as LayoutProfile;
		}
		const tiers = [...resolutionTiers, ...modelOnlyTiers];
		if (tiers.length > 0) payload.resolutionTiers = tiers;
		const removed = removedScreens.filter((id) => !scenes.some((scene) => scene.id === id));
		if (removed.length > 0) payload.removedScreens = removed;
		return payload;
	}

	async function postAction(action: string, body: Record<string, string>): Promise<unknown> {
		const fd = new FormData();
		for (const [k, v] of Object.entries(body)) fd.set(k, v);
		// Preserve the page's explicit `?project=` (project-explicit scoping) so the
		// save action targets the SAME project the page was loaded for. A bare
		// `?/save` would resolve to `/editor?/save` and DROP the query, making the
		// save fall back to the session scope — the exact wrong-project footgun.
		// SvelteKit's action selector must stay the literal `/<action>` key, so the
		// existing query is appended as extra params (not re-encoded). No
		// `?project=` ⇒ this is just `?/save`, byte-identical to before.
		// The project is always the one this page was LOADED for (`editorActionUrl`).
		const target = editorActionUrl(action, location.search, loadedProjectKey);
		const res = await fetch(target, { method: 'POST', body: fd });
		const json = (await res.json()) as { type: string; data?: string };
		if (!json.data) return {};
		const parsed = JSON.parse(json.data) as unknown[];
		const root = parsed[0] as Record<string, number>;
		const out: Record<string, unknown> = {};
		for (const [key, idx] of Object.entries(root)) out[key] = parsed[idx];
		return out;
	}

	/**
	 * Persist the doc, guarded by the ETag this tab loaded. Resolves TRUE only when the
	 * doc actually reached R2 — callers that navigate away on a flush (the component
	 * editor hops) MUST check it, or a refused save silently discards the author's work.
	 *
	 * `force` drops the guard — an explicit, informed "overwrite their version with
	 * mine", only ever reachable from the conflict banner. Delegates the machine (ETag CAS,
	 * conflict stickiness, coalescing, autosave) to {@link saveState}; this wrapper only mirrors
	 * the outcome into the general `lastError` string the bespoke pill reads.
	 */
	async function save(force = false): Promise<boolean> {
		const saved = await saveState.save({ force });
		if (saved) {
			lastError = '';
		} else if (saveState.status === 'conflict') {
			// Keep the local doc and stay dirty — never discard the author's work here.
			lastError = saveState.message || 'Someone else saved this project while you were editing.';
		} else if (saveState.status === 'error') {
			lastError = saveState.message;
		}
		return saved;
	}

	// ---------- version history ----------

	/**
	 * Browse the rolling backups of this project's `scenes.json` and restore one
	 * (`/api/editor/backups`) through the shared `DocHistoryModal` — the same picker Flow, Symbols,
	 * Game Config and component defaults use. Every save preserves the bytes it replaces, so this
	 * is the way back from a bad edit, a bad reference/scaffold load, or an "Overwrite with mine".
	 */
	let historyOpen = $state(false);

	/**
	 * POST one restore. Sends the ETag this tab holds, so a restore issued from a tab that has
	 * gone stale LOSES to the concurrent author and answers 409 rather than quietly reverting
	 * their work — "restore" is not a licence for an unguarded write. Cancels the pending
	 * autosave first: the timer would otherwise fire against the pre-restore local doc and
	 * immediately undo the restore (re-armed if the restore fails, so an edit still saves).
	 *
	 * `location.reload()` afterwards rather than swapping the doc in place — the restored doc has
	 * to re-run the whole load (template, warnings, region resolution, the ETag the next save
	 * CASes against), and a reload is the one way to get all of that right.
	 */
	async function restoreBackup(id: string): Promise<string | null> {
		if (projectDrift) return 'This tab’s project changed — reload before restoring.';
		if (lease.readOnly)
			return 'Another author is editing this project — take over before restoring.';
		if (saveState.busy) return 'A save is in progress — try again in a moment.';
		saveState.cancelAutosave();
		const res = await fetch('/api/editor/backups', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ id, baseEtag: saveState.etag, projectKey: loadedProjectKey }),
		});
		if (res.ok) {
			location.reload();
			return null;
		}
		if (saveState.dirty) saveState.rearmAutosave();
		const body = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
		return body.message ?? body.error ?? `Restore failed (${res.status}).`;
	}

	// ---------- template authoring (§7.5) ----------

	/** The game type the authored template is saved under (§7.5), picked from `SLOT_GAME_KINDS`. */
	let authoringGameType = $state<string>(data.template?.gameType ?? 'lines');

	// ---------- game settings (jurisdiction + player-led speed features) ----------
	// Doc-level UI settings the engine reads at boot via `setUiFeatures`. Absent in the
	// doc ⇒ engine defaults (all speed features on), so the editor initialises to all-on
	// and `jurisdiction: 'default'`. `jurisdiction: 'UK'` forces every feature off (UKGC
	// ban) regardless of the individual toggles — the runtime applies that override, but
	// the panel also greys the toggles so the author sees the consequence.
	let jurisdiction = $state<GameJurisdiction>(data.doc.settings?.jurisdiction ?? 'default');
	let featureTurbo = $state<boolean>(data.doc.settings?.features?.turbo ?? true);
	let featureAutoplay = $state<boolean>(data.doc.settings?.features?.autoplay ?? true);
	let featureSpaceHold = $state<boolean>(data.doc.settings?.features?.spaceHold ?? true);
	const ukLocked = $derived(jurisdiction === 'UK');
	// Screen FX (Shader Graph 8e): the transition cue row, the post FX list and the stage
	// anti-aliasing switch. Off, and absent from the doc, unless set.
	let transitionCue = $state.raw<ScreenTransitionSpec | undefined>(
		data.doc.settings?.transitionCue,
	);
	let postFx = $state.raw<ElementFxEntry[] | undefined>(data.doc.settings?.postFx);
	let stageFxAntialias = $state<boolean>(data.doc.settings?.stageFxAntialias === true);

	// The project's own BOOT SPLASH — the second pre-game screen, after the admin-owned engine
	// mark. A blank bundle means "no game splash", so the panel needs no separate clear button.
	let bootLoaderBundle = $state<string>(data.doc.settings?.bootLoader?.bundle ?? '');
	let bootLoaderAnimation = $state<string>(data.doc.settings?.bootLoader?.animation ?? '');
	let bootLoaderBackground = $state<string>(
		data.doc.settings?.bootLoader?.background ?? BOOT_SPLASH_DEFAULT_BACKGROUND.game,
	);
	let bootLoaderSize = $state<number>(
		data.doc.settings?.bootLoader?.size ?? BOOT_SPLASH_DEFAULT_SIZE,
	);

	/** Build the doc's `settings` object from the panel state (omitted entirely when
	 * it matches the engine default — `default` jurisdiction + every feature on — so a
	 * pristine doc stays `settings`-free, additive/parity with older docs). */
	function buildGameSettings(): GameSettings | undefined {
		const allOn = featureTurbo && featureAutoplay && featureSpaceHold;
		const bootLoader = normalizeBootSplashRef({
			bundle: bootLoaderBundle,
			animation: bootLoaderAnimation,
			background: bootLoaderBackground,
			size: bootLoaderSize,
		});
		const screenFx = screenFxSettings({ transitionCue, postFx, stageFxAntialias });
		const screenFxSet = Object.keys(screenFx).length > 0;
		if (jurisdiction === 'default' && allOn && !bootLoader && !screenFxSet) {
			return undefined;
		}
		const settings: GameSettings = {};
		if (jurisdiction !== 'default') settings.jurisdiction = jurisdiction;
		if (!allOn) {
			settings.features = {
				turbo: featureTurbo,
				autoplay: featureAutoplay,
				spaceHold: featureSpaceHold,
			};
		}
		if (bootLoader) settings.bootLoader = bootLoader;
		Object.assign(settings, screenFx);
		return settings;
	}

	function onGameSettingChange(): void {
		markDirty();
	}

	/** Load (and display) the chosen game type's template — R2 override or
	 * built-in fallback, via the GET endpoint. 404 = no template for that type,
	 * so we clear the slot panel. Reseeds slotMeta so `required` flags show. */
	async function loadTemplateFor(gameType: string): Promise<void> {
		try {
			const res = await fetch(`/api/editor/template?gameType=${encodeURIComponent(gameType)}`);
			if (res.ok) {
				const out = (await res.json()) as { template: GameTemplate; etag: string | null };
				activeTemplate = out.template;
				// Adopt the new game type's etag — a save must CAS against the object it is
				// actually about to write, not the one the page happened to load with.
				templateState.adoptEtag(out.etag);
			} else {
				activeTemplate = undefined;
				templateState.adoptEtag(null);
			}
		} catch {
			activeTemplate = undefined;
			templateState.adoptEtag(null);
		}
		slotMeta = seedSlotMeta(activeTemplate);
	}

	/** Pick the project's game type: load that template's slots AND persist the
	 * choice into the doc (autosave writes `gameType`), so it sticks across reloads
	 * instead of resetting to the resolved default each session. */
	async function onGameTypeChange(): Promise<void> {
		await loadTemplateFor(authoringGameType);
		markDirty();
	}

	/** Last template save outcome shown via the save-pill styling near the action. */
	let templateStatus = $state<{ kind: 'ok' | 'error'; message: string } | null>(null);

	/**
	 * Template save-state machine — a SEPARATE instance for the GLOBAL
	 * `_shared/editor-templates/<gameType>.json`. Manual save; conflict is surfaced by
	 * `saveTemplate`'s overwrite ask (no scope-mismatch — a project can't wrong-target a global
	 * key). Re-adopts the etag on every template load (`loadTemplateFor`) since switching game
	 * type switches the object.
	 */
	const templateState = new SaveState({
		initialEtag: data.templateEtag,
		conflictMessage: 'Someone else changed this template.',
		save: async ({ baseEtag, force }) => {
			const res = await postTemplate(force ? { force: true } : { baseEtag });
			if (res.status === 409) {
				const body = (await res.json().catch(() => ({}))) as { message?: string };
				return { ok: false, reason: 'conflict', message: body.message };
			}
			if (!res.ok) {
				let message = 'Template save failed';
				try {
					const body = (await res.json()) as { message?: string };
					if (body?.message) message = body.message;
				} catch {
					/* non-JSON error body */
				}
				return { ok: false, reason: 'error', message };
			}
			const body = (await res.json().catch(() => ({}))) as { etag?: string | null };
			return { ok: true, etag: body.etag ?? null };
		},
	});

	/** Map every node carrying a `slotId` (recursing containers) to a `TemplateSlot`. */
	function collectSlots(nodes: LayoutNode[], into: TemplateSlot[]): TemplateSlot[] {
		for (const n of nodes) {
			const slotId = n.slotId?.trim();
			if (slotId) {
				const kind: SlotKind = n.bind || n.kind === 'container' ? 'mount' : (n.kind as SlotKind);
				const slot: TemplateSlot = { slotId, name: n.label || slotId, kind };
				if (n.bind?.component) slot.mountComponent = n.bind.component;
				if (slotMeta[slotId]?.required) slot.required = true;
				into.push(slot);
			}
			if (n.kind === 'container') collectSlots(n.children, into);
		}
		return into;
	}

	function buildTemplate(): GameTemplate {
		return {
			gameType: authoringGameType,
			version: 1,
			scenes: scenes.map((s) => ({
				id: s.id,
				name: s.name,
				slots: collectSlots(s.nodes, []),
			})),
		};
	}

	function postTemplate(extra: Record<string, unknown>): Promise<Response> {
		return fetch('/api/editor/template', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ ...buildTemplate(), ...extra }),
		});
	}

	async function saveTemplate(): Promise<void> {
		if (templateState.busy || !data.canPublishShared) return;
		templateStatus = null;
		// The template key is GLOBAL (one per game type, every project shares it), so the other
		// author may be on a different project entirely. Confirm before discarding their slot
		// edits — silently replacing them is what Phase 1 exists to stop.
		let ok = await templateState.save();
		if (!ok && templateState.status === 'conflict') {
			const msg = templateState.message;
			const overwrite = await askConfirm({
				title: 'Overwrite their template with yours?',
				message: msg,
				confirmLabel: 'Overwrite it',
				danger: true,
			});
			if (!overwrite) {
				templateStatus = { kind: 'error', message: msg };
				return;
			}
			ok = await templateState.save({ force: true });
		}
		// `idle` after a false save = the game type (so the template) changed mid-save.
		templateStatus = ok
			? { kind: 'ok', message: 'Template saved' }
			: templateState.status === 'idle'
				? null
				: { kind: 'error', message: templateState.message || 'Template save failed' };
	}

	// ---------- rig upload (sync a folder of rig assets to R2) ----------

	/** Allowed rig asset extensions — mirrors the server's RIG_ASSET_EXT. */
	const RIG_EXT = ['.atlas', '.json', '.skel', '.png', '.webp', '.jpg', '.jpeg'];

	let rigFileInput = $state<HTMLInputElement | null>(null);
	let rigUploadBusy = $state(false);
	let rigUploadStatus = $state<{ kind: 'ok' | 'error' | 'busy'; message: string } | null>(null);

	function hasRigExt(name: string): boolean {
		const lower = name.toLowerCase();
		return RIG_EXT.some((ext) => lower.endsWith(ext));
	}

	/** Map a picked file to its `spines/<bundle>/<file>` relpath. If a `spines`
	 * folder is anywhere in the picked tree, take everything after it; otherwise
	 * keep the full relative path — so picking the `spines` folder, a parent of it,
	 * OR a single bundle folder all nest correctly (instead of flattening files to
	 * the rigs root, where the bundle-folder listing can't see them). */
	function relpathFor(file: File): string {
		const raw = (file.webkitRelativePath || file.name).replace(/\\/g, '/');
		const afterRigs = raw.match(/(?:^|\/)spines\/(.+)$/i);
		return afterRigs ? afterRigs[1] : raw;
	}

	async function onRigsPicked(e: Event): Promise<void> {
		const input = e.currentTarget as HTMLInputElement;
		const picked = input.files ? Array.from(input.files) : [];
		input.value = '';
		if (rigUploadBusy) return;
		if (projectDrift) {
			rigUploadStatus = { kind: 'error', message: 'This tab’s project changed — reload first.' };
			return;
		}

		const files = picked
			.map((f) => ({ file: f, relpath: relpathFor(f) }))
			.filter((f) => f.relpath && hasRigExt(f.relpath));
		if (files.length === 0) {
			rigUploadStatus = { kind: 'error', message: 'No rig asset files in that folder.' };
			return;
		}

		rigUploadBusy = true;
		rigUploadStatus = { kind: 'busy', message: `Uploading 0/${files.length}…` };
		try {
			const presignRes = await fetch('/api/editor/rigs/upload', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					files: files.map((f) => f.relpath),
					projectKey: loadedProjectKey,
				}),
			});
			if (!presignRes.ok)
				throw new Error(await readApiError(presignRes, 'Could not prepare upload'));
			const { uploads } = (await presignRes.json()) as {
				uploads: { relpath: string; url: string; contentType: string }[];
			};
			const byRelpath = new Map(uploads.map((u) => [u.relpath, u]));

			let done = 0;
			for (const { file, relpath } of files) {
				const target = byRelpath.get(relpath);
				if (!target) throw new Error(`Server did not sign ${relpath}`);
				const put = await fetch(target.url, {
					method: 'PUT',
					headers: { 'content-type': target.contentType },
					body: file,
				});
				if (!put.ok) throw new Error(`Upload failed for ${relpath} (${put.status})`);
				done += 1;
				rigUploadStatus = { kind: 'busy', message: `Uploading ${done}/${files.length}…` };
			}

			rigUploadStatus = { kind: 'busy', message: 'Building skeletons.json…' };
			const reindexRes = await fetch('/api/editor/rigs/reindex', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ projectKey: loadedProjectKey }),
			});
			if (!reindexRes.ok) throw new Error(await readApiError(reindexRes, 'Reindex failed'));
			const reindex = (await reindexRes.json()) as { count: number };

			rigUploadStatus = {
				kind: 'ok',
				message: `Uploaded ${files.length} files · ${reindex.count} skeletons`,
			};
			await refreshAssets();
		} catch (err) {
			rigUploadStatus = {
				kind: 'error',
				message: err instanceof Error ? err.message : 'Rig upload failed.',
			};
		} finally {
			rigUploadBusy = false;
		}
	}

	/** API routes return `{ message }` for thrown `error(...)`; fall back to a label. */
	async function readApiError(res: Response, fallback: string): Promise<string> {
		try {
			const body = (await res.json()) as { message?: string };
			if (body?.message) return body.message;
		} catch {
			/* non-JSON error body */
		}
		return `${fallback} (${res.status})`;
	}

	/** Re-pull the editor route data so the freshly synced rigs appear in the list. */
	async function refreshAssets(): Promise<void> {
		await invalidateAll();
	}

	// The layout autosaves, but an edit inside the debounce — or one held by a failed save, a
	// conflict, a cross-type preview or someone else's lease — lives only in this tab: ask before a
	// tool-bar switch, Back, a reload or a tab close throws it away. A link to `/editor` itself is
	// the page's own (above), so the guard stands down for it.
	guardUnsavedWork(
		() =>
			saveState.dirty
				? {
						title: 'You have unsaved changes to this layout',
						message:
							'They have not been saved yet (see the save pill). Leaving this page discards them.',
						confirmLabel: 'Leave anyway',
						danger: true,
					}
				: null,
		isEditorSelfNavigation,
	);

	/** Guards overlapping component refetches (see {@link onVisibilityChange}). */
	let refreshingComponents = false;

	/** When this tab regains focus, re-pull the project's components — a component
	 * created/saved in the Component Editor (separate tab OR window) shows up without a
	 * full reload. Bound to BOTH `visibilitychange` and window `focus`: the Component
	 * Editor opens in a new tab via `window.open`, but if the user pops it into its own
	 * WINDOW both tabs stay `visibilityState: 'visible'`, so `visibilitychange` never
	 * fires on return — `focus` covers that case. */
	async function onVisibilityChange(): Promise<void> {
		if (document.visibilityState !== 'visible' || refreshingComponents) return;
		refreshingComponents = true;
		try {
			// With ETags, so a refreshed def and its save precondition always arrive together.
			const res = await fetch(
				`/api/editor/components?etags=1&project=${encodeURIComponent(loadedProjectKey)}`,
			);
			if (res.ok) {
				const body = (await res.json()) as {
					components: ComponentDef[];
					etags: Record<string, string | null>;
				};
				storedComponents = body.components;
				storedEtags = body.etags;
			}
		} catch {
			/* transient fetch failure — keep the current list */
		} finally {
			refreshingComponents = false;
		}
	}

	/** Page-level editor shortcuts (the canvas owns Delete/Escape on its own listener).
	 * Undo/redo here; copy/cut/paste/duplicate are added in the clipboard block. */
	function onEditorKeyDown(e: KeyboardEvent): void {
		if (isTypingTarget(e.target) || animating || componentsView) return;
		const mod = e.ctrlKey || e.metaKey;
		if (!mod) return;
		const k = e.key.toLowerCase();
		if (k === 'z' && !e.shiftKey) {
			e.preventDefault();
			undo();
		} else if ((k === 'z' && e.shiftKey) || k === 'y') {
			e.preventDefault();
			redo();
		} else if (k === 'c') {
			if (copySelection()) e.preventDefault();
		} else if (k === 'x') {
			if (cutSelection()) e.preventDefault();
		} else if (k === 'v') {
			if (pasteClipboard()) e.preventDefault();
		} else if (k === 'd') {
			if (duplicateSelection()) e.preventDefault();
		}
	}

	/** Release the lease on tab close (best-effort; expiry is the real backstop). */
	function onUnloadReleaseLease(): void {
		lease.release();
	}

	onMount(() => {
		loadUiState();
		uiLoaded = true;
		void lease.start();
		window.addEventListener('pagehide', onUnloadReleaseLease);
		document.addEventListener('visibilitychange', onVisibilityChange);
		window.addEventListener('focus', onVisibilityChange);
		window.addEventListener('keydown', onEditorKeyDown);
		const id = window.setInterval(() => (nowTick = Date.now()), RELATIVE_TICK_MS);
		return () => {
			window.removeEventListener('pagehide', onUnloadReleaseLease);
			document.removeEventListener('visibilitychange', onVisibilityChange);
			window.removeEventListener('focus', onVisibilityChange);
			window.removeEventListener('keydown', onEditorKeyDown);
			window.clearInterval(id);
			saveState.cancelAutosave();
			lease.release();
		};
	});

	function relativeTime(iso: string, now: number): string {
		if (!iso) return 'never';
		const t = Date.parse(iso);
		if (Number.isNaN(t)) return 'just now';
		const diff = Math.max(0, Math.floor((now - t) / 1000));
		if (diff < 5) return 'just now';
		if (diff < 60) return `${diff}s ago`;
		const m = Math.floor(diff / 60);
		if (m < 60) return `${m}m ago`;
		const h = Math.floor(m / 60);
		if (h < 24) return `${h}h ago`;
		const d = Math.floor(h / 24);
		return `${d}d ago`;
	}
	const savedAgo = $derived(relativeTime(lastSavedAt, nowTick));
</script>

<svelte:head><title>Invisible Scene Editor — Invisible Wall</title></svelte:head>

<div class="shell" class:components-view={componentsView}>
	<ToolTopBar
		current="editor"
		tools={data.tools}
		clientKey={data.clientKey}
		projectKey={loadedProjectKey}
	>
		{#snippet meta()}
			<span class="counter">{sceneCount} {sceneCount === 1 ? 'scene' : 'scenes'}</span>
			<span class="dot-sep">·</span>
			<span class="counter">
				{atlasCount} atlases · {rigCount} rigs · {sheetCount} sheets
			</span>
		{/snippet}
	</ToolTopBar>

	{#if projectDrift}
		<div class="drift-banner" role="alert">
			This tab was opened for <strong>{loadedProjectKey}</strong>, but its data now belongs to
			<strong>{data.projectKey}</strong>. Saving is off so nothing lands in the wrong project.
			<button class="save-btn" type="button" onclick={() => window.location.reload()}>
				Reload
			</button>
		</div>
	{/if}

	<!-- Dedicated editor action row. Kept OFF the ToolTopBar chrome (mirrors the Component
	     Editor) so the top row gives the brand + project scope + tool switcher their full
	     width, and the save/warnings/mode controls get their own space — wrapping to a
	     second line before anything clips on a narrow window. -->
	<div class="editor-bar screens-only">
		<div class="eb-group">
			{#if lease.readOnly}
				<PresenceBanner {lease} />
			{:else if saveState.busy}
				<span class="save-pill busy">Saving…</span>
			{:else if saveState.status === 'conflict'}
				<span class="save-pill error" title={lastError}>⚠ Someone else saved this</span>
				<button
					class="save-btn"
					type="button"
					title="Discard YOUR changes and load their version."
					onclick={() => location.reload()}
				>
					Reload theirs
				</button>
				<button
					class="save-btn"
					type="button"
					title="Overwrite THEIR version with yours. Their changes since you loaded will be lost."
					onclick={() => void save(true)}
				>
					Overwrite with mine
				</button>
			{:else if lastError}
				<span class="save-pill error" title={lastError}>Save failed</span>
				<button class="save-btn" type="button" onclick={() => void save()}>Retry</button>
			{:else if crossTypeLoaded}
				<span
					class="save-pill error"
					title={`A "${crossTypeFrom}" layout is loaded over your "${projectGameType}" project. It will NOT autosave — Save converts the project, Discard restores it.`}
				>
					⚠ {crossTypeFrom} ≠ {projectGameType} — won't autosave
				</span>
				<button class="save-btn" type="button" onclick={() => void save()}>
					Save as {crossTypeFrom}
				</button>
				<button class="save-btn" type="button" onclick={() => void discardCrossType()}>
					Discard
				</button>
			{:else if saveState.dirty}
				<span class="save-pill dirty">Unsaved changes</span>
				<button class="save-btn" type="button" onclick={() => void save()}>Save</button>
			{:else if loadedPreview}
				<span
					class="save-pill dirty"
					title="A loaded reference layout is on screen but not saved — edit anything, or click Save, to keep it."
				>
					Preview — not saved
				</span>
				<button class="save-btn" type="button" onclick={() => void save()}>Save</button>
			{:else}
				<span class="save-pill ok" title={lastSavedAt || ''}>Saved {savedAgo}</span>
			{/if}
			<button
				class="save-btn"
				type="button"
				title="Earlier versions of this layout. Every save preserves the one it replaces, so a bad edit or a bad reference/scaffold load can be rolled back."
				onclick={() => (historyOpen = true)}
			>
				History…
			</button>
			{#if warnings.length > 0}
				<span class="save-pill error" title="Required template slots with no node filling them">
					{warnings.length}
					{warnings.length === 1 ? 'slot' : 'slots'} empty
				</span>
			{/if}
			{#if contentWarnings.length > 0}
				<span
					class="save-pill warn"
					title={contentWarnings.map((w) => w.message).join('\n')}
					role="button"
					tabindex="0"
					onclick={() => (showContentWarnings = !showContentWarnings)}
					onkeydown={(e) => {
						if (e.key === 'Enter' || e.key === ' ') showContentWarnings = !showContentWarnings;
					}}
				>
					{contentWarnings.length}
					asset {contentWarnings.length === 1 ? 'issue' : 'issues'}
				</span>
			{/if}
		</div>

		<div class="eb-group">
			<div class="mode-toggle" role="group" aria-label="Editor mode">
				<button
					type="button"
					class:on={!animating}
					aria-pressed={!animating}
					title="Design — lay out the screens (the Scene Editor as always)."
					onclick={() => (editorMode = 'design')}
				>
					Design
				</button>
				<button
					type="button"
					class:on={animating}
					aria-pressed={animating}
					title="Animate — key the active screen's nodes on a Timeline that Flow plays with a playCinematic node. The canvas only selects in this mode."
					onclick={() => {
						editorMode = 'animate';
						animateVisited = true;
					}}
				>
					Animate
				</button>
			</div>
			{#if componentBusy}
				<span class="save-pill busy">Creating component…</span>
			{:else if componentStatus?.kind === 'error'}
				<span class="save-pill error" title={componentStatus.message}>Component failed</span>
			{:else if componentStatus?.kind === 'ok'}
				<span class="save-pill ok" title="Opened on the Components side">
					{componentStatus.message}
				</span>
			{/if}
			{#if templateMode}
				<label class="gametype" title="Game type the template is saved under">
					<span>type</span>
					<select bind:value={authoringGameType} onchange={() => void onGameTypeChange()}>
						{#each SLOT_GAME_KINDS as gt (gt)}
							<option value={gt}>{gt}</option>
						{/each}
					</select>
				</label>
				{#if templateState.busy}
					<span class="save-pill busy">Saving template…</span>
				{:else if templateStatus?.kind === 'error'}
					<span class="save-pill error" title={templateStatus.message}>Template failed</span>
				{:else if templateStatus?.kind === 'ok'}
					<span class="save-pill ok">{templateStatus.message}</span>
				{/if}
				<button
					class="save-btn"
					type="button"
					disabled={!data.canPublishShared}
					title={data.canPublishShared
						? 'Save this slot schema as the template every project of this game type uses'
						: SHARED_LIBRARY_DENIED}
					onclick={() => void saveTemplate()}
				>
					Save template
				</button>
			{/if}
			<button
				type="button"
				class="save-btn"
				class:active-mode={templateMode}
				aria-pressed={templateMode}
				title="Template editor — a separate, advanced mode for defining a game type's slot schema. Not needed to lay out scenes."
				onclick={() => {
					templateMode = !templateMode;
					rightTab = templateMode ? 'template' : 'properties';
				}}
			>
				{templateMode ? '✕ Close template editor' : 'Template editor'}
			</button>
		</div>
	</div>

	{#if showContentWarnings && contentWarnings.length > 0 && !componentsView}
		<div class="warn-panel" role="dialog" aria-label="Asset issues">
			<div class="warn-head">
				<strong>Asset issues</strong>
				<button class="warn-close" type="button" onclick={() => (showContentWarnings = false)}>
					✕
				</button>
			</div>
			<ul class="warn-list">
				{#each contentWarnings as w (w.nodeId)}
					<li>
						<button
							type="button"
							onclick={() => {
								const idx = scenes.findIndex((s) => s.id === w.sceneId);
								if (idx !== -1) activeSceneIdx = idx;
								selectOnly(w.nodeId);
							}}
						>
							{w.message}
						</button>
					</li>
				{/each}
			</ul>
			<p class="warn-foot">
				These nodes reference assets the game can't load — they render blank. Re-assign or remove
				them.
			</p>
		</div>
	{/if}

	<div
		class="layout screens-only"
		class:resizing={resizing !== null}
		style="grid-template-columns: {panelColumns}"
	>
		<aside class="left" class:collapsed={leftCollapsed} inert={leftCollapsed}>
			<div class="scene-bar">
				<div class="load-row">
					<select class="load-select" bind:value={loadChoice} aria-label="Load scenes">
						<option value="">＋ Load scenes…</option>
						{#if fullSceneSets.length > 0 || customKinds.length > 0}
							<optgroup label="New game from kind">
								{#each fullSceneSets as r (r.gameType)}
									<option value={`scaffold:${r.gameType}`}>New {r.name} (engine pieces)</option>
								{/each}
								{#each customKinds as k (k.id)}
									<option value={`kind:${k.id}`}>New {k.name} (engine pieces)</option>
								{/each}
							</optgroup>
						{/if}
						{#if importableKinds.length > 0}
							<optgroup label="Import composed reference">
								{#each importableKinds as r (r.id)}
									<option value={`ref:${r.id}`}>{r.name}</option>
								{/each}
							</optgroup>
						{/if}
					</select>
					<button
						class="load-btn"
						type="button"
						disabled={!loadChoice}
						onclick={() => void loadChosen()}
					>
						Load
					</button>
				</div>
			</div>

			<div class="left-body">
				{#snippet sceneRow(s: (typeof scenes)[number], i: number)}
					{@const hidden = hiddenScenes.has(s.id)}
					{@const offView = offInGameView.has(s.id)}
					<li
						class="screen-li"
						class:dragging={dragSceneIdx === i}
						class:drop-before={dropInfo?.idx === i && !dropInfo.after}
						class:drop-after={dropInfo?.idx === i && dropInfo.after}
						draggable={renamingSceneIdx !== i}
						ondragstart={(e) => onSceneDragStart(e, i)}
						ondragover={(e) => onSceneDragOver(e, i)}
						ondrop={(e) => onSceneDrop(e, i)}
						ondragend={resetSceneDrag}
					>
						<span class="grip" title="Drag to reorder (changes layer order)" aria-hidden="true"
							>⠿</span
						>
						{#if renamingSceneIdx === i}
							<input
								class="screen-rename"
								type="text"
								bind:value={renameDraft}
								use:selectOnMount
								onblur={commitRenameScene}
								onkeydown={(e) => {
									if (e.key === 'Enter') commitRenameScene();
									else if (e.key === 'Escape') cancelRenameScene();
								}}
							/>
						{:else}
							<button
								type="button"
								class="screen"
								class:active={i === activeSceneIdx}
								class:dimmed={hidden}
								class:off-view={offView && !hidden}
								title={offView
									? s.role === 'mode' && s.modeId && s.modeId !== shownViewMode
										? 'Belongs to another game mode — pick that mode in the canvas toolbar to keep its screens on the canvas. In-game view also draws it while you edit it. Click to edit · double-click to rename'
										: 'Not on screen in this view of the game — In-game view draws it while you edit it. Click to edit · double-click to rename'
									: 'Click to edit · double-click to rename'}
								onclick={() => selectScene(i)}
								ondblclick={() => startRenameScene(i)}
							>
								<span class="screen-name">{s.name || s.id}</span>
								{#if s.alwaysOnTop}
									<span
										class="screen-ontop"
										title="Always on top — this screen is pinned above every other screen, so its position in this list is ignored. Untick it in Properties to layer it here."
										aria-label="Always on top">TOP</span
									>
								{:else if s.behindReels}
									<span
										class="screen-behind"
										title="Behind the reels — this screen mounts under the reel board, in front of the background. It still orders against other behind-the-reels screens by its position here."
										aria-label="Behind the reels">UNDER</span
									>
								{/if}
								{#if data.view3d && s.space === 'background'}
									<span
										class="screen-not-3d"
										title="Not drawn in this 3D game — the 3D world draws behind the HUD's canvas, so a background screen would cover all of it. The game hides it; delete it, or put the scenery in the level."
										aria-label="Not drawn in 3D">NOT IN 3D</span
									>
								{/if}
								<span class="screen-count" title="nodes in this screen">{s.nodes.length}</span>
							</button>
						{/if}
						<button
							type="button"
							class="eye"
							class:off={hidden}
							aria-pressed={!hidden}
							title={hidden ? 'Show this screen in the canvas' : 'Hide this screen from the canvas'}
							onclick={() => toggleSceneVisible(s.id)}
						>
							{#if hidden}
								<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
									<path
										d="M3 3l18 18M10.6 10.6a2 2 0 002.8 2.8M9.9 5.1A9.5 9.5 0 0112 5c5 0 9 4 10 7a12 12 0 01-3 4M6.1 6.1A12 12 0 002 12c1 3 5 7 10 7a9.5 9.5 0 003.3-.6"
										fill="none"
										stroke="currentColor"
										stroke-width="2"
										stroke-linecap="round"
									/>
								</svg>
							{:else}
								<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
									<path
										d="M2 12c1-3 5-7 10-7s9 4 10 7c-1 3-5 7-10 7s-9-4-10-7z"
										fill="none"
										stroke="currentColor"
										stroke-width="2"
									/>
									<circle cx="12" cy="12" r="3" fill="currentColor" />
								</svg>
							{/if}
						</button>
						<button
							type="button"
							class="dup"
							title="Duplicate this screen"
							aria-label="Duplicate this screen"
							onclick={() => duplicateScene(i)}
						>
							<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
								<rect
									x="8"
									y="8"
									width="11"
									height="11"
									rx="2"
									fill="none"
									stroke="currentColor"
									stroke-width="2"
								/>
								<path
									d="M5 15V6a1 1 0 011-1h9"
									fill="none"
									stroke="currentColor"
									stroke-width="2"
									stroke-linecap="round"
								/>
							</svg>
						</button>
						<button
							type="button"
							class="del"
							title="Delete this screen"
							aria-label="Delete this screen"
							onclick={() => void deleteScene(i)}
						>
							<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
								<path
									d="M5 5l14 14M19 5L5 19"
									fill="none"
									stroke="currentColor"
									stroke-width="2"
									stroke-linecap="round"
								/>
							</svg>
						</button>
					</li>
					{#if i === activeSceneIdx}
						<!-- The active screen expands to reveal its outline (node tree + template
						     slots) inline, tree-view style — replacing the old separate Outline tab. -->
						<li class="screen-outline">
							<EditorOutline
								scene={s}
								template={activeTemplate}
								{selectedId}
								{selectedIds}
								onSelect={selectFromOutline}
								{onFillSlot}
								onAddAnchor={onAddMountAnchor}
								onRename={onRenameNode}
								onToggleLock={animating ? undefined : toggleNodeLock}
								hiddenIds={outlineHidden}
								onToggleHide={toggleOutlineHidden}
								{isolatedId}
								onToggleIsolate={toggleIsolate}
								{stageHidden}
								onMove={animating ? undefined : moveOutlineNode}
								{revealRequest}
								onCopy={animating
									? undefined
									: (id) => {
											menuTargets(id);
											copySelection();
										}}
								onPaste={animating ? undefined : () => void pasteClipboard()}
								onDelete={animating
									? undefined
									: (id) => {
											const ids = menuTargets(id).filter((x) => !lockedInTree(s.nodes, x));
											if (ids.length > 0) onDeleteNodes(ids);
										}}
								onGroup={animating || s.space === 'background' ? undefined : groupFromOutline}
								onCreateComponent={animating
									? undefined
									: (id) => {
											const node = findById(s.nodes, id);
											if (node?.kind === 'container') void editContainerAsComponent(node);
										}}
								onShowInFlow={animating ? undefined : (id) => void showInFlow(id)}
							/>
						</li>
					{/if}
					{#if hasWinLines && winLinesSlot === i + 1}
						{@render winLinesRow()}
					{/if}
				{/snippet}
				{#snippet winLinesRow()}
					<li
						class="screen-li"
						class:dragging={draggingWinLines}
						class:drop-before={winLinesDrop === 'before'}
						class:drop-after={winLinesDrop === 'after'}
						draggable="true"
						ondragstart={onWinLinesDragStart}
						ondragover={onWinLinesDragOver}
						ondrop={onWinLinesDrop}
						ondragend={resetSceneDrag}
					>
						<span class="grip" title="Drag to reorder (changes layer order)" aria-hidden="true"
							>⠿</span
						>
						<button
							type="button"
							class="screen win-lines-row"
							title="The win lines and their amounts draw here: over every row above, under every row below. Drag to move them, or press the up and down arrow keys."
							onkeydown={onWinLinesKey}
						>
							<span class="screen-name">Win lines</span>
							<span class="screen-count">engine</span>
						</button>
					</li>
				{/snippet}
				{#if animating && !componentsView}
					<PanelSection id="animations" title="Animations">
						<EditorAnimationsList />
					</PanelSection>
				{/if}
				<PanelSection id="screens" title="Screens" count={sceneCount}>
					{#if missingHwScreens.length > 0}
						<div class="cs-warn hw-missing-warn">
							<p class="cs-warn-text">
								<strong>{missingHwScreens.length}</strong>
								Hold and Win {missingHwScreens.length === 1 ? 'piece has' : 'pieces have'} no screen,
								so {missingHwScreens.length === 1 ? 'it shows' : 'they show'} nowhere in the game.
								<InfoTip>
									The game draws a Hold and Win piece or popup only from its screen here:
									{missingHwScreens.map((scene) => scene.name || scene.id).join(', ')}. Add to
									layout gives each its template look; restyle them, or delete the ones you don't
									want (a deleted one is not offered again).
								</InfoTip>
							</p>
							<button
								type="button"
								class="cs-warn-fix"
								onclick={() => addMissingScreens(missingHwScreens)}
							>
								Add to layout
							</button>
						</div>
					{/if}
					<ul class="screens">
						{#if sceneCount === 0}
							<li class="muted">No scenes yet — load a game scene above.</li>
						{:else}
							{#if hasWinLines && winLinesSlot === 0}
								{@render winLinesRow()}
							{/if}
							{#each gameSceneEntries as { s, i } (s.id)}
								{@render sceneRow(s, i)}
							{/each}
							{#if hudSceneEntries.length > 0}
								<li class="screens-subhead">
									<span>HUD</span>
									<span
										class="sub-note"
										title="The HUD is the top-most UI layer — it always renders above the game screens"
										>top layer</span
									>
								</li>
								{#each hudSceneEntries as { s, i } (s.id)}
									{@render sceneRow(s, i)}
								{/each}
							{/if}
						{/if}
					</ul>

					<div class="screen-actions">
						<MenuButton
							class="add-screen-btn"
							label="Add screen"
							title="Add a screen to this layout"
							groups={addScreenGroups}
							badge={missingScreenCount}
							badgeTitle={`${missingScreenCount} screen(s) this game has that the layout is missing`}
						>
							＋ Add screen <span aria-hidden="true">▾</span>
						</MenuButton>
						{#if moreScreenGroups.some((g) => g.items.length > 0)}
							<MenuButton
								class="screen-more-btn"
								label="More screen actions"
								buttonLabel="More screen actions"
								title="More screen actions"
								groups={moreScreenGroups}
							>
								⋯
							</MenuButton>
						{/if}
					</div>
				</PanelSection>

				<PanelSection id="components" title="Components" count={paletteComponents.length}>
					{#if paletteComponents.length === 0}
						<p class="muted">No components yet.</p>
					{:else}
						<ComponentFinder components={paletteComponents}>
							{#snippet children(found)}
								<ComponentList
									components={found}
									onRowClick={(def) => openComponentEditor(def.id)}
									rowTitle={(def) => `Edit ${def.name} on the stage`}
								>
									{#snippet actions(def)}
										<button
											type="button"
											class="cmp-place"
											title={`Drop a ${def.name} instance into the active screen`}
											aria-label={`Place ${def.name} on the active screen`}
											onclick={() => placeComponentInstance(def)}
										>
											＋
										</button>
									{/snippet}
								</ComponentList>
							{/snippet}
						</ComponentFinder>
					{/if}
					<button
						class="add-hud-btn"
						type="button"
						title="Create a component, or browse every component with its versions"
						onclick={() => openComponentEditor()}
					>
						＋ New component…
					</button>
				</PanelSection>
			</div>
		</aside>

		<main class="canvas-area">
			{#if editScene}
				<div class="canvas-slot" style="bottom: {dockHeight}px">
					<EditorCanvas
						scene={editScene}
						scenes={editScenes}
						{mainSizesMap}
						frameWidth={frameSize.width}
						frameHeight={frameSize.height}
						layoutType={currentLayoutType}
						{baseLayoutType}
						standardBox={frameSize}
						assets={data.assets}
						symbolDefaults={data.symbolDefaults}
						symbolsDoc={data.symbolsDoc}
						gridDimensions={shownGridDimensions}
						grownBoardRows={previewGrownBoard && selectedNode?.kind === 'reelGrid'
							? data.expansionMaxRows
							: null}
						grownRowsAt={data.expansionRowsAt}
						repeaterSources={data.repeaterSources}
						{componentDefaults}
						{componentMap}
						{rigPreview}
						{rigPreviewNodeId}
						{onSpawn}
						bind:selectedIds
						onDirty={markDirty}
						onDelete={onDeleteNode}
						onDeleteMany={onDeleteNodes}
						redrawNonce={canvasRedrawNonce}
						guides={editScene.guides?.[currentLayoutType]}
						onGuidesChange={animating ? undefined : setSceneGuides}
						{fillRequest}
						hiddenSceneIds={canvasHiddenScenes}
						bind:gameView
						{viewModes}
						bind:viewMode={() => shownViewMode, (mode) => (viewMode = mode)}
						projectGameName={data.gameName}
						onRigMeta={(meta) => (rigMeta = meta)}
						onEditInstance={animating ? undefined : editInstanceInPlace}
						onShowInFlow={animating ? undefined : (node) => showInFlow(node.id)}
						bind:pickAnyScreen
						onPickInScene={animating ? undefined : pickInScene}
						canUndo={canUndo && !animating}
						canRedo={canRedo && !animating}
						onUndo={undo}
						onRedo={redo}
						animate={animating}
						onAnimateTransform={animating && keyingActive() ? keyStageTransform : undefined}
						onToggleMode={toggleEditorMode}
						onRevealSelection={(id) => (revealRequest = { id, seq: ++revealSeq })}
					>
						{#snippet modeBar()}
							<CanvasModeBar
								options={layoutOptions}
								bind:value={currentLayoutType}
								ariaLabel="Authoring layout"
								inline
							/>
						{/snippet}
					</EditorCanvas>
				</div>
				{#if animateVisited}
					<DetachableDock
						storageKey="iw-editor-dock:screens"
						shown={animating}
						title="Timeline"
						bind:dockHeight
					>
						<EditorTimelinePanel
							scene={editScene}
							selectedId={selectedIds.at(-1) ?? null}
							projectKey={loadedProjectKey}
							active={animating && !componentsView}
							{rigMeta}
							layoutType={currentLayoutType}
							{baseLayoutType}
							layoutLabel={activeProfile.buckets.find((b) => b.id === currentLayoutType)?.label}
							cueLists={data.cueLists}
							onSceneEdit={() => {
								scenes = [...scenes];
								markDirty();
							}}
						/>
					</DetachableDock>
				{/if}
			{/if}
		</main>

		<aside class="properties" class:collapsed={rightCollapsed} inert={rightCollapsed}>
			<div class="tabs" role="tablist" aria-label="Right panel">
				<button
					role="tab"
					aria-selected={rightTab === 'properties'}
					class="tab"
					class:active={rightTab === 'properties'}
					onclick={() => (rightTab = 'properties')}
				>
					Properties
				</button>
				<button
					role="tab"
					aria-selected={rightTab === 'library'}
					class="tab"
					class:active={rightTab === 'library'}
					onclick={() => (rightTab = 'library')}
				>
					Library
				</button>
				{#if templateMode}
					<button
						role="tab"
						aria-selected={rightTab === 'template'}
						class="tab"
						class:active={rightTab === 'template'}
						onclick={() => (rightTab = 'template')}
					>
						Template
					</button>
				{/if}
			</div>

			<div class="tab-body">
				{#if rightTab === 'library'}
					<PanelSection id="lib-elements" title="Elements">
						<ul>
							<EditorElementsPalette
								{onElementDragStart}
								reel={{ active: !!existingReelGrid, onAdd: insertReelGrid }}
								repeater={{ onAdd: insertRepeater }}
								spawnLayer={{ onAdd: insertSpawnLayer }}
								path={{ onAdd: insertPath }}
								tilemap={{ onAdd: insertTilemap }}
							/>
						</ul>
					</PanelSection>

					<input
						bind:this={rigFileInput}
						type="file"
						multiple
						webkitdirectory
						class="hidden-input"
						onchange={(e) => void onRigsPicked(e)}
					/>
					{#if rigUploadStatus}
						<p class="upload-status" class:error={rigUploadStatus.kind === 'error'}>
							{rigUploadStatus.message}
						</p>
					{/if}
					<EditorAssetLibrary assets={data.assets} bind:expanded>
						{#snippet rigActions()}
							<button
								type="button"
								class="upload-btn"
								disabled={rigUploadBusy}
								title="Pick a folder of rig bundles to sync to this project (R2)"
								onclick={(e) => {
									e.stopPropagation();
									rigFileInput?.click();
								}}
							>
								{rigUploadBusy ? 'Uploading…' : 'Upload rigs'}
							</button>
						{/snippet}
					</EditorAssetLibrary>

					<PanelSection id="lib-components" title="Components" count={paletteComponents.length}>
						<EditorComponentPanel
							components={paletteComponents}
							onPlace={placeComponentInstance}
							onOpenTool={openComponentEditor}
						/>
					</PanelSection>
				{:else if rightTab === 'template'}
					<EditorTemplatePanel
						template={activeTemplate}
						{scenes}
						activeSceneId={activeScene?.id}
						onPickScene={goToTemplateScene}
						{onFillSlot}
					/>
				{:else}
					<h2>
						Properties
						{#if selectedIds.length > 1}
							<span class="multi-pill">{selectedIds.length} selected</span>
						{/if}
					</h2>
					{#if activeScene}
						<div class="scene-space">
							<h3>Screen</h3>
							<label class="space-field">
								<span>space</span>
								<select
									value={activeScene.space ?? 'game'}
									onchange={(e) => setSceneSpace(e.currentTarget.value)}
									title="Coordinate space this screen authors into (matches the engine's <LayoutScene>)"
								>
									<option value="game">game (main box)</option>
									<option value="standard">standard (HUD box)</option>
									<option value="canvas">canvas (window edges)</option>
									<option value="background">background (cover-fit)</option>
								</select>
							</label>
							<label class="space-field">
								<span>role</span>
								<select
									value={activeScene.role ?? ''}
									onchange={(e) => setSceneRole(e.currentTarget.value)}
									title="Engine role this screen fills — the game finds the loading splash and the base game by ROLE, not by a fixed id, so you can rename screens freely. Tag exactly one scene per role."
								>
									<option value="">— none —</option>
									{#each SCENE_ROLES as role (role)}
										<option value={role}>{SCENE_ROLE_LABELS[role]}</option>
									{/each}
								</select>
							</label>
							{#if activeScene.role === 'mode'}
								<label
									class="space-field"
									title="The game mode this screen belongs to (a mode id from Game Config: freeSpins, holdAndWin, or one of the project's own). The game shows it while that mode is playing and removes it when the mode ends."
								>
									<span>mode</span>
									<input
										list="scene-mode-ids"
										value={activeScene.modeId ?? ''}
										placeholder="freeSpins"
										onchange={(e) => setSceneModeId(e.currentTarget.value)}
									/>
									<datalist id="scene-mode-ids">
										{#each MODE_SUGGESTIONS as mode (mode.id)}
											<option value={mode.id}>{mode.label ?? mode.id}</option>
										{/each}
									</datalist>
								</label>
							{/if}
							{#if activeScene.role === 'infoPage'}
								<label
									class="space-field"
									title="The info page this screen draws (Game Config → Game info). The game shows it while the PAYTABLE / INFO button is on that page; the page order is the game info's, not the Screens list's."
								>
									<span>page</span>
									<select
										value={activeScene.infoSection ?? ''}
										onchange={(e) => setSceneInfoSection(e.currentTarget.value)}
									>
										<option value="">— none —</option>
										{#each data.infoSections as section (section.id)}
											<option value={section.id}>{section.title} ({section.id})</option>
										{/each}
										{#if activeScene.infoSection && !data.infoSections.some((s) => s.id === activeScene.infoSection)}
											<option value={activeScene.infoSection}
												>{activeScene.infoSection} (not in the game info)</option
											>
										{/if}
									</select>
								</label>
							{/if}
							<label
								class="ontop-field"
								title="Layering: normally a screen stacks by its position in the Screens list above — drag it there to re-layer it in-game. Tick this to pin it ABOVE every other screen instead (for a splash or a big-win celebration that must never be buried); its list position is then ignored. Round-blocking engine gates still draw above it."
							>
								<input
									type="checkbox"
									checked={activeScene.alwaysOnTop === true}
									onchange={(e) => setSceneAlwaysOnTop(e.currentTarget.checked)}
								/>
								<span>Always on top</span>
								<span class="ontop-note">
									{activeScene.alwaysOnTop
										? 'pinned above all screens — list order ignored'
										: `layer ${activeSceneIdx + 1} of ${sceneCount} — set by the Screens list`}
								</span>
							</label>
							<label
								class="ontop-field"
								title="Mount this screen BEHIND the reels — in front of the background, under the reel board. The Screens list only orders screens ABOVE the reels (the board is engine-owned), so dragging a screen above the base game row cannot express this on its own. Screens behind the reels still order among themselves by list position."
							>
								<input
									type="checkbox"
									checked={activeScene.behindReels === true}
									onchange={(e) => setSceneBehindReels(e.currentTarget.checked)}
								/>
								<span>Behind the reels</span>
								<span class="ontop-note">
									{activeScene.behindReels
										? 'under the reel board, in front of the background'
										: 'above the reels — tick to move it under the board'}
								</span>
							</label>
							{#if !activeScene.space || activeScene.space === 'game'}
								<label
									class="ontop-field"
									title="Zoom this screen together with the reels during an anticipation. When reel-anticipation fires, the screen scales + pans toward the SAME reel centre as the board, in lockstep — for a 'base game top / bottom' layer that should ride the zoom. Off by default and identity when nothing is anticipating, so the screen renders unchanged until a tease fires. Only applies to game-space screens."
								>
									<input
										type="checkbox"
										checked={activeScene.zoomWithAnticipation === true}
										onchange={(e) => setSceneZoomWithAnticipation(e.currentTarget.checked)}
									/>
									<span>Zoom with anticipation</span>
									<span class="ontop-note">
										{activeScene.zoomWithAnticipation
											? 'zooms toward the reel centre with the board'
											: 'static — tick to ride the anticipation zoom'}
									</span>
								</label>
							{/if}
							{#if !activeScene.space || activeScene.space === 'game'}
								<EditorWorldCamera
									scene={activeScene}
									main={mainSizesMap[currentLayoutType]}
									onChange={() => {
										scenes = [...scenes];
										markDirty();
									}}
								/>
								{@const generatedNode = generatedNodeOf(activeScene)}
								{#if generatedNode}
									{#key `${activeScene.id}:${generatedNode.generated.generator}`}
										<EditorGeneratedLevel
											scene={activeScene}
											node={generatedNode}
											projectKey={loadedProjectKey}
											onChange={() => {
												scenes = [...scenes];
												markDirty();
											}}
										/>
									{/key}
								{/if}
							{/if}
							{#if activeScene.space === 'canvas'}
								<label
									class="ontop-field"
									title="Draw this screen in game as it looks here, on any window the shape of this frame. Unticked, a canvas screen keeps the pixel size shown here, so on a bigger or smaller window its nodes, their offsets from the edges and its timeline's moves stay the same number of pixels while the game around them scales. Ticked, the whole screen grows or shrinks as much as this frame must to fit the window, and each node stays pinned to its window edge."
								>
									<input
										type="checkbox"
										checked={activeScene.scaleWithWindow === true}
										onchange={(e) => setSceneScaleWithWindow(e.currentTarget.checked)}
									/>
									<span>Scale with the window</span>
									<span class="ontop-note">
										{activeScene.scaleWithWindow
											? 'scales with the window, pinned to its edges'
											: 'window pixels — the same size on every window'}
									</span>
								</label>
							{/if}
							{#if activeScene.space === 'standard'}
								<div class="space-aligns">
									<label class="space-field">
										<span>v-align</span>
										<select
											value={activeScene.align?.vertical ?? ''}
											onchange={(e) => setSceneAlign('vertical', e.currentTarget.value)}
										>
											<option value="">centre</option>
											<option value="top">top</option>
											<option value="bottom">bottom</option>
										</select>
									</label>
									<label class="space-field">
										<span>h-align</span>
										<select
											value={activeScene.align?.horizontal ?? ''}
											onchange={(e) => setSceneAlign('horizontal', e.currentTarget.value)}
										>
											<option value="">centre</option>
											<option value="left">left</option>
											<option value="right">right</option>
										</select>
									</label>
								</div>
							{/if}
							{#key activeScene.id}
								<EditorElementFx
									title="Screen Element FX"
									intro="Effects that play on this whole screen — everything on it at once: a shake, a 3D flip, a wave, a glow, a crumble — looping while it is shown, when it appears, or on a cue. A selected element's own effects are under its properties below."
									entries={activeScene.elementFx}
									cueListId={SIGNAL_SUGGESTIONS_ID}
									keyable={false}
									onChange={setSceneElementFx}
									preview={(entry) =>
										playElementFxPreview({ kind: 'screen', sceneId: activeScene.id }, entry)}
								/>
							{/key}
						</div>
					{/if}
					<EditorProperties
						node={selectedNode}
						gameType={projectGameType}
						addOns={data.addOns}
						expansionMaxRows={data.expansionMaxRows}
						expansionRowsAt={data.expansionRowsAt}
						bind:previewGrownBoard
						{componentDefaults}
						layoutType={currentLayoutType}
						{baseLayoutType}
						layoutTypeIds={layoutTypes}
						onDirty={markDirty}
						sceneSpace={activeScene?.space}
						infoPageScreen={activeScene?.role === 'infoPage'}
						parallaxLayer={!!activeScene &&
							hasWorldCamera(activeScene) &&
							!!selectedNode &&
							selectedNode.kind !== 'spawnLayer' &&
							activeScene.nodes.some((n) => n.id === selectedNode.id)}
						worldCamera={!!activeScene && hasWorldCamera(activeScene)}
						projection={!!activeScene &&
						!!selectedNode &&
						activeScene.nodes.some((n) => n.id === selectedNode.id)
							? sceneProjection(activeScene)
							: undefined}
						mirrored={!!activeScene && sceneMirrored(activeScene)}
						{templateMode}
						{slotMeta}
						sceneSlots={activeSceneSlots}
						sceneRigNodes={activeSceneRigNodes}
						slotHostRig={activeScene && selectedNode
							? slotHostRigOf(activeScene.nodes, selectedNode.id)
							: null}
						projectGameName={data.gameName}
						isBackgroundCover={isBackgroundCoverSelected}
						windowFillFrame={activeScene?.space === 'background' &&
						selectedNode?.kind === 'componentInstance' &&
						activeScene.nodes.some((n) => n.id === selectedNode.id)
							? frameSize
							: undefined}
						{rigMeta}
						spines={data.assets.spines}
						{componentDefs}
						instanceComponent={selectedNode?.kind === 'componentInstance'
							? (componentMap.get(selectedNode.componentId) ?? null)
							: null}
						repeaterSegmentDef={selectedNode?.kind === 'repeater'
							? (componentMap.get(selectedNode.componentId) ?? null)
							: null}
						{pickSheets}
						onEditAsComponent={(c) => void editContainerAsComponent(c)}
						{onConvertToReelGrid}
						{onConvertToParametricButton}
						onSetInstanceParam={(key, value) => {
							if (!selectedNode || selectedNode.kind !== 'componentInstance') return;
							// Override mode (a non-base device bucket): the edit writes a per-ratio
							// param override at `overrides[currentLayoutType].params[key]`, mirroring how a
							// transform edit routes to `overrides[currentLayoutType]`. Clearing (undefined)
							// removes just that key from the override, then prunes an emptied override —
							// so the ratio reverts to the base param, not the whole node. Base-bucket
							// edits `node.params` as before (parity).
							if (currentLayoutType !== baseLayoutType) {
								const overrides = { ...(selectedNode.overrides ?? {}) };
								const o = { ...(overrides[currentLayoutType] ?? {}) };
								const params = { ...(o.params ?? {}) };
								if (value === undefined) delete params[key];
								else params[key] = value;
								if (Object.keys(params).length) o.params = params;
								else delete o.params;
								if (Object.keys(o).length) overrides[currentLayoutType] = o;
								else delete overrides[currentLayoutType];
								selectedNode.overrides = Object.keys(overrides).length ? overrides : undefined;
								markDirty();
								return;
							}
							const params = { ...(selectedNode.params ?? {}) };
							if (value === undefined) delete params[key];
							else params[key] = value;
							selectedNode.params = Object.keys(params).length ? params : undefined;
							markDirty();
						}}
						onPreviewRig={(preview) => (rigPreview = preview)}
						onSetInstanceStateAnim={(nodeId, state, animation) => {
							if (!selectedNode || selectedNode.kind !== 'componentInstance') return;
							setInstanceStateAnim(selectedNode, nodeId, state, animation);
							markDirty();
						}}
						onSetInstanceStateAnimOption={(nodeId, state, option, on) => {
							if (!selectedNode || selectedNode.kind !== 'componentInstance') return;
							if (setInstanceStateAnimOption(selectedNode, nodeId, state, option, on)) markDirty();
						}}
						onSetInstanceRigRest={(nodeId, patch) => {
							if (!selectedNode || selectedNode.kind !== 'componentInstance') return;
							setInstanceRigRest(selectedNode, nodeId, patch);
							markDirty();
						}}
						onSetInstanceCueSignal={(nodeId, origSignal, signal) => {
							if (!selectedNode || selectedNode.kind !== 'componentInstance') return;
							setInstanceCueSignal(selectedNode, nodeId, origSignal, signal);
							markDirty();
						}}
						onOpenComponentEditor={(id) =>
							openComponents(id, activeScene?.name || activeScene?.id || null)}
						onShowInFlow={showInFlow}
					/>

					<div class="game-settings">
						<PanelSection id="layout-profile" title="Layout">
							<div class="gs-body">
								<p class="gs-note">
									The device buckets this game targets — their resolution/aspect and the window rule
									that selects each. Edit to make Desktop and Landscape identical, add a widescreen
									bucket, and so on.
									{#if layoutProfileIsOverride}
										<span class="lp-badge override">project override</span>
									{:else}
										<span class="lp-badge inherit"
											>using {data.inheritedLayoutSource === 'global'
												? 'pipeline default'
												: 'built-in default'}</span
										>
									{/if}
								</p>
								<div class="gs-buckets">
									{#each activeProfile.buckets as b (b.id)}
										<span
											class="gs-bucket"
											class:base={b.id === baseLayoutType}
											title={b.id === baseLayoutType
												? 'The main layout: what you set here is the value every layout shares, and the other layouts save only what they change.'
												: undefined}
										>
											{b.label}
											<span class="gs-bucket-dim">{b.box.width}×{b.box.height}</span>
											{#if b.id === baseLayoutType}<span class="gs-bucket-dim">main</span>{/if}
										</span>
									{/each}
								</div>
								<button type="button" class="gs-edit-btn" onclick={openLayoutModal}>
									Edit layout buckets…
								</button>
							</div>
						</PanelSection>
					</div>

					<div class="game-settings">
						<PanelSection id="canvas-size" title="Canvas Size">
							<div class="gs-body">
								<p class="gs-note">
									The game's MAIN box for <strong
										>{activeProfile.buckets.find((b) => b.id === currentLayoutType)?.label ??
											currentLayoutType}</strong
									> — the runtime scales it to fill the window. Author your nodes against this box.
								</p>
								<label class="gs-field">
									<span class="gs-label">Width</span>
									<input
										class="cs-input"
										type="number"
										min="1"
										step="1"
										value={mainSizesMap[currentLayoutType].width}
										onchange={(e) => setCanvasDimension('width', e.currentTarget.valueAsNumber)}
									/>
								</label>
								<label class="gs-field">
									<span class="gs-label">Height</span>
									<input
										class="cs-input"
										type="number"
										min="1"
										step="1"
										value={mainSizesMap[currentLayoutType].height}
										onchange={(e) => setCanvasDimension('height', e.currentTarget.valueAsNumber)}
									/>
								</label>
								<button type="button" class="gs-edit-btn" onclick={rescaleCanvasBy}>
									Rescale canvas…
								</button>
								<label class="gs-toggle">
									<input
										type="checkbox"
										checked={resolutionTiers.includes('half')}
										onchange={(e) => setResolutionTier('half', e.currentTarget.checked)}
									/>
									<span>Also publish half-resolution art</span>
								</label>
								<p class="gs-note">
									For a game made at 4K: every publish also writes the art at half size, for
									desktops and phones. Off for a game made at 1920×1080. The first publish after
									ticking it takes longer (each page is resized and encoded once).
								</p>
								{#if referenceMainSizes && canvasMismatches.length > 0}
									<div class="cs-warn">
										<p class="cs-warn-text">
											Canvas
											<strong
												>{mainSizesMap[currentLayoutType].width}×{mainSizesMap[currentLayoutType]
													.height}</strong
											>
											doesn't match the {authoringGameType} reference box
											<strong
												>{referenceBoxAtFactor(currentLayoutType)?.width}×{referenceBoxAtFactor(
													currentLayoutType,
												)?.height}</strong
											> — the game renders YOUR box, so coded parts (the reel board) sit where this box
											puts them, not the reference's.
										</p>
										<button type="button" class="cs-warn-fix" onclick={matchGameBox}>
											Match game box
										</button>
									</div>
								{/if}
							</div>
						</PanelSection>
					</div>

					<div class="game-settings">
						<PanelSection id="game-settings" title="Game Settings">
							<div class="gs-body">
								<label class="gs-field">
									<span class="gs-label">Jurisdiction</span>
									<select
										class="gs-select"
										bind:value={jurisdiction}
										onchange={onGameSettingChange}
									>
										<option value="default">Default</option>
										<option value="UK">UK (UKGC)</option>
									</select>
								</label>
								<p class="gs-note">
									Player-led <strong>speed</strong> features. UK forces all off (UKGC bans autoplay, turbo
									and hold-to-spin).
								</p>
								<label class="gs-toggle" class:disabled={ukLocked}>
									<input
										type="checkbox"
										checked={ukLocked ? false : featureTurbo}
										disabled={ukLocked}
										onchange={(e) => {
											featureTurbo = e.currentTarget.checked;
											onGameSettingChange();
										}}
									/>
									<span>Turbo</span>
								</label>
								<label class="gs-toggle" class:disabled={ukLocked}>
									<input
										type="checkbox"
										checked={ukLocked ? false : featureAutoplay}
										disabled={ukLocked}
										onchange={(e) => {
											featureAutoplay = e.currentTarget.checked;
											onGameSettingChange();
										}}
									/>
									<span>Autoplay</span>
								</label>
								<label class="gs-toggle" class:disabled={ukLocked}>
									<input
										type="checkbox"
										checked={ukLocked ? false : featureSpaceHold}
										disabled={ukLocked}
										onchange={(e) => {
											featureSpaceHold = e.currentTarget.checked;
											onGameSettingChange();
										}}
									/>
									<span>Hold-to-spin (Space)</span>
								</label>
								{#if ukLocked}
									<p class="gs-locked">UK overrides — all speed features are off in-game.</p>
								{/if}

								<hr class="gs-rule" />
								<EditorScreenFx
									{transitionCue}
									onTransitionCueChange={(next) => {
										transitionCue = next;
										onGameSettingChange();
									}}
									flowFiresTransition={data.flowFiresTransition}
									previewTransition={(spec, into) =>
										playScreenTransitionPreview({
											spec,
											antialias: stageFxAntialias,
											reveal: into
												? (on) => (transitionPreviewScene = on ? into : null)
												: undefined,
										})}
									offStageScreens={scenes
										.filter((s) => screensOffStage.has(s.id))
										.map((s) => ({ id: s.id, name: s.name || s.id }))}
									previewPostFx={(entry) =>
										playElementFxPreview({ kind: 'stage', antialias: stageFxAntialias }, entry)}
									{postFx}
									onPostFxChange={(next) => {
										postFx = next;
										onGameSettingChange();
									}}
									antialias={stageFxAntialias}
									onAntialiasChange={(on) => {
										stageFxAntialias = on;
										onGameSettingChange();
									}}
									cueListId={SIGNAL_SUGGESTIONS_ID}
								/>

								<hr class="gs-rule" />
								<p class="gs-note">
									<strong>Boot splash</strong> — this game's own mark, shown after the engine mark (which
									is set once for the whole pipeline in Admin → Settings). Ships on publish.
								</p>
								<label class="gs-field">
									<span class="gs-label">Rig</span>
									<select
										class="gs-select"
										bind:value={bootLoaderBundle}
										onchange={onGameSettingChange}
									>
										<option value="">— none —</option>
										{#each data.assets.spines as sp (sp.name)}
											<option value={sp.name}>{sp.name}{sp.shared ? ' (shared)' : ''}</option>
										{/each}
									</select>
								</label>
								{#if bootLoaderBundle}
									<label class="gs-field">
										<span class="gs-label">Animation</span>
										<input
											class="gs-select"
											type="text"
											autocomplete="off"
											placeholder="blank = first clip"
											bind:value={bootLoaderAnimation}
											onchange={onGameSettingChange}
										/>
									</label>
									<label class="gs-field">
										<span class="gs-label">Background</span>
										<ColorField
											bind:value={bootLoaderBackground}
											title="Colour painted behind the mark"
											onchange={onGameSettingChange}
										/>
									</label>
									<label class="gs-field">
										<span class="gs-label">Size {bootLoaderSize.toFixed(2)}×</span>
										<input
											class="gs-select"
											type="range"
											min={BOOT_SPLASH_MIN_SIZE}
											max={BOOT_SPLASH_MAX_SIZE}
											step="0.05"
											bind:value={bootLoaderSize}
											onchange={onGameSettingChange}
										/>
									</label>
									<p class="gs-note">
										Size multiplies the automatic fit (1.00× = fits a safe box on every screen);
										above ~1.6× it can run past the viewport. Set an explicit animation unless the
										first clip is the right one — a rig left on its setup pose renders empty.
									</p>
								{/if}
							</div>
						</PanelSection>
					</div>

					<p class="muted hint">
						Active scene: <strong>{activeScene?.name ?? '—'}</strong> ·
						{activeScene?.nodes.length ?? 0} nodes
					</p>
				{/if}
			</div>
		</aside>

		<PanelResizers
			storageKey={`iw-editor-panels:${loadedProjectKey}`}
			bind:leftWidth
			bind:rightWidth
			bind:leftCollapsed
			bind:rightCollapsed
			bind:columns={panelColumns}
			bind:resizing
			leftLabel="Screens panel"
			rightLabel="Properties panel"
		/>
	</div>

	{#if workspaceMounted}
		<div class="workspace-slot" class:hidden={!componentsView}>
			<ComponentWorkspace
				data={{
					clientKey: data.clientKey,
					projectKey: loadedProjectKey,
					components: $state.snapshot(storedComponents) as ComponentDef[],
					componentEtags: $state.snapshot(storedEtags),
					assets: data.assets,
					componentDefaults: $state.snapshot(componentDefaults),
					gameName: data.gameName,
					addOns: data.addOns,
					canPublishShared: data.canPublishShared,
					flowVariables: data.flowVariables,
					cueLists: data.cueLists,
					gameType: projectGameType,
					mainSizesMap: data.doc.mainSizesMap,
				}}
				screens={scenes.map((s) => ({ id: s.id, name: s.name || s.id }))}
				openRequest={componentRequest}
				active={componentsView}
				onExit={backToScreens}
				onOpenScreen={openScreenById}
				onComponentsChange={(list, etags) => {
					storedComponents = list;
					storedEtags = etags;
				}}
				onDefaultsChange={(id, params) => {
					componentDefaults = { ...componentDefaults, [id]: params };
				}}
				writesBlocked={projectDrift}
				onOpenedChange={(id) => {
					if (componentsView) setEditorUrl(id);
				}}
			/>
		</div>
	{/if}

	<footer class="help-strip">
		<span class="muted">
			Doc updatedAt: <code>{lastSavedAt || '—'}</code>
		</span>
		<span class="muted">version {data.doc.version}</span>
	</footer>
</div>

<DocHistoryModal
	open={historyOpen}
	listUrl={`/api/editor/backups?projectKey=${encodeURIComponent(loadedProjectKey)}`}
	docLabel="layout"
	readOnly={lease.readOnly}
	dirty={saveState.dirty || loadedPreview}
	onRestore={restoreBackup}
	onclose={() => (historyOpen = false)}
/>

{#if layoutModalOpen && docLayoutProfile}
	<div
		class="lp-modal-backdrop"
		role="button"
		tabindex="-1"
		onclick={(e) => {
			if (e.target === e.currentTarget) layoutModalOpen = false;
		}}
		onkeydown={(e) => {
			if (e.key === 'Escape') layoutModalOpen = false;
		}}
	>
		<div class="lp-modal" role="dialog" aria-modal="true" aria-label="Layout buckets">
			<header class="lp-modal-head">
				<h2>Layout buckets</h2>
				<div class="lp-modal-src">
					{#if layoutProfileIsOverride}
						<span class="lp-badge override">project override</span>
					{:else}
						<span class="lp-badge inherit"
							>matches {data.inheritedLayoutSource === 'global'
								? 'pipeline default'
								: 'built-in default'}</span
						>
					{/if}
				</div>
				<button type="button" class="lp-close" onclick={() => (layoutModalOpen = false)}>✕</button>
			</header>
			<div class="lp-modal-body">
				<LayoutProfileEditor bind:profile={docLayoutProfile} onchange={onLayoutProfileChange} />
			</div>
			<footer class="lp-modal-foot">
				<button
					type="button"
					class="lp-revert"
					disabled={!layoutProfileIsOverride}
					onclick={revertLayoutProfile}
					title="Drop this project's override and re-inherit the pipeline default"
				>
					Revert to inherited default
				</button>
				<button type="button" class="lp-done" onclick={() => (layoutModalOpen = false)}>Done</button
				>
			</footer>
		</div>
	</div>
{/if}

<style>
	.shell {
		position: relative;
		display: grid;
		/* top bar · editor action row · layout · help strip — the 1fr must land on .layout */
		grid-template-rows: auto auto 1fr auto;
		height: 100vh;
		color: #e8e8ee;
		background: #0b0b10;
	}
	/* The Components side replaces the Screens bar + layout with its own; the Screens side stays
	   mounted (display:none) so its canvas, selection and timelines survive the round trip. */
	.shell.components-view {
		grid-template-rows: auto 1fr auto;
	}
	.shell.components-view > .screens-only,
	.workspace-slot.hidden {
		display: none;
	}
	.drift-banner {
		position: absolute;
		top: 56px;
		left: 50%;
		transform: translateX(-50%);
		z-index: 40;
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 8px 14px;
		border: 1px solid #4a2a30;
		border-radius: 8px;
		background: #1f1114;
		color: #ffb4b4;
		font-size: 12px;
	}
	.workspace-slot {
		display: flex;
		flex-direction: column;
		min-height: 0;
	}
	.workspace-slot > :global(*) {
		flex: 1 1 auto;
	}
	.cmp-place {
		background: none;
		border: 1px solid #2a2a33;
		border-radius: 6px;
		color: #9a9aa6;
		font-size: 12px;
		padding: 0 6px;
		cursor: pointer;
	}
	.cmp-place:hover {
		color: #7ee0c0;
		border-color: #2b6f5a;
	}
	/* ---- Layout profile (Game Settings panel + modal) ---- */
	.gs-buckets {
		display: flex;
		flex-wrap: wrap;
		gap: 0.3rem;
		margin: 0.4rem 0;
	}
	.gs-bucket {
		display: inline-flex;
		align-items: baseline;
		gap: 0.35rem;
		padding: 0.15rem 0.45rem;
		border: 1px solid #2b2b38;
		border-radius: 4px;
		font-size: 0.78rem;
		background: #14141c;
	}
	.gs-bucket.base {
		border-color: #3f6f5a;
	}
	.gs-bucket-dim {
		opacity: 0.55;
		font-size: 0.68rem;
		font-family: ui-monospace, Menlo, monospace;
	}
	.gs-edit-btn {
		margin-top: 0.2rem;
		padding: 0.3rem 0.6rem;
		font-size: 0.8rem;
		cursor: pointer;
		background: #1c1c26;
		color: #e8e8ee;
		border: 1px solid #33333f;
		border-radius: 4px;
	}
	.gs-edit-btn:hover {
		border-color: #55e0b0;
	}
	.lp-badge {
		display: inline-block;
		padding: 0.05rem 0.4rem;
		border-radius: 999px;
		font-size: 0.68rem;
		vertical-align: middle;
	}
	.lp-badge.override {
		background: #3a2a12;
		color: #f0b866;
	}
	.lp-badge.inherit {
		background: #16261f;
		color: #6fd0a6;
	}
	.lp-modal-backdrop {
		position: fixed;
		inset: 0;
		background: rgba(0, 0, 0, 0.6);
		display: flex;
		align-items: center;
		justify-content: center;
		z-index: 200;
	}
	.lp-modal {
		width: min(1180px, 94vw);
		max-height: 88vh;
		display: flex;
		flex-direction: column;
		background: #14141c;
		border: 1px solid #33333f;
		border-radius: 8px;
		box-shadow: 0 12px 48px rgba(0, 0, 0, 0.55);
	}
	.lp-modal-head {
		display: flex;
		align-items: center;
		gap: 0.7rem;
		padding: 0.7rem 1rem;
		border-bottom: 1px solid #26262f;
	}
	.lp-modal-head h2 {
		margin: 0;
		font-size: 1rem;
	}
	.lp-modal-src {
		flex: 1;
	}
	.lp-close {
		background: none;
		border: none;
		color: #aaa;
		font-size: 1rem;
		cursor: pointer;
	}
	.lp-modal-body {
		padding: 0.8rem 1rem;
		overflow: auto;
	}
	.lp-modal-foot {
		display: flex;
		justify-content: space-between;
		gap: 0.6rem;
		padding: 0.7rem 1rem;
		border-top: 1px solid #26262f;
	}
	.lp-revert {
		padding: 0.35rem 0.7rem;
		cursor: pointer;
		background: #1c1c26;
		color: #e8a0a0;
		border: 1px solid #4a2a2a;
		border-radius: 4px;
	}
	.lp-revert:disabled {
		opacity: 0.4;
		cursor: default;
	}
	.lp-done {
		padding: 0.35rem 0.9rem;
		cursor: pointer;
		background: #2a6f57;
		color: #fff;
		border: 1px solid #388063;
		border-radius: 4px;
	}
	.dot-sep {
		color: #444;
	}
	/* Dedicated editor action row, below the shared ToolTopBar chrome (mirrors the
	   Component Editor). Two groups (save/warnings · mode/component) pushed apart;
	   wraps to a second line before anything clips on a narrow window. */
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
	.counter {
		font-size: 11px;
		color: #888;
	}
	.save-pill {
		font-size: 11px;
		padding: 3px 9px;
		border-radius: 999px;
		border: 1px solid #1f1f28;
		background: #16161c;
		color: #888;
		letter-spacing: 0.02em;
	}
	.save-pill.busy {
		color: #7ee0c0;
		border-color: #234038;
	}
	.save-pill.dirty {
		color: #f0c878;
		border-color: #3a3020;
	}
	.save-pill.error {
		color: #ff9a9a;
		border-color: #4a2a30;
	}
	.save-pill.ok {
		color: #888;
	}
	.save-pill.warn {
		color: #f0c878;
		border-color: #3a3020;
		cursor: pointer;
	}
	.save-pill.warn:hover {
		border-color: #f0c878;
	}
	.warn-panel {
		position: absolute;
		top: 56px;
		right: 24px;
		z-index: 30;
		width: 360px;
		max-height: 50vh;
		overflow-y: auto;
		background: #14141c;
		border: 1px solid #3a3020;
		border-radius: 10px;
		box-shadow: 0 8px 28px rgba(0, 0, 0, 0.5);
		padding: 12px 14px;
	}
	.warn-head {
		display: flex;
		justify-content: space-between;
		align-items: center;
		margin-bottom: 8px;
	}
	.warn-head strong {
		color: #f0c878;
		font-size: 12px;
		text-transform: uppercase;
		letter-spacing: 0.05em;
	}
	.warn-close {
		background: transparent;
		border: none;
		color: #888;
		cursor: pointer;
		font-size: 13px;
	}
	.warn-close:hover {
		color: #fff;
	}
	.warn-list {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}
	.warn-list li {
		background: transparent;
		border: none;
		padding: 0;
	}
	.warn-list button {
		width: 100%;
		text-align: left;
		background: #1a1620;
		border: 1px solid #2a2433;
		color: #e8c89a;
		padding: 6px 9px;
		border-radius: 6px;
		font-size: 11px;
		cursor: pointer;
		font-family: inherit;
	}
	.warn-list button:hover {
		border-color: #f0c878;
	}
	.warn-foot {
		margin: 8px 0 0;
		font-size: 10px;
		color: #777;
		line-height: 1.4;
	}
	.save-btn {
		background: transparent;
		border: 1px solid #2a2a33;
		color: #c8a3ff;
		padding: 3px 10px;
		font-size: 11px;
		border-radius: 999px;
		cursor: pointer;
		font-family: inherit;
	}
	.save-btn:hover {
		border-color: #7ee0c0;
		color: #7ee0c0;
	}
	.save-btn:disabled {
		opacity: 0.4;
		cursor: default;
		border-color: #2a2a33;
		color: #555;
	}
	.save-btn.active-mode {
		background: #1a1622;
		border-color: #6b5bff;
		color: #c8a3ff;
	}
	.scene-bar {
		padding: 12px 16px;
		border-bottom: 1px solid #1c1c24;
		background: #0d0d12;
	}
	.load-row {
		display: flex;
		gap: 6px;
		margin-bottom: 12px;
	}
	.load-select {
		flex: 1;
		min-width: 0;
		background: #16131c;
		color: #c8a3ff;
		border: 1px solid #2a2433;
		border-radius: 6px;
		padding: 6px 8px;
		font-size: 12px;
		font-family: inherit;
	}
	.load-btn {
		background: #1a1622;
		border: 1px solid #6b5bff;
		color: #c8a3ff;
		padding: 6px 14px;
		font-size: 12px;
		border-radius: 6px;
		cursor: pointer;
		font-family: inherit;
	}
	.load-btn:hover:not(:disabled) {
		border-color: #7ee0c0;
		color: #7ee0c0;
	}
	.load-btn:disabled {
		opacity: 0.4;
		cursor: default;
		border-color: #2a2a33;
		color: #555;
	}
	.add-hud-btn {
		width: 100%;
		margin-top: 8px;
		background: #14201c;
		border: 1px dashed #2f5d57;
		color: #7ee0c0;
		padding: 6px 10px;
		font-size: 11px;
		border-radius: 6px;
		cursor: pointer;
		font-family: inherit;
	}
	.add-hud-btn:hover {
		border-color: #7ee0c0;
		background: #16241f;
	}
	.screen-actions {
		display: flex;
		gap: 6px;
		margin-top: 8px;
	}
	.screen-actions :global(.add-screen-btn),
	.screen-actions :global(.screen-more-btn) {
		background: #14201c;
		border: 1px dashed #2f5d57;
		color: #7ee0c0;
		padding: 6px 10px;
		font-size: 11px;
		border-radius: 6px;
	}
	.screen-actions :global(.add-screen-btn) {
		flex: 1;
		min-width: 0;
	}
	.screen-actions :global(.add-screen-btn:hover),
	.screen-actions :global(.screen-more-btn:hover),
	.screen-actions :global([aria-expanded='true']) {
		border-color: #7ee0c0;
		background: #16241f;
	}
	.scene-space {
		margin-bottom: 14px;
		padding-bottom: 14px;
		border-bottom: 1px solid #1c1c24;
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	.scene-space h3 {
		font-size: 11px;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: #888;
		margin: 0 0 2px;
	}
	.space-aligns {
		display: flex;
		gap: 6px;
	}
	.space-field {
		flex: 1;
		display: flex;
		flex-direction: column;
		gap: 3px;
	}
	.space-field span {
		font-size: 10px;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: #777;
	}
	.space-field select,
	.space-field input[type='number'] {
		background: #16131c;
		color: #c8a3ff;
		border: 1px solid #2a2433;
		border-radius: 6px;
		padding: 5px 7px;
		font-size: 12px;
		font-family: inherit;
	}
	.screens {
		list-style: none;
		padding: 0;
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	.screen-li {
		display: flex;
		align-items: center;
		gap: 4px;
		position: relative;
	}
	/* The active screen's inline outline tree — a tree-view child under its row.
	   Resets the generic <li> chrome and adds a left rail + indent so it reads as
	   nested content rather than another screen row. */
	.screen-outline {
		display: block;
		background: transparent;
		border: none;
		border-left: 1px solid #23232c;
		border-radius: 0;
		padding: 8px 0 10px 10px;
		margin: 2px 0 6px 6px;
	}
	.screen-li.dragging {
		opacity: 0.4;
	}
	/* Drop indicator: a bright line at the top/bottom edge of the hovered row. */
	.screen-li.drop-before::before,
	.screen-li.drop-after::after {
		content: '';
		position: absolute;
		left: 18px;
		right: 0;
		height: 2px;
		background: #5db0ff;
		border-radius: 2px;
		pointer-events: none;
	}
	.screen-li.drop-before::before {
		top: -2px;
	}
	.screen-li.drop-after::after {
		bottom: -2px;
	}
	.win-lines-row {
		border-style: dashed;
		cursor: grab;
	}
	.grip {
		flex: none;
		width: 12px;
		text-align: center;
		color: #4a4a56;
		cursor: grab;
		font-size: 12px;
		line-height: 1;
		user-select: none;
	}
	.screen-li:hover .grip {
		color: #7a7a8a;
	}
	.screen-rename {
		flex: 1;
		min-width: 0;
		padding: 7px 9px;
		font-size: 12px;
		font-family: inherit;
		border-radius: 6px;
		border: 1px solid #5db0ff;
		background: #0d1620;
		color: #e8e8ee;
		outline: none;
	}
	.del {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 28px;
		height: 28px;
		flex: none;
		border-radius: 6px;
		border: 1px solid #1f1f28;
		background: #16161c;
		color: #8a6a70;
		cursor: pointer;
		padding: 0;
	}
	.del:hover {
		border-color: #b3434f;
		background: #241417;
		color: #ff8a96;
	}
	.dup {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 28px;
		height: 28px;
		flex: none;
		border-radius: 6px;
		border: 1px solid #1f1f28;
		background: #16161c;
		color: #8aa0b4;
		cursor: pointer;
		padding: 0;
	}
	.dup:hover {
		border-color: #2f5d7a;
		background: #14202c;
		color: #cfe0ee;
	}
	.multi-pill {
		font-size: 10px;
		font-weight: 600;
		color: #cfe0ee;
		background: #14202c;
		border: 1px solid #2f5d7a;
		border-radius: 999px;
		padding: 1px 8px;
		margin-left: 8px;
		vertical-align: middle;
	}
	.screens-subhead {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin: 8px 0 2px;
		padding: 2px 6px 4px;
		border-top: 1px solid #1c1c24;
		font-size: 10px;
		font-weight: 600;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: #7a7a8a;
	}
	.screens-subhead .sub-note {
		font-weight: 500;
		letter-spacing: 0;
		text-transform: none;
		color: #565666;
	}
	.screen {
		display: flex;
		align-items: center;
		gap: 8px;
		flex: 1;
		min-width: 0;
		text-align: left;
		padding: 7px 9px;
		font-size: 12px;
		border-radius: 6px;
		border: 1px solid #1f1f28;
		background: #16161c;
		color: #c8c8d0;
		cursor: pointer;
		font-family: inherit;
	}
	.screen.dimmed .screen-name {
		opacity: 0.5;
	}
	.screen.off-view .screen-name {
		opacity: 0.6;
		font-style: italic;
	}
	.eye {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 28px;
		height: 28px;
		flex: none;
		border-radius: 6px;
		border: 1px solid #1f1f28;
		background: #16161c;
		color: #8aa0b4;
		cursor: pointer;
		padding: 0;
	}
	.eye:hover {
		border-color: #2f3a48;
		color: #cfe0ee;
	}
	.eye.off {
		color: #5a5a66;
	}
	.screen:hover {
		border-color: #2f3a48;
		background: #1a1a22;
	}
	.screen.active {
		border-color: #5db0ff;
		background: #14202c;
		color: #e8e8ee;
	}
	.screen-name {
		flex: 1;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.screen-count {
		font-size: 10px;
		color: #666;
		background: #0d0d12;
		border-radius: 999px;
		padding: 1px 7px;
	}
	/* "Always on top" marker — this screen opted OUT of the list's layer order. */
	.screen-ontop {
		font-size: 9px;
		font-weight: 700;
		letter-spacing: 0.06em;
		color: #c8a45c;
		background: #2a2113;
		border: 1px solid #4a3a1c;
		border-radius: 3px;
		padding: 0 4px;
		flex: none;
	}
	.ontop-field {
		display: flex;
		align-items: center;
		gap: 6px;
		flex-wrap: wrap;
		margin-top: 8px;
		font-size: 11px;
		color: #999;
		cursor: pointer;
	}
	/* "Behind the reels" marker — this screen mounts under the board. */
	.screen-not-3d {
		font-size: 9px;
		font-weight: 700;
		letter-spacing: 0.06em;
		color: #e0866e;
		background: #2a1613;
		border: 1px solid #4a261c;
		border-radius: 3px;
		padding: 0 4px;
		flex: none;
	}
	.screen-behind {
		font-size: 9px;
		font-weight: 700;
		letter-spacing: 0.06em;
		color: #6ea8c8;
		background: #13212a;
		border: 1px solid #1c3a4a;
		border-radius: 3px;
		padding: 0 4px;
		flex: none;
	}
	.ontop-field input {
		accent-color: #c8a45c;
		margin: 0;
	}
	.ontop-note {
		width: 100%;
		font-size: 10px;
		color: #565666;
	}
	.gametype {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		font-size: 11px;
		color: #999;
	}
	.gametype select {
		background: #16131c;
		color: #c8a3ff;
		border: 1px solid #2a2433;
		border-radius: 6px;
		padding: 3px 6px;
		font-size: 12px;
	}
	.layout {
		position: relative;
		display: grid;
		grid-template-columns: 280px 1fr 320px;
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
		background: #0f0f14;
		border-right: 1px solid #1c1c24;
		display: flex;
		flex-direction: column;
		min-height: 0;
		min-width: 0;
		overflow: hidden;
	}
	.properties {
		border-right: none;
		border-left: 1px solid #1c1c24;
	}
	.left.collapsed,
	.properties.collapsed {
		visibility: hidden;
		border: none;
	}
	/* Scrollable body of the LEFT column — the Screens list (each active screen
	   expands to its outline tree). The load-row above it stays a fixed header. */
	.left-body {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		padding: 12px 16px 16px;
	}
	.tabs {
		display: flex;
		gap: 4px;
		padding: 12px 12px 0;
	}
	.tab {
		flex: 1;
		background: transparent;
		border: 1px solid #1f1f28;
		color: #888;
		padding: 6px 10px;
		font-size: 11px;
		text-transform: uppercase;
		letter-spacing: 0.06em;
		border-radius: 6px;
		cursor: pointer;
		font-family: inherit;
	}
	.tab:hover {
		color: #ccc;
	}
	.tab.active {
		background: #1a1a22;
		color: #7ee0c0;
		border-color: #2a2a33;
	}
	.tab-body {
		padding: 12px 16px 16px;
		overflow-y: auto;
		flex: 1;
	}
	h2 {
		font-size: 11px;
		text-transform: uppercase;
		letter-spacing: 0.08em;
		color: #888;
		margin: 0 0 14px;
	}
	.upload-btn {
		margin-left: auto;
		background: transparent;
		border: 1px solid #2a2a33;
		color: #c8a3ff;
		padding: 2px 9px;
		font-size: 10px;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		border-radius: 999px;
		cursor: pointer;
		font-family: inherit;
	}
	.upload-btn:hover:not(:disabled) {
		border-color: #7ee0c0;
		color: #7ee0c0;
	}
	.upload-btn:disabled {
		opacity: 0.6;
		cursor: default;
	}
	.hidden-input {
		display: none;
	}
	.upload-status {
		margin: 4px 0 2px;
		font-size: 10px;
		color: #7ee0c0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.upload-status.error {
		color: #ff9a9a;
	}
	/* Spacing for the SHARED collapsible sections (PanelSection) in this panel. */
	.tab-body :global(.iw-panel-sec) {
		margin-top: 14px;
	}
	.tab-body :global(.iw-panel-sec:first-of-type) {
		margin-top: 0;
	}
	ul {
		list-style: none;
		padding: 0;
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	li {
		display: flex;
		align-items: center;
		gap: 6px;
		padding: 6px 8px;
		font-size: 12px;
		border-radius: 6px;
		background: #16161c;
		border: 1px solid #1f1f28;
	}
	li.muted {
		background: transparent;
		border: 1px dashed #1f1f28;
		color: #666;
		justify-content: center;
		padding: 10px;
	}
	.muted {
		color: #666;
		font-size: 12px;
	}
	.muted.hint {
		margin-top: 14px;
		padding-top: 12px;
		border-top: 1px solid #1c1c24;
	}
	.muted.hint strong {
		color: #c8a3ff;
		font-weight: 600;
	}
	.game-settings {
		margin-top: 14px;
		padding-top: 12px;
		border-top: 1px solid #1c1c24;
	}
	.gs-body {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.gs-field {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
	}
	.gs-label {
		font-size: 12px;
		color: #c8c8d0;
	}
	.gs-select {
		background: #16161c;
		border: 1px solid #1f1f28;
		border-radius: 6px;
		color: #e8e8ee;
		padding: 5px 8px;
		font-size: 12px;
		font-family: inherit;
	}
	.gs-note {
		margin: 0;
		font-size: 11px;
		line-height: 1.4;
		color: #777;
	}
	.gs-rule {
		width: 100%;
		margin: 4px 0 0;
		border: 0;
		border-top: 1px solid #2a2a2a;
	}
	.cs-input {
		width: 84px;
		background: #16161c;
		border: 1px solid #1f1f28;
		border-radius: 6px;
		color: #e8e8ee;
		padding: 5px 8px;
		font-size: 12px;
		font-family: inherit;
		text-align: right;
	}
	.cs-warn {
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 8px 10px;
		border: 1px solid #3a3020;
		border-radius: 8px;
		background: #1c1810;
	}
	.hw-missing-warn {
		margin: 0 0 8px;
	}
	.cs-warn-text {
		margin: 0;
		font-size: 11px;
		line-height: 1.4;
		color: #f0c878;
	}
	.cs-warn-text strong {
		color: #ffe0a0;
		font-weight: 600;
	}
	.cs-warn-fix {
		align-self: flex-start;
		padding: 5px 12px;
		border: 1px solid #4a3a20;
		border-radius: 6px;
		background: #2a2114;
		color: #f0c878;
		font-size: 12px;
		font-family: inherit;
		cursor: pointer;
	}
	.cs-warn-fix:hover {
		background: #352a18;
		border-color: #5a4a28;
	}
	.gs-note strong {
		color: #c8a3ff;
		font-weight: 600;
	}
	.gs-toggle {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 12px;
		color: #c8c8d0;
		cursor: pointer;
	}
	.gs-toggle.disabled {
		color: #5a5a64;
		cursor: not-allowed;
	}
	.gs-toggle input {
		accent-color: #7ee0c0;
		cursor: inherit;
	}
	.gs-locked {
		margin: 0;
		font-size: 11px;
		color: #f0c878;
	}
	.canvas-area {
		position: relative;
		min-width: 0;
		min-height: 0;
		background: #0b0b10;
	}
	/* The canvas fills the area; a docked Timeline lifts its bottom edge (inline `bottom`). */
	.canvas-slot {
		position: absolute;
		inset: 0;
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
	.help-strip {
		display: flex;
		justify-content: space-between;
		align-items: center;
		padding: 8px 24px;
		border-top: 1px solid #1c1c24;
		background: #0f0f14;
		font-size: 11px;
	}
	.help-strip code {
		color: #888;
		font-family: ui-monospace, monospace;
	}
</style>
