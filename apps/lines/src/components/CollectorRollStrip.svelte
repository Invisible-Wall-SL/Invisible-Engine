<script lang="ts">
	import { untrack } from 'svelte';
	import { Container, Rectangle, Text } from 'pixi-svelte';
	import { SYMBOL_SIZE } from 'engine-game';
	import { CELL_TILE_SIZE } from 'engine-layout';

	import type { CollectorRollLook, CollectorRollView } from '../game/collectorRoll.svelte';
	import { getSymbolSeat } from '../game/stateGame.svelte';
	import { respinSeatRow } from '../game/stateRespinBoard.svelte';

	type Props = { roll: CollectorRollView; look: CollectorRollLook };

	const props: Props = $props();

	/**
	 * ONE COLLECTOR'S ROLL: a one-label window over its collector, in the placed Collector Roll's
	 * look. Behind the window's mask a vertical strip of labels runs downward; each label stretches
	 * and thins with the strip's speed, so a fast reel reads as a streak and the slow-down brings the
	 * labels back into focus. The slot the reel stops on prints the dealt stop; once it rests there
	 * it is drawn over the window, in its own colour, so its pop is not clipped. A blank dims.
	 *
	 * Sized on one cell's box ({@link CELL_TILE_SIZE} square), which the board fits to each cell.
	 */
	const SLOTS = 5;
	/** The window, in labels' heights and in an em of the font. */
	const WINDOW_EMS = 1.5;
	const WINDOW_WIDTH_EMS = 4.6;
	/** How far a label stretches, and how far it thins, at full speed. */
	const STREAK_STRETCH = 0.9;
	const STREAK_FADE = 0.5;
	const BLANK_ALPHA = 0.4;

	const unit = SYMBOL_SIZE / CELL_TILE_SIZE;
	const seat = $derived(getSymbolSeat(props.roll.reel, respinSeatRow(props.roll.row)));
	const fontSize = $derived(props.look.fontSize * unit);
	const height = $derived(fontSize * WINDOW_EMS);
	const width = $derived(fontSize * WINDOW_WIDTH_EMS);
	const pos = $derived(props.roll.pos.current);
	const landed = $derived(
		props.roll.phase === 'add' || props.roll.phase === 'multiply' || props.roll.phase === 'none',
	);

	/** The strip's speed as a share of its spinning speed, read off the frames it moved in. */
	let streak = $state(0);
	let last = { pos: untrack(() => props.roll.pos.current), at: performance.now() };
	$effect(() => {
		const now = performance.now();
		const moved = Math.abs(pos - last.pos);
		const seconds = (now - last.at) / 1000;
		last = { pos, at: now };
		if (seconds <= 0) return;
		streak = Math.min(1, moved / seconds / props.roll.speed);
	});

	const labelAt = (slot: number): string =>
		slot === props.roll.landAt
			? (props.roll.landLabel ?? '')
			: (props.roll.labels[
					((slot % props.roll.labels.length) + props.roll.labels.length) % props.roll.labels.length
				] ?? '');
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

	/** Five labels cover the window and a label either side; each keeps its text while it crosses. */
	const slots = $derived.by(() => {
		const centre = Math.round(pos);
		return Array.from({ length: SLOTS }, (_, k) => {
			const slot = centre - 2 + ((((k - (centre - 2)) % SLOTS) + SLOTS) % SLOTS);
			return { k, text: labelAt(slot), y: (pos - slot) * height, hidden: landed };
		});
	});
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
	<Container>
		<Rectangle isMask anchor={0.5} {width} {height} borderRadius={height * 0.28} />
		{#each slots as slot (slot.k)}
			<Text
				anchor={0.5}
				y={slot.y}
				text={slot.text}
				style={stripStyle}
				visible={!slot.hidden}
				scale={{ x: 1, y: 1 + streak * STREAK_STRETCH }}
				alpha={1 - streak * STREAK_FADE}
			/>
		{/each}
	</Container>
	{#if landed && props.roll.landLabel}
		<Text
			anchor={0.5}
			text={props.roll.landLabel}
			style={landedStyle}
			scale={props.roll.pop.current}
		/>
	{/if}
</Container>
