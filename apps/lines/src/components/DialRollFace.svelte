<script lang="ts">
	import { Container, Rectangle } from 'pixi-svelte';

	import { dialRollLook, dialRollOf, type DialRollKind } from '../game/dialRoll.svelte';
	import RollStrip from './RollStrip.svelte';

	type Props = { kind: DialRollKind };

	const props: Props = $props();

	/**
	 * A ROLLING DIAL'S FACE: the shared `RollStrip` over an Enhancement Dial, in the look a placed
	 * Dial Roll hands over. Drawn by the dial's own part, in the dial's space, so it moves and pulses
	 * with it. It is up only while the strip rolls and eases onto its stop; the dial's Hit or Miss
	 * look then shows the stop. No Dial Roll placed, or no strip rolling ⇒ nothing.
	 */
	/** The window's height, in labels' heights. */
	const WINDOW_EMS = 1.5;

	const look = $derived(dialRollLook(props.kind));
	const roll = $derived(dialRollOf(props.kind));
	const style = (fill: number, face: NonNullable<typeof look>) => ({
		fontFamily: face.fontFamily,
		fontWeight: 'bold' as const,
		fontSize: face.fontSize,
		fill,
		stroke: { color: face.stroke, width: face.strokeWidth },
	});
</script>

{#if look && roll}
	{@const height = look.fontSize * WINDOW_EMS}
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
