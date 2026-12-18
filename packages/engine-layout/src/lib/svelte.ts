// Component entry: import via the `engine-layout/svelte` subpath. Consumers
// that need the runtime components (games via pixi-svelte) take this; the bare
// `engine-layout` import stays Svelte-free for type-only consumers.
import LayoutScene, { type Props as LayoutSceneProps } from './LayoutScene.svelte';
import LayoutNodeView, { type Props as LayoutNodeViewProps } from './LayoutNodeView.svelte';
import ComponentInstance, {
	type Props as ComponentInstanceProps,
} from './ComponentInstance.svelte';
import FlowMount, { type Props as FlowMountProps } from './FlowMount.svelte';
import FlowScreenMount, { type Props as FlowScreenMountProps } from './FlowScreenMount.svelte';
import FlowFade, {
	type Props as FlowFadeProps,
	type FlowEntranceTransition,
} from './FlowFade.svelte';
import FlowV2Mount, {
	type Props as FlowV2MountProps,
	type MountedContainerRef,
	type ScreenNodeDrive,
	type ScreenSlot,
} from './FlowV2Mount.svelte';
import type { CinematicNodeDrive, CinematicNodeDriver } from './cinematicNodeContext';
import CatalogText, { type Props as CatalogTextProps } from './CatalogText.svelte';
import ReadoutText, { type Props as ReadoutTextProps } from './ReadoutText.svelte';
import Repeater, { type Props as RepeaterProps } from './Repeater.svelte';
import BuyFeatureScreen, { type Props as BuyFeatureScreenProps } from './BuyFeatureScreen.svelte';
import ConfirmDialog, { type Props as ConfirmDialogProps } from './ConfirmDialog.svelte';
import InfoScreens, { type Props as InfoScreensProps } from './InfoScreens.svelte';
import PaylineGridPart from './PaylineGridPart.svelte';
import Cinematic from './Cinematic.svelte';
import ElementFxPlayer, { type Props as ElementFxPlayerProps } from './ElementFxPlayer.svelte';
import KeepComponents from './KeepComponents.svelte';

export {
	Cinematic,
	LayoutScene,
	LayoutNodeView,
	ComponentInstance,
	FlowMount,
	FlowScreenMount,
	FlowFade,
	FlowV2Mount,
	CatalogText,
	ReadoutText,
	Repeater,
	BuyFeatureScreen,
	ConfirmDialog,
	InfoScreens,
	PaylineGridPart,
	ElementFxPlayer,
	KeepComponents,
};
export type {
	LayoutSceneProps,
	LayoutNodeViewProps,
	ComponentInstanceProps,
	FlowMountProps,
	FlowScreenMountProps,
	FlowFadeProps,
	FlowEntranceTransition,
	FlowV2MountProps,
	MountedContainerRef,
	ScreenNodeDrive,
	ScreenSlot,
	CinematicNodeDrive,
	CinematicNodeDriver,
	CatalogTextProps,
	ReadoutTextProps,
	RepeaterProps,
	BuyFeatureScreenProps,
	ConfirmDialogProps,
	InfoScreensProps,
	ElementFxPlayerProps,
};

// Param context (§13.2) — Svelte-dependent, so it lives on the component entry
// (the bare `engine-layout` import stays Svelte-free). The editor canvas can
// reuse the same provider/reader when it threads instance params (B3).
export { setComponentParams, getComponentParams } from './componentParamsContext';
// Signal-anim context (§8.5, rig-only) — the signal sibling of the param
// context, likewise Svelte-dependent so it lives on the component entry.
export { setComponentSignalAnims, getComponentSignalAnims } from './componentSignalContext';
export { setComponentSignalScope, getComponentSignalScope } from './componentSignalScopeContext';
// The nesting guard a `<ComponentInstance>` checks — so a coded part that mounts one can tell
// beforehand whether it would be refused (too deep, or a cycle).
export { getComponentNestState } from './componentInstanceContext';
// Which component defs have an instance on screen (reactive) — how a coded default steps aside for
// an authored twin while it is mounted.
export { isComponentMounted, sceneMountKey, trackComponentMount } from './mountedComponents';
export { registerSpawnLayerSpace, spawnLayerPoint, spawnStore } from './spawnLayers';
export {
	isCulled,
	registerProjectedWorld,
	setCulled,
	setHiding,
	setWorldCameraView,
	worldCameraView,
} from './worldCameraView.svelte';
// The isometric world (P11.4): only the arcade family imports it, and registers it.
export { default as IsoWorld } from './IsoWorld.svelte';
export { default as PropGraphic } from './PropGraphic.svelte';
export { clearSpawnProps, setSpawnProps, spawnPropsOf, type SpawnProp } from './arcadeProps.svelte';
export { setWorldProjector, setWorldZoom, worldDrawing } from './worldDrawing.svelte';
export { liftOf, liftsOn, setLifts } from './arcadeLifts.svelte';
export { clearClips, clipOf, clipsOn, setClips, type InstanceClip } from './arcadeClips.svelte';
export { BACKDROP_ART } from './backdropArt';
export {
	clearArt,
	depthOf,
	fieldArtOf,
	setCodeLooks,
	setDepths,
	setFieldArt,
	type ArtMount,
} from './arcadeArt.svelte';
// Art drawn in code mounted in a node's place: the arcade runtime's zone-art rig stamps use it too.
export { default as MountedArt } from './MountedArt.svelte';
export {
	clearMarks,
	setLinks,
	setMarks,
	startMarks,
	type InstanceLink,
	type InstanceLinkStyle,
	type InstanceMark,
} from './arcadeMarks.svelte';
