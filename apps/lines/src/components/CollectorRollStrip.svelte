<script lang="ts">
	import { Container, Rectangle, Text } from 'pixi-svelte';
	import { SYMBOL_SIZE } from 'engine-game';
	import { CELL_TILE_SIZE } from 'engine-layout';

	import type { CollectorRollLook, CollectorRollView } from '../game/collectorRoll.svelte';
	import { getSymbolSeat } from '../game/stateGame.svelte';
	import { respinSeatRow } from '../game/stateRespinBoard.svelte';
	import RollStrip from './RollStrip.svelte';

	type Props = { roll: CollectorRollView; look: CollectorRollLook };

	const props: Props = $props();

	/**
	 * ONE COLLECTOR'S ROLL: a one-label window over its collector, in the placed Collector Roll's
	 * look, running the shared `RollStrip`. Once the reel rests on its stop the label is drawn over
	 * the window, in its own colour, so its pop is not clipped. A blank dims.
	 *
	 * Sized on one cell's box ({@link CELL_TILE_SIZE} square), which the board fits to each cell.
	 */
	/** The window, in labels' heights and in an em of the font. */
	const WINDOW_EMS = 1.5;
	const WINDOW_WIDTH_EMS = 4.6;
	const BLANK_ALPHA = 0.4;

	const unit = SYMBOL_SIZE / CELL_TILE_SIZE;
	const seat = $derived(getSymbolSeat(props.roll.reel, respinSeatRow(props.roll.row)));
	const fontSize = $derived(props.look.fontSize * unit);
	const height = $derived(fontSize * WINDOW_EMS);
	const width = $derived(fontSize * WINDOW_WIDTH_EMS);
	const landed = $derived(
		props.roll.phase === 'add' || props.roll.phase === 'multiply' || props.roll.phase === 'none',
	);

	const fillOf = (phase: CollectorRollView['phase']): number =>
		phase === 'add'
			? props.look.addFill
			: phase === 'multiply'
				? props.look.multiplyFill
				: props.look.fill;
	const style = (fill: number) => ({
		fontFamily: props.look.fontFamily,
		fontWeight: 'bold' as const,
		fontSize,
		fill,
		stroke: { color: props.look.stroke, width: props.look.strokeWidth * unit },
	});
	const stripStyle = $derived(style(props.look.fill));
	const landedStyle = $derived(style(fillOf(props.roll.phase)));

	const windowAlpha = $derived(
		props.roll.alpha.current * (props.roll.phase === 'none' ? BLANK_ALPHA : 1),
	);
</script>

<Container
	x={seat.x + props.look.offsetX * SYMBOL_SIZE * seat.scale}
	y={seat.y + props.look.offsetY * SYMBOL_SIZE * seat.scale}
	scale={seat.scale}
	alpha={windowAlpha}
>
	{#if props.look.plateAlpha > 0}
		<Rectangle
			anchor={0.5}
			{width}
			{height}
			borderRadius={height * 0.28}
			backgroundColor={props.look.plate}
			backgroundAlpha={props.look.plateAlpha}
			borderColor={props.look.fill}
			borderWidth={Math.max(1, 1.5 * unit)}
			borderAlpha={0.75}
		/>
	{/if}
	<RollStrip
		labels={props.roll.labels}
		pos={props.roll.pos.current}
		speed={props.roll.speed}
		landAt={props.roll.landAt}
		landLabel={props.roll.landLabel}
		style={stripStyle}
		{width}
		{height}
		radius={height * 0.28}
		hidden={landed}
	/>
	{#if landed && props.roll.landLabel}
		<Text
			anchor={0.5}
			text={props.roll.landLabel}
			style={landedStyle}
			scale={props.roll.pop.current}
		/>
	{/if}
</Container>
