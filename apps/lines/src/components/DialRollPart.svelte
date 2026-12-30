<script lang="ts">
	import { Container } from 'pixi-svelte';
	import {
		DIAL_ROLL_KINDS,
		placedDialRollKind,
		resolveDialRollStyle,
		type DialRollParamKey,
	} from 'engine-layout';
	import { getComponentParams, getComponentSignalScope } from 'engine-layout/svelte';

	import DialRollFace from './DialRollFace.svelte';
	import { claimDialRollLook, getEnclosingDialKind } from '../game/dialRoll.svelte';

	/**
	 * The `dialRoll` component's coded part. Its `place` param says where the strip draws:
	 *
	 * - `onDial` (every Dial Roll saved before the param): it draws nothing where it is placed and
	 *   hands its look — font, colours, the miss stop's text, where the strip sits on a dial, how
	 *   fast it rolls — to the Enhancement Dials of its `dials`, each of which draws its own rolling
	 *   face (`DialRollFace`).
	 * - `here`: it draws the strip of ONE kind in its own box, so it sits, scales, turns and slants
	 *   (`skewX` / `skewY`) where the author put it and moves with whatever holds it. The kind is the
	 *   one `dials` names, or with `both` the kind of the Enhancement Dial it is drawn inside (the dial
	 *   part around it, or the dial component it is placed in); with neither it draws nothing and rolls
	 *   nothing.
	 *
	 * Unmounted ⇒ no dial rolls, and a hit or a miss plays as it did before.
	 */
	const props: Record<string, unknown> = $props();
	const instanceParams = getComponentParams();
	const enclosingDial = getEnclosingDialKind();
	const signalScope = getComponentSignalScope();

	const style = $derived(
		resolveDialRollStyle((key: DialRollParamKey) => instanceParams[key] ?? props[key]),
	);
	const placedKind = $derived(
		style.place === 'here' ? placedDialRollKind(style, enclosingDial?.(), signalScope) : undefined,
	);
	const kinds = $derived(
		style.place === 'here'
			? placedKind
				? [placedKind]
				: []
			: style.dials === 'both'
				? DIAL_ROLL_KINDS
				: [style.dials],
	);

	const claim = claimDialRollLook();
	const DEGREES = Math.PI / 180;

	$effect(() => {
		if (kinds.length > 0) claim.set({ ...style, kinds });
		else claim.release();
	});
	$effect(() => claim.release);
</script>

{#if placedKind}
	<Container skew={{ x: style.skewX * DEGREES, y: style.skewY * DEGREES }}>
		<DialRollFace kind={placedKind} look={style} />
	</Container>
{/if}
