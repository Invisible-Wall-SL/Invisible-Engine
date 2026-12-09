<script lang="ts">
	import type { Snippet } from 'svelte';
	import { Tween } from 'svelte/motion';
	import { backOut } from 'svelte/easing';
	import { Anchor, Container } from 'pixi-svelte';
	import { TOTAL_WIN_BAR_ANCHOR } from 'engine-layout';
	import { getComponentParams } from 'engine-layout/svelte';

	import { getContext } from '../game/context';
	import { FLIGHT_TARGET_TOTAL } from '../game/flights.svelte';

	/**
	 * The `totalWinBar` component's coded part (Hold and Win Phase 12c). The author's own nodes inside
	 * it — the built-in's frame, caption and value — arrive as `skin` and draw at its origin, pulsed on
	 * every head that lands in the total (`landPulseScale`; 1, the default, keeps the bar still, as it
	 * always was). With `catchesCoins` on it registers `TOTAL_WIN_BAR_ANCHOR`, so those heads land on
	 * this bar instead of the HUD's win meter; off, the default, they fly where they always did. With
	 * nothing inside, it draws nothing and a catch lands on its origin. Placed straight on a screen
	 * (a node bound to this part, as the Hold and Win template's bar is), its own `catchesCoins` and
	 * `landPulseScale` props stand in for the instance's params.
	 *
	 * A STAND-IN (`standIn`, mounted by `<ComponentInstance>` for a def that `standsFor` this part but
	 * no longer binds it) draws nothing and still catches the coins on the instance when asked to. It
	 * does not pulse: the def's own nodes are not inside it.
	 */
	const {
		skin,
		standIn = false,
		catchesCoins,
		landPulseScale,
	}: {
		skin?: Snippet;
		standIn?: boolean;
		catchesCoins?: boolean;
		landPulseScale?: number;
	} = $props();
	const params = getComponentParams();
	const context = getContext();
	const catches = $derived((params.catchesCoins ?? catchesCoins) === true);

	const pulse = new Tween(1);
	context.eventEmitter.subscribeOnMount({
		flightArrive: (event) => {
			if (event.target !== FLIGHT_TARGET_TOTAL) return;
			const ownPeak = params.landPulseScale ?? landPulseScale;
			const peak = typeof ownPeak === 'number' ? ownPeak : 1;
			if (!(peak > 0) || peak === 1) return;
			pulse.set(peak, { duration: 0 }).then(() => pulse.set(1, { duration: 450, easing: backOut }));
		},
	});
</script>

{#if skin && !standIn}
	<Container scale={pulse.current}>
		{#if catches}<Anchor name={TOTAL_WIN_BAR_ANCHOR} />{/if}
		{@render skin()}
	</Container>
{:else if catches}
	<Anchor name={TOTAL_WIN_BAR_ANCHOR} />
{/if}
