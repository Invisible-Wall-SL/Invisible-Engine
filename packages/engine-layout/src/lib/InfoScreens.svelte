<script lang="ts" module>
	import type { InfoLayoutKind } from 'game-config';

	import type { Scene } from './types';

	export type Props = {
		/**
		 * The authored `infoPage` screen for the info page on screen, or `undefined` — the modal is
		 * closed, or that page has no screen and the coded info overlay draws it. Games resolve it
		 * from the modal state and the shared page sequencing (`infoPages.ts`), so engine-layout stays
		 * state-agnostic, as `<BuyFeatureScreen>`'s `open` does.
		 */
		scene: Scene | undefined;
		/** Its z-index among its siblings. Games mount it inside the coded overlay's `LAYER_BAND_TOP`
		 *  container, after the overlay: above the game, as the coded page is, and clipped at the
		 *  page's foot (`bottom`), so the HUD bar under the foot stays visible and usable. */
		zIndex: number;
		/** `info.theme.bottom`: where the page stops on each layout, read live — the screen is clipped
		 *  there whatever its nodes say, as the coded overlay stops. Absent ⇒ the default per layout. */
		bottom?: Partial<Record<InfoLayoutKind, number>>;
		/** `info.theme.right`: where the page stops on its right on each layout, read live. The screen
		 *  is clipped there too — unless one of its own controls sits right of the line (a screen made
		 *  before pages had a right edge): then it is left whole, and stays closable. */
		right?: Partial<Record<InfoLayoutKind, number>>;
	};
</script>

<script lang="ts">
	import { Container, Rectangle } from 'pixi-svelte';
	import { getContextLayout } from 'utils-layout';

	import LayoutScene from './LayoutScene.svelte';
	import { infoPageBottom, infoPageEdgeX, infoPageFootY, infoPageRight } from './infoPages';
	import { infoScreenClearsRight } from './infoScreens';
	import { setViewFloorContext } from './viewFloorContext';

	const { scene, zIndex, bottom, right }: Props = $props();
	const { stateLayoutDerived } = getContextLayout();

	// The page's foot in the window (the coded overlay's own line). The screen is masked to it — its
	// dim, its cards and its buttons stop there, and nothing under it takes a press meant for the HUD
	// — and a scroll viewport inside ends at it (`viewFloorContext.ts`).
	const standard = $derived(stateLayoutDerived.mainLayoutStandard());
	const foot = $derived(
		Math.max(
			0,
			infoPageFootY(
				stateLayoutDerived.canvasSizes().height,
				standard,
				infoPageBottom(bottom, stateLayoutDerived.layoutKind(), standard.height),
			),
		),
	);
	setViewFloorContext(() => foot);

	// The page's right edge in the window (the coded overlay's own line): the screen is masked to it
	// as it is to the foot, so the HUD's side column beside the board shows and takes its presses.
	// Never at the cost of the screen's own controls (`infoScreenClearsRight`).
	const clipWidth = $derived.by(() => {
		const canvas = stateLayoutDerived.canvasSizes();
		const edge = infoPageEdgeX(
			canvas.width,
			standard,
			infoPageRight(right, stateLayoutDerived.layoutKind(), standard.width),
		);
		if (!scene || edge >= canvas.width) return canvas.width;
		const view = {
			...(scene.space === 'canvas' ? stateLayoutDerived.anchorFrame() : canvas),
			scale: standard.scale,
		};
		return infoScreenClearsRight(scene, stateLayoutDerived.layoutType(), view, edge)
			? Math.max(0, edge)
			: canvas.width;
	});
</script>

<!-- Keyed by screen, so a page change mounts the next page's screen afresh (its scroll at the top). -->
{#if scene}
	{#key scene.id}
		<Container {zIndex}>
			<Rectangle isMask width={clipWidth} height={foot} />
			<LayoutScene {scene} />
		</Container>
	{/key}
{/if}
