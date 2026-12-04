<script lang="ts" module>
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
		 *  container, after the overlay, and lift their HUD above that band while a screen is up, so
		 *  the HUD draws over the screen and stays usable (its seed's dim stops above the bar). */
		zIndex: number;
	};
</script>

<script lang="ts">
	import { Container } from 'pixi-svelte';

	import LayoutScene from './LayoutScene.svelte';

	const { scene, zIndex }: Props = $props();
</script>

<!-- Keyed by screen, so a page change mounts the next page's screen afresh (its scroll at the top). -->
{#if scene}
	{#key scene.id}
		<Container {zIndex}>
			<LayoutScene {scene} />
		</Container>
	{/key}
{/if}
