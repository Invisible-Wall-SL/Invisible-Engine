<script lang="ts" module>
	/** The `<datalist>` every free-text signal field suggests from — the Screen block's Element FX
	 *  cue fields too, which render beside this panel. */
	export const SIGNAL_SUGGESTIONS_ID = 'editor-signal-suggestions';
</script>

<script lang="ts">
	import InfoTip from '$lib/ui/InfoTip.svelte';
	import {
		BOOT_ART_MAX_BYTES,
		BOOT_ART_MAX_SIDE,
		bootArtBytesLabel,
		bootArtReport,
		bootArtSheetKey,
		type BootArtPicture,
	} from '$lib/editor/bootArtCheck';
	import { fetchRegions, type RegionSet } from './editorRegions.client';
	import {
		progressPreview,
		setProgressPreview,
		toggleProgressPreviewPlay,
	} from './progressPreview.client.svelte';
	import { resolve } from '$app/paths';
	import ColorField from '$lib/ColorField.svelte';
	import ArtBoundsEditor from './ArtBoundsEditor.svelte';
	import ArtSliceEditor from './ArtSliceEditor.svelte';
	import EditorElementFx from './EditorElementFx.svelte';
	import EditorValueBindings from './EditorValueBindings.svelte';
	import EditorRepeaterCount from './EditorRepeaterCount.svelte';
	import EditorSpawnLayer from './EditorSpawnLayer.svelte';
	import EditorPathNode from './EditorPathNode.svelte';
	import EditorTilemap from './EditorTilemap.svelte';
	import EditorParallax from './EditorParallax.svelte';
	import EditorEvents from './EditorEvents.svelte';
	import EditorPropCard from './EditorPropCard.svelte';
	import EditorPropNode from './EditorPropNode.svelte';
	import { placeOnScreen } from '$lib/editor/placedInstance';
	import { isLockedPropInput } from '$lib/editor/propEdit';
	import { engineNumberSources } from './valueSourceOptions';
	import EditorListeners from './EditorListeners.svelte';
	import {
		backgroundCoverAnchor,
		isCountRepeater,
		RECT_SHAPES,
		backgroundCoverScale,
		backgroundFit,
		builtinRigMeta,
		BLEND_MODE_LABELS,
		canBlendKind,
		BLEND_MODES,
		BUILTIN_RIG_NAMES,
		BUTTON_STATE_PARAMS,
		BUTTON_VISUAL_STATES,
		withStateAnimOption,
		type StateAnimOption,
		defaultHudText,
		ENGINE_ACTION_CATALOG,
		ENGINE_ACTION_LABELS,
		ENGINE_BINDING_PARAMS,
		ENGINE_PARAM_CATALOG,
		ENGINE_SIGNAL_CATALOG,
		engineSignalsForKind,
		HOLD_AND_WIN_VALUE_SOURCE_KEYS,
		VISIBILITY_SOURCE_LABELS,
		VISIBLE_SOURCE_NONE,
		INFO_PAGE_VALUE_SOURCE_KEYS,
		SIGNAL_SCOPE_KINDS,
		REPEATER_SOURCE_CATALOG,
		REPEATER_SOURCE_LABELS,
		fontParamKeysOf,
		unusedPartParamKeys,
		readoutPartOf,
		readoutTextParamKeys,
		getEditableParams,
		isCoverFitKind,
		isPlacedInstance,
		isHudButtonBind,
		resolveOverrideTextStyle,
		resolveTransform,
		SYMBOL_STATE_LABELS,
		symbolStatesForKind,
		kindCapabilities,
		TAP_TO_CONTINUE_PARAMS,
		COMPLETE_ON_LOADED_PARAMS,
		type ComponentDef,
		type ComponentInput,
		type BlendMode,
		type ComponentParam,
		type ComponentSignal,
		type ContainerNode,
		type EffectNode,
		type KindCapabilityConfig,
		type CoverFit,
		type AnticipationProfile,
		type ButtonStateAnimations,
		type EditableParam,
		type EngineParamEntry,
		type FlipbookCue,
		type FlipbookNode,
		type LayoutNode,
		type LayoutType,
		type NodeOverride,
		type ReelGridNode,
		type ReelGridPerspective,
		type ReelSpinProfile,
		type Scene,
		type SceneProjection,
		type RigCue,
		type RigNode,
		type RigRestOverride,
		type TextStyle,
		forwardedParams,
		isSliceMode,
		spriteBoxFitAxes,
		spriteBoxFitOf,
		lightOrderThresholds,
		potPieces,
		POT_PIECE_LIGHT_PARAM,
		componentProgressSkin,
	} from 'engine-layout';
	import { SPIN_OPTIONS_DEFAULT, SPIN_OPTIONS_FAST } from 'engine-game/src/game/spinOptions';
	import { onMount, untrack, type Snippet } from 'svelte';
	import { SvelteMap } from 'svelte/reactivity';
	import { fetchFontCatalog, type EditorFont } from './fonts.client';
	import { DEFAULT_CLIP_FPS, fetchClips, type EditorClip } from './editorFlipbooks.client';
	import RegionPicker from './RegionPicker.svelte';
	import { isParamGroupOpen, setParamGroupOpen } from './groupCollapse.client';
	import {
		exposeEffectParam,
		forwardedFrom,
		linkEffectParam,
		linkableEffectParentParams,
		linkableParentParams,
		setEffectParamValue,
		uniqueParentKey,
		unlinkInstanceParam,
		writeInstanceParam,
	} from './instanceParamForwarding';
	import { placedEffect } from './placedEffects.client.svelte';
	import { playElementFxPreview } from './elementFxPreview.client.svelte';
	import { isReservedElementFxId, type ElementFxEntry } from 'constants-shared/elementFx';
	import { keyingFor, type KeyField, type KeyingPanel } from './animateKeying.client.svelte';
	import {
		relativeChannelValue,
		shownChannelValue,
		type DesignPose,
		type KeyedChannel,
	} from '$lib/timeline/screenTimeline';
	import { effectParamValue, type EffectParam, type EffectParamKind } from 'engine-fx';
	import type { RigMeta } from './rigRuntime.client';

	/** Minimal structural view of a project rig bundle (mirrors the server-only
	 * `RigAsset` — its module can't be imported client-side). `key` is the R2 prefix
	 * the rig `meta` map is keyed by; `name` is the bundle's short name (the value a
	 * `spine`-kind param stores). */
	interface RigOption {
		name: string;
		key: string;
		shared?: boolean;
	}

	interface Props {
		/** The project's kind — gates which symbol states the state pickers offer. */
		gameType?: string;
		/** The project's add-ons (its Game Config blocks), which widen the kind's states and signals. */
		addOns?: KindCapabilityConfig;
		/** The rows the project's respin board grows to (Game Config → Board expansion), if it grows. */
		expansionMaxRows?: number | null;
		/** Where those rows open (Game Config `addRowsAt`): above the base grid, or alternating below
		 *  and above. `null` ⇒ below. */
		expansionRowsAt?: 'above' | 'split' | null;
		/** The canvas draws the reel grid grown to {@link expansionMaxRows} (view only, never saved). */
		previewGrownBoard?: boolean;
		node: LayoutNode | null;
		layoutType: LayoutType;
		/** The BASE bucket id (the profile's fallback). A non-base `layoutType` is override
		 * mode. Defaults to legacy `'desktop'`. */
		baseLayoutType?: LayoutType;
		/** All active bucket ids (from the resolved layout profile) — the set a node's
		 * `visibleFor` gate + per-layout override chips iterate. Defaults to the legacy four. */
		layoutTypeIds?: LayoutType[];
		/** Called after any user-driven mutation to the selected node. */
		onDirty?: () => void;
		/** The active scene's `space` (`game` | `standard` | `canvas` | `background`). Only
		 * `canvas` scenes surface the per-node `screenAnchor` control (it's the window-edge
		 * anchor the runtime honours for canvas space; ignored elsewhere). */
		sceneSpace?: Scene['space'];
		/** The active screen is an info page screen (`role: 'infoPage'`): a Text Box's `source` also
		 *  offers the info page feeds (`INFO_PAGE_VALUE_SOURCE_KEYS`). */
		infoPageScreen?: boolean;
		/** The active screen draws through a world camera (`hasWorldCamera`, game-families P10.12). */
		worldCamera?: boolean;
		/** The active screen's projection (`sceneProjection`, P11.4): an isometric screen's tilemaps
		 *  are painted on a diamond grid. */
		projection?: SceneProjection;
		/** Whether that screen is drawn mirrored (`Scene.mirrored`): its tilemaps are not supported. */
		mirrored?: boolean;
		/** The node is a top-level item of such a screen — the only place its `parallax` is read. */
		parallaxLayer?: boolean;
		/** Template-authoring mode (§7.5): reveal the per-node slot tagging UI. */
		templateMode?: boolean;
		/** Slot metadata not stored on the node (keyed by `slotId`). */
		slotMeta?: Record<string, { required: boolean }>;
		/** Lift a `required` change back to the parent's `slotMeta` map. */
		onSlotRequiredChange?: (slotId: string, required: boolean) => void;
		/** The active scene's template slots — offered as the slot dropdown. */
		sceneSlots?: { slotId: string; name: string; kind: string }[];
		/** The active scene's placed RIG nodes (id + label) — offered as the `effect` node's
		 * "attach to rig" dropdown (per-rig bone hosting: `EffectNode.hostSpineId`). */
		sceneRigNodes?: { id: string; label: string }[];
		/** The first rig beside the selected node: the one whose slot it can ride (`rigSlot`). */
		slotHostRig?: RigNode | null;
		/** Project display name — the HUD game-name default (shown as the placeholder). */
		projectGameName?: string | null;
		/** The selected node is a full-bleed background COVER node (§10.3 step 4) — a
		 * `background`-space sprite/rig, or a `cover`-placement bind anchor. Reveals
		 * the "Background" section (cover scale + fit). Computed by the page (it knows the
		 * active scene's space + can resolve the anchor's preview art). */
		isBackgroundCover?: boolean;
		/** The selected node is a component straight on a `background` screen, which may fill the
		 * window or be placed on it: the frame it is placed in. Reveals "Fill the window". */
		windowFillFrame?: { width: number; height: number };
		/** Component-authoring mode (§8.4): reveal the component-level params/signals
		 * declaration UI (component metadata, not per-node). */
		componentMode?: boolean;
		/** The draft component's currently-declared params (component mode). */
		componentParams?: ComponentParam[];
		/** The draft component's root (component mode) — hides defaults no node of it reads. */
		componentRoot?: LayoutNode;
		/** The draft component's currently-declared signals — its TRIGGER inputs (component mode). */
		componentSignals?: ComponentSignal[];
		/** The draft component's whole interface, signals folded in (`componentInputs`): what the
		 *  Inputs block lists (component mode, Rive plan Phase 5b). */
		componentInputs?: ComponentInput[];
		/** Add a bool / number input (a trigger is added through the signal picker). */
		onAddInput?: (id: string, kind: ComponentInput['kind']) => void;
		/** Remove an input of any kind — it also drops a declared signal of that id. */
		onRemoveInput?: (id: string) => void;
		/** Rename an input everywhere it is read (the page asks for the new name). */
		onRenameInput?: (id: string) => void;
		onSetInputDefault?: (id: string, value: boolean | number) => void;
		/** Name (or with '', clear) the engine value — or Flow variable, `var:<id>` — a bool, number
		 *  or text input follows. */
		onSetInputSource?: (id: string, source: string) => void;
		/** The project's Flow variables (game-families §3.1), offered as `var:<id>` sources. */
		flowVariables?: { id: string; type: string }[];
		/** The open component's draft, for its Events list and a node's Listeners (Rive plan Phase 6b,
		 *  component mode). */
		componentDraft?: ComponentDef | null;
		/** Bumped by the page on every edit of the draft (the Prop card and Depth read it again). */
		draftVersion?: number;
		/** Ids of the last-saved component: a new listener or on-enter row never takes one. */
		componentReservedIds?: Iterable<string>;
		/** Inspecting a version: the Events list and Listeners are read-only. */
		componentReadOnly?: boolean;
		/** Ask and rename an event (the page lists what raises it). */
		onRenameEvent?: (id: string) => void;
		/** Ask and remove an event. */
		onRemoveEvent?: (id: string) => void;
		/** Ask and add an event: null when added, else why not. */
		onAddEvent?: (id: string) => Promise<string | null>;
		/** When the selected node is a `componentInstance`, its resolved def — drives
		 * the author-set param override list (scene mode). */
		instanceComponent?: ComponentDef | null;
		/** When the selected node is a count-mode `repeater`, its segment component's def — its
		 * number inputs are what "Pass to each segment" lists. */
		repeaterSegmentDef?: ComponentDef | null;
		/** Atlas/sheet manifests (`{ key, name }`) whose frames an `image`-kind param
		 * can pick from — feeds the per-instance region picker. */
		pickSheets?: { key: string; name: string }[];
		/** Per-`assetKey` animation + skin + slot name lists for every loaded rig bundle
		 * (from the canvas). A selected `kind:'spine'` node — or a `spine`/`spineAnimation`/
		 * `spineSlot` component param — looks up its key here to offer dropdowns; an unknown
		 * key falls back to free-text. */
		rigMeta?: Map<string, RigMeta>;
		/** The project's rig bundles (`{ name, key, shared }`) — feeds the `spine`-kind
		 * param dropdown and resolves a selected bundle name to the `assetKey` the
		 * `rigMeta` map is keyed by (for the animation / slot dropdowns). */
		spines?: RigOption[];
		/** The project's component ids, names and param keys — feeds the `repeater` node's
		 * `componentId` picker, an instance's component swap and a `component` param's select (the
		 * same list the scene picker/canvas resolve). */
		componentDefs?: { id: string; name: string; params?: string[] }[];
		/** "Edit as component": open the selected container's sub-tree as a component. */
		onEditAsComponent?: (container: ContainerNode) => void;
		/** "Convert to parametric grid": replace the selected reelGrid mount anchor
		 * (a container) with a parametric `reelGrid` node (scene mode). */
		onConvertToReelGrid?: (id: string) => void;
		/** "Convert to parametric button": replace the selected HUD button `bind`
		 * container with a parametric `componentInstance(button)` node (scene mode). */
		onConvertToParametricButton?: (id: string) => void;
		/** Toggle an engine-catalog param on the draft component (component mode). */
		onToggleParam?: (key: string, kind: ComponentParam['kind']) => void;
		/** Toggle a button STATE-IMAGE param (the "Show button params" picker) on the
		 * draft component — adds/removes the full `BUTTON_STATE_PARAMS` entry by key. */
		onToggleStateParam?: (key: string) => void;
		/** Declare a custom (author-defined) param on the draft component (component mode). */
		onAddParam?: (key: string, kind: ComponentParam['kind']) => void;
		/** Remove a custom (author-defined) param from the draft component (component mode). */
		onRemoveParam?: (key: string) => void;
		/** Set a custom param's DEFAULT value (component mode) — the value the component's
		 * preview + every placed instance use until overridden. `undefined` clears it. */
		onSetParamDefault?: (key: string, value: unknown) => void;
		/** Set a custom `string`-kind param's closed enum (component mode) — a placed
		 * instance then renders it as a dropdown of these options (the `paramField`
		 * options branch). An empty list clears it (free-text again). */
		onSetParamOptions?: (key: string, options: string[]) => void;
		/** Param keys that drive a font (bound to a text node's `style.fontFamily`) in the
		 * open component — the "Your params" default editor renders these as a font dropdown.
		 * Component mode only (the parent scans the draft tree). */
		fontParamKeys?: Set<string>;
		/** "Expose as params" for the selected text node: auto-create + bind grouped
		 * text/font/size/colour params so the text is per-instance editable (component mode). */
		onExposeTextParams?: (node: LayoutNode) => void;
		/** "Remove exposed parameters": un-expose the selected text node — drop its
		 * author-param bindings + the params they created, restoring the static values. */
		onUnexposeTextParams?: (node: LayoutNode) => void;
		/** "Expose rig as param" for the selected rig node: auto-create + bind a
		 * `spine`-kind param so the rig's SOURCE bundle is per-instance swappable
		 * (component mode) — the rig analogue of exposing a sprite's image. */
		onExposeRigParam?: (node: LayoutNode) => void;
		/** "Remove exposed rig": un-expose the selected rig node — drop the
		 * `assetKey` binding + the param it created, restoring the static bundle. */
		onUnexposeRigParam?: (node: LayoutNode) => void;
		/** "Expose image as param" for the selected sprite node: auto-create + bind an
		 * `image`-kind param so the sprite's FRAME is per-instance pickable (component mode). */
		onExposeImageParam?: (node: LayoutNode) => void;
		/** "Remove exposed image": un-expose the selected sprite node — drop the `region`
		 * binding + the param it created, restoring the static frame. */
		onUnexposeImageParam?: (node: LayoutNode) => void;
		/** Toggle a signal on the draft component — an engine one or a Flow cue name (component mode). */
		onToggleSignal?: (key: string) => void;
		/** The param the draft component's signal scope comes from (`ComponentDef.signalScope`). */
		componentSignalScope?: string;
		/** The kind of part that param names (`ComponentDef.signalScopeKind`). */
		componentSignalScopeKind?: string;
		/** Set (or clear, `undefined`) the draft component's signal scope (component mode). */
		onSetSignalScope?: (scope: { param: string; kind: string } | undefined) => void;
		/**
		 * Per-project param DEFAULTS for the OPEN component (component mode, §13.3) — the
		 * `component-defaults` sidecar's `params` map. A key PRESENT here overrides the def's own
		 * default for this project only; a key ABSENT inherits it. Never store `undefined`/`''`
		 * for "inherit" — the panel's `×` removes the key (see {@link onSetProjectParamDefault}).
		 */
		projectParamDefaults?: Record<string, unknown>;
		/**
		 * SCENE mode: the project's per-component defaults by component id (§13.3). The canvas
		 * draws a placed instance through this layer, so the panel has to read it too — an unset
		 * control that falls back to the def's own default would otherwise state the opposite of
		 * what the canvas and the game render (the `instanceParamEffective` trap, see its note).
		 * Empty ⇒ resolved exactly as before.
		 */
		componentDefaults?: Record<string, Record<string, unknown>>;
		/** Set / clear one per-project default (component mode). `undefined` = back to inherit,
		 * which the parent must apply by DELETING the key, not by writing `undefined`. */
		onSetProjectParamDefault?: (key: string, value: unknown) => void;
		/** Display name of the project the defaults belong to — the panel's subtitle AND its
		 * GATE: `null` hides the whole panel (no active project ⇒ no sidecar to key). */
		projectLabel?: string | null;
		/** Save control + status badge for the defaults panel, rendered in its header. Passed as a
		 * child snippet by the page, which owns the sidecar's own `SaveState` + CAS transport —
		 * so this panel stays a pure editor of the map. */
		projectDefaultsActions?: Snippet;
		/** Set / clear an author param override on the selected instance (scene mode). */
		onSetInstanceParam?: (key: string, value: unknown) => void;
		/** Component mode, a nested instance selected: forward its `key` param from a NEW param of
		 * the open component ("⇡ Expose on ‹parent›"), so each placement of the open one sets it. */
		onExposeInstanceParam?: (key: string) => void;
		/** Component mode: forward the nested instance's `key` param from the open component's
		 * existing `parentKey` param. */
		onLinkInstanceParam?: (key: string, parentKey: string) => void;
		/** Component mode: stop forwarding the nested instance's `key` param; the open component's
		 * param stays declared. */
		onUnlinkInstanceParam?: (key: string) => void;
		/** EDITOR-PREVIEW ONLY: the author focused (or changed) a rig / spineAnimation param on the
		 * selected instance — drive the canvas's live rig preview to that bundle + animation so the
		 * pick is WYSIWYG (a `spine` param previews its bundle's idle/first animation; a `spineAnimation`
		 * param previews its sibling bundle playing THAT animation). Null clears the override (the
		 * preview falls back to the instance's default bundle). Never written to the doc. */
		onPreviewRig?: (preview: { bundle?: string; animation?: string } | null) => void;
		/** Set / clear a per-instance button-state rig-animation override for a rig
		 * node (by id) of the selected instance's def (scene mode). Empty `animation`
		 * clears that state's override (it inherits the def). */
		onSetInstanceStateAnim?: (nodeId: string, state: ButtonAnimState, animation: string) => void;
		/** Toggle loop / play-to-end on a per-instance state-animation override (no-op until
		 * the state has an override animation). */
		onSetInstanceStateAnimOption?: (
			nodeId: string,
			state: ButtonAnimState,
			option: StateAnimOption,
			on: boolean,
		) => void;
		/** Patch a rig node's per-instance RESTING override (default animation / loop /
		 * skin) for the selected instance (scene mode). Only the fields present in `patch`
		 * change; a field set to `undefined`/`''` clears that override (inherits the def). */
		onSetInstanceRigRest?: (nodeId: string, patch: Partial<RigRestOverride>) => void;
		/** Rebind which engine signal drives a rig node's cue for THIS placement
		 * (scene mode). `origSignal` = the cue's def signal; `signal` = the replacement
		 * engine-signal key, or `''`/`undefined` to clear the override (inherit the def). */
		onSetInstanceCueSignal?: (nodeId: string, origSignal: string, signal: string) => void;
		/** "Edit component in place": open the selected instance's def (`componentId`) on the
		 * Components side of `/editor`. componentInstance only. */
		onOpenComponentEditor?: (componentId: string) => void;
		/** *Show in Flow* (Rive plan §6.2): open Invisible Flow on the node naming this placement, or
		 * on its palette entry. componentInstance only. */
		onShowInFlow?: (nodeId: string) => void;
	}
	let {
		node,
		layoutType,
		baseLayoutType = 'desktop',
		layoutTypeIds = ['desktop', 'tablet', 'landscape', 'portrait'],
		onDirty,
		sceneSpace,
		infoPageScreen = false,
		worldCamera = false,
		projection,
		mirrored = false,
		parallaxLayer = false,
		templateMode = false,
		slotMeta = {},
		onSlotRequiredChange,
		sceneSlots = [],
		sceneRigNodes = [],
		slotHostRig = null,
		projectGameName = null,
		isBackgroundCover = false,
		windowFillFrame,
		componentMode = false,
		componentParams = [],
		componentRoot,
		componentSignals = [],
		instanceComponent = null,
		repeaterSegmentDef = null,
		pickSheets = [],
		rigMeta = new Map(),
		spines: rigs = [],
		componentDefs = [],
		onEditAsComponent,
		onConvertToReelGrid,
		onConvertToParametricButton,
		onToggleParam,
		onToggleStateParam,
		onAddParam,
		onRemoveParam,
		onSetParamDefault,
		onSetParamOptions,
		fontParamKeys = new Set(),
		onExposeTextParams,
		onUnexposeTextParams,
		onExposeRigParam,
		onUnexposeRigParam,
		onExposeImageParam,
		onUnexposeImageParam,
		onToggleSignal,
		componentInputs = [],
		onAddInput,
		onRemoveInput,
		onRenameInput,
		onSetInputDefault,
		onSetInputSource,
		flowVariables = [],
		componentDraft = null,
		draftVersion = 0,
		componentReservedIds = [],
		componentReadOnly = false,
		onRenameEvent,
		onRemoveEvent,
		onAddEvent,
		componentSignalScope,
		componentSignalScopeKind,
		onSetSignalScope,
		projectParamDefaults = {},
		componentDefaults = {},
		onSetProjectParamDefault,
		projectLabel = null,
		projectDefaultsActions,
		onSetInstanceParam,
		onExposeInstanceParam,
		onLinkInstanceParam,
		onUnlinkInstanceParam,
		onPreviewRig,
		onSetInstanceStateAnim,
		onSetInstanceStateAnimOption,
		onSetInstanceRigRest,
		onSetInstanceCueSignal,
		onOpenComponentEditor,
		onShowInFlow,
		gameType,
		addOns,
		expansionMaxRows = null,
		expansionRowsAt = null,
		previewGrownBoard = $bindable(false),
	}: Props = $props();

	const offeredSymbolStates = $derived(symbolStatesForKind(gameType, addOns));
	/** The engine signals this project's kind fires — what the signal pickers offer (Phase 12a). */
	const offeredSignals = $derived(engineSignalsForKind(gameType, addOns));
	/** The names a free-text signal field suggests: this component's own, then the kind's engine
	 *  signals. Any other name still works — a Flow Fire Cue broadcasts whatever it is given. */
	const signalSuggestions = $derived([
		...new Set([...componentSignals.map((s) => s.key), ...offeredSignals.map((s) => s.key)]),
	]);
	/** The params a placed instance can take its signal scope from — a text or number value. */
	const scopeParamChoices = $derived(
		componentParams.filter((p) => p.kind === 'string' || p.kind === 'number'),
	);
	/** The scope param still declared — a param removed since reads as none, as the save does. */
	const scopeParam = $derived(
		scopeParamChoices.some((p) => p.key === componentSignalScope) ? componentSignalScope : '',
	);
	/** Scope by `param` as a part of `kind`; a fresh pick guesses the kind from the param's name. */
	function setSignalScope(param: string, kind: string | undefined): void {
		if (!param) return onSetSignalScope?.(undefined);
		const named = SIGNAL_SCOPE_KINDS.find((k) => k === param);
		onSetSignalScope?.({ param, kind: kind || named || SIGNAL_SCOPE_KINDS[0] });
	}

	/** Author-settable (non-engineProvided) params an instance may override — minus those only a
	 * coded part the def no longer contains would read (see `unusedPartParamKeys`). */
	const instanceUnusedParams = $derived(unusedPartParamKeys(instanceComponent?.root));
	const authorParams = $derived(
		(instanceComponent?.params ?? []).filter(
			(p) => !p.engineProvided && !instanceUnusedParams.has(p.key),
		),
	);
	/** The forward picker's "expose as a new param" choice (`instanceParamRow`). */
	const FORWARD_EXPOSE = '+expose';

	/** True when the SELECTED INSTANCE's def is an interactive button (declares an
	 * `action` param) — only then do its rig nodes' button-state animations apply,
	 * so only then is the per-instance state-animation override panel meaningful. */
	const instanceInteractive = $derived(
		(instanceComponent?.params ?? []).some((p) => p.key === 'action'),
	);
	/** Rig nodes inside the selected instance's def root — each can carry a
	 * "Plays on button state" map the placement may override per state. */
	const instanceRigNodes = $derived.by<RigNode[]>(() => {
		if (!instanceComponent) return [];
		const out: RigNode[] = [];
		const walk = (n: LayoutNode): void => {
			if (n.kind === 'spine') out.push(n);
			else if (n.kind === 'container') for (const child of n.children) walk(child);
		};
		walk(instanceComponent.root);
		return out;
	});
	/** Flipbook nodes inside the selected instance's def root that carry cues — the rebind panel's
	 * flipbook half. Deliberately NOT folded into `instanceRigNodes`: that list also drives the
	 * rig MANIFEST prefetch (`neededRigKeys`) and the button-state panel, and a clip has
	 * neither a rig bundle nor interaction states. Filtered to cued nodes because a rebind row
	 * is the only thing this panel offers a flipbook — an un-cued one would render an empty
	 * heading. */
	const instanceFlipbookCueNodes = $derived.by<FlipbookNode[]>(() => {
		if (!instanceComponent) return [];
		const out: FlipbookNode[] = [];
		const walk = (n: LayoutNode): void => {
			if (n.kind === 'flipbook') {
				if (n.cues?.length) out.push(n);
			} else if (n.kind === 'container') for (const child of n.children) walk(child);
		};
		walk(instanceComponent.root);
		return out;
	});
	/** This instance's override animation for (rig node, state), or undefined. */
	function instanceStateAnimOf(nodeId: string, state: ButtonAnimState) {
		if (node?.kind !== 'componentInstance') return undefined;
		return node.stateAnimationOverrides?.[nodeId]?.[state];
	}
	/** This instance's RESTING override (default animation / loop / skin) for a rig
	 * node, or undefined when the placement inherits the def. */
	function instanceRigRestOf(nodeId: string): RigRestOverride | undefined {
		if (node?.kind !== 'componentInstance') return undefined;
		return node.spineRestOverrides?.[nodeId];
	}
	/** This instance's signal-rebind for a rig node's cue (by the cue's def signal),
	 * or undefined when the placement inherits the def signal. */
	function instanceCueSignalOf(nodeId: string, origSignal: string): string | undefined {
		if (node?.kind !== 'componentInstance') return undefined;
		return node.cueSignalOverrides?.[nodeId]?.[origSignal];
	}

	/** True when the selected instance's resolved def is an OVERLAY — only overlays
	 * surface the shared Tap-to-continue toggle (Invisible Flow §6.2). Scene mode only;
	 * the params live on the instance, not the def, so any overlay instance gets them. */
	const isOverlayInstance = $derived(
		!componentMode &&
			node?.kind === 'componentInstance' &&
			instanceComponent?.category === 'overlay',
	);

	/** Universal engine bindings (flow-driven-game §6, requirement 2): the shared
	 * per-instance bindings any `componentInstance` can carry WITHOUT its def declaring
	 * the param — currently just `action` (clickable). Surfaced only where the def LACKS
	 * the param (a `button` def already declares `action`) — suppressing it there avoids
	 * double-surfacing, so the def's own param stays the single source. Scene mode only;
	 * the params live on the instance, not the def, so any instance gets them.
	 * (Per-instance `visibleSource` "Shows during" is retired — Invisible Flow owns
	 * visibility now — so it's no longer offered here.) */
	const engineBindingParams = $derived.by<ComponentParam[]>(() => {
		if (componentMode || node?.kind !== 'componentInstance') return [];
		const declared = new Set((instanceComponent?.params ?? []).map((p) => p.key));
		return ENGINE_BINDING_PARAMS.filter((p) => !declared.has(p.key));
	});

	/** Resolve a rig BUNDLE NAME (what a `spine`-kind param stores, e.g. `fsIntroNumber`)
	 * to the `assetKey` the `rigMeta` map is keyed by. The map's key === `RigAsset.key`
	 * (the R2 prefix, with a trailing slash), set when the canvas resolves a bundle name →
	 * `assets.spines.find((s) => s.name === name).key` (see `resolveAnchorPreviewArt`); so
	 * the lookup is the same `name` match. Returns `''` when no bundle matches. */
	function resolveRigAssetKey(bundleName: string | undefined): string {
		if (!bundleName) return '';
		const projectKey = rigs.find((s) => s.name === bundleName)?.key;
		if (projectKey) return projectKey;
		// A builtin component's coded DEFAULT rig (e.g. `fsIntroNumber`, `bigwin`) has no
		// R2 presence, so it isn't in `spines` and the canvas can't render it for live meta.
		// Its animation/slot/bone names ship with the engine — key them under a synthetic
		// `builtin:` namespace so the dropdowns resolve instead of degrading to free-text.
		if (builtinRigMeta(bundleName)) return `builtin:${bundleName}`;
		return '';
	}

	/** Synthetic-key prefix for engine-shipped coded rig meta (see `resolveRigAssetKey`). */
	const BUILTIN_RIG_KEY = 'builtin:';

	/** The def's FIRST `spine`-kind param bundle for the selected instance — its override value else
	 * the param's default (mirrors {@link effectiveRigBundle}'s tail). The fallback bundle a
	 * default-less per-tier `<alias>rig` previews. */
	function primaryRigBundle(): string | undefined {
		if (!node || node.kind !== 'componentInstance') return undefined;
		const primary = instanceComponent?.params?.find((q) => q.kind === 'spine');
		if (!primary) return undefined;
		const override = instanceParamValue(node, primary.key);
		if (typeof override === 'string' && override) return override;
		return typeof primary.default === 'string' && primary.default ? primary.default : undefined;
	}

	/**
	 * EDITOR-PREVIEW ONLY: the bundle + animation the canvas should show while the author focuses (or
	 * changes) rig param `p` on the selected instance — a `spine` param previews its bundle (idle /
	 * first animation), a `spineAnimation` param previews its sibling bundle playing THAT animation.
	 * `value` is the field's current value (empty = inherit the default). Null when `p` isn't a rig
	 * param, or no bundle resolves. Purely a canvas hint — never written to the doc.
	 */
	function rigParamPreview(
		p: ComponentParam,
		value: string,
	): { bundle?: string; animation?: string } | null {
		if (p.kind === 'spine') {
			const bundle = value || primaryRigBundle();
			return bundle ? { bundle, animation: undefined } : null;
		}
		if (p.kind === 'spineAnimation') {
			const bundle = effectiveRigBundle(p);
			return bundle ? { bundle, animation: value || undefined } : null;
		}
		return null;
	}

	/** The effective rig bundle a `spineAnimation`/`spineSlot` param reads its options
	 * from: the value of its sibling `spineParam` on the selected instance, falling back to
	 * that sibling param's DEFAULT from the def (so the dropdown populates before the rig
	 * param is explicitly set). When the sibling has NO value and NO default (e.g. the win
	 * overlay's per-tier `<alias>rig`, deliberately default-less so it falls back to the
	 * config `spineKey` at runtime), fall back to the def's FIRST `spine`-kind param
	 * (`winSpine`) so the per-tier animation dropdowns still list the base bundle's animations
	 * instead of degrading to free text. */
	function effectiveRigBundle(p: ComponentParam): string | undefined {
		if (!p.spineParam || !node || node.kind !== 'componentInstance') return undefined;
		const override = instanceParamValue(node, p.spineParam);
		if (typeof override === 'string' && override) return override;
		const sib = instanceComponent?.params?.find((q) => q.key === p.spineParam);
		if (typeof sib?.default === 'string' && sib.default) return sib.default;
		const primary = instanceComponent?.params?.find((q) => q.kind === 'spine');
		if (primary && primary.key !== p.spineParam) {
			const primaryOverride = instanceParamValue(node, primary.key);
			if (typeof primaryOverride === 'string' && primaryOverride) return primaryOverride;
			if (typeof primary.default === 'string' && primary.default) return primary.default;
		}
		return undefined;
	}

	/** The rig BUNDLE NAME a placed instance's rig node resolves its SOURCE to when that
	 * node's `assetKey` is exposed (the "Expose rig as param" feature): the instance's own
	 * override value for the bound `spine`-kind param, else that param's def DEFAULT (so the
	 * dropdowns populate before the param is explicitly set). Undefined when the rig isn't
	 * exposed / not inside an instance — the caller then keeps the def node's static assetKey.
	 * Mirrors {@link effectiveRigBundle} (the sibling-`spineParam` resolver). */
	function instanceRigBoundName(sp: RigNode): string | undefined {
		const paramKey = sp.paramBindings?.['assetKey'];
		if (!paramKey || !node || node.kind !== 'componentInstance') return undefined;
		// The BASE value, not the active ratio's: this names the rig the "rig (this placement)"
		// fields list, and what they write (`spineRestOverrides` / `stateAnimationOverrides`) is
		// per-node — the game applies it in every ratio.
		const override = node.params?.[paramKey];
		if (typeof override === 'string' && override) return override;
		const sib = instanceComponent?.params?.find((q) => q.key === paramKey);
		return typeof sib?.default === 'string' ? sib.default : undefined;
	}

	/** The `assetKey` a placed instance's rig node ACTUALLY renders — the exposed-source
	 * override resolved to its meta key when set, else the def node's static `assetKey`. So the
	 * resting / skin / per-state animation dropdowns list the animations of the rig THIS
	 * placement plays, not the component's default rig. */
	function instanceRigAssetKey(sp: RigNode): string {
		const name = instanceRigBoundName(sp);
		if (name) {
			const k = resolveRigAssetKey(name);
			if (k) return k;
		}
		return sp.assetKey;
	}

	/** Per-`assetKey` rig meta read from the skeleton MANIFEST (`/api/editor/rig/meta`)
	 * — the fallback the rig dropdowns use when the canvas hasn't published LIVE meta for a
	 * bundle. Live meta is only emitted once a bundle renders "ready" on the WebGL layer; a
	 * marker-only preview (or a GL render that never settles) never gets there, which used to
	 * drop the panel to a free-text box even though the animation names are knowable. Live
	 * meta always wins; this only fills the gaps. A `SvelteMap` (not a plain `$state` Map,
	 * whose `.set()` is NOT reactive) so a fetched bundle re-renders the dropdowns. */
	const staticRigMeta = new SvelteMap<string, RigMeta>();
	/** Bundles already requested (hit OR miss) so the prefetch fires once per assetKey. */
	const requestedRigMetaKeys = new Set<string>();

	/** Live meta first, then the manifest fallback — the single resolver every rig dropdown
	 * uses so they all populate from whichever source has the names. */
	function rigMetaFor(key: string | undefined): RigMeta | undefined {
		if (!key) return undefined;
		if (key.startsWith(BUILTIN_RIG_KEY)) {
			const m = builtinRigMeta(key.slice(BUILTIN_RIG_KEY.length));
			// `RigBundleMeta` is a structural subset of `RigMeta` (same name lists) —
			// the dropdowns only read animations/skins/slots/bones.
			return m ? { ...m } : undefined;
		}
		return rigMeta.get(key) ?? staticRigMeta.get(key);
	}

	/** assetKeys the selected node's rig panels need names for: a selected rig node, every
	 * rig inside a selected component instance, and each rig its `spineAnimation`/
	 * `spineSlot`/`spineBone` params resolve to. `spineBone` belongs here for the same reason
	 * as its siblings: without the manifest prefetch a bone dropdown has no names unless the
	 * canvas happens to publish LIVE meta, and it silently degrades to a free-text box. */
	const neededRigKeys = $derived.by<string[]>(() => {
		const keys = new Set<string>();
		if (node?.kind === 'spine' && node.assetKey) keys.add(node.assetKey);
		// Use each instance rig's EFFECTIVE key (the exposed-source override, if any) so the
		// dropdowns fetch the chosen rig's animation names, not the def default's.
		for (const sp of instanceRigNodes) {
			const k = instanceRigAssetKey(sp);
			if (k) keys.add(k);
		}
		if (slotHostRig?.assetKey) keys.add(slotHostRig.assetKey);
		// Component mode: the OPEN component's draft params. Scene mode: the SELECTED instance's own
		// author params (`authorParams` — the ones rendered as `paramField` dropdowns), whose bundle
		// comes from `effectiveRigBundle` reading the instance's rig param. Without this scene-mode
		// prefetch the win overlay's `introAnimation`/`bigIntro`/… fields had no manifest fallback, so
		// on a custom `winSpine` (no live render either) they silently dropped to a free-text box.
		for (const p of [...componentParams, ...authorParams]) {
			if (p.kind === 'spineAnimation' || p.kind === 'spineSlot' || p.kind === 'spineBone') {
				const k = resolveRigAssetKey(effectiveRigBundle(p));
				if (k) keys.add(k);
			}
		}
		return [...keys];
	});

	/** Prefetch manifest meta for any needed bundle the canvas hasn't already covered.
	 * `requestedRigMetaKeys` dedupes so a re-render never re-requests, and a key that later
	 * gains live meta is simply skipped (the resolver prefers it anyway). */
	$effect(() => {
		for (const key of neededRigKeys) {
			// A builtin coded rig resolves from the engine registry (`rigMetaFor`) — there's
			// no R2 skeleton to fetch, so never hit the endpoint for it.
			if (key.startsWith(BUILTIN_RIG_KEY)) continue;
			// Skip only when LIVE meta already has names (the resolver prefers it) — a bundle
			// that rendered "ready" with an empty animation list still needs the manifest.
			if (rigMeta.get(key)?.animations.length || requestedRigMetaKeys.has(key)) continue;
			requestedRigMetaKeys.add(key);
			void (async () => {
				try {
					const res = await fetch(`/api/editor/rig/meta?key=${encodeURIComponent(key)}`);
					if (!res.ok) return;
					const body = (await res.json()) as { found?: boolean } & Partial<RigMeta>;
					if (!body.found) return;
					staticRigMeta.set(key, {
						animations: body.animations ?? [],
						skins: body.skins ?? [],
						slots: body.slots ?? [],
						bones: body.bones ?? [],
					});
				} catch {
					/* offline / transient — a later selection retries via a fresh key set */
				}
			})();
		}
	});

	/** Param keys of the instance's def that drive a FONT — rendered as a font dropdown
	 * (like a text node's font field) instead of a free-text box. Covers both bound
	 * `style.fontFamily` params and the engine's canonical `fontFamily` key (a coded
	 * component's font, stored as a plain string). See `fontParamKeysOf`. */
	const instanceFontParamKeys = $derived(fontParamKeysOf(instanceComponent));

	/** Text-style fields the "Expose text as params" flow binds (text content + the three
	 * style knobs). Used to detect whether the selected text node is already exposed. */
	const TEXT_BIND_FIELDS = ['text', 'style.fontFamily', 'style.fontSize', 'style.fill'] as const;
	/** The AUTHOR params (key + the field that binds them) this text node currently exposes —
	 * i.e. its `paramBindings` pointing at author (not engine-provided) component params. */
	const exposedTextBindings = $derived.by(() => {
		if (!node || node.kind !== 'text' || !node.paramBindings) return [];
		const out: { field: string; key: string }[] = [];
		for (const field of TEXT_BIND_FIELDS) {
			const key = node.paramBindings[field];
			if (!key) continue;
			const p = componentParams.find((cp) => cp.key === key);
			if (p?.author) out.push({ field, key });
		}
		return out;
	});
	/** True when the selected text node is exposed (component mode) — the static value
	 * fields + Expose button collapse into a "using exposed parameters" state. */
	const isTextExposed = $derived(componentMode && exposedTextBindings.length > 0);
	/** The AUTHOR param the selected rig node binds its SOURCE bundle (`assetKey`) to —
	 * i.e. its `paramBindings['assetKey']` pointing at an author (not engine) component
	 * param. Undefined when the rig isn't exposed. */
	const exposedRigParamKey = $derived.by(() => {
		if (!node || node.kind !== 'spine') return undefined;
		const key = node.paramBindings?.['assetKey'];
		if (!key) return undefined;
		return componentParams.find((cp) => cp.key === key && cp.author) ? key : undefined;
	});
	/** True when the selected rig node's source is exposed (component mode) — the rig
	 * source is then set per instance via the bound `spine`-kind param. */
	const isRigExposed = $derived(componentMode && !!exposedRigParamKey);
	/** The AUTHOR param the selected sprite node binds its FRAME (`region`) to — i.e. its
	 * `paramBindings['region']` pointing at an author (not engine) component param. Undefined
	 * when the sprite isn't exposed. The sprite twin of {@link exposedRigParamKey}. */
	const exposedImageParamKey = $derived.by(() => {
		if (!node || node.kind !== 'sprite') return undefined;
		const key = node.paramBindings?.['region'];
		if (!key) return undefined;
		return componentParams.find((cp) => cp.key === key && cp.author) ? key : undefined;
	});
	/** True when the selected sprite's frame is exposed (component mode) — its art is then
	 * picked per instance via the bound `image`-kind param. */
	const isImageExposed = $derived(componentMode && !!exposedImageParamKey);
	/** Flat (ungrouped) author params — rendered above the grouped sections. */
	const ungroupedAuthorParams = $derived(authorParams.filter((p) => !p.group));
	/** Bucket params by their `group`, insertion order preserved. Pairs in an array rather than a
	 * `Map` because `svelte/prefer-svelte-reactivity` bans a mutable `Map` inside a component and
	 * this is a throwaway local, never reactive state. Group counts are single digits. */
	function groupParams(params: ComponentParam[]): [string, ComponentParam[]][] {
		const out: [string, ComponentParam[]][] = [];
		for (const p of params) {
			if (!p.group) continue;
			const bucket = out.find(([g]) => g === p.group);
			if (bucket) bucket[1].push(p);
			else out.push([p.group, [p]]);
		}
		return out;
	}
	/** Author params bucketed by their `group` (e.g. a text node's name) — each renders
	 * as a collapsible section so a component with several text objects edits each
	 * independently. */
	const authorParamGroups = $derived(groupParams(authorParams));
	// ---- Per-project component defaults (component mode, §13.3) ----------------------------------
	/**
	 * The params the "This game's defaults" panel offers. The SAME set the Scene Editor's instance
	 * panel offers ({@link authorParams}) — every non-`engineProvided` param — not the narrower
	 * `variableRows`, which lists only engine-catalog subscriptions + `author: true` params and so
	 * would hide most of a saved built-in's settable params (the HUD Readout: 1 of 20).
	 */
	const draftUnusedParams = $derived(unusedPartParamKeys(componentRoot));
	const projectDefaultParams = $derived(
		componentParams.filter((p) => !p.engineProvided && !draftUnusedParams.has(p.key)),
	);
	/** Flat (ungrouped) defaults rows — rendered above the grouped sections. */
	const projectDefaultUngrouped = $derived(projectDefaultParams.filter((p) => !p.group));
	/** Defaults rows bucketed by `group`, mirroring the instance panel's collapsible sections. */
	const projectDefaultGroups = $derived(groupParams(projectDefaultParams));
	/** This project's stored value for `key`, or `undefined` when the key inherits. */
	function projectDefaultOf(key: string): unknown {
		return projectParamDefaults[key];
	}
	/** True when this project stores an explicit value for `key` (⇒ show its `×` reset). */
	function hasProjectDefault(key: string): boolean {
		return Object.prototype.hasOwnProperty.call(projectParamDefaults, key);
	}
	/** What a `component` param can name: every component declaring the params it is fed, except
	 * `ownId` (a component naming itself would never draw). Same-named entries show their id. */
	function componentChoices(p: ComponentParam, ownId?: string): { id: string; label: string }[] {
		const fed = p.fedParams ?? [];
		const offered = componentDefs.filter(
			(c) => c.id !== ownId && fed.every((key) => c.params?.includes(key)),
		);
		return offered.map((c) => ({
			id: c.id,
			label: offered.some((o) => o.id !== c.id && o.name === c.name)
				? `${c.name} (${c.id})`
				: c.name,
		}));
	}

	/** The def's own default, as the "(inherit …)" hint a control shows when unset. */
	function inheritHint(p: ComponentParam): string {
		return p.default === undefined
			? '(inherit default)'
			: `(inherit default: ${String(p.default)})`;
	}

	/** The open component's value-source binding — the `source` param (a value feed picked
	 * from a closed `options` enum, e.g. the readout / free-spin counter). When present the
	 * component is engine-fed THROUGH it, so the literal engine-param checklist is inert and
	 * we show the binding instead. Matched by the canonical `source` key, NOT by "any param
	 * with options" — a button's `action`/`variant` params also carry options but must NOT
	 * collapse the variables panel (that hid the + Add variable picker on buttons). */
	const sourceParam = $derived(
		componentParams.find((p) => p.key === 'source' && (p.options?.length ?? 0) > 0),
	);
	/** The button STATE-IMAGE param keys — managed solely by the "Show button params"
	 * picker (their own checkbox + inline region picker), so they're kept OUT of the
	 * "Your params" list below even though they carry `author: true`. */
	const STATE_PARAM_KEYS = new Set(BUTTON_STATE_PARAMS.map((p) => p.key));
	/** Params the author added here (flagged `author`) — the only ones shown as
	 * removable, so a component's built-in/coded params can't be deleted by mistake.
	 * State images are excluded (the picker owns them). */
	const customParams = $derived(
		componentParams.filter((p) => p.author === true && !STATE_PARAM_KEYS.has(p.key)),
	);
	let newParamKey = $state('');
	let newParamKind = $state<ComponentParam['kind']>('string');
	function paramHas(key: string): boolean {
		return componentParams.some((p) => p.key === key);
	}
	/** A state-image param's current default frame ref (for its inline region picker). */
	function paramDefaultStr(key: string): string {
		const p = componentParams.find((cp) => cp.key === key);
		return typeof p?.default === 'string' ? p.default : '';
	}
	/** True when any button STATE-IMAGE param is already exposed — the "Show button
	 * params" picker auto-opens so a re-opened button reveals its existing states. */
	const hasButtonStateParams = $derived(BUTTON_STATE_PARAMS.some((sp) => paramHas(sp.key)));
	/** `null` = follow `hasButtonStateParams` (collapsed unless states exist); once the
	 * author clicks the toggle it pins to their explicit choice. */
	let showButtonParamsManual = $state<boolean | null>(null);
	const showButtonParams = $derived(showButtonParamsManual ?? hasButtonStateParams);
	function signalHas(key: string): boolean {
		return componentSignals.some((s) => s.key === key);
	}

	// ---- Variables / signals "in use + add picker" presentation (component mode) ----
	// A compact row for a variable currently declared on the component. `origin`
	// distinguishes an engine-catalog value (removed by untick → `onToggleParam`) from
	// a custom author param (removed by delete → `onRemoveParam`); the underlying
	// `ComponentDef.params` mutations are unchanged — only how we surface them differs.
	interface VarRow {
		key: string;
		label: string;
		kind: ComponentParam['kind'];
		origin: 'engine' | 'yours';
		note?: string;
	}
	/** The engine-catalog entry for a key (label/note/kind), or undefined for a custom param. */
	function engineCatalogEntry(key: string) {
		return ENGINE_PARAM_CATALOG.find((p) => p.key === key);
	}
	/** Variables currently declared on the component, as compact rows — engine-catalog
	 * values (ticked) first, then custom author params. State-image params are excluded
	 * (the "Button images" control owns them). */
	const variableRows = $derived.by<VarRow[]>(() => {
		const rows: VarRow[] = [];
		for (const p of componentParams) {
			if (STATE_PARAM_KEYS.has(p.key)) continue;
			const entry = engineCatalogEntry(p.key);
			if (entry && p.engineProvided) {
				rows.push({
					key: p.key,
					label: entry.label,
					kind: entry.kind,
					origin: 'engine',
					note: entry.note,
				});
			} else if (p.author === true) {
				rows.push({
					key: p.key,
					label: p.label ?? p.key,
					kind: p.kind,
					origin: 'yours',
					note: p.group ? `· ${p.group}` : undefined,
				});
			}
		}
		return rows;
	});
	/** Remove a declared variable — untick an engine value, delete a custom param. */
	function removeVariable(row: VarRow): void {
		if (row.origin === 'engine') onToggleParam?.(row.key, row.kind);
		else onRemoveParam?.(row.key);
	}
	/** Signals currently declared on the component, as compact rows. */
	const signalRows = $derived(
		componentSignals.map((s) => {
			const entry = ENGINE_SIGNAL_CATALOG.find((c) => c.key === s.key);
			return {
				key: s.key,
				label: entry?.label ?? s.key,
				note: entry?.note ?? 'A Flow cue name — fired by a Flow Fire Cue node.',
				scope: entry?.scope,
			};
		}),
	);

	// Variable picker (popover) — open state + search filter + the custom-input draft.
	let varPickerOpen = $state(false);
	let varSearch = $state('');
	let varAnchorEl = $state<HTMLDivElement | null>(null);
	/** Engine-catalog values matching the search; an in-use one is flagged (disabled row). */
	const varPickerMatches = $derived.by(() => {
		const q = varSearch.trim().toLowerCase();
		return ENGINE_PARAM_CATALOG.filter(
			(p) => !q || p.label.toLowerCase().includes(q) || p.key.toLowerCase().includes(q),
		).map((p) => ({ entry: p, inUse: paramHas(p.key) }));
	});
	function subscribeEngineValue(p: EngineParamEntry): void {
		if (paramHas(p.key)) return;
		onToggleParam?.(p.key, p.kind);
	}
	function addCustomVariable(): void {
		const key = newParamKey.trim();
		if (!key) return;
		onAddParam?.(key, newParamKind);
		newParamKey = '';
		newParamKind = 'string';
		closeVarPicker();
	}
	function closeVarPicker(): void {
		varPickerOpen = false;
		varSearch = '';
	}

	/** The bool / number inputs, in declaration order (triggers are the signal rows above). */
	const valueInputRows = $derived(componentInputs.filter((i) => i.kind !== 'trigger'));
	/** A prop's reserved inputs: the engine sets them, so their id and kind are locked. */
	const lockedInput = (id: string): boolean =>
		!!componentDraft && isLockedPropInput(componentDraft, id);
	/** The flow variables an input of `kind` can follow (game-families §3.1): a number input a number
	 *  variable, a bool input a bool one, a text input a string or enum one. */
	const VARIABLE_TYPES_FOR: Record<string, readonly string[]> = {
		number: ['int', 'float'],
		bool: ['bool'],
		text: ['string', 'enum'],
	};
	const variablesFor = (kind: string): { id: string; type: string }[] =>
		flowVariables.filter((v) => (VARIABLE_TYPES_FOR[kind] ?? []).includes(v.type));
	/** The engine values an input's "from" list offers beside the Flow variables: a number follows
	 *  any of them, a bool too (1 turns it on, 0 off — `coerceInstanceInput`). */
	const engineInputSources = engineNumberSources();
	const inputSourcesFor = (kind: string) => ({
		variables: variablesFor(kind),
		engine: kind === 'number' || kind === 'bool' ? engineInputSources : [],
	});
	/** The inputs whose "from" is being typed by hand (the dropdown's "Custom…"). */
	let customSourceInputs = $state<string[]>([]);
	const isListedSource = (kind: string, source: string): boolean => {
		const sources = inputSourcesFor(kind);
		return (
			sources.variables.some((v) => `var:${v.id}` === source) ||
			sources.engine.some((e) => e.value === source)
		);
	};
	const CUSTOM_SOURCE = '__custom__';
	function pickInputSource(id: string, value: string): void {
		if (value === CUSTOM_SOURCE) {
			if (!customSourceInputs.includes(id)) customSourceInputs = [...customSourceInputs, id];
			return;
		}
		customSourceInputs = customSourceInputs.filter((c) => c !== id);
		onSetInputSource?.(id, value);
	}
	let newInputKey = $state('');
	let newInputKind = $state<'bool' | 'number'>('bool');
	function addValueInput(): void {
		const key = newInputKey.trim();
		if (!key) return;
		onAddInput?.(key, newInputKind);
		newInputKey = '';
	}

	// Signal picker (popover) — open state + search filter.
	let signalPickerOpen = $state(false);
	let signalSearch = $state('');
	let signalAnchorEl = $state<HTMLDivElement | null>(null);
	const signalPickerMatches = $derived.by(() => {
		const q = signalSearch.trim().toLowerCase();
		return offeredSignals
			.filter((s) => !q || s.label.toLowerCase().includes(q) || s.key.toLowerCase().includes(q))
			.map((s) => ({ entry: s, inUse: signalHas(s.key) }));
	});
	/** The matches by family, in catalog order — the core signals first, under no heading. */
	const signalPickerGroups = $derived.by(() => {
		const groups: { group: string; matches: typeof signalPickerMatches }[] = [];
		for (const m of signalPickerMatches) {
			const group = m.entry.group ?? '';
			const into = groups.find((g) => g.group === group);
			if (into) into.matches.push(m);
			else groups.push({ group, matches: [m] });
		}
		return groups;
	});
	function addSignal(key: string): void {
		if (!signalHas(key)) onToggleSignal?.(key);
	}
	let customSignal = $state('');
	function addCustomSignal(): void {
		const key = customSignal.trim();
		if (!key) return;
		addSignal(key);
		closeSignalPicker();
	}
	function closeSignalPicker(): void {
		signalPickerOpen = false;
		signalSearch = '';
		customSignal = '';
	}
	/** Dismiss an open picker when the pointer goes down outside its anchor. */
	function onWindowPointerDown(e: PointerEvent): void {
		const target = e.target as Node | null;
		if (varPickerOpen && varAnchorEl && target && !varAnchorEl.contains(target)) closeVarPicker();
		if (signalPickerOpen && signalAnchorEl && target && !signalAnchorEl.contains(target))
			closeSignalPicker();
	}

	function setSlotId(n: LayoutNode, value: string): void {
		const trimmed = value.trim();
		if (trimmed) n.slotId = trimmed;
		else delete n.slotId;
		markDirty();
	}

	function markDirty(): void {
		onDirty?.();
	}

	/** Element FX play on the node in every layout, so they are never a per-layout override. */
	function setElementFx(n: LayoutNode, next: ElementFxEntry[] | undefined): void {
		if (next) n.elementFx = next;
		else delete n.elementFx;
		markDirty();
	}

	// Reveal gate (Invisible Flow — intro-complete sequencing): hide this node until a named
	// component-scoped signal fires (e.g. a sibling rig's `completeSignal`). Blank ⇒ always
	// visible (parity).
	function setHiddenUntilSignal(n: LayoutNode, value: string): void {
		const trimmed = value.trim();
		if (trimmed) n.hiddenUntilSignal = trimmed;
		else delete n.hiddenUntilSignal;
		markDirty();
	}

	// Ride a rig's slot: the first rig beside this node draws it inside the named slot, so the rig's
	// animation moves it. Blank ⇒ drawn in place (parity).
	function setRigSlot(n: LayoutNode, value: string): void {
		const trimmed = value.trim();
		if (trimmed) n.rigSlot = trimmed;
		else delete n.rigSlot;
		markDirty();
	}

	// Spin-FEEL tuning fields (reelGrid node, advanced). Each maps to a
	// `SpinningReelSpinOptions` key; blank = the game's coded default for that
	// profile. Authored under `node.spin.{normal,fast}`; the Hold and Win respin cells'
	// `respinNormal` / `respinFast` fall back to the board's profile, field by field.
	const SPIN_FIELDS: { key: keyof ReelSpinProfile; label: string; toggle?: boolean }[] = [
		{ key: 'reelSpinSpeed', label: 'spin speed' },
		{ key: 'reelPreSpinSpeed', label: 'pre-spin speed' },
		{ key: 'reelSpinUpDuration', label: 'spin-up (ms)' },
		{ key: 'reelWindUp', label: 'wind-up', toggle: true },
		{ key: 'reelSpinSpeedBeforeBounce', label: 'speed before bounce' },
		{ key: 'reelBounceOvershoot', label: 'overshoot bounce', toggle: true },
		{ key: 'reelBounceSizeMulti', label: 'bounce size' },
		{ key: 'reelBounceDuration', label: 'bounce time (ms)' },
		{ key: 'reelBounceBackSpeed', label: 'bounce-back speed' },
		{ key: 'reelSpinDelay', label: 'reel stagger (ms)' },
		{ key: 'reelPaddingMultiplierFirst', label: 'first reel length' },
		{ key: 'reelPaddingMultiplierNormal', label: 'spin length' },
		{ key: 'reelPaddingMultiplierAnticipated', label: 'anticipation length' },
		{ key: 'reelMinSpinDuration', label: 'min roll (ms)' },
	];

	type SpinProfileKey = keyof NonNullable<ReelGridNode['spin']>;

	const SPIN_PROFILES: { profile: SpinProfileKey; title: string }[] = [
		{ profile: 'normal', title: 'Normal' },
		{ profile: 'fast', title: 'Turbo' },
		{ profile: 'respinNormal', title: 'Hold and Win respin' },
		{ profile: 'respinFast', title: 'Hold and Win respin — turbo' },
	];

	// A respin cell never pre-spins (no pre-spin speed, spin-up, wind-up or stagger) and never
	// anticipates; its normal spin skips the turbo-only "min roll" check, and a turbo spin rolls no
	// padding and slides at one speed (`respinBoard.svelte.ts`, `createReelForSpinning`). With no
	// pre-spin, a turbo cell's min roll only decides whether it lands at once (> 0) or slides in.
	const RESPIN_NEVER_READS: ReadonlySet<keyof ReelSpinProfile> = new Set([
		'reelPreSpinSpeed',
		'reelSpinUpDuration',
		'reelWindUp',
		'reelSpinDelay',
		'reelPaddingMultiplierAnticipated',
	]);
	const RESPIN_PROFILE_NEVER_READS: Partial<
		Record<SpinProfileKey, ReadonlySet<keyof ReelSpinProfile>>
	> = {
		respinNormal: new Set(['reelMinSpinDuration']),
		respinFast: new Set([
			'reelPaddingMultiplierFirst',
			'reelPaddingMultiplierNormal',
			'reelSpinSpeedBeforeBounce',
		]),
	};

	function spinFieldsFor(profile: SpinProfileKey) {
		const own = RESPIN_PROFILE_NEVER_READS[profile];
		if (!own) return SPIN_FIELDS;
		return SPIN_FIELDS.filter((f) => !RESPIN_NEVER_READS.has(f.key) && !own.has(f.key)).map((f) =>
			profile === 'respinFast' && f.key === 'reelMinSpinDuration'
				? { ...f, label: 'min roll (> 0 lands at once)' }
				: f,
		);
	}

	const hasRespin = $derived(kindCapabilities(gameType, addOns).holdAndWin);
	/** The feeds a `source` dropdown offers beyond its own options: an info page screen's, and on a
	 *  Hold and Win project every Hold and Win feed, so a plain Text Box can bind one. */
	const screenSources = $derived([
		...(infoPageScreen ? INFO_PAGE_VALUE_SOURCE_KEYS : []),
		...(hasRespin ? HOLD_AND_WIN_VALUE_SOURCE_KEYS : []),
	]);
	const shownSpinProfiles = $derived(
		hasRespin ? SPIN_PROFILES : SPIN_PROFILES.filter((p) => !p.profile.startsWith('respin')),
	);

	const SPIN_DEFAULTS: Record<'normal' | 'fast', ReelSpinProfile> = {
		normal: SPIN_OPTIONS_DEFAULT,
		fast: SPIN_OPTIONS_FAST,
	};

	function readSpin(n: ReelGridNode, profile: SpinProfileKey, key: keyof ReelSpinProfile) {
		return n.spin?.[profile]?.[key] ?? '';
	}

	/** What a blank field plays: the coded default, or — on a respin profile — the board's value. */
	function spinDefault(
		n: ReelGridNode,
		profile: SpinProfileKey,
		key: keyof ReelSpinProfile,
	): string {
		const base = profile === 'respinNormal' ? 'normal' : profile === 'respinFast' ? 'fast' : null;
		const value = base
			? (n.spin?.[base]?.[key] ?? SPIN_DEFAULTS[base][key])
			: SPIN_DEFAULTS[profile as 'normal' | 'fast'][key];
		return value == null ? '' : String(value);
	}

	function writeSpin(
		n: ReelGridNode,
		profile: SpinProfileKey,
		key: keyof ReelSpinProfile,
		raw: number,
	): void {
		const spin: NonNullable<ReelGridNode['spin']> = { ...(n.spin ?? {}) };
		const prof: ReelSpinProfile = { ...(spin[profile] ?? {}) };
		if (Number.isFinite(raw)) prof[key] = raw;
		else delete prof[key];
		spin[profile] = Object.keys(prof).length ? prof : undefined;
		// Drop an empty tuning object so an untouched node carries no `spin` (parity).
		n.spin = spin.normal || spin.fast || spin.respinNormal || spin.respinFast ? spin : undefined;
		markDirty();
	}

	// Free-spin anticipation overlay tuning (reelGrid node, advanced). Blank = the
	// game's coded `ANTICIPATION` default. Authored under `node.anticipation`.
	const ANTICIPATION_NUM_FIELDS: { key: keyof AnticipationProfile; label: string }[] = [
		{ key: 'widthRatio', label: 'width (× cell)' },
		{ key: 'heightRatio', label: 'height (× cell)' },
		{ key: 'yOffsetRatio', label: 'y offset (× cell)' },
	];
	const ANTICIPATION_STR_FIELDS: { key: keyof AnticipationProfile; label: string }[] = [
		{ key: 'spineKey', label: 'rig asset' },
		{ key: 'introAnimation', label: 'intro animation' },
		{ key: 'loopAnimation', label: 'loop animation' },
		{ key: 'outAnimation', label: 'out animation' },
		{ key: 'sound', label: 'sound name' },
	];

	function readAnticipation(n: ReelGridNode, key: keyof AnticipationProfile) {
		return n.anticipation?.[key] ?? '';
	}

	function writeAnticipation(
		n: ReelGridNode,
		key: keyof AnticipationProfile,
		raw: number | string,
	): void {
		const a: AnticipationProfile = { ...(n.anticipation ?? {}) };
		const isEmpty = raw === '' || (typeof raw === 'number' && Number.isNaN(raw));
		if (isEmpty) delete a[key];
		else (a as Record<string, number | string>)[key] = raw;
		// Drop an empty object so an untouched node carries no `anticipation` (parity).
		n.anticipation = Object.keys(a).length ? a : undefined;
		markDirty();
	}

	// PERSPECTIVE board mode (reelGrid node) — docs/design/perspective-board-mode.md. Two SHAPE
	// knobs plus the mode switch, all sparse: nothing is written until the author types something,
	// and clearing a field removes it again, so an untouched node serialises byte-identically to
	// today. That parity is the whole contract of the feature — `apps/lines` is the shared runtime
	// bundle every online game runs, so a stray `perspective: {}` on a live board is a risk with no
	// upside.
	const PERSPECTIVE_FIELDS: {
		key: 'farScale' | 'vanishX';
		label: string;
		step: number;
		placeholder: string;
	}[] = [
		{ key: 'farScale', label: 'far scale', step: 0.01, placeholder: '1 (flat)' },
		{ key: 'vanishX', label: 'vanishing point x', step: 1, placeholder: 'board centre' },
	];

	function readPerspective(n: ReelGridNode, key: 'farScale' | 'vanishX') {
		return n.perspective?.[key] ?? '';
	}

	/** Write ONE perspective field. A blank / NaN input deletes it; an empty block becomes
	 *  `undefined` so the node carries no `perspective` at all. */
	function writePerspective(n: ReelGridNode, key: 'farScale' | 'vanishX', raw: number): void {
		const p: ReelGridPerspective = { ...(n.perspective ?? {}) };
		if (Number.isFinite(raw)) p[key] = raw;
		else delete p[key];
		n.perspective = Object.keys(p).length ? p : undefined;
		markDirty();
	}

	// The project's font catalog (the same `/api/editor/fonts` the editor canvas
	// renders from), so the font dropdown offers exactly the fonts that will show.
	let fontList = $state<EditorFont[]>([]);
	let fontById = $state<Map<string, EditorFont>>(new Map());
	let fontByName = $state<Map<string, EditorFont>>(new Map());

	/** Resolve a stored `style.fontFamily` reference to its catalog entry — the unique
	 *  `id` first (so same-face variants stay distinct), then `name` (legacy docs +
	 *  built-ins). Mirrors engine-layout's `findFont`. */
	function resolveFont(ref: string | null | undefined): EditorFont | undefined {
		if (!ref) return undefined;
		return fontById.get(ref) ?? fontByName.get(ref);
	}

	/** Dropdown label — the family `name`, plus the `id` when it differs (so two fonts
	 *  sharing a face, e.g. gradient variants, are distinguishable), plus the kind. */
	function fontOptionLabel(f: EditorFont): string {
		const idPart = f.id === f.name ? '' : ` · ${f.id}`;
		return `${f.name}${idPart} [${f.kind}]`;
	}
	// The project's authored Invisible FX effects (id + name), for the `effect` node's
	// picker — the same list `/api/editor/effects` gives the Library's Effects section.
	let effectList = $state<{ id: string; name: string }[]>([]);
	/** The project's authored Invisible Flipbook clips, for the `flipbook` node's picker — the
	 * SAME shared per-page cache the Library section and the canvas read, so the three can't
	 * disagree about which clips exist. */
	let clipList = $state<EditorClip[]>([]);
	onMount(() => {
		void fetchFontCatalog().then((c) => {
			fontList = c.fonts;
			fontById = c.byId;
			fontByName = c.byName;
		});
		void fetch('/api/editor/effects')
			.then((r) => (r.ok ? r.json() : { effects: [] }))
			.then((data: { effects?: { id: string; name: string }[] }) => {
				effectList = data.effects ?? [];
			})
			.catch(() => {});
		void fetchClips().then((list) => {
			clipList = list;
		});
	});

	/** Display name for an effect id (falls back to the raw id when the list is missing it). */
	function effectName(id: string): string {
		return effectList.find((e) => e.id === id)?.name ?? id;
	}

	const FX_PARAM_KIND_LABELS: Record<EffectParamKind, string> = {
		number: 'number',
		bool: 'on/off',
		color: 'colour',
	};
	/** A slider for a number parameter, when it declares a usable range. */
	function fxParamRange(param: EffectParam): { min: number; max: number } | undefined {
		const { min, max } = param;
		return min !== undefined && max !== undefined && max > min ? { min, max } : undefined;
	}
	/** Set this placement's value for an exposed effect parameter (`undefined` = the effect's own). */
	function setFxParam(n: EffectNode, param: EffectParam, raw: unknown): void {
		if (componentReadOnly) return;
		if (raw !== undefined && param.kind === 'number' && !Number.isFinite(raw)) return;
		setEffectParamValue(n, param.id, raw === undefined ? undefined : effectParamValue(param, raw));
		markDirty();
	}
	/** The open component's ⇡ picker on an effect parameter: expose it, or take it from a param. */
	function forwardFxParam(n: EffectNode, param: EffectParam, pick: string): void {
		const parent = componentMode ? componentDraft : null;
		if (!parent || componentReadOnly || !pick) return;
		const done =
			pick === FORWARD_EXPOSE
				? exposeEffectParam(parent, n, param) !== null
				: linkEffectParam(parent, n, param, pick);
		if (done) markDirty();
	}
	/** Another effect declares other parameters: drop the old one's values and forwards. */
	function dropEffectParamValues(n: EffectNode): void {
		delete n.params;
		for (const [id] of forwardedParams(n)) unlinkInstanceParam(n, id);
	}
	function unlinkFxParam(n: EffectNode, param: EffectParam): void {
		if (componentReadOnly) return;
		if (unlinkInstanceParam(n, param.id)) markDirty();
	}

	/** The selected clip, or `undefined` for a dangling id (a clip deleted in `/flipbook` after it
	 * was placed) — which the panel says out loud rather than showing an empty picker. */
	function clipOf(id: string): EditorClip | undefined {
		return clipList.find((c) => c.id === id);
	}

	/** The selected text node's font kind from the catalog (`null` = game default
	 * or a family the catalog doesn't list). Bitmap fonts are baked atlases, so the
	 * style controls that don't apply to `<BitmapText>` are gated off below. */
	const selectedFontKind = $derived.by(() => {
		if (!node || node.kind !== 'text') return null;
		return resolveFont(styleField(node, 'fontFamily'))?.kind ?? null;
	});
	const isBitmapSelected = $derived(selectedFontKind === 'bitmap');
	/** A non-empty current family the catalog doesn't list (by id OR name) — kept as a
	 * "(custom)" option so picking from the dropdown never silently drops an authored
	 * family (also holds legacy docs that stored the face name until re-picked). */
	const customFamily = $derived.by(() => {
		if (!node || node.kind !== 'text') return '';
		const fam = styleField(node, 'fontFamily') ?? '';
		return fam && !resolveFont(fam) ? fam : '';
	});

	// ---- Universal bound-component params (auto-rendered from the engine schema) ----
	// Any `container` bind anchor whose `bind.component` has an editable-param schema
	// (engine `BOUND_COMPONENT_PARAMS`) gets these controls; each writes to the node's
	// `bind.props` (top-level, or nested `style` for `group:'style'`), which flows to
	// the coded component in-game. This subsumes the old bespoke "HUD text" override
	// (font/size/fill/label) and adds button tint — placement/visibility stay on the
	// transform section above (already universal).
	// A container holding pot pieces (instances whose def has a `lightAt` param — a firecracker)
	// offers to number them bottom → top, so the pot lights from the bottom up to its coin head.
	const lightPieces = $derived(
		node && node.kind === 'container'
			? potPieces(
					node,
					(id) => !!componentDefs.find((c) => c.id === id)?.params?.includes(POT_PIECE_LIGHT_PARAM),
				)
			: [],
	);
	function setLightOrder(): void {
		const thresholds = lightOrderThresholds(lightPieces.map((p) => p.y));
		// Inside a component, a piece that takes its `lightAt` from it gets it as that param's default.
		const parent = componentMode ? componentDraft : null;
		lightPieces.forEach(({ node: piece }, i) => {
			if (parent) writeInstanceParam(parent, piece, POT_PIECE_LIGHT_PARAM, thresholds[i]);
			else piece.params = { ...piece.params, [POT_PIECE_LIGHT_PARAM]: thresholds[i] };
		});
		onDirty?.();
	}
	/** A HUD readout's Caption / Value part is a coded text, not a text node: its text options are
	 * the component's `caption*` / `value*` params, offered here where the author looks for them. */
	const readoutTextParams = $derived.by<ComponentParam[]>(() => {
		const part = node?.kind === 'container' ? readoutPartOf(node.bind?.component) : undefined;
		if (!part || !componentMode || !projectLabel) return [];
		const keys = new Set(readoutTextParamKeys(part));
		return projectDefaultParams.filter((p) => keys.has(p.key));
	});
	const editableParams = $derived<EditableParam[]>(
		node && node.kind === 'container' && node.bind ? getEditableParams(node.bind.component) : [],
	);
	/** Default label for a HUD text anchor — the LABEL TEXT placeholder, so the empty
	 * field matches what renders (game-name defaults to the project display name). */
	const hudDefaultText = $derived.by(() => {
		if (!node || node.kind !== 'container') return '';
		const component = node.bind?.component;
		if (component === 'HudGameName' && projectGameName) return projectGameName;
		return defaultHudText(component) ?? '';
	});

	function ensureProps(n: LayoutNode): Record<string, unknown> {
		if (n.kind !== 'container' || !n.bind) return {};
		if (!n.bind.props) n.bind.props = {};
		return n.bind.props as Record<string, unknown>;
	}
	function ensureStyle(n: LayoutNode): Record<string, unknown> {
		const props = ensureProps(n);
		if (!props.style || typeof props.style !== 'object') props.style = {};
		return props.style as Record<string, unknown>;
	}
	/** Drop an emptied `style` (and `bind.props`) so the saved doc stays clean. */
	function pruneProps(n: LayoutNode): void {
		if (n.kind !== 'container' || !n.bind?.props) return;
		const props = n.bind.props as Record<string, unknown>;
		const s = props.style as Record<string, unknown> | undefined;
		if (s && Object.keys(s).length === 0) delete props.style;
		if (Object.keys(props).length === 0) delete n.bind.props;
	}
	/** Read a param's current value from `bind.props` (top-level or nested `style`). */
	function readParam(n: LayoutNode | null, p: EditableParam): unknown {
		const props = n?.bind?.props as Record<string, unknown> | undefined;
		if (!props) return undefined;
		if (p.group === 'style') return (props.style as Record<string, unknown> | undefined)?.[p.key];
		return props[p.key];
	}
	/** Write (or clear, when `undefined`) a param value at its `bind.props` location. */
	function writeParam(n: LayoutNode, p: EditableParam, value: unknown): void {
		const bucket = p.group === 'style' ? ensureStyle(n) : ensureProps(n);
		if (value === undefined || value === '') delete bucket[p.key];
		else bucket[p.key] = value;
		pruneProps(n);
		markDirty();
	}
	/** Colour control: empty clears; a malformed hex is a no-op (don't wipe on a half-type). */
	function writeColorParam(n: LayoutNode, p: EditableParam, hex: string): void {
		const trimmed = hex.trim();
		if (!trimmed) return writeParam(n, p, undefined);
		const value = parseHex(trimmed);
		if (value !== undefined) writeParam(n, p, value);
	}
	/** A current font family the catalog doesn't list (by id OR name) — kept as a
	 * "(custom)" option. */
	function paramFontCustom(n: LayoutNode | null, p: EditableParam): string {
		const fam = readParam(n, p);
		return typeof fam === 'string' && fam && !resolveFont(fam) ? fam : '';
	}

	const overrideKeys = [
		'x',
		'y',
		'width',
		'height',
		'anchor',
		'scale',
		'rotation',
		'alpha',
		'zIndex',
		'tint',
		'blendMode',
		'visible',
		'fit',
		'coverScale',
	] as const satisfies readonly (keyof NodeOverride)[];

	type OverrideKey = (typeof overrideKeys)[number];

	const isOverrideMode = $derived(layoutType !== baseLayoutType);

	/**
	 * A componentInstance param's value FOR DISPLAY, honouring the active device layout: in
	 * override mode (a non-desktop layoutType) the layout's `overrides[layoutType].params[key]`
	 * when it sets the key, else the base `node.params[key]`. So the panel shows the value the
	 * current ratio actually renders, and editing it routes to that ratio's override (see
	 * `onSetInstanceParam` in the page). Base mode ⇒ always the base param (parity).
	 */
	function instanceParamValue(n: LayoutNode | null, key: string): unknown {
		if (!n || n.kind !== 'componentInstance') return undefined;
		if (isOverrideMode) {
			const ov = n.overrides?.[layoutType]?.params;
			if (ov && Object.prototype.hasOwnProperty.call(ov, key)) return ov[key];
		}
		return n.params?.[key];
	}

	/**
	 * The value a componentInstance param EFFECTIVELY has — what the game renders. An unset param
	 * falls through to the def's `defaultInstanceParams` seed (e.g. the Loading Bar's
	 * `completeOnLoaded: true`), which `resolveComponentParams` applies at RUNTIME, and only then to
	 * the param's own `default`. The panel used to read the raw value only, so a seeded-true toggle
	 * drew UNCHECKED while the game ran it — the panel stating the opposite of the game (a splash
	 * that auto-advanced on load while "On loaded" looked off). One fact, one value.
	 */
	/** The selected instance's progress part (the Loading Bar), which gets a fill test and an art
	 *  check. */
	const progressSkin = $derived(
		instanceComponent ? componentProgressSkin(instanceComponent) : undefined,
	);
	/** The part's picked pictures, by the name each slot has in the panel. */
	const bootArtPictures = $derived.by((): BootArtPicture[] => {
		if (!progressSkin || !instanceComponent) return [];
		return progressSkin.layers.flatMap((layer) => {
			const param = instanceComponent.params?.find((p) => p.key === layer.imageParam);
			const ref = param ? instanceParamEffective(node, param) : undefined;
			return param && typeof ref === 'string' && ref
				? [{ label: (param.label ?? param.key).replace(/^\d+ · | \(.*\)$/g, ''), ref }]
				: [];
		});
	});
	let bootArtSheets = $state<Record<string, RegionSet>>({});
	$effect(() => {
		for (const picture of bootArtPictures) {
			const key = bootArtSheetKey(picture.ref);
			if (!key || untrack(() => bootArtSheets[key])) continue;
			void fetchRegions(key).then((set) => (bootArtSheets = { ...bootArtSheets, [key]: set }));
		}
	});
	const bootArt = $derived(bootArtReport(bootArtPictures, (key) => bootArtSheets[key]));

	function instanceParamEffective(n: LayoutNode | null, p: ComponentParam): unknown {
		const raw = instanceParamValue(n, p.key);
		if (raw !== undefined) return raw;
		// Mirror `resolveComponentParams`' layering EXACTLY — p.default ◁ defaultInstanceParams ◁
		// project defaults ◁ instance. Skipping the project layer here is how the panel ends up
		// stating the opposite of the canvas (a boolean the project defaults to `true` drew ticked
		// but read unticked, and ticking it wrote a redundant explicit override).
		const fromProject = instanceComponent
			? componentDefaults[instanceComponent.id]?.[p.key]
			: undefined;
		if (fromProject !== undefined) return fromProject;
		const seed = instanceComponent?.defaultInstanceParams?.[p.key];
		return seed !== undefined ? seed : p.default;
	}

	/** Whether `key` is overridden for the active layoutType (override mode only) — drives the
	 * per-param "overridden · reset" affordance in the instance-param panel. */
	function instanceParamOverridden(n: LayoutNode | null, key: string): boolean {
		if (!isOverrideMode || !n || n.kind !== 'componentInstance') return false;
		const ov = n.overrides?.[layoutType]?.params;
		return !!ov && Object.prototype.hasOwnProperty.call(ov, key);
	}

	function ensureOverride(n: LayoutNode): NodeOverride {
		if (!n.overrides) n.overrides = {};
		let o = n.overrides[layoutType];
		if (!o) {
			o = {};
			n.overrides[layoutType] = o;
		}
		return o;
	}

	function hasOverrideKey(n: LayoutNode, key: OverrideKey): boolean {
		const o = n.overrides?.[layoutType];
		if (!o) return false;
		return Object.prototype.hasOwnProperty.call(o, key);
	}

	function clearOverrideKey(n: LayoutNode, key: OverrideKey): void {
		const o = n.overrides?.[layoutType];
		if (!o) return;
		delete o[key];
		if (Object.keys(o).length === 0 && n.overrides) {
			delete n.overrides[layoutType];
		}
		markDirty();
	}

	function resetAllOverrides(n: LayoutNode): void {
		if (!n.overrides) return;
		delete n.overrides[layoutType];
		markDirty();
	}

	function setNumber(n: LayoutNode, key: OverrideKey, value: number): void {
		if (Number.isNaN(value)) return;
		if (isOverrideMode) {
			const o = ensureOverride(n);
			(o as Record<string, unknown>)[key] = value;
		} else {
			(n as unknown as Record<string, unknown>)[key] = value;
		}
		markDirty();
	}

	function setBool(n: LayoutNode, key: OverrideKey, value: boolean): void {
		if (isOverrideMode) {
			const o = ensureOverride(n);
			(o as Record<string, unknown>)[key] = value;
		} else {
			(n as unknown as Record<string, unknown>)[key] = value;
		}
		markDirty();
	}

	function setAnchor(n: LayoutNode, axis: 'x' | 'y', value: number): void {
		if (Number.isNaN(value)) return;
		if (isOverrideMode) {
			const o = ensureOverride(n);
			const cur = o.anchor ?? { ...(n.anchor ?? { x: 0.5, y: 0.5 }) };
			cur[axis] = value;
			o.anchor = cur;
		} else {
			const cur = n.anchor ?? { x: 0.5, y: 0.5 };
			n.anchor = { ...cur, [axis]: value };
		}
		markDirty();
	}

	function setScale(n: LayoutNode, axis: 'x' | 'y', value: number): void {
		if (Number.isNaN(value)) return;
		if (isOverrideMode) {
			const o = ensureOverride(n);
			const cur = o.scale ?? { ...(n.scale ?? { x: 1, y: 1 }) };
			cur[axis] = value;
			o.scale = cur;
		} else {
			const cur = n.scale ?? { x: 1, y: 1 };
			n.scale = { ...cur, [axis]: value };
		}
		markDirty();
	}

	function setTintHex(n: LayoutNode, hex: string): void {
		const clean = hex.trim().replace(/^#/, '');
		if (!/^[0-9a-fA-F]{6}$/.test(clean)) return;
		const value = parseInt(clean, 16);
		if (isOverrideMode) {
			ensureOverride(n).tint = value;
		} else if (n.kind === 'sprite') {
			n.tint = value;
		}
		markDirty();
	}

	/**
	 * Blend mode. `normal` DELETES the field rather than storing it, so a doc only ever carries
	 * the modes an author actually chose — and in override mode it deletes the override key, which
	 * is how a ratio falls back to the base mode instead of being pinned to `normal`. (Clearing an
	 * override and setting it to the base's value are different things, and only the first is what
	 * "back to normal here" means when the base is already `normal`.)
	 */
	function setBlendMode(n: LayoutNode, mode: string): void {
		const value = (BLEND_MODES as readonly string[]).includes(mode)
			? (mode as BlendMode)
			: 'normal';
		if (isOverrideMode) {
			if (value === 'normal') return clearOverrideKey(n, 'blendMode');
			ensureOverride(n).blendMode = value;
		} else if (value === 'normal') {
			delete n.blendMode;
		} else {
			n.blendMode = value;
		}
		markDirty();
	}

	/**
	 * The kinds the blend control is offered on — the ART kinds that blend in the GAME, which is
	 * the only bar that matters. Text/rect/container render on surfaces the preview does not blend,
	 * so offering the control there would promise a preview the editor can't keep.
	 *
	 * `spine` is deliberately OUT, and it is the non-obvious one. A Pixi blend cannot reach
	 * skeleton geometry at all: `RigPipe.addRenderable` pushes every slot straight into the
	 * batcher carrying the SLOT's own blend and never calls `renderPipes.blendMode`, so neither
	 * `rig.blendMode` nor a blended wrapper container has any effect (`groupBlendMode` is not
	 * read either). Verified in a running game — `multiply` on a rig node renders pixel-identical
	 * to `normal`, while the editor's overlay happily previewed it via CSS `mix-blend-mode`. That
	 * divergence is exactly what `blendMode.ts` exists to prevent, so the control goes rather than
	 * the promise. Rig art blends PER SLOT, authored in the Rigger (normal/additive/multiply/
	 * screen — rig's format has no `overlay` or `lighten`).
	 */
	function supportsBlend(n: LayoutNode | null): boolean {
		return !!n && canBlendKind(n.kind);
	}

	function setSpriteSize(n: LayoutNode, axis: 'width' | 'height', value: number): void {
		if (Number.isNaN(value)) return;
		if (isOverrideMode) {
			(ensureOverride(n) as Record<string, unknown>)[axis] = value;
		} else if (
			n.kind === 'sprite' ||
			n.kind === 'spine' ||
			n.kind === 'rect' ||
			n.kind === 'flipbook'
		) {
			// `as unknown as` — an interface has no implicit index signature, so the direct cast is a
			// comparability error (the same double-cast `setRigSize` below already uses).
			(n as unknown as Record<string, unknown>)[axis] = value;
		}
		markDirty();
	}

	/**
	 * Rig size box. An explicit width/height fits the skeleton to that box (the engine's
	 * `rigSizeScale` + the editor preview both honour it), giving deterministic, WYSIWYG
	 * sizing for a rig whose rig has no authored natural bounds (e.g. a Rigger `.irig`) —
	 * where bare `scale` drifts between the editor and the game. The engine sizes by
	 * `width × scale`, so when a base size is set we reset a non-1 base scale to 1 so the
	 * typed number IS the on-screen size (size is primary, scale stays 1 — the sprite flow).
	 * A blank field clears that dimension, reverting to scale/natural sizing.
	 */
	function setRigSize(n: LayoutNode, axis: 'width' | 'height', raw: number): void {
		if (n.kind !== 'spine') return;
		setClearableSize(n, axis, raw);
	}

	/**
	 * A flipbook's size box. Same contract as {@link setRigSize}: an explicit width/height wins,
	 * and a BLANK field clears the dimension back to the frames' native atlas size — which the
	 * panel advertises, so `setSpriteSize` alone would be wrong here (it early-returns on NaN, so a
	 * size once typed could never be taken back).
	 */
	function setFlipbookSize(n: LayoutNode, axis: 'width' | 'height', raw: number): void {
		if (n.kind !== 'flipbook') return;
		setClearableSize(n, axis, raw);
	}

	/** The shared body of the two clearable size setters above: blank ⇒ delete the field (or the
	 * per-layoutType override), else write it and reset a non-1 base scale so the typed number IS
	 * the on-screen size. */
	function setClearableSize(n: LayoutNode, axis: 'width' | 'height', raw: number): void {
		const cleared = Number.isNaN(raw);
		if (isOverrideMode) {
			if (cleared) clearOverrideKey(n, axis);
			else setSpriteSize(n, axis, raw);
			return;
		}
		const rec = n as unknown as Record<string, unknown>;
		if (cleared) {
			delete rec[axis];
		} else {
			rec[axis] = raw;
			if (n.scale?.x !== 1 || n.scale?.y !== 1) n.scale = { x: 1, y: 1 };
		}
		markDirty();
	}

	/** The layoutTypes a node's `visibleFor` gate (BaseNode.visibleFor) can list — the ACTIVE
	 * profile's bucket ids (passed from the page). A node visible on ALL of them (or absent)
	 * shows everywhere, so we store `undefined` rather than the full array (sparse docs). */
	const LAYOUT_TYPES = $derived(layoutTypeIds);

	/** Whether the node is visible on `lt` per its base-node `visibleFor` gate — absent
	 * (visible everywhere) ⇒ true. This is the BASE-NODE gate, distinct from the per-layout
	 * `visible` override above; it always writes the base node (no override path). */
	function visibleForOn(n: LayoutNode, lt: LayoutType): boolean {
		return !n.visibleFor || n.visibleFor.includes(lt);
	}

	/** Toggle a node's `visibleFor` gate for one layoutType. All-four-on (or none left to
	 * gate) ⇒ clear the field (`undefined`) so it stays sparse and behaves as today. */
	function setVisibleFor(n: LayoutNode, lt: LayoutType, on: boolean): void {
		const cur = new Set<LayoutType>(n.visibleFor ?? LAYOUT_TYPES);
		if (on) cur.add(lt);
		else cur.delete(lt);
		const next = LAYOUT_TYPES.filter((t) => cur.has(t));
		n.visibleFor = next.length === LAYOUT_TYPES.length ? undefined : (next as LayoutType[]);
		markDirty();
	}

	/** Read a node's `screenAnchor` axis (canvas-space window-edge anchor), honouring the
	 * active layout's per-layout override (NodeOverride.screenAnchor) first, then the base
	 * node; absent ⇒ 0 (top/left, today's behaviour). */
	function screenAnchorValue(n: LayoutNode, axis: 'x' | 'y'): number {
		const ov = n.overrides?.[layoutType]?.screenAnchor;
		const base = n.screenAnchor;
		const pt = (isOverrideMode && ov) || base;
		return pt ? pt[axis] : 0;
	}

	/** Set a node's `screenAnchor` axis (0..1 window-edge anchor for canvas-space scenes).
	 * Base node in desktop, the per-layout override otherwise (NodeOverride.screenAnchor) —
	 * same override discipline as the other transform setters. An axis pair that returns to
	 * the default {0,0} clears the field so an untouched node round-trips unchanged. */
	function setScreenAnchor(n: LayoutNode, axis: 'x' | 'y', value: number): void {
		if (Number.isNaN(value)) return;
		const clamped = Math.min(1, Math.max(0, value));
		if (isOverrideMode) {
			const o = ensureOverride(n);
			const cur = o.screenAnchor ?? { ...(n.screenAnchor ?? { x: 0, y: 0 }) };
			cur[axis] = clamped;
			if (cur.x === 0 && cur.y === 0) delete o.screenAnchor;
			else o.screenAnchor = cur;
			if (Object.keys(o).length === 0 && n.overrides) delete n.overrides[layoutType];
		} else {
			const cur = { ...(n.screenAnchor ?? { x: 0, y: 0 }), [axis]: clamped };
			n.screenAnchor = cur.x === 0 && cur.y === 0 ? undefined : cur;
		}
		markDirty();
	}

	/** Set a rect's fill colour (`#rrggbb` → hex int); a malformed hex is a no-op. */
	function setRectColor(n: LayoutNode, hex: string): void {
		if (n.kind !== 'rect') return;
		const value = parseHex(hex);
		if (value === undefined) return;
		n.color = value;
		markDirty();
	}

	/** A rect's fill opacity, corner radius or outline width; its default clears the field. */
	function setRectNumber(
		n: LayoutNode,
		key: 'fillAlpha' | 'borderRadius' | 'borderWidth' | 'slices',
		value: number,
		fallback: number,
	): void {
		if (n.kind !== 'rect' || !Number.isFinite(value)) return;
		const v =
			key === 'fillAlpha'
				? Math.min(1, Math.max(0, value))
				: key === 'slices'
					? Math.max(1, Math.round(value))
					: Math.max(0, value);
		if (v === fallback) delete n[key];
		else n[key] = v;
		markDirty();
	}

	function setRectShape(n: LayoutNode, value: string): void {
		if (n.kind !== 'rect') return;
		const shape = RECT_SHAPES.find((each) => each === value);
		if (shape) n.shape = shape;
		else delete n.shape;
		if (shape !== 'wedge') delete n.slices;
		markDirty();
	}

	function setRectBorderColor(n: LayoutNode, hex: string): void {
		if (n.kind !== 'rect') return;
		const value = parseHex(hex);
		if (value === undefined) return;
		n.borderColor = value;
		markDirty();
	}

	function hexFrom(value: number | undefined): string {
		if (value === undefined) return '#ffffff';
		return '#' + value.toString(16).padStart(6, '0');
	}

	// ---- Animate: key buttons (Rive plan Phase 9b) ----------------------------------------------

	/** The node's Design pose in the units its Animate fields show. */
	function designPose(t: ReturnType<typeof resolveTransform>): DesignPose {
		return {
			x: t.x,
			y: t.y,
			rotation: ((t.rotation ?? 0) * 180) / Math.PI,
			alpha: t.alpha ?? 1,
			tint: t.tint ?? 0xffffff,
		};
	}
	/** A key field as Properties shows it: a node channel composited on the Design pose. */
	function shownKeyValue(f: KeyField, pose: DesignPose): number {
		return f.kind === 'node'
			? shownChannelValue(f.channel as KeyedChannel, f.value, pose, f.state !== 'none')
			: f.value;
	}
	const fmtKey = (n: number): string => String(Math.round(n * 1000) / 1000);
	/** A value typed into a key field keys it — converted back to the channel's relative value. */
	function keyTyped(
		keying: KeyingPanel,
		f: KeyField,
		pose: DesignPose,
		input: HTMLInputElement,
	): void {
		const raw = input.value.trim();
		const n = Number(raw);
		// An emptied or junk field keys nothing (`Number('')` is 0, which would collapse a scale).
		if (raw === '' || !Number.isFinite(n)) {
			input.value = fmtKey(shownKeyValue(f, pose));
			return;
		}
		keying.key(
			f.channel,
			f.kind === 'node' ? relativeChannelValue(f.channel as KeyedChannel, n, pose) : n,
		);
	}
	const KEY_STATE_TITLE: Record<KeyField['state'], string> = {
		none: 'not animated — click to key it at the playhead',
		animated: 'animated — click to key it at the playhead',
		key: 'a key at the playhead — click to key the current value',
	};

	function rad2deg(r: number | undefined): number {
		return Math.round((((r ?? 0) * 180) / Math.PI) * 100) / 100;
	}
	function deg2rad(d: number): number {
		return (d * Math.PI) / 180;
	}

	// ---------- text style editing ----------
	// All writes go through `node.style` (created lazily). Setting a control to its
	// "unset" value (empty string / NaN / unchecked-with-no-data) DELETES the key so
	// the saved doc stays clean (no empty objects, no zero-value noise).

	function textStyle(n: LayoutNode): TextStyle {
		if (n.kind !== 'text') return {};
		if (!n.style) n.style = {};
		return n.style;
	}

	/**
	 * The style object a raw-text style edit lands in: in override mode (a non-desktop layout)
	 * the active layoutType's `overrides[layoutType].style` (created lazily), else the node's
	 * base `style`. So a per-ratio font size / colour / alignment writes a sparse override —
	 * mirroring how `setNumber`/`setScale` route transform edits — while desktop edits the base.
	 */
	function textStyleBucket(n: LayoutNode): Record<string, unknown> {
		if (n.kind !== 'text') return {};
		if (isOverrideMode) {
			const o = ensureOverride(n);
			if (!o.style) o.style = {};
			return o.style as Record<string, unknown>;
		}
		return textStyle(n) as Record<string, unknown>;
	}

	/** After clearing a style field in override mode, drop an emptied `overrides[layoutType].style`
	 * (and the emptied override) so the saved doc stays clean — the style analogue of
	 * `clearOverrideKey`'s prune. No-op in base mode (base `style` prunes as before). */
	function pruneTextStyleOverride(n: LayoutNode): void {
		if (!isOverrideMode || n.kind !== 'text') return;
		const o = n.overrides?.[layoutType];
		if (!o) return;
		if (o.style && Object.keys(o.style).length === 0) delete o.style;
		if (Object.keys(o).length === 0 && n.overrides) delete n.overrides[layoutType];
	}

	/** The effective text style for the active layout — base `style` with the layoutType's
	 * `style` override merged on — so the panel DISPLAYS what the current ratio renders. Base
	 * mode returns the base style verbatim (parity). */
	function styleField<K extends keyof TextStyle>(
		n: LayoutNode | null,
		key: K,
	): TextStyle[K] | undefined {
		if (!n || n.kind !== 'text') return undefined;
		return (resolveOverrideTextStyle(n, layoutType) as TextStyle)[key];
	}

	/** Set a numeric style field; NaN/empty clears it. Honours override mode. */
	function setStyleNumber(n: LayoutNode, key: keyof TextStyle, value: number): void {
		if (n.kind !== 'text') return;
		const s = textStyleBucket(n);
		if (Number.isNaN(value)) delete s[key];
		else s[key] = value;
		pruneTextStyleOverride(n);
		markDirty();
	}

	/** Set a string style field; empty string clears it. Honours override mode. */
	function setStyleString(n: LayoutNode, key: keyof TextStyle, value: string): void {
		if (n.kind !== 'text') return;
		const s = textStyleBucket(n);
		const trimmed = value.trim();
		if (trimmed) s[key] = trimmed;
		else delete s[key];
		pruneTextStyleOverride(n);
		markDirty();
	}

	function setStyleBool(n: LayoutNode, key: keyof TextStyle, value: boolean): void {
		if (n.kind !== 'text') return;
		const s = textStyleBucket(n);
		if (value) s[key] = true;
		else delete s[key];
		pruneTextStyleOverride(n);
		markDirty();
	}

	/** Set a text node's BOX dimension (`width`/`height`). A blank/NaN value CLEARS it —
	 * reverting that axis to auto-size (the box hugs the glyphs). Honours override mode (a
	 * non-desktop layoutType writes the sparse per-layoutType override), mirroring
	 * {@link setSpriteSize}. */
	function setTextBoxSize(n: LayoutNode, axis: 'width' | 'height', value: number): void {
		if (n.kind !== 'text') return;
		const cleared = Number.isNaN(value);
		if (isOverrideMode) {
			const o = ensureOverride(n) as Record<string, unknown>;
			if (cleared) delete o[axis];
			else o[axis] = value;
		} else if (cleared) {
			delete (n as Record<string, unknown>)[axis];
		} else {
			(n as Record<string, unknown>)[axis] = value;
		}
		markDirty();
	}

	/** Toggle a text node's `autoFit` (shrink the font to the box). Off deletes the key so
	 * the doc stays clean. */
	function setTextAutoFit(n: LayoutNode, value: boolean): void {
		if (n.kind !== 'text') return;
		if (value) n.autoFit = true;
		else delete (n as Record<string, unknown>).autoFit;
		markDirty();
	}

	/** Set a text node's box `padding` (uniform inset, px) — the content the text wraps/aligns/
	 * auto-fits into is the box minus this on every edge. Empty/NaN/0 deletes the key (0 is the
	 * default) so the doc stays clean. Node-level like `autoFit` (not per-layoutType). */
	function setTextPadding(n: LayoutNode, value: number): void {
		if (n.kind !== 'text') return;
		if (Number.isNaN(value) || value <= 0) delete (n as Record<string, unknown>).padding;
		else (n as Record<string, unknown>).padding = value;
		markDirty();
	}

	/** Parse a `#rrggbb` hex to a number; returns undefined if malformed. */
	function parseHex(hex: string): number | undefined {
		const clean = hex.trim().replace(/^#/, '');
		if (!/^[0-9a-fA-F]{6}$/.test(clean)) return undefined;
		return parseInt(clean, 16);
	}

	function setFill(n: LayoutNode, hex: string): void {
		const value = parseHex(hex);
		if (value === undefined) return;
		textStyle(n).fill = value;
		markDirty();
	}

	/**
	 * Bind / unbind a node FIELD PATH to a component param (§13.2). An empty `key`
	 * clears the binding; an empty `paramBindings` map collapses back to `undefined`
	 * so an unbound node round-trips byte-identical to today.
	 */
	function setParamBinding(n: LayoutNode, fieldPath: string, key: string): void {
		if (key) {
			n.paramBindings = { ...(n.paramBindings ?? {}), [fieldPath]: key };
		} else if (n.paramBindings) {
			const next = { ...n.paramBindings };
			delete next[fieldPath];
			n.paramBindings = Object.keys(next).length ? next : undefined;
		}
		markDirty();
	}

	/** Component params whose `kind` is one a given field can accept (§13.2). */
	function paramsForKinds(kinds: ComponentParam['kind'][]): ComponentParam[] {
		return componentParams.filter((p) => kinds.includes(p.kind));
	}
	/** Dropdown options for an `action`-keyed param: the catalog of registered HUD
	 * actions, plus the current value if it's a custom key not in the catalog (so a
	 * hand-authored action isn't dropped). */
	function actionOptions(current: unknown): string[] {
		const v = typeof current === 'string' ? current : '';
		return v && !ENGINE_ACTION_CATALOG.includes(v)
			? [...ENGINE_ACTION_CATALOG, v]
			: ENGINE_ACTION_CATALOG;
	}

	/**
	 * Dropdown options for a param with baked `options`. A Hold and Win panel's `source` (one whose
	 * options carry a Hold and Win feed) also lists every Hold and Win feed from the LIVE catalog: a
	 * copy saved off the built-in snapshots its options, and would never offer a feed added since.
	 * `screenSources` are feeds the active screen or project offers (an info page screen's, a Hold and
	 * Win project's), added to a `source` dropdown. A `visibleSource` always offers `none` (always
	 * visible), which a copy saved before it existed lacks. The current value is kept when it is in no list, so a hand-set source is not
	 * shown as unset.
	 */
	function paramOptions(
		p: ComponentParam,
		current: unknown,
		screenSources: readonly string[] = [],
	): string[] {
		const baked = p.options ?? [];
		const feeds =
			p.key === 'source' && baked.some((o) => HOLD_AND_WIN_VALUE_SOURCE_KEYS.includes(o))
				? [...new Set([...HOLD_AND_WIN_VALUE_SOURCE_KEYS, ...baked])]
				: p.key === 'visibleSource'
					? [...new Set([VISIBLE_SOURCE_NONE, ...baked])]
					: baked;
		const options =
			p.key === 'source' && feeds.length && screenSources.length
				? [...new Set([...feeds, ...screenSources])]
				: feeds;
		const v = typeof current === 'string' ? current : '';
		return v && !options.includes(v) ? [...options, v] : options;
	}

	/** What a dropdown option reads as: a `visibleSource` feed by its label, anything else as is. */
	function optionLabel(p: ComponentParam, opt: string): string {
		return p.key === 'visibleSource' ? (VISIBILITY_SOURCE_LABELS[opt] ?? opt) : opt;
	}

	/** Dropdown options for a repeater's `source`: the catalog of registered lists, plus the node's
	 * current value when it's a custom source not in the catalog (so a hand-authored one isn't
	 * silently rewritten to the first entry). */
	const repeaterSourceOptions = $derived.by<string[]>(() => {
		const current = node?.kind === 'repeater' ? node.source : '';
		return current && !REPEATER_SOURCE_CATALOG.includes(current)
			? [...REPEATER_SOURCE_CATALOG, current]
			: REPEATER_SOURCE_CATALOG;
	});

	function setStrokeColor(n: LayoutNode, hex: string): void {
		if (n.kind !== 'text') return;
		const value = parseHex(hex);
		if (value === undefined) return;
		const s = textStyle(n);
		s.stroke = { color: value, width: s.stroke?.width ?? 1 };
		markDirty();
	}

	function setStrokeWidth(n: LayoutNode, width: number): void {
		if (n.kind !== 'text') return;
		const s = textStyle(n);
		if (Number.isNaN(width) || width <= 0) {
			delete s.stroke;
		} else {
			s.stroke = { color: s.stroke?.color ?? 0x000000, width };
		}
		markDirty();
	}

	function toggleDropShadow(n: LayoutNode, on: boolean): void {
		if (n.kind !== 'text') return;
		const s = textStyle(n);
		if (on) s.dropShadow = s.dropShadow ?? { color: 0x000000, alpha: 0.5, blur: 2, distance: 2 };
		else delete s.dropShadow;
		markDirty();
	}

	function toggleAccent(n: LayoutNode, on: boolean): void {
		if (n.kind !== 'text') return;
		const s = textStyle(n);
		if (on) s.accent = s.accent ?? { fill: 0xffc23a };
		else delete s.accent;
		markDirty();
	}

	function setAccentColor(n: LayoutNode, hex: string): void {
		const value = parseHex(hex);
		if (n.kind !== 'text' || !n.style?.accent || value === undefined) return;
		n.style.accent.fill = value;
		markDirty();
	}

	function setDropShadowColor(n: LayoutNode, hex: string): void {
		if (n.kind !== 'text' || !n.style?.dropShadow) return;
		const value = parseHex(hex);
		if (value === undefined) return;
		n.style.dropShadow.color = value;
		markDirty();
	}

	function setDropShadowNumber(
		n: LayoutNode,
		key: 'alpha' | 'blur' | 'angle' | 'distance',
		value: number,
	): void {
		if (n.kind !== 'text' || !n.style?.dropShadow) return;
		if (Number.isNaN(value)) delete n.style.dropShadow[key];
		else n.style.dropShadow[key] = value;
		markDirty();
	}

	// ---------- background cover (§10.3 step 4) ----------
	// Cover SCALE is a dedicated UNIFORM zoom on the fitted cover (= `node.coverScale`,
	// 1 = exact edge-to-edge). The TRANSFORM panel's SCALE.X/SCALE.Y (= `node.scale`)
	// author the free non-uniform STRETCH on top, so the two are independent. Cover FIT is
	// the canonical fit read by every cover path: `preview.art.fit` for a `bind` preview-art
	// anchor (the field those anchors already round-trip), else the node-level `fit`.
	//
	// Both take a per-layoutType OVERRIDE, like the transform fields above: on a non-base
	// ratio tab the panel shows what THAT ratio resolves to and editing writes
	// `overrides[layoutType]`, so a backdrop can fit on X for desktop and on Y for portrait.
	const coverScaleValue = $derived(node ? backgroundCoverScale(node, layoutType) : 1);
	const coverFitValue = $derived(node ? backgroundFit(node, layoutType) : 'cover');
	const coverAnchorValue = $derived(node ? backgroundCoverAnchor(node, layoutType) : null);
	/** True when the node carries an editor preview-art payload — its BASE fit lives in
	 * `preview.art.fit`; otherwise it lives in the node-level `fit` field. (A per-layout
	 * override always lives in `overrides[layoutType].fit`, whichever kind of node it is.) */
	const usesPreviewArtFit = $derived(!!node?.preview?.art);

	function setCoverScale(n: LayoutNode, value: number): void {
		if (Number.isNaN(value)) return;
		if (isOverrideMode) ensureOverride(n).coverScale = value;
		else n.coverScale = value;
		markDirty();
	}
	function setCoverFit(n: LayoutNode, value: CoverFit): void {
		if (isOverrideMode) ensureOverride(n).fit = value;
		else if (n.preview?.art) n.preview.art.fit = value;
		else n.fit = value;
		markDirty();
	}

	// ---------- per-node cover / full-screen fill (canvas-space, flow-gated) ----------
	// A sprite/rig/flipbook in a `canvas`-space (flow-gated) scene can opt into true cover-fit
	// (`node.coverFit`) — the SAME cover math a `background` scene applies, but WITHOUT the
	// always-on persistent mounting, so the flow still shows/hides the screen. Turning it on
	// reveals the "Background" cover section (scale + fit) via `isBackgroundCover`. Not needed
	// for a `background` scene (that already covers) or a kind that cannot cover.
	const canCoverFit = $derived(sceneSpace === 'canvas' && !!node && isCoverFitKind(node));
	const coverFitOn = $derived(node?.coverFit === true);
	function setCoverFitFlag(n: LayoutNode, on: boolean): void {
		if (on) n.coverFit = true;
		else delete n.coverFit;
		markDirty();
	}

	// A component on a `background` screen fills the window unless it opts out (`coverFit: false`).
	function setFillsWindow(n: LayoutNode, on: boolean): void {
		if (on) delete n.coverFit;
		else if (windowFillFrame) placeOnScreen(n, windowFillFrame, layoutType, baseLayoutType);
		markDirty();
	}

	function setSlice(n: LayoutNode, mode: string): void {
		if (n.kind !== 'sprite') return;
		if (isSliceMode(mode)) n.slice = mode;
		else delete n.slice;
		markDirty();
	}

	function setBoxFitAxis(n: LayoutNode, axis: 'x' | 'y', on: boolean): void {
		if (n.kind !== 'sprite') return;
		const axes = { ...spriteBoxFitAxes(n.boxFit), [axis]: on };
		const boxFit = spriteBoxFitOf(axes.x, axes.y);
		if (boxFit) n.boxFit = boxFit;
		else delete n.boxFit;
		markDirty();
	}

	function setKeepAspect(n: LayoutNode, on: boolean): void {
		if (n.kind !== 'sprite') return;
		if (on) n.keepAspect = true;
		else delete n.keepAspect;
		markDirty();
	}

	// ---------- rig signal cues (§8.5, narrowed) ----------
	// When the named signal fires, this rig plays the chosen animation. Authored as
	// `node.cues`; the array is reassigned on every edit so Svelte 5 reactivity fires.

	/** Cues are authored in BOTH editors, and the signal name is free text in both (Phase 12a):
	 * an engine signal the game fires from its own beats (`registerComponentSignals`), or any
	 * name a Flow `Fire Cue` broadcasts on the open bus — the datalist suggests the component's
	 * declared signals and the kind's engine ones. What differs is the bus: inside a component a
	 * finished cue can fire `completeSignal` back on the instance's own bus, and a scoped
	 * instance hears only its own part's fires. A rig placed straight in a screen has no
	 * instance bus to fire `completeSignal` on, so that sub-field is hidden there.
	 * `componentMode` is the discriminator (only the Components side passes it). */
	const cueSceneMode = $derived(!componentMode);

	function addCue(n: RigNode): void {
		const first = componentSignals[0]?.key ?? '';
		n.cues = [...(n.cues ?? []), { signal: first, animation: '', loop: undefined }];
		markDirty();
	}
	function updateCue(n: RigNode, i: number, patch: Partial<RigCue>): void {
		const cues = [...(n.cues ?? [])];
		if (!cues[i]) return;
		cues[i] = { ...cues[i], ...patch };
		n.cues = cues;
		markDirty();
	}
	function removeCue(n: RigNode, i: number): void {
		const cues = (n.cues ?? []).filter((_, idx) => idx !== i);
		n.cues = cues.length ? cues : undefined;
		markDirty();
	}

	// ---------- flipbook signal cues (the flipbook twin of the rig cues above) ----------
	// Same authoring model and the same `cueSceneMode` rule for the signal name; the payload
	// differs — a flipbook cue names the CLIP to swap to, not an animation, so it seeds
	// `clipId: ''` (blank = skipped by the runtime until an author picks one).

	/** There is deliberately no `completeSignal` twin in EITHER editor mode: a rig one-shot
	 * reports completion through `RigTrack`, but `<Flipbook>` exposes no completion hook (a
	 * play-once clip just stops on its last frame), so a flipbook cue has nothing to report. */
	function addFlipbookCue(n: FlipbookNode): void {
		const first = componentSignals[0]?.key ?? '';
		n.cues = [...(n.cues ?? []), { signal: first, clipId: '', loop: undefined }];
		markDirty();
	}
	function updateFlipbookCue(n: FlipbookNode, i: number, patch: Partial<FlipbookCue>): void {
		const cues = [...(n.cues ?? [])];
		if (!cues[i]) return;
		cues[i] = { ...cues[i], ...patch };
		n.cues = cues;
		markDirty();
	}
	function removeFlipbookCue(n: FlipbookNode, i: number): void {
		const cues = (n.cues ?? []).filter((_, idx) => idx !== i);
		n.cues = cues.length ? cues : undefined;
		markDirty();
	}

	// ---------- reveal-symbol rider (RigNode.revealSymbol*) ----------
	// Ride the game's chosen "reveal" symbol on one of THIS rig's OWN bones — no
	// second rig, no bound component. `revealSymbolBone` is the enable switch: set = on,
	// cleared = off (parity). The rest are optional tuning with engine defaults (state
	// 'bookIdle', scale 1, offsets 0, follow* true); we store a field only when it
	// differs from that default so an untouched node round-trips byte-identical.
	function setRevealBone(n: RigNode, bone: string): void {
		const trimmed = bone.trim();
		if (trimmed) n.revealSymbolBone = trimmed;
		else delete n.revealSymbolBone;
		markDirty();
	}
	function setRevealState(n: RigNode, state: string): void {
		if (state) n.revealSymbolState = state;
		else delete n.revealSymbolState;
		markDirty();
	}
	function setRevealNumber(
		n: RigNode,
		key: 'revealSymbolScale' | 'revealSymbolOffsetX' | 'revealSymbolOffsetY',
		raw: number,
	): void {
		if (Number.isNaN(raw)) delete n[key];
		else n[key] = raw;
		markDirty();
	}
	// `revealSymbolFollowRotation` / `revealSymbolFollowScale` default TRUE — store the
	// flag only when the author turns it OFF so the default stays implicit (sparse doc).
	function setRevealFollow(
		n: RigNode,
		key: 'revealSymbolFollowRotation' | 'revealSymbolFollowScale',
		on: boolean,
	): void {
		if (on) delete n[key];
		else n[key] = false;
		markDirty();
	}

	// ---------- button-state rig animations ----------
	// The INTERACTION analogue of the per-state IMAGE cascade: map each button state to
	// an animation this rig plays while that state is active (resting = the rig's
	// `defaultAnimation`). Authored as `node.stateAnimations`; only meaningful inside an
	// interactive button component (one declaring an `action` variable). Same cascade as
	// the state images — an unset state falls back to a neighbour (pressed→hover→selected,
	// stop hover/pressed→spinning). DERIVED from the shared `BUTTON_VISUAL_STATES` so the
	// animation picker offers exactly the states the runtime cascade resolves (incl. the
	// slam-stop `spinningHover`/`spinningPressed`) and can't drift from the image side.
	const BUTTON_ANIM_STATES = BUTTON_VISUAL_STATES;
	type ButtonAnimState = (typeof BUTTON_VISUAL_STATES)[number]['key'];

	/** True when the open component is an interactive button (declares an `action`
	 * variable) — only then do button-state rig animations apply at runtime. */
	const isInteractiveComponent = $derived(componentParams.some((p) => p.key === 'action'));

	/** The per-state playback ticks, shown after each state's animation picker. */
	const STATE_ANIM_OPTIONS: readonly { key: StateAnimOption; label: string; tip: string }[] = [
		{ key: 'loop', label: 'loop', tip: 'Repeat the clip for as long as the state lasts.' },
		{
			key: 'playToEnd',
			label: 'play to end',
			tip: 'Play the clip once, in full, every time the state starts — even when the state ends first (a press lasts about 100 ms). Turns loop off.',
		},
	];

	function stateAnimOf(n: RigNode, key: ButtonAnimState) {
		return n.stateAnimations?.[key];
	}
	function setStateAnim(n: RigNode, key: ButtonAnimState, animation: string): void {
		const map: ButtonStateAnimations = { ...(n.stateAnimations ?? {}) };
		const trimmed = animation.trim();
		if (trimmed) map[key] = { ...map[key], animation: trimmed };
		else delete map[key];
		n.stateAnimations = Object.keys(map).length ? map : undefined;
		markDirty();
	}
	function setStateAnimOption(
		n: RigNode,
		key: ButtonAnimState,
		option: StateAnimOption,
		on: boolean,
	): void {
		const cur = n.stateAnimations?.[key];
		if (!cur) return;
		n.stateAnimations = { ...n.stateAnimations, [key]: withStateAnimOption(cur, option, on) };
		markDirty();
	}
</script>

<!-- Dismiss an open variable/signal picker on an outside pointer-down. The handler
     no-ops unless a picker is open (component mode only). -->
<svelte:window onpointerdown={onWindowPointerDown} />

<!-- What every free-text signal field suggests: cues, reveal gates, per-placement overrides. -->
<datalist id={SIGNAL_SUGGESTIONS_ID}>
	{#each signalSuggestions as key (key)}
		<option value={key}>{offeredSignals.find((s) => s.key === key)?.label ?? key}</option>
	{/each}
</datalist>

{#snippet projectDefaultField(p: ComponentParam)}
	<label class="field wide">
		<span
			>{p.label ?? p.key}{#if p.help}
				<InfoTip alignEnd>{p.help}</InfoTip>{/if}</span
		>
		{#if p.key === 'action'}
			<!-- Like the instance panel: ALWAYS the live action catalog + labels, never the
						     param's baked `options` (an old def froze a stale list). -->
			<select
				value={(projectDefaultOf(p.key) as string) ?? ''}
				onchange={(e) => onSetProjectParamDefault?.(p.key, e.currentTarget.value || undefined)}
			>
				<option value="">{inheritHint(p)}</option>
				{#each actionOptions(projectDefaultOf(p.key)) as a (a)}
					<option value={a}>{ENGINE_ACTION_LABELS[a] ?? a}</option>
				{/each}
			</select>
		{:else if p.kind === 'component'}
			{@const cur = (projectDefaultOf(p.key) as string) ?? ''}
			<select
				value={cur}
				onchange={(e) => onSetProjectParamDefault?.(p.key, e.currentTarget.value || undefined)}
			>
				<option value="">{inheritHint(p)}</option>
				{#each componentChoices(p) as c (c.id)}
					<option value={c.id}>{c.label}</option>
				{/each}
				{#if cur && !componentDefs.some((c) => c.id === cur)}
					<option value={cur}>{cur} (not in this project)</option>
				{/if}
			</select>
		{:else if p.options && p.options.length > 0}
			<select
				value={(projectDefaultOf(p.key) as string) ?? ''}
				onchange={(e) => onSetProjectParamDefault?.(p.key, e.currentTarget.value || undefined)}
			>
				<option value="">{inheritHint(p)}</option>
				{#each paramOptions(p, projectDefaultOf(p.key)) as opt (opt)}
					<option value={opt}>{optionLabel(p, opt)}</option>
				{/each}
			</select>
		{:else if p.kind === 'boolean'}
			<!-- A checkbox cannot express "inherit", so it shows the EFFECTIVE value (this
						     project's, else the def's) and ticking writes an explicit boolean. The `×`
						     below is the only way back to inherit. -->
			<input
				type="checkbox"
				checked={(projectDefaultOf(p.key) ?? p.default) === true}
				onchange={(e) => onSetProjectParamDefault?.(p.key, e.currentTarget.checked)}
			/>
		{:else if p.kind === 'number'}
			<input
				type="number"
				value={typeof projectDefaultOf(p.key) === 'number' ? projectDefaultOf(p.key) : ''}
				placeholder={p.default !== undefined ? String(p.default) : 'inherit'}
				oninput={(e) =>
					onSetProjectParamDefault?.(
						p.key,
						e.currentTarget.value === '' ? undefined : e.currentTarget.valueAsNumber,
					)}
			/>
		{:else if p.kind === 'color'}
			<ColorField
				value={typeof projectDefaultOf(p.key) === 'number'
					? hexFrom(projectDefaultOf(p.key) as number)
					: hexFrom(typeof p.default === 'number' ? p.default : undefined)}
				oninput={(hex) => onSetProjectParamDefault?.(p.key, parseHex(hex))}
			/>
		{:else if p.kind === 'image'}
			<RegionPicker
				sheets={pickSheets}
				value={(projectDefaultOf(p.key) as string) ?? ''}
				scoped
				onSelect={(region) => onSetProjectParamDefault?.(p.key, region || undefined)}
			/>
		{:else if p.kind === 'spine'}
			{@const cur = (projectDefaultOf(p.key) as string) ?? ''}
			<select
				value={cur}
				onchange={(e) => onSetProjectParamDefault?.(p.key, e.currentTarget.value || undefined)}
			>
				<option value="">{inheritHint(p)}</option>
				{#each rigs as s (s.key)}
					<option value={s.name}>{s.name}{s.shared ? ' [shared]' : ''}</option>
				{/each}
				{#each BUILTIN_RIG_NAMES.filter((n) => !rigs.some((s) => s.name === n)) as n (n)}
					<option value={n}>{n} [coded]</option>
				{/each}
				{#if cur && !rigs.some((s) => s.name === cur) && !BUILTIN_RIG_NAMES.includes(cur)}
					<option value={cur}>{cur} (custom)</option>
				{/if}
			</select>
		{:else if p.kind === 'string' && fontParamKeys.has(p.key)}
			{@const cur = (projectDefaultOf(p.key) as string) ?? ''}
			<select
				value={cur}
				onchange={(e) => onSetProjectParamDefault?.(p.key, e.currentTarget.value || undefined)}
			>
				<option value="">{inheritHint(p)}</option>
				{#each fontList as f (f.id)}
					<option value={f.id}>{fontOptionLabel(f)}</option>
				{/each}
				{#if cur && !resolveFont(cur)}
					<option value={cur}>{cur} (custom)</option>
				{/if}
			</select>
		{:else}
			<input
				type="text"
				value={(projectDefaultOf(p.key) as string) ?? ''}
				placeholder={p.default !== undefined ? String(p.default) : 'inherit'}
				oninput={(e) => onSetProjectParamDefault?.(p.key, e.currentTarget.value || undefined)}
			/>
		{/if}
		{#if hasProjectDefault(p.key)}
			<button
				type="button"
				class="reset"
				title="Inherit the component's own default (removes this game's value)"
				onclick={() => onSetProjectParamDefault?.(p.key, undefined)}>×</button
			>
		{/if}
	</label>
{/snippet}

{#if componentMode}
	<!-- Component-level metadata (§8.4 / §8.5): declare the params the ENGINE feeds +
	     the signals it fires, by picking from the curated catalog. Metadata only —
	     no timeline/behaviour authoring in v1. Shown above any selected-node fields. -->
	<section class="cmp-vars">
		<h3>Component variables</h3>
		<p class="muted small">
			The values the engine feeds (variables) and the moments it fires (signals). These are the <strong
				>declare</strong
			> half — the game wires + supplies them.
		</p>

		<div class="vars-head">
			<h4>Variables in use</h4>
			{#if !sourceParam}
				<div class="picker-anchor" bind:this={varAnchorEl}>
					<button
						type="button"
						class="ghost-sm"
						aria-expanded={varPickerOpen}
						onclick={() => (varPickerOpen ? closeVarPicker() : (varPickerOpen = true))}
					>
						+ Add variable
					</button>
					{#if varPickerOpen}
						<!-- svelte-ignore a11y_no_static_element_interactions -->
						<div class="picker-pop" onkeydown={(e) => e.key === 'Escape' && closeVarPicker()}>
							<input
								class="picker-search"
								type="text"
								placeholder="Search values…"
								bind:value={varSearch}
							/>
							<div class="picker-scroll">
								<p class="picker-group-title">Live game values</p>
								{#if varPickerMatches.length === 0}
									<p class="muted small picker-empty">No matching values.</p>
								{:else}
									{#each varPickerMatches as m (m.entry.key)}
										<button
											type="button"
											class="picker-option"
											disabled={m.inUse}
											title={m.entry.note ?? undefined}
											onclick={() => {
												subscribeEngineValue(m.entry);
												closeVarPicker();
											}}
										>
											<span class="opt-label">{m.entry.label}</span>
											<span class="opt-kind">{m.entry.kind}</span>
											{#if m.inUse}<span class="opt-inuse">in use</span>{/if}
										</button>
									{/each}
								{/if}
								<p class="picker-group-title">Custom input</p>
								<p class="muted small picker-hint">
									Add your own input, then bind a node's field to it under
									<strong>Bind to param</strong>.
								</p>
								<div class="add-param">
									<input
										type="text"
										placeholder="name, e.g. bg"
										bind:value={newParamKey}
										onkeydown={(e) => {
											if (e.key === 'Enter') addCustomVariable();
										}}
									/>
									<select
										value={newParamKind}
										onchange={(e) =>
											(newParamKind = e.currentTarget.value as ComponentParam['kind'])}
									>
										<option value="string">string</option>
										<option value="image">image</option>
										<option value="number">number</option>
										<option value="color">color</option>
										<option value="boolean">boolean</option>
									</select>
									<button type="button" disabled={!newParamKey.trim()} onclick={addCustomVariable}
										>Add</button
									>
								</div>
							</div>
						</div>
					{/if}
				</div>
			{/if}
		</div>

		{#if sourceParam}
			<!-- Engine-fed readout: the value is bound through a `source` param (a value
			     feed picked from a closed set), NOT by adding literal bet/win/balance — so
			     the variable picker would be inert here. Show the binding instead. -->
			<p class="muted small">
				Engine-fed: this component shows the live <strong>value</strong> of its
				<strong>{sourceParam.key}</strong> — one of
				<em>{sourceParam.options?.join(' · ')}</em>. Set the default source under
				<strong>Defaults</strong>, and pick the source per placement when you drop it in a scene.
			</p>
		{:else if variableRows.length === 0}
			<p class="muted small">
				No variables yet — use <strong>+ Add variable</strong> to subscribe a live game value or create
				a custom input.
			</p>
		{:else}
			<ul class="var-rows">
				{#each variableRows as row (row.key)}
					<li class="var-row">
						<div class="var-row-head">
							<span class="var-icon" aria-hidden="true">{row.origin === 'engine' ? '◆' : '✎'}</span>
							<span class="var-name">{row.label}</span>
							<span class="var-badge" class:engine={row.origin === 'engine'}>{row.origin}</span>
							<span class="var-kind">{row.kind}</span>
							<button
								type="button"
								class="param-remove"
								title={row.origin === 'engine' ? 'Unsubscribe value' : 'Delete custom input'}
								onclick={() => removeVariable(row)}>×</button
							>
						</div>
						{#if row.origin === 'yours'}
							{@const p = customParams.find((cp) => cp.key === row.key)}
							{#if p}
								<label class="param-default">
									<span>default</span>
									{#if p.kind === 'string' && fontParamKeys.has(p.key)}
										{@const cur = typeof p.default === 'string' ? p.default : ''}
										<select
											value={cur}
											onchange={(e) =>
												onSetParamDefault?.(p.key, e.currentTarget.value || undefined)}
										>
											<option value="">(game default)</option>
											{#each fontList as f (f.id)}
												<option value={f.id}>{fontOptionLabel(f)}</option>
											{/each}
											{#if cur && !resolveFont(cur)}
												<option value={cur}>{cur} (custom)</option>
											{/if}
										</select>
									{:else if p.kind === 'number'}
										<input
											type="number"
											value={typeof p.default === 'number' ? p.default : ''}
											oninput={(e) =>
												onSetParamDefault?.(
													p.key,
													e.currentTarget.value === '' ? undefined : e.currentTarget.valueAsNumber,
												)}
										/>
									{:else if p.kind === 'color'}
										<ColorField
											value={typeof p.default === 'number' ? hexFrom(p.default) : '#ffffff'}
											oninput={(hex) => onSetParamDefault?.(p.key, parseHex(hex))}
										/>
									{:else if p.kind === 'boolean'}
										<input
											type="checkbox"
											checked={p.default === true}
											onchange={(e) => onSetParamDefault?.(p.key, e.currentTarget.checked)}
										/>
									{:else if p.kind === 'image'}
										<RegionPicker
											sheets={pickSheets}
											value={typeof p.default === 'string' ? p.default : ''}
											scoped
											onSelect={(region) => onSetParamDefault?.(p.key, region || undefined)}
										/>
									{:else if p.kind === 'spine'}
										{@const cur = typeof p.default === 'string' ? p.default : ''}
										<select
											value={cur}
											onchange={(e) =>
												onSetParamDefault?.(p.key, e.currentTarget.value || undefined)}
										>
											<option value="">(none)</option>
											{#each rigs as s (s.key)}
												<option value={s.name}>{s.name}{s.shared ? ' [shared]' : ''}</option>
											{/each}
											{#each BUILTIN_RIG_NAMES.filter((n) => !rigs.some((s) => s.name === n)) as n (n)}
												<option value={n}>{n} [coded]</option>
											{/each}
											{#if cur && !rigs.some((s) => s.name === cur) && !BUILTIN_RIG_NAMES.includes(cur)}
												<option value={cur}>{cur} (custom)</option>
											{/if}
										</select>
									{:else if p.kind === 'component'}
										{@const cur = typeof p.default === 'string' ? p.default : ''}
										<select
											value={cur}
											onchange={(e) =>
												onSetParamDefault?.(p.key, e.currentTarget.value || undefined)}
										>
											<option value="">(none)</option>
											{#each componentChoices(p) as c (c.id)}
												<option value={c.id}>{c.label}</option>
											{/each}
											{#if cur && !componentDefs.some((c) => c.id === cur)}
												<option value={cur}>{cur} (not in this project)</option>
											{/if}
										</select>
									{:else}
										<input
											type="text"
											value={typeof p.default === 'string' ? p.default : ''}
											oninput={(e) =>
												onSetParamDefault?.(p.key, e.currentTarget.value || undefined)}
										/>
									{/if}
								</label>
								<!-- Closed enum for a string param: a comma-separated list ⇒ the placed
								     instance renders this param as a dropdown (paramField's options branch).
								     Empty ⇒ free text, as today. Only for `string`-kind, non-font params. -->
								{#if p.kind === 'string' && !fontParamKeys.has(p.key)}
									<label class="param-default">
										<span>options</span>
										<input
											type="text"
											placeholder="comma,separated,values"
											value={p.options?.join(', ') ?? ''}
											oninput={(e) =>
												onSetParamOptions?.(
													p.key,
													e.currentTarget.value
														.split(',')
														.map((s) => s.trim())
														.filter(Boolean),
												)}
										/>
									</label>
								{/if}
							{/if}
						{/if}
					</li>
				{/each}
			</ul>
		{/if}

		{#if !sourceParam}
			<h4>Button images</h4>
			<button
				type="button"
				class="ghost-sm"
				onclick={() => (showButtonParamsManual = !showButtonParams)}
			>
				{showButtonParams ? 'Hide button images' : 'Show button images'}
			</button>
			{#if showButtonParams}
				<p class="muted small">
					For a button only. Tick just the interaction states you need — bind your bg sprite's
					<code>region</code> to <strong>normal</strong>, and the engine swaps it on hover / press /
					selected / down. Pick each state's art here, or override it per placement.
				</p>
				<ul class="picker">
					{#each BUTTON_STATE_PARAMS as p (p.key)}
						<li>
							<label class="pick">
								<input
									type="checkbox"
									checked={paramHas(p.key)}
									onchange={() => onToggleStateParam?.(p.key)}
								/>
								<span class="pick-label">{p.label}</span>
								<span class="pick-kind">image</span>
							</label>
							{#if paramHas(p.key)}
								<RegionPicker
									sheets={pickSheets}
									value={paramDefaultStr(p.key)}
									scoped
									onSelect={(region) => onSetParamDefault?.(p.key, region || undefined)}
								/>
							{/if}
						</li>
					{/each}
				</ul>
			{/if}
		{/if}

		<div class="vars-head">
			<h4>Inputs</h4>
			<div class="picker-anchor" bind:this={signalAnchorEl}>
				<button
					type="button"
					class="ghost-sm"
					aria-expanded={signalPickerOpen}
					onclick={() => (signalPickerOpen ? closeSignalPicker() : (signalPickerOpen = true))}
				>
					+ Add trigger
				</button>
				{#if signalPickerOpen}
					<!-- svelte-ignore a11y_no_static_element_interactions -->
					<div class="picker-pop" onkeydown={(e) => e.key === 'Escape' && closeSignalPicker()}>
						<input
							class="picker-search"
							type="text"
							placeholder="Search signals…"
							bind:value={signalSearch}
						/>
						<div class="picker-scroll">
							{#if signalPickerMatches.length === 0}
								<p class="muted small picker-empty">No matching signals.</p>
							{:else}
								{#each signalPickerGroups as g (g.group)}
									{#if g.group}<p class="picker-group-title">{g.group}</p>{/if}
									{#each g.matches as m (m.entry.key)}
										<button
											type="button"
											class="picker-option"
											disabled={m.inUse}
											title={m.entry.note ?? undefined}
											onclick={() => {
												addSignal(m.entry.key);
												closeSignalPicker();
											}}
										>
											<span class="opt-label">{m.entry.label}</span>
											{#if m.entry.note}<span class="opt-note">{m.entry.note}</span>{/if}
											{#if m.inUse}<span class="opt-inuse">in use</span>{/if}
										</button>
									{/each}
								{/each}
							{/if}
							<p class="picker-group-title">Flow cue</p>
							<p class="muted small picker-hint">
								Any name a Flow <strong>Fire Cue</strong> node broadcasts — it needs no declaring anywhere
								else.
							</p>
							<div class="add-param">
								<input
									type="text"
									placeholder="cue name, e.g. frogCheer"
									bind:value={customSignal}
									onkeydown={(e) => {
										if (e.key === 'Enter') addCustomSignal();
									}}
								/>
								<button type="button" disabled={!customSignal.trim()} onclick={addCustomSignal}
									>Add</button
								>
							</div>
						</div>
					</div>
				{/if}
			</div>
		</div>
		<p class="muted small">
			What the game can fire or set on a placed instance: a <strong>trigger</strong> is a signal (an
			engine moment, a Flow cue, a rig's complete signal) and plays timelines; a
			<strong>bool</strong> or <strong>number</strong> is read by the state machine's transitions.
		</p>
		{#if onAddInput}
			<div class="add-param">
				<input
					type="text"
					placeholder="new input, e.g. isBig"
					bind:value={newInputKey}
					onkeydown={(e) => {
						if (e.key === 'Enter') addValueInput();
					}}
				/>
				<select bind:value={newInputKind}>
					<option value="bool">bool</option>
					<option value="number">number</option>
				</select>
				<button type="button" disabled={!newInputKey.trim()} onclick={addValueInput}>Add</button>
			</div>
		{/if}
		{#if signalRows.length === 0 && valueInputRows.length === 0}
			<p class="muted small">
				No inputs yet — <strong>+ Add trigger</strong> picks a signal to fire a rig cue or a timeline
				on enter / win / big win.
			</p>
		{:else}
			<ul class="var-rows">
				{#each signalRows as s (s.key)}
					<li class="var-row">
						<div class="var-row-head">
							<span class="var-icon" aria-hidden="true">⚡</span>
							<span class="var-name" title={s.note ?? undefined}>{s.label}</span>
							<span class="opt-note"
								>trigger{#if s.scope}
									· per {s.scope}{/if}</span
							>
							{#if lockedInput(s.key)}
								<span
									class="engine-badge"
									title="The game sets this on a prop: its id and kind are locked">engine</span
								>
							{:else}
								<button
									type="button"
									class="param-remove"
									title="Rename this input everywhere it is read"
									onclick={() => onRenameInput?.(s.key)}>✎</button
								>
								<button
									type="button"
									class="param-remove"
									title="Remove input"
									onclick={() => onRemoveInput?.(s.key)}>×</button
								>
							{/if}
						</div>
					</li>
				{/each}
				{#each valueInputRows as input (input.id)}
					{@const sources = inputSourcesFor(input.kind)}
					{@const source = input.source ?? ''}
					{@const custom =
						customSourceInputs.includes(input.id) ||
						(!!source && !isListedSource(input.kind, source))}
					<li class="var-row">
						<div class="var-row-head">
							<span class="var-icon" aria-hidden="true">{input.kind === 'bool' ? '◐' : '#'}</span>
							<span class="var-name" title={input.note ?? undefined}>{input.id}</span>
							<span class="opt-note">{input.kind}</span>
							{#if lockedInput(input.id)}
								<span
									class="engine-badge"
									title="The game sets this on a prop: its id and kind are locked">engine</span
								>
							{:else}
								<button
									type="button"
									class="param-remove"
									title="Rename this input everywhere it is read"
									onclick={() => onRenameInput?.(input.id)}>✎</button
								>
								<button
									type="button"
									class="param-remove"
									title="Remove input"
									onclick={() => onRemoveInput?.(input.id)}>×</button
								>
							{/if}
						</div>
						<div class="var-row-body input-defaults">
							{#if input.kind === 'bool'}
								<label class="input-default">
									<input
										type="checkbox"
										checked={input.default === true}
										onchange={(e) => onSetInputDefault?.(input.id, e.currentTarget.checked)}
									/>
									starts on
								</label>
							{:else}
								<label class="input-default">
									default
									<input
										type="number"
										step="any"
										value={typeof input.default === 'number' ? input.default : 0}
										onchange={(e) =>
											onSetInputDefault?.(input.id, Number(e.currentTarget.value) || 0)}
									/>
								</label>
							{/if}
							<label
								class="input-default"
								title={input.kind === 'bool'
									? 'The game value this input follows in game: a Flow variable, or an engine value (1 turns it on, 0 off). None: Flow sets it.'
									: 'The game value this input follows in game: a Flow variable or an engine value. None: Flow sets it.'}
							>
								from
								<select
									class="input-source"
									value={custom ? CUSTOM_SOURCE : source}
									onchange={(e) => pickInputSource(input.id, e.currentTarget.value)}
								>
									<option value="">(none — Flow sets it)</option>
									{#if sources.variables.length}
										<optgroup label="Flow variables">
											{#each sources.variables as v (v.id)}
												<option value={`var:${v.id}`}>{v.id} ({v.type})</option>
											{/each}
										</optgroup>
									{/if}
									{#if sources.engine.length}
										<optgroup label="Engine values">
											{#each sources.engine as option (option.value)}
												<option value={option.value} title={option.note}
													>{option.label} · {option.value}</option
												>
											{/each}
										</optgroup>
									{/if}
									<option value={CUSTOM_SOURCE}>Custom…</option>
								</select>
							</label>
							{#if custom}
								<input
									class="input-source-custom"
									type="text"
									value={source}
									placeholder="engine value or var:…"
									aria-label="Custom source"
									onchange={(e) => onSetInputSource?.(input.id, e.currentTarget.value.trim())}
								/>
							{/if}
						</div>
					</li>
				{/each}
			</ul>
		{/if}
		<div class="row">
			<label class="field">
				<span>scoped by</span>
				<select
					value={scopeParam}
					onchange={(e) => setSignalScope(e.currentTarget.value, componentSignalScopeKind)}
				>
					<option value="">(none — hears every part)</option>
					{#each scopeParamChoices as p (p.key)}
						<option value={p.key}>{p.label ?? p.key}</option>
					{/each}
				</select>
			</label>
			{#if scopeParam}
				<label class="field">
					<span>as a</span>
					<select
						value={componentSignalScopeKind ?? ''}
						onchange={(e) => setSignalScope(scopeParam, e.currentTarget.value)}
					>
						{#each SIGNAL_SCOPE_KINDS as kind (kind)}
							<option value={kind}>{kind}</option>
						{/each}
					</select>
				</label>
			{/if}
		</div>
		<p class="muted small">
			The param that says which part a placement stands for, and what kind of part it is — a pot's
			<strong>meter</strong> as a meter, a jackpot tile's source as a tier. A placement then hears
			only its own part's signals of that kind (<em>per meter</em> above): put the component on the
			red pot and a cue on <strong>Pot — activate</strong> plays when the red pot activates. Signals about
			another kind of part (a jackpot tier's win) or no part (Win, Feature — enter) still reach it.
		</p>
		{#if componentDraft && onRenameEvent && onRemoveEvent && onAddEvent}
			<EditorEvents
				def={componentDraft}
				readOnly={componentReadOnly}
				onChanged={() => onDirty?.()}
				onRename={onRenameEvent}
				onRemove={onRemoveEvent}
				onAdd={onAddEvent}
			/>
		{/if}
	</section>

	{#if componentDraft}
		<EditorPropCard
			def={componentDraft}
			version={draftVersion}
			readOnly={componentReadOnly}
			onChanged={() => onDirty?.()}
		/>
	{/if}

	{#if projectLabel}
		<!-- §13.3 per-project component DEFAULTS: this game's values for the OPEN def, stored in a
		     sidecar (`editor/<project>/component-defaults/<id>.json`) instead of forking a SHARED
		     def. A key PRESENT in the map overrides the def's own default for this project only; a
		     key ABSENT inherits it — so `×` must DELETE the key, never write an empty value. -->
		<section class="cmp-defaults">
			<div class="vars-head">
				<h3>This game's defaults</h3>
				{#if projectDefaultsActions}{@render projectDefaultsActions()}{/if}
			</div>
			<p class="muted small">
				Applies to <strong>{projectLabel}</strong> only — every placement in this game inherits
				these, other games keep the component's own defaults, and a placed instance can still
				override any of them. Leave a field on <em>inherit</em> to follow the component.
			</p>

			{#if projectDefaultParams.length === 0}
				<p class="muted small">
					This component declares no settable params — add one under
					<strong>Variables in use</strong> and its value for this game appears here.
				</p>
			{:else}
				{#each projectDefaultUngrouped as p (p.key)}
					<div class="row">{@render projectDefaultField(p)}</div>
				{/each}
				{#each projectDefaultGroups as [groupName, groupParams] (groupName)}
					{@const groupKey = `defaults:${groupName}`}
					<details
						class="param-group"
						open={isParamGroupOpen(groupKey)}
						ontoggle={(e) => setParamGroupOpen(groupKey, e.currentTarget.open)}
					>
						<summary>{groupName}</summary>
						{#each groupParams as p (p.key)}
							<div class="row">{@render projectDefaultField(p)}</div>
						{/each}
					</details>
				{/each}
			{/if}
		</section>
	{/if}
{/if}

{#if !node}
	{#if !componentMode}
		<p class="muted">Select a node to edit its properties.</p>
	{/if}
{:else}
	{@const t = resolveTransform(node, layoutType)}
	{@const o = node.overrides?.[layoutType]}
	{@const keying = keyingFor(node.id)}
	<div class="head">
		<div class="title">
			{#if node.kind === 'componentInstance'}
				<strong>{instanceComponent?.name ?? node.componentId}</strong>
				<span class="kind">{node.kind}</span>
				{#if node.label}<span class="kind role">· {node.label}</span>{/if}
			{:else}
				<strong>{node.label ?? node.id}</strong>
				<span class="kind">{readoutTextParams.length > 0 ? 'text · coded' : node.kind}</span>
			{/if}
			{#if node.locked}<span class="kind locked">locked</span>{/if}
		</div>
		{#if node.kind === 'sprite' && node.region}
			<div class="ctx">
				Region <strong>{node.region}</strong> of <code>{node.assetKey.split('/').pop()}</code>
			</div>
			{#if node.assetKey}
				<a
					class="ghost-sm atlas-link"
					href={resolve(
						`/atlas?atlas=${encodeURIComponent(
							node.assetKey.split('/').pop() ?? '',
						)}&region=${encodeURIComponent(node.region)}`,
					)}
					target="_blank"
					rel="noopener"
					title="Open the Invisible Atlas Maker on this sprite's atlas (falls back to the Sheet Maker's Import browser if that atlas has no Atlas Maker recipe)"
				>
					🧩 Open in Atlas Maker
				</a>
			{/if}
		{/if}
		<div class="ctx" class:override={isOverrideMode}>
			{#if isOverrideMode}
				Override: <strong>{layoutType}</strong>
			{:else}
				<span
					title={'These are the BASE values, shared by every layout. ' +
						'“' +
						layoutType +
						' view” is the layout you’re currently viewing — switch the layout tab to add ' +
						'per-layout tweaks, which are stored as an Override.'}
				>
					Base values · <strong>{layoutType}</strong> view
				</span>
			{/if}
		</div>
		{#if isOverrideMode}
			<button
				class="ghost-sm danger"
				disabled={!o}
				onclick={() => resetAllOverrides(node)}
				title="Clear all override fields for this layoutType"
			>
				Reset overrides
			</button>
		{/if}
		{#if !componentMode && node.kind === 'container'}
			<button
				class="ghost-sm"
				onclick={() => onEditAsComponent?.(node as ContainerNode)}
				title="Save this container's sub-tree as a reusable component and edit it in place on the Components side"
			>
				◇ Edit as component
			</button>
		{/if}
		{#if lightPieces.length > 1}
			<button
				class="ghost-sm"
				onclick={setLightOrder}
				title={`Set each piece's "${POT_PIECE_LIGHT_PARAM}" from its height: the lowest lights first, the highest at a full pot (${lightPieces.length} pieces)`}
			>
				🔥 Light order: bottom → top
			</button>
		{/if}
		{#if !componentMode && onConvertToReelGrid && node.kind === 'container' && (node.slotId === 'reelGrid' || node.bind?.component === 'ReelGrid')}
			<button
				class="ghost-sm"
				onclick={() => onConvertToReelGrid?.(node.id)}
				title="Replace this board mount-anchor with a parametric reel grid (editable reels / rows / cell size / padding; drives the in-game board position + cell size)"
			>
				⊞ Convert to parametric grid
			</button>
		{/if}
		{#if !componentMode && onConvertToParametricButton && node.kind === 'container' && isHudButtonBind(node.bind?.component)}
			<button
				class="ghost-sm"
				onclick={() => onConvertToParametricButton?.(node.id)}
				title="Replace this coded HUD button with an editable parametric button (action + icon + style) at the same position; reversible by reseeding"
			>
				⊞ Convert to parametric button
			</button>
		{/if}
	</div>

	{#if componentMode && componentDraft}
		<EditorListeners
			{node}
			def={componentDraft}
			reserved={componentReservedIds}
			readOnly={componentReadOnly}
			onChanged={() => onDirty?.()}
		/>
	{/if}

	{#if componentMode && componentDraft?.prop}
		<EditorPropNode
			def={componentDraft}
			{node}
			version={draftVersion}
			readOnly={componentReadOnly}
			onChanged={() => onDirty?.()}
		/>
	{/if}

	{#if node.kind === 'componentInstance'}
		<section>
			<h3>Component instance</h3>
			<button
				class="ghost-sm"
				onclick={() => onOpenComponentEditor?.(node.componentId)}
				title="Edit this component's definition in place — its layout, params and signals (or double-click it on the stage). Esc comes back."
			>
				◇ Edit component in place
			</button>
			{#if onShowInFlow}
				<button
					class="ghost-sm"
					onclick={() => onShowInFlow?.(node.id)}
					title="Open Invisible Flow on this placement: the node that names it, or its entry in the Components palette (a right-click on the stage offers it too). Needs a name."
					disabled={!node.label?.trim()}
				>
					↗ Show in Flow
				</button>
			{/if}
			{#if componentDefs.length > 0}
				<!-- Swap the component this placement draws — a Pot Meter for the project's own Pot copy,
				     a bar's tile for the project's Jackpot Tile (Phase 12c) — keeping its position and
				     params. -->
				<div class="row">
					<label
						class="field wide"
						title="The component this placement draws. Switching keeps its position and its param values; params the new component doesn't declare are ignored."
					>
						<span>component</span>
						<select
							value={node.componentId}
							onchange={(e) => {
								if (node.kind !== 'componentInstance') return;
								node.componentId = e.currentTarget.value;
								markDirty();
							}}
						>
							{#if !componentDefs.some((c) => c.id === node.componentId)}
								<option value={node.componentId}>{node.componentId} (missing)</option>
							{/if}
							{#each componentDefs as c (c.id)}
								<option value={c.id}>{c.name}</option>
							{/each}
						</select>
					</label>
				</div>
			{/if}
			{#if instanceComponent}
				<p class="muted small">
					<strong>{instanceComponent.name}</strong> · {instanceComponent.scope} · v{instanceComponent.version}
				</p>
				{#snippet paramField(p: ComponentParam)}
					<label class="field wide">
						<span
							>{p.label ?? `${p.key} (${p.kind})`}{#if p.help}
								<InfoTip alignEnd>{p.help}</InfoTip>{/if}</span
						>
						{#if p.key === 'action'}
							<!-- `action` ALWAYS renders from the LIVE catalog + labels, never the
							param's baked `options`. A pinned button def snapshots
							`options: ENGINE_ACTION_CATALOG` at save time, so an older pin would
							otherwise freeze the dropdown to a stale list (and skip the labels). -->
							<select
								value={(instanceParamValue(node, p.key) as string) ?? ''}
								onchange={(e) => onSetInstanceParam?.(p.key, e.currentTarget.value || undefined)}
							>
								<option value="">(inherit default)</option>
								{#each actionOptions(instanceParamValue(node, p.key)) as a (a)}
									<option value={a}>{ENGINE_ACTION_LABELS[a] ?? a}</option>
								{/each}
							</select>
						{:else if p.options && p.options.length > 0}
							<select
								value={(instanceParamValue(node, p.key) as string) ?? ''}
								onchange={(e) => onSetInstanceParam?.(p.key, e.currentTarget.value || undefined)}
							>
								<option value="">(inherit default)</option>
								{#each paramOptions(p, instanceParamValue(node, p.key), screenSources) as opt (opt)}
									<option value={opt}>{optionLabel(p, opt)}</option>
								{/each}
							</select>
						{:else if p.kind === 'boolean'}
							<!-- An UNSET param shows its DEFAULT, like every other kind in this panel
							     (selects show "(default: x)", texts placeholder it). Reading the raw value
							     drew a default-TRUE param unchecked while the runtime used true
							     (`booleanParam(k) ?? prop`) — the panel stating the opposite of the game. -->
							<input
								type="checkbox"
								checked={instanceParamEffective(node, p) === true}
								onchange={(e) => onSetInstanceParam?.(p.key, e.currentTarget.checked)}
							/>
						{:else if p.kind === 'number'}
							<input
								type="number"
								value={(instanceParamValue(node, p.key) as number) ?? ''}
								placeholder={typeof p.default === 'number' ? String(p.default) : ''}
								oninput={(e) =>
									onSetInstanceParam?.(
										p.key,
										e.currentTarget.value === '' ? undefined : e.currentTarget.valueAsNumber,
									)}
							/>
						{:else if p.kind === 'color'}
							<span class="color-cell">
								<ColorField
									value={typeof instanceParamValue(node, p.key) === 'number'
										? hexFrom(instanceParamValue(node, p.key) as number)
										: '#ffffff'}
									oninput={(hex) => onSetInstanceParam?.(p.key, parseHex(hex))}
								/>
								{#if instanceParamValue(node, p.key) !== undefined}
									<button
										type="button"
										class="reset"
										title="Inherit default"
										onclick={() => onSetInstanceParam?.(p.key, undefined)}>×</button
									>
								{/if}
							</span>
						{:else if p.kind === 'image'}
							<RegionPicker
								sheets={pickSheets}
								value={(instanceParamValue(node, p.key) as string) ?? ''}
								scoped
								placeholder={typeof p.default === 'string' && p.default
									? `(default: ${p.default})`
									: undefined}
								onSelect={(region) => onSetInstanceParam?.(p.key, region || undefined)}
							/>
						{:else if p.kind === 'spine'}
							{@const cur = (instanceParamValue(node, p.key) as string) ?? ''}
							<select
								value={cur}
								onfocusin={() => onPreviewRig?.(rigParamPreview(p, cur))}
								onchange={(e) => {
									onSetInstanceParam?.(p.key, e.currentTarget.value || undefined);
									onPreviewRig?.(rigParamPreview(p, e.currentTarget.value));
								}}
							>
								<option value=""
									>{typeof p.default === 'string' && p.default
										? `(default: ${p.default})`
										: '(inherit default)'}</option
								>
								{#each rigs as s (s.key)}
									<option value={s.name}>{s.name}{s.shared ? ' [shared]' : ''}</option>
								{/each}
								<!-- Engine-shipped coded bundles (the builtin components' defaults). Listed so a
								     coded default is a real, pickable option — not a mystery free-text value. A
								     project rig of the same name wins (dropped from this list to avoid a dupe). -->
								{#each BUILTIN_RIG_NAMES.filter((n) => !rigs.some((s) => s.name === n)) as n (n)}
									<option value={n}>{n} [coded]</option>
								{/each}
								{#if cur && !rigs.some((s) => s.name === cur) && !BUILTIN_RIG_NAMES.includes(cur)}
									<option value={cur}>{cur} (custom)</option>
								{/if}
							</select>
						{:else if p.kind === 'spineAnimation' || p.kind === 'spineSlot' || p.kind === 'spineBone'}
							{@const cur = (instanceParamValue(node, p.key) as string) ?? ''}
							{@const bundle = effectiveRigBundle(p)}
							{@const meta = rigMetaFor(resolveRigAssetKey(bundle))}
							{@const opts =
								p.kind === 'spineSlot'
									? meta?.slots
									: p.kind === 'spineBone'
										? meta?.bones
										: meta?.animations}
							{#if opts && opts.length > 0}
								<select
									value={cur}
									onfocusin={() => onPreviewRig?.(rigParamPreview(p, cur))}
									onchange={(e) => {
										onSetInstanceParam?.(p.key, e.currentTarget.value || undefined);
										onPreviewRig?.(rigParamPreview(p, e.currentTarget.value));
									}}
								>
									<option value=""
										>{typeof p.default === 'string' && p.default
											? `(default: ${p.default})`
											: '(inherit default)'}</option
									>
									{#each opts as o (o)}
										<option value={o}>{o}</option>
									{/each}
									{#if cur && !opts.includes(cur)}
										<option value={cur}>{cur} (custom)</option>
									{/if}
								</select>
							{:else}
								<input
									type="text"
									value={cur}
									onfocusin={() => onPreviewRig?.(rigParamPreview(p, cur))}
									placeholder={p.default !== undefined ? String(p.default) : ''}
									oninput={(e) => onSetInstanceParam?.(p.key, e.currentTarget.value)}
								/>
								{#if instanceParamValue(node, p.key) !== undefined}
									<button
										type="button"
										class="reset"
										title="Inherit default — clearing the field sets an explicit empty value"
										onclick={() => onSetInstanceParam?.(p.key, undefined)}>×</button
									>
								{/if}
							{/if}
						{:else if p.kind === 'component'}
							{@const cur = (instanceParamValue(node, p.key) as string) ?? ''}
							<select
								value={cur}
								onchange={(e) => onSetInstanceParam?.(p.key, e.currentTarget.value || undefined)}
							>
								<option value=""
									>{typeof p.default === 'string' && p.default
										? `(default: ${p.default})`
										: '(none)'}</option
								>
								{#each componentChoices(p, node.componentId) as c (c.id)}
									<option value={c.id}>{c.label}</option>
								{/each}
								{#if cur && !componentDefs.some((c) => c.id === cur)}
									<option value={cur}>{cur} (not in this project)</option>
								{/if}
							</select>
						{:else if p.kind === 'symbolState'}
							{@const cur = (instanceParamValue(node, p.key) as string) ?? ''}
							<select
								value={cur}
								onchange={(e) => onSetInstanceParam?.(p.key, e.currentTarget.value || undefined)}
							>
								<option value=""
									>{typeof p.default === 'string' && p.default
										? `(default: ${p.default})`
										: '(inherit default)'}</option
								>
								{#each offeredSymbolStates as s (s)}
									<option value={s}>{SYMBOL_STATE_LABELS[s]}</option>
								{/each}
								{#if cur && !offeredSymbolStates.some((s) => s === cur)}
									<option value={cur}>{cur} (custom)</option>
								{/if}
							</select>
						{:else if p.kind === 'string' && instanceFontParamKeys.has(p.key)}
							{@const cur = (instanceParamValue(node, p.key) as string) ?? ''}
							<select
								value={cur}
								onchange={(e) => onSetInstanceParam?.(p.key, e.currentTarget.value || undefined)}
							>
								<option value=""
									>{typeof p.default === 'string' && p.default
										? `(default: ${p.default})`
										: '(inherit default)'}</option
								>
								{#each fontList as f (f.id)}
									<option value={f.id}>{fontOptionLabel(f)}</option>
								{/each}
								{#if cur && !resolveFont(cur)}
									<option value={cur}>{cur} (custom)</option>
								{/if}
							</select>
						{:else}
							<input
								type="text"
								value={(instanceParamValue(node, p.key) as string) ?? ''}
								placeholder={p.default !== undefined ? String(p.default) : ''}
								oninput={(e) => onSetInstanceParam?.(p.key, e.currentTarget.value)}
							/>
							{#if instanceParamValue(node, p.key) !== undefined}
								<button
									type="button"
									class="reset"
									title="Inherit default — clearing the field instead sets an explicit empty value (no text)"
									onclick={() => onSetInstanceParam?.(p.key, undefined)}>×</button
								>
							{/if}
						{/if}
					</label>
				{/snippet}
				<!-- Component mode: a param of a nested instance can come from the open component
				     instead (`params.<key>` binding), so every placement of the open one sets it. -->
				{#snippet instanceParamRow(p: ComponentParam)}
					{@const parent = componentMode ? componentDraft : null}
					{@const fromParent = parent ? forwardedFrom(node, p.key) : undefined}
					{#if parent && fromParent}
						<div class="row">
							<div class="field wide">
								<span>{p.label ?? `${p.key} (${p.kind})`}</span>
								<span
									class="forwarded-from"
									title="Each placement of {parent.name} sets this through its {fromParent} param — under Component instance on a screen, or in This game's defaults."
									>⇡ from {parent.name} · {fromParent}</span
								>
								<button
									type="button"
									class="reset"
									disabled={componentReadOnly}
									title="Stop taking this from {parent.name}: this placement uses its own value again. The {fromParent} param stays on {parent.name} — remove it under Component variables if nothing else reads it."
									onclick={() => onUnlinkInstanceParam?.(p.key)}>×</button
								>
							</div>
						</div>
					{:else}
						<div class="row">
							{@render paramField(p)}
							{#if parent && onExposeInstanceParam}
								{@const linkable = linkableParentParams(parent, p)}
								<select
									class="forward-pick"
									value=""
									disabled={componentReadOnly}
									aria-label="Expose on {parent.name}, or take from one of its params"
									title="Expose on {parent.name}: each placement of {parent.name} then sets this. Or take it from one of {parent.name}'s params of the same kind."
									onchange={(e) => {
										const pick = e.currentTarget.value;
										e.currentTarget.value = '';
										if (pick === FORWARD_EXPOSE) onExposeInstanceParam?.(p.key);
										else if (pick) onLinkInstanceParam?.(p.key, pick);
									}}
								>
									<option value="">⇡</option>
									<option value={FORWARD_EXPOSE}
										>Expose on {parent.name} (new param {uniqueParentKey(parent, p.key)})</option
									>
									{#if linkable.length > 0}
										<optgroup label="Take from {parent.name}'s">
											{#each linkable as pp (pp.key)}
												<option value={pp.key}
													>{pp.label ? `${pp.label} · ${pp.key}` : pp.key}</option
												>
											{/each}
										</optgroup>
									{/if}
								</select>
							{/if}
						</div>
					{/if}
				{/snippet}
				{#if authorParams.length > 0}
					<h4 class="sub-h">Params</h4>
					{#if componentMode && componentDraft && onExposeInstanceParam}
						<p class="muted small">
							<strong>⇡</strong> beside a param exposes it on
							<strong>{componentDraft.name}</strong>: each placement of {componentDraft.name} then sets
							it, or several pieces share one of its params.
						</p>
					{/if}
					{#if isOverrideMode}
						<p class="muted small override-hint">
							Editing the <strong>{layoutType}</strong> ratio — values here are saved as a per-ratio
							override. Switch to <em>desktop</em> to change the base for all ratios; the × on a field
							clears just this ratio's override.
						</p>
					{/if}
					{#each ungroupedAuthorParams as p (p.key)}
						{@render instanceParamRow(p)}
					{/each}
					{#each authorParamGroups as [groupName, groupParams] (groupName)}
						{@const groupKey = `${instanceComponent?.id ?? ''}:${groupName}`}
						<details
							class="param-group"
							open={isParamGroupOpen(groupKey)}
							ontoggle={(e) => setParamGroupOpen(groupKey, e.currentTarget.open)}
						>
							<summary>{groupName}</summary>
							{#each groupParams as p (p.key)}
								{@render instanceParamRow(p)}
							{/each}
						</details>
					{/each}
				{:else}
					<p class="muted small">
						This component declares no author-set params (engine-provided params are fed at
						runtime).
					</p>
				{/if}
				{#if progressSkin}
					<div class="boot-art" class:boot-art-bad={!bootArt.ok}>
						<span class="boot-art-title"
							>{bootArt.ok ? '✓' : '⚠'} Loading art
							<InfoTip alignEnd
								>The game downloads every sheet the loading screen uses, whole, before this bar can
								show. Keep the bar's art on one small WebP sheet: within {BOOT_ART_MAX_SIDE} ×
								{BOOT_ART_MAX_SIDE} px and under {bootArtBytesLabel(BOOT_ART_MAX_BYTES)}.</InfoTip
							></span
						>
						{#each bootArt.sheets as sheet (sheet.key)}
							<p class="boot-art-sheet">
								<strong>{sheet.name}</strong> · {sheet.width} × {sheet.height} px{sheet.bytes !==
								undefined
									? ` · ${bootArtBytesLabel(sheet.bytes)}`
									: ''}{sheet.format ? ` · ${sheet.format}` : ''}
								<span class="boot-art-uses">{sheet.pictures.join(', ')}</span>
							</p>
							{#each sheet.problems as problem (problem)}
								<p class="muted small warn">{problem}</p>
							{/each}
						{/each}
						{#each bootArt.problems as problem (problem)}
							<p class="muted small warn">{problem}</p>
						{/each}
					</div>
					<div class="progress-preview">
						<span class="progress-preview-title"
							>Test the fill <InfoTip alignEnd
								>Fills the bar on the stage so you can check its art and percentage. It only changes
								what the editor shows: in the game the bar follows the real loading.</InfoTip
							></span
						>
						<button
							type="button"
							class="progress-preview-play"
							title={progressPreview.playing ? 'Stop' : 'Play the bar from empty to full'}
							aria-label={progressPreview.playing ? 'Stop' : 'Play the bar from empty to full'}
							onclick={toggleProgressPreviewPlay}>{progressPreview.playing ? '■' : '▶'}</button
						>
						<input
							type="range"
							min="0"
							max="100"
							step="1"
							aria-label="Loaded percentage shown on the stage"
							value={Math.round(progressPreview.share * 100)}
							oninput={(e) => setProgressPreview(e.currentTarget.valueAsNumber / 100)}
						/>
						<span class="progress-preview-value">{Math.round(progressPreview.share * 100)}%</span>
					</div>
				{/if}
				{#if instanceRigNodes.length > 0}
					<details class="param-group" open>
						<summary>Rig (this placement)</summary>
						<p class="muted small">
							Override what THIS placement's rig plays — its resting animation / loop / skin, the
							signal each cue plays on (any signal or Flow cue name) and, for an interactive button,
							the per-state animations. Leave a field on <em>(inherit)</em> (a signal blank) to keep the
							component's default, so two copies can look different.
						</p>
						{#each instanceRigNodes as sp (sp.id)}
							{@const meta = rigMetaFor(instanceRigAssetKey(sp))}
							{@const rest = instanceRigRestOf(sp.id)}
							<div class="state-anim-node">
								<h5 class="sub-h">{sp.label ?? sp.id}</h5>
								<div class="bind-grid cue-row">
									<label class="field">
										<span>resting</span>
										{#if meta?.animations?.length}
											<select
												value={rest?.defaultAnimation ?? ''}
												onchange={(e) =>
													onSetInstanceRigRest?.(sp.id, {
														defaultAnimation: e.currentTarget.value || undefined,
														...(e.currentTarget.value ? {} : { loop: undefined }),
													})}
											>
												<option value=""
													>{sp.defaultAnimation
														? `(inherit: ${sp.defaultAnimation})`
														: '(inherit)'}</option
												>
												{#each meta.animations as anim (anim)}
													<option value={anim}>{anim}</option>
												{/each}
											</select>
										{:else}
											<input
												type="text"
												placeholder={sp.defaultAnimation
													? `inherit: ${sp.defaultAnimation}`
													: 'animation name'}
												value={rest?.defaultAnimation ?? ''}
												oninput={(e) =>
													onSetInstanceRigRest?.(sp.id, {
														defaultAnimation: e.currentTarget.value || undefined,
													})}
											/>
										{/if}
									</label>
									<label class="field check">
										<input
											type="checkbox"
											checked={rest?.loop ?? false}
											disabled={!rest?.defaultAnimation}
											onchange={(e) =>
												onSetInstanceRigRest?.(sp.id, { loop: e.currentTarget.checked })}
										/>
										<span>loop</span>
									</label>
								</div>
								{#if meta?.skins?.length}
									<div class="bind-grid cue-row">
										<label class="field">
											<span>skin</span>
											<select
												value={rest?.skin ?? ''}
												onchange={(e) =>
													onSetInstanceRigRest?.(sp.id, {
														skin: e.currentTarget.value || undefined,
													})}
											>
												<option value="">{sp.skin ? `(inherit: ${sp.skin})` : '(inherit)'}</option>
												{#each meta.skins as sk (sk)}
													<option value={sk}>{sk}</option>
												{/each}
											</select>
										</label>
									</div>
								{/if}
								{#if sp.cues?.length}
									<h6 class="sub-h state-sub">Driven by signal</h6>
									{#each sp.cues as cue (cue.signal)}
										{@const ov = instanceCueSignalOf(sp.id, cue.signal)}
										<div class="bind-grid cue-row">
											<label class="field">
												<span>{cue.animation || cue.signal}</span>
												<input
													type="text"
													list={SIGNAL_SUGGESTIONS_ID}
													placeholder="inherit: {cue.signal}"
													value={ov ?? ''}
													onchange={(e) =>
														onSetInstanceCueSignal?.(sp.id, cue.signal, e.currentTarget.value)}
												/>
											</label>
										</div>
									{/each}
								{/if}
								{#if instanceInteractive}
									<h6 class="sub-h state-sub">Plays on button state</h6>
									{#each BUTTON_ANIM_STATES as st (st.key)}
										{@const ov = instanceStateAnimOf(sp.id, st.key)}
										{@const inherit = sp.stateAnimations?.[st.key]?.animation}
										<div class="bind-grid cue-row">
											<label class="field">
												<span>{st.label}</span>
												{#if meta?.animations?.length}
													<select
														value={ov?.animation ?? ''}
														onchange={(e) =>
															onSetInstanceStateAnim?.(sp.id, st.key, e.currentTarget.value)}
													>
														<option value=""
															>{inherit ? `(inherit: ${inherit})` : '(inherit)'}</option
														>
														{#each meta.animations as anim (anim)}
															<option value={anim}>{anim}</option>
														{/each}
													</select>
												{:else}
													<input
														type="text"
														placeholder={inherit ? `inherit: ${inherit}` : 'animation name'}
														value={ov?.animation ?? ''}
														oninput={(e) =>
															onSetInstanceStateAnim?.(sp.id, st.key, e.currentTarget.value)}
													/>
												{/if}
											</label>
											{#each STATE_ANIM_OPTIONS as opt (opt.key)}
												<label class="field check">
													<input
														type="checkbox"
														checked={ov?.[opt.key] ?? false}
														disabled={!ov}
														onchange={(e) =>
															onSetInstanceStateAnimOption?.(
																sp.id,
																st.key,
																opt.key,
																e.currentTarget.checked,
															)}
													/>
													<span>{opt.label}</span>
													<InfoTip>{opt.tip}</InfoTip>
												</label>
											{/each}
										</div>
									{/each}
								{/if}
							</div>
						{/each}
					</details>
				{/if}
				{#if instanceFlipbookCueNodes.length > 0}
					<details class="param-group" open>
						<summary>Flipbook (this placement)</summary>
						<p class="muted small">
							Drive THIS placement's flipbook cues from different signals than the component named —
							so two copies of one component can react to different moments. Any signal or Flow cue
							name works; leave a row blank to keep the component's own signal.
						</p>
						{#each instanceFlipbookCueNodes as fb (fb.id)}
							<div class="state-anim-node">
								<h5 class="sub-h">{fb.label ?? fb.id}</h5>
								<h6 class="sub-h state-sub">Driven by signal</h6>
								{#each fb.cues ?? [] as cue (cue.signal)}
									{@const ov = instanceCueSignalOf(fb.id, cue.signal)}
									<div class="bind-grid cue-row">
										<label class="field">
											<!-- The clip the cue swaps to names the row, exactly as the animation
											     names a rig's; the signal itself is the fallback when it is blank. -->
											<span>{cue.clipId || cue.signal}</span>
											<input
												type="text"
												list={SIGNAL_SUGGESTIONS_ID}
												placeholder="inherit: {cue.signal}"
												value={ov ?? ''}
												onchange={(e) =>
													onSetInstanceCueSignal?.(fb.id, cue.signal, e.currentTarget.value)}
											/>
										</label>
									</div>
								{/each}
							</div>
						{/each}
					</details>
				{/if}
				{#if engineBindingParams.length > 0}
					<details class="param-group" open={Boolean(node.params?.action)}>
						<summary>Engine bindings</summary>
						<p class="muted small">
							Make this instance clickable (Action), regardless of what its component declares. The
							game registers the matching handler; an unregistered name simply does nothing. Blank
							by default.
						</p>
						{#each engineBindingParams as p (p.key)}
							<div class="row">{@render paramField(p)}</div>
						{/each}
					</details>
				{/if}
				{#if isOverlayInstance}
					<details
						class="param-group"
						open={instanceParamEffective(node, TAP_TO_CONTINUE_PARAMS[0]) === true}
					>
						<summary>Tap to continue</summary>
						<p class="muted small">
							Let a tap anywhere (or Space) dismiss this overlay — completes the active flow screen
							and, with a signal set, fires that signal's transition. Off by default. Set a dim
							opacity above 0 to draw a full-screen dim behind the tap (colour + opacity); hide the
							prompt to draw your own continue graphic.
						</p>
						{#each TAP_TO_CONTINUE_PARAMS as p (p.key)}
							<div class="row">{@render paramField(p)}</div>
						{/each}
					</details>
					<details
						class="param-group"
						open={instanceParamEffective(node, COMPLETE_ON_LOADED_PARAMS[0]) === true}
					>
						<summary>On loaded</summary>
						<p class="muted small">
							Advance the flow the moment boot asset-loading finishes — completes the active flow
							screen (and, with a signal set, fires that signal's transition), no tap needed. Off by
							default: a Loading Bar seeds only Tap to continue, so a held splash waits for the
							player's tap. Tick this for a splash that dismisses itself.
						</p>
						{#each COMPLETE_ON_LOADED_PARAMS as p (p.key)}
							<div class="row">{@render paramField(p)}</div>
						{/each}
					</details>
				{/if}
			{:else}
				<p class="muted small">
					Component <code>{node.componentId}</code> not found in this project. It renders as a placeholder.
				</p>
			{/if}
		</section>
	{/if}

	{#if templateMode}
		<section class="slot-section">
			<h3>Slot</h3>
			<div class="row">
				<label class="field wide">
					<span>fills slot</span>
					<select
						value={node.slotId ?? ''}
						onchange={(e) => setSlotId(node, e.currentTarget.value)}
					>
						<option value="">— none (free scenery) —</option>
						{#each sceneSlots as s (s.slotId)}
							<option value={s.slotId}>{s.name} ({s.kind})</option>
						{/each}
						{#if node.slotId && !sceneSlots.some((s) => s.slotId === node.slotId)}
							<option value={node.slotId}>{node.slotId} (other scene)</option>
						{/if}
					</select>
				</label>
			</div>
			{#if node.slotId}
				<div class="row">
					<label class="field check">
						<input
							type="checkbox"
							checked={slotMeta[node.slotId]?.required ?? false}
							onchange={(e) => onSlotRequiredChange?.(node.slotId!, e.currentTarget.checked)}
						/>
						<span>required</span>
					</label>
				</div>
				<p class="slot-hint">
					{node.bind || node.kind === 'container' ? 'mount' : node.kind} slot
				</p>
			{:else}
				<p class="slot-hint">Untagged — free scenery, not part of the template.</p>
			{/if}
		</section>
	{/if}

	<section>
		<h3>Reveal</h3>
		<div class="row">
			<label class="field wide">
				<span>hidden until signal</span>
				<input
					type="text"
					list={SIGNAL_SUGGESTIONS_ID}
					placeholder="e.g. introDone (blank = always shown)"
					value={node.hiddenUntilSignal ?? ''}
					oninput={(e) => setHiddenUntilSignal(node, e.currentTarget.value)}
				/>
			</label>
		</div>
		<p class="muted small">
			Keep this node hidden until the named signal fires for the instance — e.g. a sibling rig's
			<strong>fire signal on complete</strong>, so the amount / tap appears only after the intro
			plays. Only inside a component instance. Blank ⇒ always shown.
		</p>
	</section>

	{#if slotHostRig || node.rigSlot}
		{@const hostSlots = rigMetaFor(slotHostRig?.assetKey)?.slots ?? []}
		<section>
			<h3>
				Follow a rig
				<InfoTip
					>Draw this node inside a slot of <strong>{slotHostRig?.label ?? 'the rig'}</strong>, the
					first rig in the same group, so the rig's animation moves, turns, scales and fades it. Its
					own position, scale and rotation then count from the slot's bone. It shows only while the
					slot has an attachment. The stage keeps drawing it where it stands: check the result in
					Live.</InfoTip
				>
			</h3>
			<div class="row">
				<label class="field wide">
					<span>slot</span>
					{#if hostSlots.length}
						<select
							value={node.rigSlot ?? ''}
							onchange={(e) => setRigSlot(node, e.currentTarget.value)}
						>
							<option value="">— off (drawn in place) —</option>
							{#if node.rigSlot && !hostSlots.includes(node.rigSlot)}
								<option value={node.rigSlot}>{node.rigSlot} (missing)</option>
							{/if}
							{#each hostSlots as slot (slot)}
								<option value={slot}>{slot}</option>
							{/each}
						</select>
					{:else}
						<input
							type="text"
							placeholder="slot name (blank = drawn in place)"
							value={node.rigSlot ?? ''}
							oninput={(e) => setRigSlot(node, e.currentTarget.value)}
						/>
					{/if}
				</label>
			</div>
			{#if node.rigSlot && !slotHostRig}
				<p class="muted small">No rig in this group: the node is drawn in place.</p>
			{/if}
		</section>
	{/if}

	{#if keying}
		<section class="animate-keys">
			<h3>Animate <small>keys at {keying.time.toFixed(2)}s</small></h3>
			{#if keying.message}
				<p class="muted small">{keying.message}</p>
			{:else}
				{@const pose = designPose(t)}
				{#each keying.fields as f (f.channel)}
					{@const shown = shownKeyValue(f, pose)}
					<div class="row">
						<label class="field wide keyfield" title={f.note}>
							<span>{f.label}</span>
							{#if f.kind === 'node' && f.channel === 'tint'}
								<ColorField
									value={hexFrom(shown)}
									onchange={(hex) => keying.key('tint', parseInt(hex.slice(1), 16) || 0)}
								/>
							{:else if f.bool}
								<input
									type="checkbox"
									checked={f.value >= 0.5}
									onchange={(e) => keying.key(f.channel, e.currentTarget.checked ? 1 : 0)}
								/>
							{:else}
								<input
									type="number"
									step={f.channel === 'x' || f.channel === 'y' || f.channel === 'rotation'
										? 1
										: f.kind === 'fx'
											? 'any'
											: 0.05}
									min={f.min}
									max={f.max}
									value={fmtKey(shown)}
									onchange={(e) => keyTyped(keying, f, pose, e.currentTarget)}
								/>
							{/if}
							<button
								type="button"
								class="keybtn"
								class:animated={f.state === 'animated'}
								class:at={f.state === 'key'}
								title={`${f.label}: ${KEY_STATE_TITLE[f.state]} (${keying.time.toFixed(2)}s)`}
								aria-label={`Key ${f.label}`}
								onclick={(e) => {
									e.preventDefault();
									keying.key(f.channel);
								}}
							></button>
						</label>
					</div>
				{/each}
				<p class="muted small">
					Shows the animated value; typing one keys it. Keys are relative to the Design pose
					(Transform below), so x / y / rotation offset it and scale / alpha multiply it.
				</p>
			{/if}
		</section>
	{/if}

	<section>
		<h3>
			Transform{#if keying}<small> · Design pose</small>{/if}
		</h3>

		<div class="row">
			<label class="field">
				<span>x</span>
				<input
					type="number"
					step="1"
					value={t.x}
					oninput={(e) => setNumber(node, 'x', e.currentTarget.valueAsNumber)}
				/>
				{#if isOverrideMode && hasOverrideKey(node, 'x')}
					<span class="ovdot" title="Overridden"></span>
					<button class="reset" onclick={() => clearOverrideKey(node, 'x')}>×</button>
				{/if}
			</label>
			<label class="field">
				<span>y</span>
				<input
					type="number"
					step="1"
					value={t.y}
					oninput={(e) => setNumber(node, 'y', e.currentTarget.valueAsNumber)}
				/>
				{#if isOverrideMode && hasOverrideKey(node, 'y')}
					<span class="ovdot" title="Overridden"></span>
					<button class="reset" onclick={() => clearOverrideKey(node, 'y')}>×</button>
				{/if}
			</label>
		</div>

		<div class="row">
			<label class="field">
				<span>scale.x</span>
				<input
					type="number"
					step="0.1"
					value={t.scale?.x ?? 1}
					oninput={(e) => setScale(node, 'x', e.currentTarget.valueAsNumber)}
				/>
				{#if isOverrideMode && hasOverrideKey(node, 'scale')}
					<span class="ovdot" title="Overridden"></span>
					<button class="reset" onclick={() => clearOverrideKey(node, 'scale')}>×</button>
				{/if}
			</label>
			<label class="field">
				<span>scale.y</span>
				<input
					type="number"
					step="0.1"
					value={t.scale?.y ?? 1}
					oninput={(e) => setScale(node, 'y', e.currentTarget.valueAsNumber)}
				/>
			</label>
		</div>

		{#if node.kind !== 'tilemap'}
			<div class="row">
				<label class="field wide">
					<span>rotation (°)</span>
					<input
						type="number"
						step="1"
						value={rad2deg(t.rotation)}
						oninput={(e) => setNumber(node, 'rotation', deg2rad(e.currentTarget.valueAsNumber))}
					/>
					{#if isOverrideMode && hasOverrideKey(node, 'rotation')}
						<span class="ovdot" title="Overridden"></span>
						<button class="reset" onclick={() => clearOverrideKey(node, 'rotation')}>×</button>
					{/if}
				</label>
			</div>
		{/if}

		{#if node.kind === 'spine'}
			<!-- The game places a rig by its skeleton origin and never reads its anchor. -->
			<p class="muted small">
				A rig is placed by its origin (the ⊕ on the canvas). To move the origin, use ⊕ Centre origin
				in the Rigger.
			</p>
		{:else if node.kind === 'spawnLayer'}
			<!-- The game draws each spawn at its place in the layer's space; the layer has no anchor. -->
			<p class="muted small">
				A spawn layer is placed by its origin: a spawn's x / y (or cell 0, 0) is measured from it.
			</p>
		{:else if node.kind === 'path'}
			<!-- `scenePaths` places the points from the node's origin; a path has no anchor. -->
			<p class="muted small">
				A path is placed by its origin: its points are measured from it. Scale and rotation turn the
				whole path in the game too.
			</p>
		{:else if node.kind === 'tilemap'}
			<!-- `Tilemap` draws every tile from the node's top-left; it has no anchor or rotation. -->
			<p class="muted small">
				A tilemap is placed by its top-left corner. Scale sizes its tiles in the game too; it does
				not rotate.
			</p>
		{:else}
			<div class="row">
				<label class="field">
					<span>anchor.x</span>
					<input
						type="number"
						step="0.1"
						value={t.anchor?.x ?? 0.5}
						oninput={(e) => setAnchor(node, 'x', e.currentTarget.valueAsNumber)}
					/>
					{#if isOverrideMode && hasOverrideKey(node, 'anchor')}
						<span class="ovdot" title="Overridden"></span>
						<button class="reset" onclick={() => clearOverrideKey(node, 'anchor')}>×</button>
					{/if}
				</label>
				<label class="field">
					<span>anchor.y</span>
					<input
						type="number"
						step="0.1"
						value={t.anchor?.y ?? 0.5}
						oninput={(e) => setAnchor(node, 'y', e.currentTarget.valueAsNumber)}
					/>
				</label>
			</div>
		{/if}

		<div class="row">
			<label class="field">
				<span>alpha</span>
				<input
					type="number"
					step="0.05"
					min="0"
					max="1"
					value={t.alpha ?? 1}
					oninput={(e) => setNumber(node, 'alpha', e.currentTarget.valueAsNumber)}
				/>
				{#if isOverrideMode && hasOverrideKey(node, 'alpha')}
					<span class="ovdot" title="Overridden"></span>
					<button class="reset" onclick={() => clearOverrideKey(node, 'alpha')}>×</button>
				{/if}
			</label>
			<label class="field">
				<span>zIndex</span>
				<input
					type="number"
					step="1"
					value={t.zIndex ?? 0}
					oninput={(e) => setNumber(node, 'zIndex', e.currentTarget.valueAsNumber)}
				/>
				{#if isOverrideMode && hasOverrideKey(node, 'zIndex')}
					<span class="ovdot" title="Overridden"></span>
					<button class="reset" onclick={() => clearOverrideKey(node, 'zIndex')}>×</button>
				{/if}
			</label>
		</div>

		{#if supportsBlend(node)}
			<!-- Photoshop-style blend: how this item's pixels combine with the art beneath it,
			     instead of covering it. The canvas previews it exactly — `add`/`screen` lift the
			     backdrop, `multiply` darkens it — because each blended item composites on its own
			     layer, the same as the game's PixiJS blend. -->
			<div class="row">
				<label class="field wide">
					<span>blend</span>
					<select
						value={t.blendMode ?? 'normal'}
						onchange={(e) => setBlendMode(node, e.currentTarget.value)}
					>
						{#each BLEND_MODES as mode (mode)}
							<option value={mode}>{BLEND_MODE_LABELS[mode]}</option>
						{/each}
					</select>
					{#if isOverrideMode && hasOverrideKey(node, 'blendMode')}
						<span class="ovdot" title="Overridden"></span>
						<button class="reset" onclick={() => clearOverrideKey(node, 'blendMode')}>×</button>
					{/if}
				</label>
			</div>
		{/if}

		<div class="row">
			<label class="field check">
				<input
					type="checkbox"
					checked={t.visible}
					onchange={(e) =>
						isOverrideMode
							? setBool(node, 'visible', e.currentTarget.checked)
							: setVisibleFor(node, layoutType, e.currentTarget.checked)}
				/>
				<span>visible</span>
				{#if isOverrideMode && hasOverrideKey(node, 'visible')}
					<span class="ovdot" title="Overridden"></span>
					<button class="reset" onclick={() => clearOverrideKey(node, 'visible')}>×</button>
				{/if}
			</label>
		</div>

		<!-- Per-node layout gate (BaseNode.visibleFor): show this node only on the ticked
		     layouts. All ticked (or none) = visible everywhere — a base-node gate, distinct
		     from the per-layout `visible` override above. -->
		<div class="field wide">
			<span class="sub-label">shows on layouts</span>
			<div class="row visible-for">
				{#each LAYOUT_TYPES as lt (lt)}
					<label class="field check">
						<input
							type="checkbox"
							checked={visibleForOn(node, lt)}
							onchange={(e) => setVisibleFor(node, lt, e.currentTarget.checked)}
						/>
						<span>{lt}</span>
					</label>
				{/each}
			</div>
		</div>

		<!-- Window-edge anchor (BaseNode.screenAnchor) — only meaningful for canvas-space
		     scenes, where x/y become an offset from `screenAnchor × canvasSize` (0 = top/left,
		     0.5 = centre, 1 = bottom/right). Ignored for game/standard/background scenes. -->
		{#if sceneSpace === 'canvas'}
			<div class="row">
				<label class="field">
					<span>screen anchor x</span>
					<input
						type="number"
						step="0.5"
						min="0"
						max="1"
						value={screenAnchorValue(node, 'x')}
						oninput={(e) => setScreenAnchor(node, 'x', e.currentTarget.valueAsNumber)}
					/>
				</label>
				<label class="field">
					<span>screen anchor y</span>
					<input
						type="number"
						step="0.5"
						min="0"
						max="1"
						value={screenAnchorValue(node, 'y')}
						oninput={(e) => setScreenAnchor(node, 'y', e.currentTarget.valueAsNumber)}
					/>
				</label>
			</div>
			<div class="row anchor-presets">
				<span class="sub-label">anchor x</span>
				<button type="button" class="ghost-sm" onclick={() => setScreenAnchor(node, 'x', 0)}>
					left
				</button>
				<button type="button" class="ghost-sm" onclick={() => setScreenAnchor(node, 'x', 0.5)}>
					centre
				</button>
				<button type="button" class="ghost-sm" onclick={() => setScreenAnchor(node, 'x', 1)}>
					right
				</button>
				<span class="sub-label">anchor y</span>
				<button type="button" class="ghost-sm" onclick={() => setScreenAnchor(node, 'y', 0)}>
					top
				</button>
				<button type="button" class="ghost-sm" onclick={() => setScreenAnchor(node, 'y', 0.5)}>
					centre
				</button>
				<button type="button" class="ghost-sm" onclick={() => setScreenAnchor(node, 'y', 1)}>
					bottom
				</button>
			</div>
		{/if}
		{#if parallaxLayer}
			<EditorParallax {node} onChange={markDirty} />
		{/if}
	</section>

	{#if canCoverFit}
		<section class="bg-section">
			<h3>Fill</h3>
			<label class="field check">
				<input
					type="checkbox"
					checked={coverFitOn}
					onchange={(e) => setCoverFitFlag(node, e.currentTarget.checked)}
				/>
				<span>Cover / full-screen fill</span>
			</label>
			<p class="muted small">
				Aspect-preserving fill of the game window, like a background — but this screen stays
				flow-gated (shown/hidden by the flow), never always-on. Tune the fill below.
			</p>
		</section>
	{/if}

	{#if windowFillFrame}
		<section class="bg-section">
			<h3>Fill</h3>
			<label class="field check">
				<input
					type="checkbox"
					checked={!isPlacedInstance(node)}
					onchange={(e) => setFillsWindow(node, e.currentTarget.checked)}
				/>
				<span>Fill the window</span>
				<InfoTip
					>On: the component stretches over the whole game window and cannot be moved. Off: put it
					anywhere on this screen, at its own size, and set each device layout's position on its
					tab. Applies to every device layout.</InfoTip
				>
			</label>
		</section>
	{/if}

	{#if isBackgroundCover}
		<section class="bg-section">
			<h3>Background</h3>
			<p class="muted small">
				Full-bleed cover of the game window. Edit the cover here — it stays non-draggable.
			</p>
			<div class="row">
				<label class="field">
					<span>cover scale</span>
					<input
						type="number"
						step="0.05"
						min="0.1"
						max="4"
						value={coverScaleValue}
						oninput={(e) => setCoverScale(node, e.currentTarget.valueAsNumber)}
					/>
					{#if isOverrideMode && hasOverrideKey(node, 'coverScale')}
						<span class="ovdot" title="Overridden"></span>
						<button class="reset" onclick={() => clearOverrideKey(node, 'coverScale')}>×</button>
					{/if}
				</label>
				<label class="field">
					<span>fit</span>
					<select
						value={coverFitValue}
						onchange={(e) => setCoverFit(node, e.currentTarget.value as CoverFit)}
					>
						<option value="cover">cover (fill, may crop)</option>
						<option value="contain">contain (fit inside)</option>
						<option value="width">fit width — X (may crop/gap Y)</option>
						<option value="height">fit height — Y (may crop/gap X)</option>
					</select>
					{#if isOverrideMode && hasOverrideKey(node, 'fit')}
						<span class="ovdot" title="Overridden"></span>
						<button class="reset" onclick={() => clearOverrideKey(node, 'fit')}>×</button>
					{/if}
				</label>
			</div>
			<p class="muted small">
				<strong>cover</strong> / <strong>contain</strong> choose the axis by ratio;
				<strong>fit width</strong> / <strong>fit height</strong> pin the fit to that one axis
				whatever the window ratio. Cover scale is a uniform zoom on the fit —
				<strong>1</strong> = exact edge-to-edge. Both are per-screen-layout: switch the ratio tab
				above and set them there to override just that layout.
				{#if usesPreviewArtFit}Base fit is stored on the preview art.{/if}
			</p>
			<div class="row">
				<label class="field">
					<span>align x</span>
					<input
						type="number"
						step="0.1"
						value={coverAnchorValue?.x ?? 0.5}
						oninput={(e) => setAnchor(node, 'x', e.currentTarget.valueAsNumber)}
					/>
					{#if isOverrideMode && hasOverrideKey(node, 'anchor')}
						<span class="ovdot" title="Overridden"></span>
						<button class="reset" onclick={() => clearOverrideKey(node, 'anchor')}>×</button>
					{/if}
				</label>
				<label class="field">
					<span>align y</span>
					<input
						type="number"
						step="0.1"
						value={coverAnchorValue?.y ?? 0.5}
						oninput={(e) => setAnchor(node, 'y', e.currentTarget.valueAsNumber)}
					/>
					{#if isOverrideMode && hasOverrideKey(node, 'anchor')}
						<span class="ovdot" title="Overridden"></span>
						<button class="reset" onclick={() => clearOverrideKey(node, 'anchor')}>×</button>
					{/if}
				</label>
			</div>
			<p class="muted small">
				Where the fitted art sits in the window: <strong>0.5</strong> = centred (the default),
				<strong>0</strong> = left / top edge, <strong>1</strong> = right / bottom — i.e. which side
				of an over-covering image you keep. This IS the Transform anchor (a cover is always drawn
				from its own centre, so its anchor aligns instead of pivoting). Use
				<strong>scale.x</strong> / <strong>scale.y</strong> in Transform to stretch the cover (e.g. 1.0
				× 1.2 = taller).
			</p>
		</section>
	{/if}

	{#if readoutTextParams.length > 0}
		<section>
			<h3>
				Text
				<InfoTip alignEnd
					>The readout draws this text in code, so its text options are kept on the component, not
					on this node. These are this game's values for every readout. A placed readout can set its
					own under {node.label ?? 'this text'}.</InfoTip
				>
			</h3>
			{#each readoutTextParams as p (p.key)}
				<div class="row">{@render projectDefaultField(p)}</div>
			{/each}
		</section>
	{/if}

	{#if editableParams.length > 0}
		<section>
			<h3>{node.label ?? 'Component'} — params</h3>
			<p class="muted small">
				Coded element — edit its appearance here. Placement, scale + visibility are the transform
				above.
			</p>
			{#each editableParams as p (p.key)}
				<div class="row">
					<label class="field wide">
						<span>{p.label}</span>
						{#if p.kind === 'font'}
							{@const custom = paramFontCustom(node, p)}
							<select
								value={(readParam(node, p) as string) ?? ''}
								onchange={(e) => writeParam(node, p, e.currentTarget.value)}
							>
								<option value="">(coded default)</option>
								{#each fontList as f (f.id)}
									<option value={f.id}>{fontOptionLabel(f)}</option>
								{/each}
								{#if custom}
									<option value={custom}>{custom} (custom)</option>
								{/if}
							</select>
						{:else if p.kind === 'number'}
							<input
								type="number"
								step="1"
								placeholder={p.placeholder ?? '(default)'}
								value={(readParam(node, p) as number) ?? ''}
								oninput={(e) =>
									writeParam(
										node,
										p,
										Number.isNaN(e.currentTarget.valueAsNumber)
											? undefined
											: e.currentTarget.valueAsNumber,
									)}
							/>
						{:else if p.kind === 'color'}
							{@const cv = readParam(node, p)}
							<span class="color-cell">
								<ColorField
									value={cv !== undefined ? hexFrom(cv as number) : '#ffffff'}
									oninput={(hex) => writeColorParam(node, p, hex)}
								/>
								{#if cv !== undefined}
									<button
										type="button"
										class="reset"
										title="Clear"
										onclick={() => writeParam(node, p, undefined)}>×</button
									>
								{/if}
							</span>
						{:else if p.kind === 'boolean'}
							<input
								type="checkbox"
								checked={!!readParam(node, p)}
								onchange={(e) => writeParam(node, p, e.currentTarget.checked ? true : undefined)}
							/>
						{:else}
							<input
								type="text"
								placeholder={p.key === 'text'
									? hudDefaultText || '(coded default)'
									: (p.placeholder ?? '')}
								value={(readParam(node, p) as string) ?? ''}
								oninput={(e) => writeParam(node, p, e.currentTarget.value)}
							/>
						{/if}
					</label>
				</div>
			{/each}
			{#if editableParams.some((p) => p.kind === 'font') && fontList.length === 0}
				<p class="muted small">
					No fonts synced for this project — run <code>scripts/r2-sync-fonts.mjs</code> to populate the
					catalog.
				</p>
			{/if}
		</section>
	{/if}

	{#if node.kind === 'sprite'}
		{@const boxFitAxes = spriteBoxFitAxes(node.boxFit)}
		<section>
			<h3>Sprite</h3>
			<div class="row">
				<label class="field">
					<span>width</span>
					<input
						type="number"
						step="1"
						value={t.width ?? ''}
						oninput={(e) => setSpriteSize(node, 'width', e.currentTarget.valueAsNumber)}
					/>
					{#if isOverrideMode && hasOverrideKey(node, 'width')}
						<span class="ovdot" title="Overridden"></span>
						<button class="reset" onclick={() => clearOverrideKey(node, 'width')}>×</button>
					{/if}
				</label>
				<label class="field">
					<span>height</span>
					<input
						type="number"
						step="1"
						value={t.height ?? ''}
						oninput={(e) => setSpriteSize(node, 'height', e.currentTarget.valueAsNumber)}
					/>
					{#if isOverrideMode && hasOverrideKey(node, 'height')}
						<span class="ovdot" title="Overridden"></span>
						<button class="reset" onclick={() => clearOverrideKey(node, 'height')}>×</button>
					{/if}
				</label>
			</div>
			<div class="row">
				<label class="field wide">
					<span>tint</span>
					<ColorField value={hexFrom(t.tint)} onchange={(hex) => setTintHex(node, hex)} />
					{#if isOverrideMode && hasOverrideKey(node, 'tint')}
						<span class="ovdot" title="Overridden"></span>
						<button class="reset" onclick={() => clearOverrideKey(node, 'tint')}>×</button>
					{/if}
				</label>
			</div>
			<div class="row">
				<label class="field check">
					<input
						type="checkbox"
						checked={boxFitAxes.x}
						onchange={(e) => setBoxFitAxis(node, 'x', e.currentTarget.checked)}
					/>
					<span>Fill X</span>
				</label>
				<label class="field check">
					<input
						type="checkbox"
						checked={boxFitAxes.y}
						onchange={(e) => setBoxFitAxis(node, 'y', e.currentTarget.checked)}
					/>
					<span>Fill Y</span>
					<InfoTip
						>Which sides of width × height the image fills. Both: it stretches to the box. One: that
						side fills and the other keeps the image's proportions. Neither: the image draws at its
						original size.</InfoTip
					>
				</label>
			</div>
			<label class="field check">
				<input
					type="checkbox"
					checked={node.keepAspect === true}
					disabled={node.boxFit !== undefined}
					onchange={(e) => setKeepAspect(node, e.currentTarget.checked)}
				/>
				<span>Keep image ratio</span>
				<InfoTip
					>With Fill X and Fill Y on, the image fits inside width × height without stretching, so a
					frame of another shape (picked per instance through an exposed image) keeps its own
					proportions.</InfoTip
				>
			</label>
			<div class="row">
				<label class="field wide">
					<span>9-slice</span>
					<select value={node.slice ?? ''} onchange={(e) => setSlice(node, e.currentTarget.value)}>
						<option value="">Off</option>
						<option value="stretch">Stretch edges + centre</option>
						<option value="tile">Tile edges + centre</option>
					</select>
				</label>
			</div>
			{#if node.slice}
				<p class="muted small">
					Corners keep their art size; width × height stretches or tiles the rest. The insets are
					the image's own, set below. Keep image ratio and Art bounds don't apply to a sliced
					sprite.
				</p>
			{/if}
		</section>
		{#if node.slice && node.region && node.assetKey}
			<ArtSliceEditor assetKey={node.assetKey} region={node.region} />
		{/if}
		{#if node.region && node.assetKey}
			<!-- Editing the ART, not this placement — the section says so, and it is stored per
			     `<assetKey>::<region>` outside the layout doc, which is why it lives in its own
			     component with its own save rather than in this panel's doc-dirty flow. -->
			<ArtBoundsEditor assetKey={node.assetKey} region={node.region} />
		{/if}
		{#if componentMode}
			<section>
				<h3>Image</h3>
				{#if isImageExposed}
					<p class="muted small">
						Image exposed — this sprite's art is picked <strong>per instance</strong> via the
						<strong>{exposedImageParamKey}</strong> variable (a region picker on every placed instance).
						The frame above is the default.
					</p>
					<button
						type="button"
						class="ghost-sm"
						onclick={() => onUnexposeImageParam?.(node)}
						title="Drop the binding + the param it created, restoring the fixed frame"
					>
						Remove exposed image
					</button>
				{:else}
					<button
						type="button"
						class="ghost-sm"
						onclick={() => onExposeImageParam?.(node)}
						title="Create + bind an image param so each placed instance can pick this sprite's art"
					>
						✨ Expose image as param (per instance)
					</button>
					<p class="muted small">
						One click — makes this sprite's <strong>art</strong> pickable per instance, so one
						prefab (e.g. a HUD readout) shows a different image each place it is dropped. The
						current frame becomes the default. Binding it by hand to an existing variable is the
						<strong>Bind to param</strong> section below.
					</p>
				{/if}
			</section>
		{/if}
		{#if componentMode && componentParams.length > 0}
			<section>
				<h3>Bind to param</h3>
				<p class="muted small">
					Drive this sprite from a component param, so one prefab renders a different image / colour
					per instance. Pick a param below; leave a field as <em>(none)</em> to keep the static
					value above. Need one? Add it under <strong>Component variables → Your params</strong>.
				</p>
				<div class="bind-grid">
					<!-- The two image fields are mutually exclusive PER PARAM: one param value
					     can't be both a frame name and an R2 asset key, so binding one side to
					     a param the other side already uses clears the other side. -->
					<label class="field wide">
						<span>Image — atlas frame ← param</span>
						<select
							value={node.paramBindings?.['region'] ?? ''}
							onchange={(e) => {
								const key = e.currentTarget.value;
								if (key && node.paramBindings?.['assetKey'] === key)
									setParamBinding(node, 'assetKey', '');
								setParamBinding(node, 'region', key);
							}}
						>
							<option value="">(none)</option>
							{#each paramsForKinds(['string', 'image']) as p (p.key)}
								<option value={p.key}>{p.key}</option>
							{/each}
						</select>
						<span class="bind-hint">A frame name inside an atlas — most packed art uses this.</span>
					</label>
					<label class="field wide">
						<span>Image — whole texture ← param</span>
						<select
							value={node.paramBindings?.['assetKey'] ?? ''}
							onchange={(e) => {
								const key = e.currentTarget.value;
								if (key && node.paramBindings?.['region'] === key)
									setParamBinding(node, 'region', '');
								setParamBinding(node, 'assetKey', key);
							}}
						>
							<option value="">(none)</option>
							{#each paramsForKinds(['string']) as p (p.key)}
								<option value={p.key}>{p.key}</option>
							{/each}
						</select>
						<span class="bind-hint"
							>A standalone image or a different atlas — only if the frame lives elsewhere. Picking
							a param already used by the frame field moves it here.</span
						>
					</label>
					<label class="field wide">
						<span>Tint ← param</span>
						<select
							value={node.paramBindings?.['tint'] ?? ''}
							onchange={(e) => setParamBinding(node, 'tint', e.currentTarget.value)}
						>
							<option value="">(none)</option>
							{#each paramsForKinds(['color', 'number']) as p (p.key)}
								<option value={p.key}>{p.key}</option>
							{/each}
						</select>
						<span class="bind-hint">Colour multiply — needs a color param.</span>
					</label>
				</div>
				{#if node.paramBindings?.['tint'] || node.paramBindings?.['assetKey'] || node.paramBindings?.['region']}
					<p class="muted small">
						Bound fields read their param in each instance; the static value above is ignored.
					</p>
				{/if}
			</section>
		{/if}
	{:else if node.kind === 'spine'}
		{@const meta = rigMetaFor(node.assetKey)}
		<section>
			<h3>Rig</h3>
			{#if isRigExposed}
				<p class="muted small">
					Source exposed — this rig's bundle is picked <strong>per instance</strong> via the
					<strong>{exposedRigParamKey}</strong> variable (a rig picker in the Component Variables panel
					+ on every placed instance). The bundle below is the default.
				</p>
				<button
					type="button"
					class="ghost-sm"
					onclick={() => onUnexposeRigParam?.(node)}
					title="Drop the binding + the param it created, restoring the fixed rig bundle"
				>
					Remove exposed rig
				</button>
			{:else if componentMode}
				<button
					type="button"
					class="ghost-sm"
					onclick={() => onExposeRigParam?.(node)}
					title="Create + bind a rig param so each placed instance can swap this rig's bundle"
				>
					✨ Expose rig as param (per instance)
				</button>
				<p class="muted small">
					One click — makes this rig's <strong>source rig</strong> pickable per instance, so one prefab
					(e.g. this button) renders a different rig each place it's dropped. The current bundle becomes
					the default.
				</p>
			{/if}
			<div class="row">
				<label class="field wide">
					<span>default animation</span>
					{#if meta?.animations?.length}
						<select
							value={node.defaultAnimation ?? ''}
							onchange={(e) => {
								node.defaultAnimation = e.currentTarget.value || undefined;
								markDirty();
							}}
						>
							<option value="">(first / default)</option>
							{#each meta.animations as anim (anim)}
								<option value={anim}>{anim}</option>
							{/each}
						</select>
					{:else}
						<input
							type="text"
							value={node.defaultAnimation ?? ''}
							oninput={(e) => {
								node.defaultAnimation = e.currentTarget.value;
								markDirty();
							}}
						/>
					{/if}
				</label>
			</div>
			<div class="row">
				<label class="field wide">
					<span>skin</span>
					{#if meta?.skins?.length}
						<select
							value={node.skin ?? ''}
							onchange={(e) => {
								node.skin = e.currentTarget.value || undefined;
								markDirty();
							}}
						>
							<option value="">(default skin)</option>
							{#each meta.skins as skin (skin)}
								<option value={skin}>{skin}</option>
							{/each}
						</select>
					{:else}
						<input
							type="text"
							value={node.skin ?? ''}
							oninput={(e) => {
								node.skin = e.currentTarget.value || undefined;
								markDirty();
							}}
						/>
					{/if}
				</label>
			</div>
			<div class="row">
				<label class="field check">
					<input
						type="checkbox"
						checked={node.loop ?? false}
						onchange={(e) => {
							node.loop = e.currentTarget.checked;
							markDirty();
						}}
					/>
					<span>loop</span>
				</label>
			</div>
			<div class="row">
				<label class="field">
					<span>width</span>
					<input
						type="number"
						step="1"
						placeholder="(scale)"
						value={t.width ?? ''}
						oninput={(e) => setRigSize(node, 'width', e.currentTarget.valueAsNumber)}
					/>
				</label>
				<label class="field">
					<span>height</span>
					<input
						type="number"
						step="1"
						placeholder="(scale)"
						value={t.height ?? ''}
						oninput={(e) => setRigSize(node, 'height', e.currentTarget.valueAsNumber)}
					/>
				</label>
			</div>
			<p class="muted small">
				Set an explicit <strong>width × height</strong> to pin the rig's on-screen size — it fits
				the skeleton to this box so the editor preview matches the game (best for a rig with no
				natural bounds). Leave blank to size by <strong>scale</strong> instead; setting a size resets
				scale to 1 so the number is exact.
			</p>
			<h4 class="sub-h">Reveal symbol on bone</h4>
			<p class="muted small">
				Ride the game's chosen <strong>reveal symbol</strong> (the special / book symbol) on one of
				this rig's own bones — no second rig or bound component. Pick a <strong>bone</strong> to switch
				it on; leave it blank for off. The symbol then banks and scales with the rig's animation.
			</p>
			<div class="row">
				<label class="field wide">
					<span>bone</span>
					{#if meta?.bones?.length}
						<select
							value={node.revealSymbolBone ?? ''}
							onchange={(e) => setRevealBone(node as RigNode, e.currentTarget.value)}
						>
							<option value="">— off (no rider) —</option>
							{#if node.revealSymbolBone && !meta.bones.includes(node.revealSymbolBone)}
								<option value={node.revealSymbolBone}>{node.revealSymbolBone} (missing)</option>
							{/if}
							{#each meta.bones as b (b)}
								<option value={b}>{b}</option>
							{/each}
						</select>
					{:else}
						<input
							type="text"
							placeholder="bone name (off when blank)"
							value={node.revealSymbolBone ?? ''}
							oninput={(e) => setRevealBone(node as RigNode, e.currentTarget.value)}
						/>
					{/if}
				</label>
			</div>
			{#if node.revealSymbolBone}
				<div class="row">
					<label class="field wide">
						<span>symbol state</span>
						<select
							value={node.revealSymbolState ?? ''}
							onchange={(e) => setRevealState(node as RigNode, e.currentTarget.value)}
						>
							<option value="">(default: bookIdle)</option>
							{#each offeredSymbolStates as s (s)}
								<option value={s}>{SYMBOL_STATE_LABELS[s]}</option>
							{/each}
							{#if node.revealSymbolState && !offeredSymbolStates.some((s) => s === node.revealSymbolState)}
								<option value={node.revealSymbolState}>{node.revealSymbolState} (custom)</option>
							{/if}
						</select>
					</label>
				</div>
				<div class="row">
					<label class="field">
						<span>scale</span>
						<input
							type="number"
							step="0.01"
							placeholder="1"
							value={node.revealSymbolScale ?? ''}
							oninput={(e) =>
								setRevealNumber(
									node as RigNode,
									'revealSymbolScale',
									e.currentTarget.valueAsNumber,
								)}
						/>
					</label>
					<label class="field">
						<span>offset X</span>
						<input
							type="number"
							step="1"
							placeholder="0"
							value={node.revealSymbolOffsetX ?? ''}
							oninput={(e) =>
								setRevealNumber(
									node as RigNode,
									'revealSymbolOffsetX',
									e.currentTarget.valueAsNumber,
								)}
						/>
					</label>
					<label class="field">
						<span>offset Y</span>
						<input
							type="number"
							step="1"
							placeholder="0"
							value={node.revealSymbolOffsetY ?? ''}
							oninput={(e) =>
								setRevealNumber(
									node as RigNode,
									'revealSymbolOffsetY',
									e.currentTarget.valueAsNumber,
								)}
						/>
					</label>
				</div>
				<div class="row">
					<label class="field check">
						<input
							type="checkbox"
							checked={node.revealSymbolFollowRotation ?? true}
							onchange={(e) =>
								setRevealFollow(
									node as RigNode,
									'revealSymbolFollowRotation',
									e.currentTarget.checked,
								)}
						/>
						<span>follows bone rotation</span>
					</label>
					<label class="field check">
						<input
							type="checkbox"
							checked={node.revealSymbolFollowScale ?? true}
							onchange={(e) =>
								setRevealFollow(
									node as RigNode,
									'revealSymbolFollowScale',
									e.currentTarget.checked,
								)}
						/>
						<span>follows bone scale</span>
					</label>
				</div>
			{/if}
			<h4 class="sub-h">Plays on signal</h4>
			{#if cueSceneMode}
				<p class="muted small">
					When the named signal fires, this rig plays the chosen animation. The name is whatever a
					Flow <strong>Fire Cue</strong> node broadcasts — it doesn't have to be declared anywhere.
				</p>
			{:else}
				<p class="muted small">
					When the signal fires, this rig plays the chosen animation. Pick one the game fires from
					its own beats, or type any Flow <strong>Fire Cue</strong> name. In a component scoped by a param,
					a per-pot (per-tier, per-reel) signal plays only for that placement's part.
				</p>
			{/if}
			{#each node.cues ?? [] as cue, i (i)}
				<div class="bind-grid cue-row">
					<label class="field">
						<span>signal</span>
						<input
							type="text"
							list={SIGNAL_SUGGESTIONS_ID}
							placeholder={cueSceneMode ? 'e.g. characterSpin' : 'e.g. potActivate'}
							value={cue.signal}
							oninput={(e) =>
								updateCue(node as RigNode, i, { signal: e.currentTarget.value.trim() })}
						/>
					</label>
					<label class="field">
						<span>animation</span>
						{#if meta?.animations?.length}
							<select
								value={cue.animation}
								onchange={(e) =>
									updateCue(node as RigNode, i, { animation: e.currentTarget.value })}
							>
								<option value="">(choose animation)</option>
								{#each meta.animations as anim (anim)}
									<option value={anim}>{anim}</option>
								{/each}
							</select>
						{:else}
							<input
								type="text"
								value={cue.animation}
								oninput={(e) => updateCue(node as RigNode, i, { animation: e.currentTarget.value })}
							/>
						{/if}
					</label>
					<label class="field check">
						<input
							type="checkbox"
							checked={cue.loop ?? false}
							onchange={(e) =>
								updateCue(node as RigNode, i, {
									loop: e.currentTarget.checked || undefined,
								})}
						/>
						<span>loop</span>
						<button
							type="button"
							class="param-remove"
							title="Remove cue"
							onclick={() => removeCue(node as RigNode, i)}>×</button
						>
					</label>
					{#if !(cue.loop ?? false) && !cueSceneMode}
						<label class="field wide">
							<span>fire signal on complete</span>
							<input
								type="text"
								placeholder="e.g. introDone"
								value={cue.completeSignal ?? ''}
								oninput={(e) =>
									updateCue(node as RigNode, i, {
										completeSignal: e.currentTarget.value.trim() || undefined,
									})}
							/>
						</label>
					{/if}
				</div>
			{/each}
			<button type="button" class="ghost-sm" onclick={() => addCue(node as RigNode)}>
				+ add cue
			</button>
			{#if componentMode}
				<h4 class="sub-h">Plays on button state</h4>
				{#if isInteractiveComponent}
					<p class="muted small">
						Drive this rig by the button's interaction state — pick an animation per state. The
						button plays it while that state is active and returns to the <strong
							>default animation</strong
						> above when none is. Leave a state blank to cascade (pressed → hover → selected).
					</p>
					<p class="muted small">
						<strong>Image at rest, rig on a state?</strong> Leave the
						<strong>default animation</strong>
						(above) blank — the rig then stays HIDDEN at rest (your button image shows) and only appears
						while a mapped state plays. For <strong>during the spin</strong>, map
						<strong>spinning</strong> (not downstate): a spin sets both, and spinning wins.
					</p>
					{#each BUTTON_ANIM_STATES as st (st.key)}
						{@const cur = stateAnimOf(node as RigNode, st.key)}
						<div class="bind-grid cue-row">
							<label class="field">
								<span>{st.label}</span>
								{#if meta?.animations?.length}
									<select
										value={cur?.animation ?? ''}
										onchange={(e) => setStateAnim(node as RigNode, st.key, e.currentTarget.value)}
									>
										<option value="">(none)</option>
										{#each meta.animations as anim (anim)}
											<option value={anim}>{anim}</option>
										{/each}
									</select>
								{:else}
									<input
										type="text"
										placeholder="animation name"
										value={cur?.animation ?? ''}
										oninput={(e) => setStateAnim(node as RigNode, st.key, e.currentTarget.value)}
									/>
								{/if}
							</label>
							{#each STATE_ANIM_OPTIONS as opt (opt.key)}
								<label class="field check">
									<input
										type="checkbox"
										checked={cur?.[opt.key] ?? false}
										disabled={!cur}
										onchange={(e) =>
											setStateAnimOption(node as RigNode, st.key, opt.key, e.currentTarget.checked)}
									/>
									<span>{opt.label}</span>
									<InfoTip>{opt.tip}</InfoTip>
								</label>
							{/each}
						</div>
					{/each}
				{:else}
					<p class="muted small">
						Add an <strong>action</strong> variable above (which makes this component an interactive button)
						to drive this rig by hover / press / selected / state.
					</p>
				{/if}
			{/if}
		</section>
	{:else if node.kind === 'reelGrid'}
		<section>
			<h3>Reel grid</h3>
			<p class="muted small">
				Board layout — position, cell size, non-square cell width/height, gaps and reel/row padding
				all drive the LIVE in-game board. Reels/rows are descriptive (the RGS sets the real board
				shape; a mismatch only warns). Symbol art keeps its aspect (engine sizing); gaps space the
				cells, padding insets the whole grid. Position the grid with the Transform section above.
			</p>
			<div class="row">
				<label class="field">
					<span>reels (cols)</span>
					<input
						type="number"
						step="1"
						min="1"
						value={node.reels}
						oninput={(e) => {
							const v = e.currentTarget.valueAsNumber;
							if (!Number.isNaN(v)) {
								node.reels = Math.max(1, Math.round(v));
								markDirty();
							}
						}}
					/>
				</label>
				<label class="field">
					<span>rows</span>
					<input
						type="number"
						step="1"
						min="1"
						value={node.rows}
						oninput={(e) => {
							const v = e.currentTarget.valueAsNumber;
							if (!Number.isNaN(v)) {
								node.rows = Math.max(1, Math.round(v));
								markDirty();
							}
						}}
					/>
				</label>
			</div>
			<div class="row">
				<label class="field">
					<span>cell size</span>
					<input
						type="number"
						step="1"
						min="1"
						value={node.cellSize}
						oninput={(e) => {
							const v = e.currentTarget.valueAsNumber;
							if (!Number.isNaN(v) && v > 0) {
								node.cellSize = v;
								markDirty();
							}
						}}
					/>
				</label>
			</div>
			<p class="muted small">
				Leave cell width/height blank for a square cell (= cell size). Gaps add empty space BETWEEN
				cells. Lead / align / nudge (below) position the reels and symbols.
			</p>
			<div class="row">
				<label class="field">
					<span>cell width</span>
					<input
						type="number"
						step="1"
						min="1"
						placeholder={String(node.cellSize)}
						value={node.cellWidth ?? ''}
						oninput={(e) => {
							const v = e.currentTarget.valueAsNumber;
							node.cellWidth = Number.isFinite(v) && v > 0 ? v : undefined;
							markDirty();
						}}
					/>
				</label>
				<label class="field">
					<span>cell height</span>
					<input
						type="number"
						step="1"
						min="1"
						placeholder={String(node.cellSize)}
						value={node.cellHeight ?? ''}
						oninput={(e) => {
							const v = e.currentTarget.valueAsNumber;
							node.cellHeight = Number.isFinite(v) && v > 0 ? v : undefined;
							markDirty();
						}}
					/>
				</label>
			</div>
			<p class="muted small">
				Symbol size comes from the art — each symbol fits its cell automatically (crop the art to
				size it). There is no symbol-size number.
			</p>
			<div class="row">
				<label class="field">
					<span>gap X</span>
					<input
						type="number"
						step="1"
						placeholder="0"
						value={node.gapX ?? ''}
						oninput={(e) => {
							const v = e.currentTarget.valueAsNumber;
							node.gapX = Number.isFinite(v) && v !== 0 ? v : undefined;
							markDirty();
						}}
					/>
				</label>
				<label class="field">
					<span>gap Y</span>
					<input
						type="number"
						step="1"
						placeholder="0"
						value={node.gapY ?? ''}
						oninput={(e) => {
							const v = e.currentTarget.valueAsNumber;
							node.gapY = Number.isFinite(v) && v !== 0 ? v : undefined;
							markDirty();
						}}
					/>
				</label>
			</div>
			<p class="muted small">
				Three independent knobs — changing one never moves the others. <strong>Lead</strong>
				seats the whole reel cluster (0.5 = symmetric); <strong>align</strong> places each symbol's
				art inside its own cell (0.5 = centred); <strong>nudge</strong> fine-shifts the whole board in
				px to line up with frame art.
			</p>
			<div class="row">
				<label class="field">
					<span>reel lead</span>
					<input
						type="number"
						step="0.01"
						value={node.reelPadding ?? 0.5}
						oninput={(e) => {
							const v = e.currentTarget.valueAsNumber;
							if (!Number.isNaN(v)) {
								node.reelPadding = v;
								markDirty();
							}
						}}
					/>
				</label>
				<label class="field">
					<span>row lead</span>
					<input
						type="number"
						step="0.01"
						value={node.rowPadding ?? 0.5}
						oninput={(e) => {
							const v = e.currentTarget.valueAsNumber;
							if (!Number.isNaN(v)) {
								node.rowPadding = v;
								markDirty();
							}
						}}
					/>
				</label>
			</div>
			<div class="row">
				<label class="field">
					<span>symbol align X</span>
					<input
						type="number"
						step="0.01"
						value={node.symbolAlignX ?? 0.5}
						oninput={(e) => {
							const v = e.currentTarget.valueAsNumber;
							if (!Number.isNaN(v)) {
								node.symbolAlignX = v;
								markDirty();
							}
						}}
					/>
				</label>
				<label class="field">
					<span>symbol align Y</span>
					<input
						type="number"
						step="0.01"
						value={node.symbolAlignY ?? 0.5}
						oninput={(e) => {
							const v = e.currentTarget.valueAsNumber;
							if (!Number.isNaN(v)) {
								node.symbolAlignY = v;
								markDirty();
							}
						}}
					/>
				</label>
			</div>
			<div class="row">
				<label class="field">
					<span>board nudge X</span>
					<input
						type="number"
						step="1"
						placeholder="0"
						value={node.boardNudgeX ?? ''}
						oninput={(e) => {
							const v = e.currentTarget.valueAsNumber;
							node.boardNudgeX = Number.isFinite(v) && v !== 0 ? v : undefined;
							markDirty();
						}}
					/>
				</label>
				<label class="field">
					<span>board nudge Y</span>
					<input
						type="number"
						step="1"
						placeholder="0"
						value={node.boardNudgeY ?? ''}
						oninput={(e) => {
							const v = e.currentTarget.valueAsNumber;
							node.boardNudgeY = Number.isFinite(v) && v !== 0 ? v : undefined;
							markDirty();
						}}
					/>
				</label>
			</div>
			<div class="row">
				<label class="field">
					<span
						>board nudge rows <InfoTip
							>Moves the whole board up or down by whole rows (−1 = one row up), added to the px
							nudge. A row is the cell height + gap as each layout draws it, so it lifts the board
							by the same rows on every layout, whatever its scale. ⇕ Reserve rows sets it.</InfoTip
						></span
					>
					<input
						type="number"
						step="0.5"
						placeholder="0"
						value={node.boardNudgeRows ?? ''}
						oninput={(e) => {
							const v = e.currentTarget.valueAsNumber;
							node.boardNudgeRows = Number.isFinite(v) && v !== 0 ? v : undefined;
							markDirty();
						}}
					/>
				</label>
				{#if expansionMaxRows}
					<label class="field">
						<span
							>preview {expansionMaxRows} rows <InfoTip alignEnd
								>Draws the respin board grown to its {expansionMaxRows} rows (Game Config → Board expansion):
								the rows it opens are drawn {expansionRowsAt === 'above'
									? 'above'
									: expansionRowsAt === 'split'
										? 'alternately below and above'
										: 'below'} the base rows, locked, where the game adds them. View only — nothing is
								saved.</InfoTip
							></span
						>
						<input type="checkbox" bind:checked={previewGrownBoard} />
					</label>
				{/if}
			</div>
			<p class="muted small">
				<strong>Symbol overflow</strong> — extra px of room outside the reels, so art drawn bigger
				than its cell isn't cut off at the board edge. It grows the clip only: no cell moves and the
				board keeps its size. In game it applies
				<strong>only once every reel has stopped</strong> — a spinning strip still ends at the board edge.
				Blank = 0 = no spill (today's behaviour).
			</p>
			<div class="row">
				<label class="field">
					<span>overflow X</span>
					<input
						type="number"
						step="1"
						min="0"
						placeholder="0"
						value={node.overflowX ?? ''}
						oninput={(e) => {
							const v = e.currentTarget.valueAsNumber;
							node.overflowX = Number.isFinite(v) && v > 0 ? v : undefined;
							markDirty();
						}}
					/>
				</label>
				<label class="field">
					<span>overflow Y</span>
					<input
						type="number"
						step="1"
						min="0"
						placeholder="0"
						value={node.overflowY ?? ''}
						oninput={(e) => {
							const v = e.currentTarget.valueAsNumber;
							node.overflowY = Number.isFinite(v) && v > 0 ? v : undefined;
							markDirty();
						}}
					/>
				</label>
			</div>
			<details class="spin-tuning">
				<summary>Spin tuning (advanced)</summary>
				<p class="muted small">
					Animation feel, not layout — blank = the house default (shown greyed). Speeds are px/ms on
					a 120 px row (2.4 = 20 symbols/s); times are ms; "length" scales how far the reel spins
					(the gap between reel stops is 5 × length rows). Two profiles: <strong>Normal</strong>
					(also drives anticipation) and <strong>Turbo</strong>, where every reel lands together
					once "min roll" has passed.
					{#if hasRespin}
						The <strong>Hold and Win respin</strong> profiles tune only the respin cells: each is a one-row
						reel, so the same "length" rolls fewer rows than on the board. A blank respin field plays
						the board's value, shown greyed; settings a respin cell never uses are left out.
					{/if}
				</p>
				{#each shownSpinProfiles as p (p.profile)}
					{@const profile = p.profile}
					<h4 class="spin-profile">{p.title}</h4>
					<div class="spin-grid">
						{#each spinFieldsFor(profile) as f (f.key)}
							<label class="field">
								<span>{f.label}</span>
								{#if f.toggle}
									<select
										value={String(readSpin(node, profile, f.key))}
										onchange={(e) =>
											writeSpin(
												node,
												profile,
												f.key,
												e.currentTarget.value === '' ? NaN : Number(e.currentTarget.value),
											)}
									>
										<option value=""
											>default ({spinDefault(node, profile, f.key) === '1' ? 'on' : 'off'})</option
										>
										<option value="1">on</option>
										<option value="0">off</option>
									</select>
								{:else}
									<input
										type="number"
										step="0.01"
										placeholder={spinDefault(node, profile, f.key)}
										value={readSpin(node, profile, f.key)}
										oninput={(e) => writeSpin(node, profile, f.key, e.currentTarget.valueAsNumber)}
									/>
								{/if}
							</label>
						{/each}
					</div>
				{/each}
			</details>
			<details class="spin-tuning">
				<summary>Anticipation (advanced)</summary>
				<p class="muted small">
					Free-spin "hold" overlay — blank = the game's coded default. Ratios are multiples of one
					cell; the rig asset + animation names are the rig's track names.
				</p>
				<div class="spin-grid">
					{#each ANTICIPATION_NUM_FIELDS as f (f.key)}
						<label class="field">
							<span>{f.label}</span>
							<input
								type="number"
								step="0.01"
								value={readAnticipation(node, f.key)}
								oninput={(e) => writeAnticipation(node, f.key, e.currentTarget.valueAsNumber)}
							/>
						</label>
					{/each}
				</div>
				<div class="spin-grid">
					{#each ANTICIPATION_STR_FIELDS as f (f.key)}
						<label class="field">
							<span>{f.label}</span>
							<input
								type="text"
								value={readAnticipation(node, f.key)}
								oninput={(e) => writeAnticipation(node, f.key, e.currentTarget.value)}
							/>
						</label>
					{/each}
				</div>
			</details>
			<details class="spin-tuning">
				<summary>Perspective (advanced)</summary>
				<p class="muted small">
					Lays the SAME lattice on a converging ground plane instead of a flat rectangle — cells
					further back sit closer together and draw smaller. Blank <strong>far scale</strong> (or 1) =
					the flat board, unchanged. Every other knob above keeps meaning what it means; it is contracted
					toward the vanishing point by its row's scale.
				</p>
				<div class="spin-grid">
					{#each PERSPECTIVE_FIELDS as f (f.key)}
						<label class="field">
							<span>{f.label}</span>
							<input
								type="number"
								step={f.step}
								placeholder={f.placeholder}
								value={readPerspective(node, f.key)}
								oninput={(e) => writePerspective(node, f.key, e.currentTarget.valueAsNumber)}
							/>
						</label>
					{/each}
				</div>
				<p class="muted small">
					<strong>far scale</strong> is the BACK row's size relative to the front row (0.6 = the
					furthest row draws at 60 %). It drives the size shrink AND the row-pitch compression, so
					the two can never drift apart. <strong>vanishing point x</strong> is in the game's board-local
					units — leave it blank to converge on the lattice centre, set it to match painted ground art
					whose vanishing point sits off-centre.
				</p>
				<p class="muted small">
					This section is the board's SHAPE only. Whether a round rolls or <strong
						>swaps symbols in place</strong
					>, which swap style it uses (drop in / column cascade), and the per-column stagger are one
					fact about the GAME rather than about this ratio's layout — a board that rolled in
					portrait and swapped in landscape is not a configuration anyone wants — so they are set
					once in <strong>Game Config → Reel behaviour</strong>.
				</p>
			</details>
		</section>
	{:else if node.kind === 'text'}
		<section>
			<h3>Text</h3>
			{#if isOverrideMode}
				<p class="muted small override-hint">
					Editing the <strong>{layoutType}</strong> ratio — font size / colour / alignment set here
					are saved as a per-ratio override on top of the base. Switch to <em>desktop</em> to change the
					base for all ratios.
				</p>
			{/if}
			{#if isTextExposed}
				<p class="muted small">
					Using exposed parameters — this text's content, font, size + colour are set per instance
					via the params grouped under <strong>{node.label || 'Text'}</strong>. Edit their defaults
					in the Component Variables panel.
				</p>
				<button
					type="button"
					class="ghost-sm"
					onclick={() => onUnexposeTextParams?.(node)}
					title="Drop the bindings + the params they created, restoring the static values"
				>
					Remove exposed parameters
				</button>
			{:else}
				<div class="row">
					<label class="field wide">
						<span>text</span>
						<textarea
							value={node.text}
							oninput={(e) => {
								node.text = e.currentTarget.value;
								markDirty();
							}}
						></textarea>
					</label>
				</div>
				{#if node.paramBindings?.['text']}
					<p class="muted small">
						bound to {node.paramBindings['text']} — static value ignored in instances
					</p>
				{/if}

				<div class="row">
					<label class="field wide">
						<span>font family</span>
						<select
							value={styleField(node, 'fontFamily') ?? ''}
							onchange={(e) => setStyleString(node, 'fontFamily', e.currentTarget.value)}
						>
							<option value="">(game default)</option>
							{#each fontList as f (f.id)}
								<option value={f.id}>{fontOptionLabel(f)}</option>
							{/each}
							{#if customFamily}
								<option value={customFamily}>{customFamily} (custom)</option>
							{/if}
						</select>
					</label>
				</div>
				{#if node.paramBindings?.['style.fontFamily']}
					<p class="muted small">
						bound to {node.paramBindings['style.fontFamily']} — static value ignored in instances
					</p>
				{/if}
				{#if fontList.length === 0}
					<p class="muted small">
						No fonts synced for this project — run <code>scripts/r2-sync-fonts.mjs</code> to populate
						the catalog.
					</p>
				{/if}
				{#if isBitmapSelected}
					<p class="muted small">
						Bitmap font: tint + size only (size scales the baked atlas — large sizes soften). Weight
						/ style / stroke / shadow don't apply.
					</p>
				{/if}

				<div class="row">
					<label class="field">
						<span>font size</span>
						<input
							type="number"
							step="1"
							value={styleField(node, 'fontSize') ?? 24}
							oninput={(e) => setStyleNumber(node, 'fontSize', e.currentTarget.valueAsNumber)}
						/>
					</label>
					<label class="field">
						<span>{isBitmapSelected ? 'tint' : 'fill'}</span>
						<ColorField
							value={hexFrom(styleField(node, 'fill'))}
							onchange={(hex) => setFill(node, hex)}
						/>
					</label>
				</div>
				{#if node.paramBindings?.['style.fontSize']}
					<p class="muted small">
						font size bound to {node.paramBindings['style.fontSize']} — static value ignored in instances
					</p>
				{/if}
				{#if node.paramBindings?.['style.fill']}
					<p class="muted small">
						{isBitmapSelected ? 'tint' : 'fill'} bound to {node.paramBindings['style.fill']} — static
						value ignored in instances
					</p>
				{/if}
			{/if}

			{#if componentMode && !isTextExposed}
				<section>
					<button
						type="button"
						class="ghost-sm"
						onclick={() => onExposeTextParams?.(node)}
						title="Create + bind params for this text node's content, font, size and colour"
					>
						✨ Expose text as params (per instance)
					</button>
					<p class="muted small">
						One click — makes this text's content, font, size + colour editable per instance,
						grouped under <strong>{node.label || 'Text'}</strong>.
					</p>
				</section>
			{/if}

			{#if componentMode && componentParams.length > 0 && !isTextExposed}
				<section>
					<h3>Bind to param</h3>
					<p class="muted small">
						Inside a component instance, a bound field reads the resolved param instead of the
						static value above.
					</p>
					<div class="row">
						<label class="field">
							<span>Text ← param</span>
							<select
								value={node.paramBindings?.['text'] ?? ''}
								onchange={(e) => setParamBinding(node, 'text', e.currentTarget.value)}
							>
								<option value="">(none)</option>
								{#each paramsForKinds(['string', 'number']) as p (p.key)}
									<option value={p.key}>{p.key} [{p.kind}]</option>
								{/each}
							</select>
						</label>
						<label class="field">
							<span>Font ← param</span>
							<select
								value={node.paramBindings?.['style.fontFamily'] ?? ''}
								onchange={(e) => setParamBinding(node, 'style.fontFamily', e.currentTarget.value)}
							>
								<option value="">(none)</option>
								{#each paramsForKinds(['string']) as p (p.key)}
									<option value={p.key}>{p.key} [{p.kind}]</option>
								{/each}
							</select>
						</label>
					</div>
					<div class="row">
						<label class="field">
							<span>Font size ← param</span>
							<select
								value={node.paramBindings?.['style.fontSize'] ?? ''}
								onchange={(e) => setParamBinding(node, 'style.fontSize', e.currentTarget.value)}
							>
								<option value="">(none)</option>
								{#each paramsForKinds(['number']) as p (p.key)}
									<option value={p.key}>{p.key} [{p.kind}]</option>
								{/each}
							</select>
						</label>
						<label class="field">
							<span>Colour ← param</span>
							<select
								value={node.paramBindings?.['style.fill'] ?? ''}
								onchange={(e) => setParamBinding(node, 'style.fill', e.currentTarget.value)}
							>
								<option value="">(none)</option>
								{#each paramsForKinds(['color', 'number']) as p (p.key)}
									<option value={p.key}>{p.key} [{p.kind}]</option>
								{/each}
							</select>
						</label>
					</div>
				</section>
			{/if}

			<div class="row">
				<label class="field">
					<span>weight</span>
					<select
						value={styleField(node, 'fontWeight') ?? 'normal'}
						onchange={(e) => setStyleString(node, 'fontWeight', e.currentTarget.value)}
					>
						<option value="normal">normal</option>
						<option value="bold">bold</option>
						<option value="100">100</option>
						<option value="200">200</option>
						<option value="300">300</option>
						<option value="400">400</option>
						<option value="500">500</option>
						<option value="600">600</option>
						<option value="700">700</option>
						<option value="800">800</option>
						<option value="900">900</option>
					</select>
				</label>
				<label class="field">
					<span>style</span>
					<select
						value={styleField(node, 'fontStyle') ?? 'normal'}
						onchange={(e) => setStyleString(node, 'fontStyle', e.currentTarget.value)}
					>
						<option value="normal">normal</option>
						<option value="italic">italic</option>
						<option value="oblique">oblique</option>
					</select>
				</label>
			</div>

			<div class="row">
				<label class="field">
					<span>align</span>
					<select
						value={styleField(node, 'align') ?? 'left'}
						onchange={(e) => setStyleString(node, 'align', e.currentTarget.value)}
					>
						<option value="left">left</option>
						<option value="center">center</option>
						<option value="right">right</option>
						<option value="justify">justify</option>
					</select>
				</label>
				<label class="field">
					<span>vertical align</span>
					<select
						value={styleField(node, 'verticalAlign') ?? 'top'}
						onchange={(e) => setStyleString(node, 'verticalAlign', e.currentTarget.value)}
					>
						<option value="top">top</option>
						<option value="middle">middle</option>
						<option value="bottom">bottom</option>
					</select>
				</label>
				<label class="field">
					<span>line height</span>
					<input
						type="number"
						step="1"
						value={styleField(node, 'lineHeight') ?? ''}
						oninput={(e) => setStyleNumber(node, 'lineHeight', e.currentTarget.valueAsNumber)}
					/>
				</label>
			</div>

			<div class="row">
				<label class="field">
					<span>letter spacing</span>
					<input
						type="number"
						step="0.5"
						value={styleField(node, 'letterSpacing') ?? ''}
						oninput={(e) => setStyleNumber(node, 'letterSpacing', e.currentTarget.valueAsNumber)}
					/>
				</label>
			</div>

			<h4>Text box</h4>
			<p class="muted small">
				Set a box <strong>width</strong> (and optional <strong>height</strong>) to lay the text out
				inside it — <strong>align</strong> / <strong>vertical align</strong> position it, and the
				canvas resize handles change the box (never the font, so nothing stretches). Leave blank to
				auto-size to the text. Drag a corner handle on the canvas to draw a box. Turn on
				<strong>auto-fit</strong> and the font shrinks to stay inside the box — the fix for a translated
				line that would otherwise run past its frame.
			</p>
			<div class="row">
				<label class="field">
					<span>box width (px)</span>
					<input
						type="number"
						step="1"
						placeholder="auto"
						value={t.width ?? ''}
						oninput={(e) => setTextBoxSize(node, 'width', e.currentTarget.valueAsNumber)}
					/>
				</label>
				<label class="field">
					<span>box height (px)</span>
					<input
						type="number"
						step="1"
						placeholder="auto"
						value={t.height ?? ''}
						oninput={(e) => setTextBoxSize(node, 'height', e.currentTarget.valueAsNumber)}
					/>
				</label>
			</div>
			<div class="row">
				<label class="field check">
					<input
						type="checkbox"
						checked={node.autoFit ?? false}
						onchange={(e) => setTextAutoFit(node, e.currentTarget.checked)}
					/>
					<span>auto-fit font to box</span>
				</label>
				<label class="field">
					<span>padding (px)</span>
					<input
						type="number"
						step="1"
						min="0"
						placeholder="0"
						value={node.padding ?? ''}
						oninput={(e) => setTextPadding(node, e.currentTarget.valueAsNumber)}
					/>
				</label>
			</div>

			<div class="row">
				<label class="field check">
					<input
						type="checkbox"
						checked={styleField(node, 'wordWrap') ?? false}
						onchange={(e) => setStyleBool(node, 'wordWrap', e.currentTarget.checked)}
					/>
					<span>word wrap</span>
				</label>
				<label class="field check">
					<input
						type="checkbox"
						checked={styleField(node, 'breakWords') ?? false}
						onchange={(e) => setStyleBool(node, 'breakWords', e.currentTarget.checked)}
					/>
					<span>break words</span>
				</label>
			</div>

			{#if styleField(node, 'wordWrap')}
				<div class="row">
					<label class="field wide">
						<span>wrap width (px)</span>
						<input
							type="number"
							step="1"
							value={styleField(node, 'wordWrapWidth') ?? ''}
							oninput={(e) => setStyleNumber(node, 'wordWrapWidth', e.currentTarget.valueAsNumber)}
						/>
					</label>
				</div>
			{/if}
		</section>

		{#if !isBitmapSelected}
			<section>
				<h3>Stroke</h3>
				<div class="row">
					<label class="field">
						<span>color</span>
						<ColorField
							value={hexFrom(node.style?.stroke?.color ?? 0x000000)}
							onchange={(hex) => setStrokeColor(node, hex)}
						/>
					</label>
					<label class="field">
						<span>width (0 = off)</span>
						<input
							type="number"
							step="1"
							min="0"
							value={node.style?.stroke?.width ?? ''}
							oninput={(e) => setStrokeWidth(node, e.currentTarget.valueAsNumber)}
						/>
					</label>
				</div>
			</section>

			<section>
				<h3>
					Accent
					<InfoTip alignEnd
						>Gives some words another colour: write them between &lt;a&gt; and &lt;/a&gt;, as in
						&lt;a&gt;EPIC&lt;/a&gt; PACK. Inside a component, {'{title}'} in the text shows the value
						of the param called title.</InfoTip
					>
				</h3>
				<div class="row">
					<label class="field check">
						<input
							type="checkbox"
							checked={!!node.style?.accent}
							onchange={(e) => toggleAccent(node, e.currentTarget.checked)}
						/>
						<span>enabled</span>
					</label>
				</div>
				{#if node.style?.accent}
					<div class="row">
						<label class="field">
							<span>color</span>
							<ColorField
								value={hexFrom(node.style.accent.fill ?? 0xffffff)}
								onchange={(hex) => setAccentColor(node, hex)}
							/>
						</label>
						{#if componentMode}
							<label class="field">
								<span>color ← param</span>
								<select
									value={node.paramBindings?.['style.accent.fill'] ?? ''}
									onchange={(e) =>
										setParamBinding(node, 'style.accent.fill', e.currentTarget.value)}
								>
									<option value="">(none)</option>
									{#each paramsForKinds(['color', 'number']) as p (p.key)}
										<option value={p.key}>{p.key} [{p.kind}]</option>
									{/each}
								</select>
							</label>
						{/if}
					</div>
				{/if}
			</section>

			<section>
				<h3>Drop shadow</h3>
				<div class="row">
					<label class="field check">
						<input
							type="checkbox"
							checked={!!node.style?.dropShadow}
							onchange={(e) => toggleDropShadow(node, e.currentTarget.checked)}
						/>
						<span>enabled</span>
					</label>
				</div>
				{#if node.style?.dropShadow}
					<div class="row">
						<label class="field">
							<span>color</span>
							<ColorField
								value={hexFrom(node.style.dropShadow.color ?? 0x000000)}
								onchange={(hex) => setDropShadowColor(node, hex)}
							/>
						</label>
						{#if componentMode}
							<label class="field">
								<span>color ← param</span>
								<select
									value={node.paramBindings?.['style.dropShadow.color'] ?? ''}
									onchange={(e) =>
										setParamBinding(node, 'style.dropShadow.color', e.currentTarget.value)}
								>
									<option value="">(none)</option>
									{#each paramsForKinds(['color', 'number']) as p (p.key)}
										<option value={p.key}>{p.key} [{p.kind}]</option>
									{/each}
								</select>
							</label>
						{/if}
						<label class="field">
							<span>alpha</span>
							<input
								type="number"
								step="0.05"
								min="0"
								max="1"
								value={node.style.dropShadow.alpha ?? ''}
								oninput={(e) => setDropShadowNumber(node, 'alpha', e.currentTarget.valueAsNumber)}
							/>
						</label>
					</div>
					<div class="row">
						<label class="field">
							<span>blur</span>
							<input
								type="number"
								step="1"
								min="0"
								value={node.style.dropShadow.blur ?? ''}
								oninput={(e) => setDropShadowNumber(node, 'blur', e.currentTarget.valueAsNumber)}
							/>
						</label>
						<label class="field">
							<span>distance</span>
							<input
								type="number"
								step="1"
								value={node.style.dropShadow.distance ?? ''}
								oninput={(e) =>
									setDropShadowNumber(node, 'distance', e.currentTarget.valueAsNumber)}
							/>
						</label>
					</div>
					<div class="row">
						<label class="field wide">
							<span>angle (°)</span>
							<input
								type="number"
								step="1"
								value={rad2deg(node.style.dropShadow.angle)}
								oninput={(e) =>
									setDropShadowNumber(node, 'angle', deg2rad(e.currentTarget.valueAsNumber))}
							/>
						</label>
					</div>
				{/if}
			</section>
		{/if}
	{:else if node.kind === 'rect'}
		<section>
			<h3>Rect</h3>
			<div class="row">
				<label class="field">
					<span>width</span>
					<input
						type="number"
						step="1"
						value={t.width ?? node.width}
						oninput={(e) => setSpriteSize(node, 'width', e.currentTarget.valueAsNumber)}
					/>
				</label>
				<label class="field">
					<span>height</span>
					<input
						type="number"
						step="1"
						value={t.height ?? node.height}
						oninput={(e) => setSpriteSize(node, 'height', e.currentTarget.valueAsNumber)}
					/>
				</label>
			</div>
			<div class="row">
				<label class="field wide">
					<span>colour</span>
					<ColorField value={hexFrom(node.color)} onchange={(hex) => setRectColor(node, hex)} />
				</label>
			</div>
			<div class="row">
				<label class="field">
					<span>shape</span>
					<select
						value={node.shape ?? ''}
						onchange={(e) => setRectShape(node, e.currentTarget.value)}
					>
						<option value="">rectangle</option>
						<option value="wedge">wedge (a wheel slice)</option>
						<option value="triangle">triangle (pointing down)</option>
					</select>
				</label>
				{#if node.shape === 'wedge'}
					<label class="field">
						<span>slices in the circle</span>
						<input
							type="number"
							step="1"
							min="1"
							value={node.slices ?? 1}
							oninput={(e) => setRectNumber(node, 'slices', e.currentTarget.valueAsNumber, 1)}
						/>
					</label>
					{#if componentMode && componentParams.length > 0}
						<label class="field">
							<span>slices ← param</span>
							<select
								value={node.paramBindings?.['slices'] ?? ''}
								onchange={(e) => setParamBinding(node, 'slices', e.currentTarget.value)}
							>
								<option value="">(none)</option>
								{#each paramsForKinds(['number']) as p (p.key)}
									<option value={p.key}>{p.key}</option>
								{/each}
							</select>
						</label>
					{/if}
				{/if}
			</div>
			<div class="row">
				<label class="field">
					<span>fill opacity</span>
					<input
						type="number"
						step="0.05"
						min="0"
						max="1"
						value={node.fillAlpha ?? 1}
						oninput={(e) => setRectNumber(node, 'fillAlpha', e.currentTarget.valueAsNumber, 1)}
					/>
				</label>
				<label class="field">
					<span>corner radius</span>
					<input
						type="number"
						step="1"
						min="0"
						value={node.borderRadius ?? 0}
						oninput={(e) => setRectNumber(node, 'borderRadius', e.currentTarget.valueAsNumber, 0)}
					/>
				</label>
			</div>
			<div class="row">
				<label class="field">
					<span>outline width</span>
					<input
						type="number"
						step="1"
						min="0"
						value={node.borderWidth ?? 0}
						oninput={(e) => setRectNumber(node, 'borderWidth', e.currentTarget.valueAsNumber, 0)}
					/>
				</label>
				<label class="field">
					<span>outline colour</span>
					<ColorField
						value={hexFrom(node.borderColor ?? 0)}
						onchange={(hex) => setRectBorderColor(node, hex)}
					/>
				</label>
			</div>
			<p class="muted small">
				Opacity is the <strong>Transform → alpha</strong> above (0 = transparent, 1 = solid).
			</p>
		</section>
	{:else if node.kind === 'effect'}
		{@const fxDoc = placedEffect(node.effectId)}
		{@const fxParent = componentMode ? componentDraft : null}
		<section>
			<h3>Effect</h3>
			<p class="muted small">
				Invisible FX effect <strong>{effectName(node.effectId)}</strong>
				<code>{node.effectId}</code>
			</p>
			<div class="row">
				<label class="field wide">
					<span>effect</span>
					<select
						value={node.effectId}
						onchange={(e) => {
							node.effectId = e.currentTarget.value;
							dropEffectParamValues(node);
							markDirty();
						}}
					>
						{#if !effectList.some((fx) => fx.id === node.effectId)}
							<option value={node.effectId}>{node.effectId} (missing)</option>
						{/if}
						{#each effectList as fx (fx.id)}
							<option value={fx.id}>{fx.name}</option>
						{/each}
					</select>
				</label>
			</div>
			{#if fxDoc?.params?.length}
				<h4 class="sub-h">Parameters</h4>
				<p class="muted small">
					What this effect exposes (⚡ in Invisible FX). A value set here is this placement's own;
					<strong>×</strong> puts it back on the effect's default.
					{#if fxParent}
						<strong>⇡</strong> exposes it on <strong>{fxParent.name}</strong> instead: each
						placement of {fxParent.name} then sets it.
					{/if}
				</p>
				{#each fxDoc.params as p (p.id)}
					{@const fromParent = fxParent ? forwardedFrom(node, p.id) : undefined}
					{@const own = node.params?.[p.id]}
					{@const value = effectParamValue(p, own)}
					{@const range = p.kind === 'number' ? fxParamRange(p) : undefined}
					<div class="row">
						{#if fxParent && fromParent}
							<div class="field wide">
								<span>{p.id} ({FX_PARAM_KIND_LABELS[p.kind]})</span>
								<span
									class="forwarded-from"
									title="Each placement of {fxParent.name} sets this through its {fromParent} param — under Component instance on a screen, or in This game's defaults."
									>⇡ from {fxParent.name} · {fromParent}</span
								>
								<button
									type="button"
									class="reset"
									disabled={componentReadOnly}
									title="Stop taking this from {fxParent.name}: this placement uses its own value again. The {fromParent} param stays on {fxParent.name} — remove it under Component variables if nothing else reads it."
									onclick={() => unlinkFxParam(node, p)}>×</button
								>
							</div>
						{:else}
							<div class="field wide">
								<span>{p.id} ({FX_PARAM_KIND_LABELS[p.kind]})</span>
								<div class="fx-param-value">
									{#if p.kind === 'number'}
										{#if range}
											<input
												type="range"
												min={range.min}
												max={range.max}
												step={(range.max - range.min) / 100}
												value={value as number}
												disabled={componentReadOnly}
												aria-label={p.id}
												oninput={(e) => setFxParam(node, p, e.currentTarget.valueAsNumber)}
											/>
										{/if}
										<input
											type="number"
											step="any"
											min={p.min}
											max={p.max}
											value={value as number}
											disabled={componentReadOnly}
											aria-label={p.id}
											oninput={(e) => setFxParam(node, p, e.currentTarget.valueAsNumber)}
										/>
									{:else if p.kind === 'bool'}
										<input
											type="checkbox"
											checked={value === true}
											disabled={componentReadOnly}
											aria-label={p.id}
											onchange={(e) => setFxParam(node, p, e.currentTarget.checked)}
										/>
									{:else}
										<ColorField
											value={value as string}
											disabled={componentReadOnly}
											title={p.id}
											oninput={(hex) => setFxParam(node, p, hex)}
										/>
									{/if}
									{#if own !== undefined}
										<button
											type="button"
											class="reset"
											disabled={componentReadOnly}
											title="Use the effect's default ({String(p.default)})"
											onclick={() => setFxParam(node, p, undefined)}>×</button
										>
									{/if}
								</div>
							</div>
							{#if fxParent}
								{@const linkable = linkableEffectParentParams(fxParent, p)}
								<select
									class="forward-pick"
									value=""
									disabled={componentReadOnly}
									aria-label="Expose on {fxParent.name}, or take from one of its params"
									title="Expose on {fxParent.name}: each placement of {fxParent.name} then sets this. Or take it from one of {fxParent.name}'s params of the same kind."
									onchange={(e) => {
										const pick = e.currentTarget.value;
										e.currentTarget.value = '';
										forwardFxParam(node, p, pick);
									}}
								>
									<option value="">⇡</option>
									<option value={FORWARD_EXPOSE}
										>Expose on {fxParent.name} (new param {uniqueParentKey(fxParent, p.id)})</option
									>
									{#if linkable.length > 0}
										<optgroup label="Take from {fxParent.name}'s">
											{#each linkable as pp (pp.key)}
												<option value={pp.key}
													>{pp.label ? `${pp.label} · ${pp.key}` : pp.key}</option
												>
											{/each}
										</optgroup>
									{/if}
								</select>
							{/if}
						{/if}
					</div>
					{#if node.valueBindings?.some((b) => b.target === 'fxParam' && b.fxParam === p.id)}
						<p class="muted small">
							⚡ A binding under <strong>Bind to value</strong> drives {p.id}: it wins while it has
							a value.
						</p>
					{/if}
					{#if p.note}
						<p class="muted small">{p.note}</p>
					{/if}
				{/each}
			{:else if fxDoc}
				<p class="muted small">
					This effect exposes no parameters. ⚡ a row in Invisible FX to expose one, then set it
					here.
				</p>
			{/if}
			<div class="row">
				<label class="field wide">
					<span>attach to rig</span>
					<select
						value={node.hostSpineId ?? ''}
						onchange={(e) => {
							const v = e.currentTarget.value;
							if (v) node.hostSpineId = v;
							else delete node.hostSpineId;
							markDirty();
						}}
					>
						<option value="">— free (scene placement) —</option>
						{#if node.hostSpineId && !sceneRigNodes.some((s) => s.id === node.hostSpineId)}
							<option value={node.hostSpineId}>{node.hostSpineId} (missing)</option>
						{/if}
						{#each sceneRigNodes as s (s.id)}
							<option value={s.id}>{s.label}</option>
						{/each}
					</select>
				</label>
			</div>
			<p class="muted small">
				Leave <strong>free</strong> for scene placement (the effect plays at this node's position).
				Or attach it to a placed <strong>Rig</strong> in this scene: the effect then rides that rig
				— a <em>bone</em>-placed layer (set in Invisible FX) follows the rig's bone, and the rig's
				timeline events (authored in the Rigger) fire the effect on the beat.
			</p>
		</section>
	{:else if node.kind === 'flipbook'}
		{@const clip = clipOf(node.clipId)}
		<section>
			<h3>Flipbook</h3>
			{#if clip}
				<p class="muted small">
					Invisible Flipbook clip <strong>{clip.name}</strong>
					<code>{node.clipId}</code>
					· {clip.frames.length} frame{clip.frames.length === 1 ? '' : 's'}
					· {clip.fps ?? DEFAULT_CLIP_FPS}fps · {clip.loop === false ? 'plays once' : 'loops'}
				</p>
			{:else}
				<p class="muted small warn">
					Clip <code>{node.clipId}</code> is not in this project — it was deleted or renamed in
					Invisible Flipbook. The game renders <strong>nothing</strong> for it. Pick another below.
				</p>
			{/if}
			<div class="row">
				<label class="field wide">
					<span>clip</span>
					<select
						value={node.clipId}
						onchange={(e) => {
							node.clipId = e.currentTarget.value;
							markDirty();
						}}
					>
						{#if !clip}
							<option value={node.clipId}>{node.clipId} (missing)</option>
						{/if}
						{#each clipList as c (c.id)}
							<option value={c.id}>{c.name} · {c.frames.length}f</option>
						{/each}
					</select>
				</label>
			</div>
			<div class="row">
				<label class="field">
					<span>width</span>
					<input
						type="number"
						step="1"
						value={t.width ?? node.width ?? ''}
						placeholder="native"
						oninput={(e) => setFlipbookSize(node, 'width', e.currentTarget.valueAsNumber)}
					/>
				</label>
				<label class="field">
					<span>height</span>
					<input
						type="number"
						step="1"
						value={t.height ?? node.height ?? ''}
						placeholder="native"
						oninput={(e) => setFlipbookSize(node, 'height', e.currentTarget.valueAsNumber)}
					/>
				</label>
			</div>
			<div class="row">
				<label class="field">
					<span>fps</span>
					<input
						type="number"
						step="1"
						min="1"
						value={node.fps ?? ''}
						placeholder={String(clip?.fps ?? DEFAULT_CLIP_FPS)}
						oninput={(e) => {
							const v = e.currentTarget.valueAsNumber;
							if (Number.isFinite(v) && v > 0) node.fps = v;
							else delete node.fps;
							markDirty();
						}}
					/>
				</label>
				<label class="field">
					<span>loop</span>
					<select
						value={node.loop === undefined ? '' : node.loop ? 'yes' : 'no'}
						onchange={(e) => {
							const v = e.currentTarget.value;
							if (v === 'yes') node.loop = true;
							else if (v === 'no') node.loop = false;
							else delete node.loop;
							markDirty();
						}}
					>
						<option value="">clip default ({clip?.loop === false ? 'once' : 'loop'})</option>
						<option value="yes">loop</option>
						<option value="no">play once</option>
					</select>
				</label>
			</div>
			<div class="row">
				<label class="field">
					<span>direction</span>
					<select
						value={node.direction ?? ''}
						onchange={(e) => {
							const v = e.currentTarget.value;
							if (v === 'forward' || v === 'reverse' || v === 'pingpong') node.direction = v;
							else delete node.direction;
							markDirty();
						}}
					>
						<option value="">clip default ({clip?.direction ?? 'forward'})</option>
						<option value="forward">forward</option>
						<option value="reverse">reverse</option>
						<option value="pingpong">ping-pong</option>
					</select>
				</label>
				<label class="field check">
					<input
						type="checkbox"
						checked={node.flipX ?? clip?.flipX ?? false}
						onchange={(e) => {
							node.flipX = e.currentTarget.checked;
							markDirty();
						}}
					/>
					<span>mirror X</span>
				</label>
				<label class="field check">
					<input
						type="checkbox"
						checked={node.flipY ?? clip?.flipY ?? false}
						onchange={(e) => {
							node.flipY = e.currentTarget.checked;
							markDirty();
						}}
					/>
					<span>mirror Y</span>
				</label>
			</div>
			<p class="muted small">
				Frames, order and the clip's own timing are authored in <strong>Invisible Flipbook</strong>
				— re-authoring the clip updates every placement. <em>fps</em>, <em>loop</em>,
				<em>direction</em> and <em>mirror</em> here override it for THIS placement only; leave them
				blank to play the clip as authored. A blank size draws the frames at their native atlas
				size. A <em>ping-pong</em> cycle runs back through the middle frames, so it lasts nearly twice
				as long as the frame count suggests.
			</p>
			<p class="muted small">
				The canvas plays every clip on a loop so you can see it — a <em>play once</em> clip still stops
				on its last frame in the game.
			</p>
			<h4 class="sub-h">Plays on signal</h4>
			{#if cueSceneMode}
				<p class="muted small">
					When the named signal fires, this flipbook swaps to the chosen clip. The name is whatever
					a Flow <strong>Fire Cue</strong> node broadcasts — it doesn't have to be declared
					anywhere. A cue is never <em>cleared</em>: going back to the resting clip above means
					firing a second cue that names it.
				</p>
			{:else}
				<p class="muted small">
					When the signal fires, this flipbook swaps to the chosen clip. Pick one the game fires
					from its own beats, or type any Flow <strong>Fire Cue</strong> name. A cue is never
					<em>cleared</em>: going back to the resting clip above means firing a second cue that
					names it.
				</p>
			{/if}
			{#each node.cues ?? [] as cue, i (i)}
				<div class="bind-grid cue-row">
					<label class="field">
						<span>signal</span>
						<input
							type="text"
							list={SIGNAL_SUGGESTIONS_ID}
							placeholder={cueSceneMode ? 'e.g. reelsSpinning' : 'e.g. potActivate'}
							value={cue.signal}
							oninput={(e) => updateFlipbookCue(node, i, { signal: e.currentTarget.value.trim() })}
						/>
					</label>
					<label class="field">
						<span>clip</span>
						<select
							value={cue.clipId}
							onchange={(e) => updateFlipbookCue(node, i, { clipId: e.currentTarget.value })}
						>
							<option value="">(choose clip)</option>
							{#if cue.clipId && !clipOf(cue.clipId)}
								<option value={cue.clipId}>{cue.clipId} (missing)</option>
							{/if}
							{#each clipList as c (c.id)}
								<option value={c.id}>{c.name} · {c.frames.length}f</option>
							{/each}
						</select>
					</label>
					<label class="field">
						<!--
							A tri-state select, NOT a checkbox — mirroring this node's own `loop` control
							above. An unset cue `loop` means "inherit the target clip's own answer", which
							an unchecked box would draw as the phantom default "off": ticking then
							un-ticking could never get back to inherit, and "play once" over a clip
							authored looping would be unauthorable.
						-->
						<span>loop</span>
						<select
							value={cue.loop === undefined ? '' : cue.loop ? 'yes' : 'no'}
							onchange={(e) => {
								const v = e.currentTarget.value;
								updateFlipbookCue(node, i, {
									loop: v === 'yes' ? true : v === 'no' ? false : undefined,
								});
							}}
						>
							<option value=""
								>clip default ({clipOf(cue.clipId)?.loop === false ? 'once' : 'loop'})</option
							>
							<option value="yes">loop</option>
							<option value="no">play once</option>
						</select>
					</label>
					<label class="field check">
						<button
							type="button"
							class="param-remove"
							title="Remove cue"
							onclick={() => removeFlipbookCue(node, i)}>×</button
						>
					</label>
				</div>
			{/each}
			<button type="button" class="ghost-sm" onclick={() => addFlipbookCue(node)}>
				+ add cue
			</button>
		</section>
	{:else if node.kind === 'path'}
		<EditorPathNode {node} onChange={markDirty} />
	{:else if node.kind === 'tilemap'}
		<EditorTilemap {node} {projection} {mirrored} sheets={pickSheets} onChange={markDirty} />
	{:else if node.kind === 'spawnLayer'}
		<EditorSpawnLayer {node} {componentDefs} {worldCamera} onChange={markDirty} />
	{:else if node.kind === 'repeater' && isCountRepeater(node)}
		<EditorRepeaterCount
			{node}
			{componentDefs}
			segmentDef={repeaterSegmentDef}
			{componentMode}
			paramKeys={componentParams.map((p) => p.key)}
			onChange={markDirty}
		/>
	{:else if node.kind === 'repeater'}
		<section>
			<h3>Repeater</h3>
			<p class="muted small">
				Stamps one copy of a component per item of a live data source — the buy/select-feature
				primitive. The editor can't run the source, so it draws a labelled placeholder; the game
				mounts the real per-item instances. Position it with the Transform section above.
			</p>
			<div class="row">
				<label class="field wide">
					<span>data source</span>
					<select
						value={node.source}
						onchange={(e) => {
							node.source = e.currentTarget.value;
							markDirty();
						}}
					>
						<!-- An explicit empty entry: without one a repeater whose `source` is unset would
							 display as the first catalog name while the doc still holds `''`, and the field
							 could never be cleared again. -->
						<option value="">— none —</option>
						{#each repeaterSourceOptions as source (source)}
							<option value={source}>{REPEATER_SOURCE_LABELS[source] ?? source}</option>
						{/each}
					</select>
				</label>
			</div>
			<p class="muted small">
				The live list this stamps. Each is registered by the game at runtime (via <code
					>registerRepeaterSources</code
				>); a source the game doesn't register simply resolves to no items.
			</p>
			<div class="row">
				<label class="field wide">
					<span>component</span>
					<select
						value={node.componentId}
						onchange={(e) => {
							node.componentId = e.currentTarget.value;
							markDirty();
						}}
					>
						{#if !componentDefs.some((c) => c.id === node.componentId)}
							<option value={node.componentId}>{node.componentId} (missing)</option>
						{/if}
						{#each componentDefs as c (c.id)}
							<option value={c.id}>{c.name}</option>
						{/each}
					</select>
				</label>
			</div>
			<p class="muted small">
				The component instanced once per item; each item feeds its own params + <code>onSelect</code
				>
				press.
			</p>
			<div class="row">
				<label class="field">
					<span
						>direction
						<InfoTip
							>A <strong>carousel</strong> puts one item in the middle and lets the player drag,
							flick or tap another into its place; only the middle one can be selected. Give the
							component number params <code>fromCentre</code> (−1 the item on the left, 0 the
							middle, 1 the right) and <code>offCentre</code> (0 in the middle, 1 beside it), and bind
							scale, opacity or a foil’s turn to them.</InfoTip
						></span
					>
					<select
						value={node.layout.direction}
						onchange={(e) => {
							const v = e.currentTarget.value;
							const dir = v === 'grid' || v === 'column' || v === 'carousel' ? v : 'row';
							node.layout.direction = dir;
							if (dir === 'grid' && (node.layout.columns ?? 0) < 1) node.layout.columns = 3;
							markDirty();
						}}
					>
						<option value="row">row</option>
						<option value="column">column</option>
						<option value="grid">grid</option>
						<option value="carousel">carousel</option>
					</select>
				</label>
				<label class="field">
					<span>gap</span>
					<input
						type="number"
						step="1"
						min="0"
						value={node.layout.gap}
						oninput={(e) => {
							const v = e.currentTarget.valueAsNumber;
							if (Number.isFinite(v)) {
								node.layout.gap = Math.max(0, v);
								markDirty();
							}
						}}
					/>
				</label>
			</div>
			{#if node.layout.direction === 'grid'}
				<div class="row">
					<label class="field">
						<span>columns</span>
						<input
							type="number"
							step="1"
							min="1"
							value={node.layout.columns ?? ''}
							placeholder="3"
							oninput={(e) => {
								const v = e.currentTarget.valueAsNumber;
								node.layout.columns = Number.isFinite(v) && v >= 1 ? Math.round(v) : undefined;
								markDirty();
							}}
						/>
					</label>
				</div>
				<p class="muted small">Items wrap to a new row every <strong>columns</strong> items.</p>
			{/if}
		</section>
	{/if}
	{#if node.kind !== 'reelGrid'}
		<EditorValueBindings
			{node}
			{componentMode}
			{componentParams}
			{componentInputs}
			rigMeta={node.kind === 'spine' ? rigMetaFor(node.assetKey) : undefined}
			onChange={markDirty}
		/>
	{/if}
	{#if node.kind !== 'reelGrid' && isReservedElementFxId(node.id)}
		<p class="muted small warn" data-reserved-id>
			This node's id is <code>{node.id}</code>, which in the Flow means {node.id === 'stage'
				? 'the whole stage'
				: 'the reels'}: a Flow Element FX aimed at <code>{node.id}</code> plays there, not on this node.
			Its own Element FX still play. Duplicate it to give the copy an id the Flow can aim at.
		</p>
	{/if}
	<!-- Keyed by node: which rows are open is per element (entry ids repeat across nodes). -->
	{#key node.id}
		<EditorElementFx
			title={`Element FX · ${node.label || node.id}`}
			entries={node.elementFx}
			disabled={componentReadOnly}
			keyable={node.kind !== 'reelGrid'}
			cueListId={SIGNAL_SUGGESTIONS_ID}
			onChange={(next) => setElementFx(node, next)}
			preview={(entry) => playElementFxPreview({ kind: 'node', id: node.id }, entry)}
		/>
	{/key}
{/if}

<style>
	.head {
		display: flex;
		flex-direction: column;
		gap: 6px;
		margin-bottom: 14px;
		padding-bottom: 12px;
		border-bottom: 1px solid #1c1c24;
	}
	.title {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.title strong {
		color: #e8e8ee;
		font-size: 13px;
	}
	.kind {
		font-size: 10px;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: #777;
		padding: 1px 6px;
		border: 1px solid #2a2a33;
		border-radius: 4px;
	}
	.kind.locked {
		color: #f0c878;
		border-color: #3a3020;
	}
	.kind.role {
		text-transform: none;
		letter-spacing: 0;
		color: #c8a3ff;
		border-color: #2a2433;
	}
	.ctx code {
		color: #c8a3ff;
		font-family: ui-monospace, monospace;
		font-size: 11px;
	}
	.ctx {
		font-size: 11px;
		color: #777;
	}
	.ctx.override {
		color: #c8a3ff;
	}
	.ctx strong {
		color: inherit;
	}
	section {
		margin-bottom: 14px;
	}
	h3 {
		font-size: 11px;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: #888;
		margin: 0 0 8px;
	}
	.animate-keys h3 small,
	h3 small {
		font-weight: normal;
		text-transform: none;
		letter-spacing: 0;
		opacity: 0.7;
	}
	/* Rive's key button: grey outline = not animated, blue outline = animated, blue = a key here. */
	.keybtn {
		flex: 0 0 auto;
		width: 10px;
		height: 10px;
		margin: 0 4px 0 6px;
		padding: 0;
		transform: rotate(45deg);
		background: transparent;
		border: 1.5px solid #6b7280;
		border-radius: 1px;
		cursor: pointer;
	}
	.keybtn:hover {
		border-color: #a3acba;
	}
	.keybtn.animated {
		border-color: #5db0ff;
	}
	.keybtn.at {
		background: #5db0ff;
		border-color: #5db0ff;
	}
	.row {
		display: flex;
		gap: 6px;
		margin-bottom: 6px;
	}
	.field {
		flex: 1;
		display: flex;
		flex-direction: column;
		gap: 3px;
		position: relative;
	}
	.field.wide {
		flex: 1 1 100%;
	}
	.field.check {
		flex-direction: row;
		align-items: center;
		gap: 6px;
	}
	.field span {
		font-size: 10px;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: #777;
	}
	.sub-label {
		font-size: 10px;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: #777;
	}
	.row.visible-for {
		flex-wrap: wrap;
		gap: 6px 12px;
	}
	.row.anchor-presets {
		flex-wrap: wrap;
		align-items: center;
		gap: 4px 6px;
	}
	.field input[type='number'],
	.field input[type='text'],
	.field select,
	.field textarea {
		background: #0b0b10;
		border: 1px solid #2a2a33;
		border-radius: 6px;
		padding: 6px 8px;
		color: #e8e8ee;
		font-size: 12px;
		font-family: inherit;
		width: 100%;
		box-sizing: border-box;
	}
	.field textarea {
		min-height: 60px;
		resize: vertical;
	}
	.field input:focus,
	.field select:focus,
	.field textarea:focus {
		outline: none;
		border-color: #6b5bff;
	}
	.ovdot {
		position: absolute;
		top: 0;
		right: 18px;
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background: #c8a3ff;
	}
	.reset {
		position: absolute;
		top: -3px;
		right: 0;
		background: transparent;
		border: none;
		color: #c8a3ff;
		cursor: pointer;
		font-size: 14px;
		line-height: 1;
		padding: 2px 4px;
	}
	.reset:hover {
		color: #fff;
	}
	.field.check .ovdot {
		position: static;
	}
	.field.check .reset {
		position: static;
	}
	.field span.forwarded-from {
		padding: 6px 8px;
		border: 1px dashed #4a3f7a;
		border-radius: 6px;
		color: #c8a3ff;
		text-transform: none;
		letter-spacing: 0;
		font-size: 12px;
	}
	.fx-param-value {
		display: flex;
		align-items: center;
		gap: 6px;
	}
	.fx-param-value input[type='range'] {
		flex: 1 1 auto;
		min-width: 0;
	}
	.fx-param-value input[type='number'] {
		flex: 0 0 5.5em;
	}
	.fx-param-value .reset {
		position: static;
	}
	.forward-pick {
		flex: 0 0 auto;
		align-self: flex-end;
		width: 2.6em;
		background: #0b0b10;
		border: 1px solid #2a2a33;
		border-radius: 6px;
		padding: 6px 2px;
		color: #c8a3ff;
		font-size: 12px;
		cursor: pointer;
	}
	.muted {
		color: #666;
		font-size: 12px;
	}
	/* A reference that points at nothing (a deleted clip) renders NOTHING in the game and is
	   otherwise indistinguishable from an empty picker — so it is coloured, not muted. */
	.muted.warn {
		color: #d98a3a;
	}
	.override-hint {
		border-left: 3px solid #c98a2b;
		background: rgba(201, 138, 43, 0.08);
		padding: 6px 8px;
		border-radius: 3px;
		color: #9a7020;
	}
	.spin-tuning {
		margin-top: 8px;
		border-top: 1px solid #2a2433;
		padding-top: 8px;
	}
	.spin-tuning > summary {
		cursor: pointer;
		font-size: 12px;
		color: #9a8fb0;
		user-select: none;
	}
	.spin-profile {
		margin: 8px 0 4px;
		font-size: 11px;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: #888;
	}
	.spin-grid {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 6px;
	}
	.ghost-sm {
		align-self: flex-start;
		background: transparent;
		border: 1px solid #2a2a33;
		color: #ccc;
		padding: 4px 10px;
		border-radius: 6px;
		font-size: 11px;
		cursor: pointer;
	}
	.ghost-sm:hover:not(:disabled) {
		border-color: #6b5bff;
	}
	.ghost-sm:disabled {
		opacity: 0.4;
		cursor: default;
	}
	.ghost-sm.danger {
		color: #ff9a9a;
		border-color: #4a2a30;
	}
	.ghost-sm.atlas-link {
		display: inline-block;
		margin-top: 6px;
		text-decoration: none;
	}
	.slot-section {
		padding: 10px;
		border: 1px solid #2a2433;
		border-radius: 8px;
		background: #16131c;
	}
	.slot-section h3 {
		color: #c8a3ff;
	}
	.bg-section {
		padding: 10px;
		border: 1px solid #243329;
		border-radius: 8px;
		background: #131c16;
	}
	.bg-section h3 {
		color: #7ee0c0;
	}
	.slot-hint {
		margin: 4px 0 0;
		font-size: 11px;
		color: #777;
	}
	.cmp-vars,
	.cmp-defaults {
		padding: 10px;
		border: 1px solid #2a2433;
		border-radius: 8px;
		background: #16131c;
		margin-bottom: 14px;
	}
	/* Teal, not the violet of `.cmp-vars` — this block writes a DIFFERENT store (the
	   per-project sidecar) with its own save, so it must not read as part of the def. */
	.cmp-defaults {
		border-color: #234038;
	}
	.cmp-defaults h3 {
		color: #7ee0c0;
	}
	.cmp-defaults .vars-head {
		margin: 0 0 4px;
		flex-wrap: wrap;
	}
	.cmp-defaults .vars-head h3 {
		margin: 0;
	}
	.cmp-vars h3 {
		color: #c8a3ff;
	}
	.cmp-vars h4 {
		font-size: 10px;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: #999;
		margin: 10px 0 4px;
	}
	.sub-h {
		font-size: 10px;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: #888;
		margin: 8px 0 4px;
	}
	.picker {
		list-style: none;
		padding: 0;
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: 4px;
	}
	.picker li {
		display: flex;
		flex-direction: column;
		gap: 1px;
	}
	.pick {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 12px;
		color: #c8c8d0;
		cursor: pointer;
	}
	.pick-label {
		flex: 1;
	}
	.pick-kind {
		font-size: 10px;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: #777;
	}
	.param-default {
		display: flex;
		align-items: center;
		gap: 8px;
		padding-left: 4px;
	}
	.param-default > span {
		font-size: 10px;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: #777;
		width: 48px;
	}
	.param-default > input[type='text'],
	.param-default > input[type='number'] {
		flex: 1;
		min-width: 0;
	}
	.param-remove {
		margin-left: auto;
		width: 18px;
		height: 18px;
		line-height: 1;
		padding: 0;
		border: 1px solid #444;
		border-radius: 4px;
		background: transparent;
		color: #b06a6a;
		cursor: pointer;
	}
	.param-remove:hover {
		background: #3a2222;
		border-color: #774444;
	}
	.bind-grid {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}
	.bind-hint {
		font-size: 10px;
		color: #777;
		line-height: 1.3;
	}
	.cue-row {
		gap: 6px;
		padding: 8px;
		margin-bottom: 6px;
		border: 1px solid #2a2a33;
		border-radius: 6px;
	}
	.cue-row .param-remove {
		margin-left: auto;
	}
	.boot-art {
		margin: 6px 0;
		padding: 6px;
		border: 1px solid #2f5d57;
		border-radius: 4px;
		font-size: 12px;
		color: #c8c8d0;
	}
	.boot-art-bad {
		border-color: #8a6d2a;
	}
	.boot-art-title {
		font-weight: 600;
	}
	.boot-art-sheet {
		margin: 4px 0 0;
	}
	.boot-art-uses {
		display: block;
		color: #777;
	}
	.progress-preview {
		display: flex;
		align-items: center;
		gap: 6px;
		margin: 6px 0;
		padding: 6px;
		border: 1px solid #2f5d57;
		border-radius: 4px;
		font-size: 12px;
		color: #c8c8d0;
	}
	.progress-preview-title {
		font-weight: 600;
		white-space: nowrap;
	}
	.progress-preview input[type='range'] {
		flex: 1;
		min-width: 0;
	}
	.progress-preview-play {
		width: 24px;
		height: 24px;
		padding: 0;
		border: 1px solid #2a2a33;
		border-radius: 4px;
		background: #1c1c24;
		color: #7ee0c0;
		cursor: pointer;
	}
	.progress-preview-value {
		width: 36px;
		text-align: right;
		font-variant-numeric: tabular-nums;
	}
	.param-group {
		border: 1px solid #2a2a33;
		border-radius: 4px;
		margin: 6px 0;
		padding: 2px 6px 4px;
	}
	.param-group > summary {
		cursor: pointer;
		font-size: 12px;
		font-weight: 600;
		color: #c8c8d0;
		padding: 4px 2px;
		list-style: none;
	}
	.param-group > summary::-webkit-details-marker {
		display: none;
	}
	.param-group > summary::before {
		content: '▸ ';
		color: #777;
	}
	.param-group[open] > summary::before {
		content: '▾ ';
	}
	.color-cell {
		display: flex;
		align-items: center;
		gap: 6px;
	}
	.color-cell input[type='color'] {
		width: 40px;
		height: 24px;
		padding: 0;
		border: 1px solid #2a2a33;
		border-radius: 4px;
		background: transparent;
		cursor: pointer;
	}
	.input-defaults {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		padding: 2px 0 4px 22px;
	}
	.input-default {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		font-size: 11px;
		color: #8b93a1;
	}
	.input-default input[type='number'],
	.input-source-custom {
		width: 90px;
	}
	.input-source {
		max-width: 180px;
	}
	.add-param {
		display: flex;
		gap: 6px;
		margin-top: 6px;
	}
	.add-param input {
		flex: 1;
		min-width: 0;
	}
	.add-param button {
		white-space: nowrap;
	}
	.vars-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		margin: 12px 0 4px;
	}
	.vars-head h4 {
		margin: 0;
	}
	.picker-anchor {
		position: relative;
	}
	.picker-pop {
		position: absolute;
		top: calc(100% + 4px);
		right: 0;
		z-index: 20;
		width: 240px;
		max-height: 320px;
		display: flex;
		flex-direction: column;
		background: #1b1722;
		border: 1px solid #38314a;
		border-radius: 8px;
		box-shadow: 0 8px 24px rgba(0, 0, 0, 0.5);
		padding: 8px;
	}
	.picker-search {
		width: 100%;
		box-sizing: border-box;
		margin-bottom: 6px;
	}
	.picker-scroll {
		overflow-y: auto;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	.picker-group-title {
		font-size: 10px;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: #8a7aa8;
		margin: 6px 0 2px;
	}
	.picker-hint {
		margin: 0 0 4px;
	}
	.picker-empty {
		margin: 2px 0;
	}
	.picker-option {
		display: flex;
		align-items: center;
		gap: 8px;
		width: 100%;
		text-align: left;
		background: transparent;
		border: 1px solid transparent;
		border-radius: 6px;
		color: #c8c8d0;
		padding: 5px 6px;
		font-size: 12px;
		cursor: pointer;
	}
	.picker-option:hover:not(:disabled) {
		background: #251f33;
		border-color: #4a3f63;
	}
	.picker-option:disabled {
		opacity: 0.45;
		cursor: default;
	}
	.opt-label {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.opt-kind {
		font-size: 10px;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: #777;
	}
	.opt-note {
		flex: 2;
		min-width: 0;
		font-size: 10px;
		color: #666;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.opt-inuse {
		font-size: 9px;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: #7ee0c0;
		border: 1px solid #2a4a3f;
		border-radius: 4px;
		padding: 1px 4px;
	}
	.var-rows {
		list-style: none;
		padding: 0;
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: 4px;
	}
	.var-row {
		border: 1px solid #2a2433;
		border-radius: 6px;
		padding: 5px 7px;
		background: #18141f;
	}
	.var-row-head {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 12px;
		color: #c8c8d0;
	}
	.var-icon {
		color: #8a7aa8;
		font-size: 11px;
		width: 12px;
		text-align: center;
	}
	.var-name {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.var-badge {
		font-size: 9px;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: #9a9aa8;
		border: 1px solid #3a3a46;
		border-radius: 4px;
		padding: 1px 5px;
	}
	.var-badge.engine {
		color: #8fc6ff;
		border-color: #2c4564;
		background: #18222e;
	}
	.var-kind {
		font-size: 10px;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: #777;
	}
	.var-row .param-default {
		margin-top: 5px;
		padding-left: 20px;
	}
	.engine-badge {
		font-size: 10px;
		padding: 0 5px;
		border-radius: 8px;
		background: #23324a;
		color: #9cc0f0;
		border: 1px solid #36507a;
	}
</style>
