<script lang="ts" module>
	/**
	 * The operator platform jackpot's cue (any kind) — a NOTIFICATION, for authored sound and FX, that
	 * its celebration has started (`presentPlatformJackpotWin`). `scope` is the tier again, the key a
	 * jackpot tile listens on (Phase 12a).
	 */
	export type EmitterEventPlatformJackpot = {
		type: 'platformJackpotCelebration';
		tier: string;
		amount: number;
		scope?: string;
	};
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';
	import { Tween } from 'svelte/motion';
	import { backOut } from 'svelte/easing';
	import { Container } from 'pixi-svelte';
	import { getComponentParams } from 'engine-layout/svelte';
	import { scopeKey } from 'utils-event-emitter';

	import { getContext } from '../game/context';

	/**
	 * The `jackpotTile` component's coded part (Hold and Win Phase 12c). The author's own nodes inside
	 * it — the built-in's frame, caption and value — arrive as `skin` and draw at its origin, pulsed
	 * when the tile's OWN tier is won (`winPulseScale`; 1, the default, keeps the tile still, as it
	 * always was). The tier comes from the tile's `source`: `jackpot.<tier>` pulses on a Hold and Win
	 * jackpot win of that tier, `platformJackpot.<tier>` on the operator platform's. With nothing
	 * inside, the tile is whatever else its def draws. Placed straight on a screen (a node bound to
	 * this part, as the Hold and Win template's tiles are), its own `source` and `winPulseScale` props
	 * stand in for the instance's params.
	 */
	const props: { skin?: Snippet; source?: string; winPulseScale?: number } = $props();
	const params = getComponentParams();
	const context = getContext();

	const pulse = new Tween(1);
	const pulseOnWin = (family: string, tier: string) => {
		const ownSource = params.source ?? props.source;
		const source = typeof ownSource === 'string' ? ownSource : '';
		if (source.split('.')[0] !== family || scopeKey(source) !== scopeKey(tier)) return;
		const ownPeak = params.winPulseScale ?? props.winPulseScale;
		const peak = typeof ownPeak === 'number' ? ownPeak : 1;
		if (!(peak > 0) || peak === 1) return;
		pulse.set(peak, { duration: 0 }).then(() => pulse.set(1, { duration: 450, easing: backOut }));
	};
	context.eventEmitter.subscribeOnMount({
		respinJackpotWin: (event) => pulseOnWin('jackpot', event.tier),
		platformJackpotCelebration: (event) => pulseOnWin('platformJackpot', event.tier),
	});
</script>

{#if props.skin}
	<Container scale={pulse.current}>
		{@render props.skin()}
	</Container>
{/if}
