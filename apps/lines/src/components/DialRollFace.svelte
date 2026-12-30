<script lang="ts">
	import { Container, Rectangle } from 'pixi-svelte';
	import { DIAL_ROLL_WINDOW_EMS, type DialRollKind, type DialRollStyle } from 'engine-layout';

	import { dialFaceLook, dialRollOf } from '../game/dialRoll.svelte';
	import RollStrip from './RollStrip.svelte';

	type Props = {
		kind: DialRollKind;
		/** A placed Dial Roll's own look; without one this is a dial's face, in the look handed over. */
		look?: DialRollStyle;
	};

	const props: Props = $props();

	/**
	 * A ROLLING DIAL'S STRIP: the shared `RollStrip` in a Dial Roll's look. An Enhancement Dial draws
	 * it over its own art, in the dial's space, in the look a Dial Roll that draws `onDial` hands
	 * over; a Dial Roll placed `here` draws it in its own box, in its own look (`look`), and the dial
	 * then draws none. It is up only while the strip rolls and eases onto its stop; the dial's Hit or
	 * Miss look then shows the stop, while a roll placed `here` keeps the stop in its window until its
	 * next respin. No Dial Roll placed, or no strip up ⇒ nothing.
	 */
	const look = $derived(props.look ?? dialFaceLook(props.kind));
	const roll = $derived(dialRollOf(props.kind));
	const style = (fill: number, face: DialRollStyle) => ({
		fontFamily: face.fontFamily,
		fontWeight: 'bold' as const,
		fontSize: face.fontSize,
		fill,
		stroke: { color: face.stroke, width: face.strokeWidth },
	});
</script>

{#if look && roll}
	{@const height = look.fontSize * DIAL_ROLL_WINDOW_EMS}
	<Container x={look.offsetX} y={look.offsetY} alpha={roll.alpha.current}>
		{#if look.plateAlpha > 0}
			<Rectangle
				anchor={0.5}
				width={look.width}
				{height}
				borderRadius={height * 0.28}
				backgroundColor={look.plate}
				backgroundAlpha={look.plateAlpha}
			/>
		{/if}
		<RollStrip
			labels={roll.labels}
			pos={roll.pos.current}
			speed={roll.speed}
			landAt={roll.landAt}
			landLabel={roll.landLabel}
			style={style(look.fill, look)}
			landStyle={roll.landMiss ? style(look.missFill, look) : undefined}
			width={look.width}
			{height}
			radius={height * 0.28}
		/>
	</Container>
{/if}
