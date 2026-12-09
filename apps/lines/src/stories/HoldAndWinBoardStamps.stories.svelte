<script lang="ts" module>
	import { defineMeta } from '@storybook/addon-svelte-csf';

	const { Story } = defineMeta({
		title: 'MODE_HOLD_AND_WIN/board stamps',
	});
</script>

<script lang="ts">
	import { onMount } from 'svelte';

	import { App, Container, Rectangle } from 'pixi-svelte';
	import { MainContainer } from 'components-layout';
	import { StoryLocale, StoryGameTemplate } from 'components-storybook';
	import { BoardContainer, respinCellKey } from 'engine-game';
	import { LayoutScene } from 'engine-layout/svelte';
	import {
		FLIGHT_LABEL_DEF,
		FLIGHT_LABELS_DEF,
		INACTIVE_CELL_DEF,
		INACTIVE_CELLS_DEF,
		LINE_MULTIPLE_DEF,
		LINE_MULTIPLES_DEF,
		registerBoundComponents,
		registerComponents,
		type Scene,
	} from 'engine-layout';

	import BoardStamp from '../components/BoardStamp.svelte';
	import CoinBoardLockedCells from '../components/CoinBoardLockedCells.svelte';
	import FlightLayer from '../components/FlightLayer.svelte';
	import RespinHeldSymbol from '../components/RespinHeldSymbol.svelte';
	import { boardStamp } from '../game/boardStamps.svelte';
	import { setContext } from '../game/context';
	import { flyTo, stateFlights } from '../game/flights.svelte';
	import { stateRespinBoard } from '../game/stateRespinBoard.svelte';

	setContext();

	/**
	 * The three pieces a Hold and Win board stamps cell by cell, on a dark backdrop: a coin board's
	 * inactive cells (one V line active, so ten cells, side by side and stacked), a held coin's "×3"
	 * and a flight's "+2", held at its start. One story each:
	 * - as an older game draws them: nothing placed, so the coded pieces;
	 * - as a new game draws them: the Inactive Cells, Line Multiples and Flight Labels placed, each
	 *   stamping its component — plain nodes that must draw what the first story draws.
	 * `window.__probe()` reads the stamps claimed and the flights in the air.
	 */
	registerComponents({
		lineMultiples: LINE_MULTIPLES_DEF,
		lineMultiple: LINE_MULTIPLE_DEF,
		inactiveCells: INACTIVE_CELLS_DEF,
		inactiveCell: INACTIVE_CELL_DEF,
		flightLabels: FLIGHT_LABELS_DEF,
		flightLabel: FLIGHT_LABEL_DEF,
	});
	registerBoundComponents({ BoardStamp });

	(globalThis as { __IE_COIN_BOARD__?: unknown }).__IE_COIN_BOARD__ = {
		lines: { selection: 'fixed', active: ['4'] },
	};
	const HELD = { reel: 2, row: 1, symbol: { name: 'H1' } };
	stateRespinBoard.marks = { [respinCellKey(HELD.reel, HELD.row)]: '×3' };

	const placer = (id: string, componentId: string, component: string) => ({
		id,
		kind: 'componentInstance' as const,
		componentId,
		x: 0,
		y: 0,
		params: { component },
	});
	const scene: Scene = {
		id: 'stamps',
		name: 'Stamps',
		nodes: [
			placer('inactive-cells', 'inactiveCells', 'inactiveCell'),
			placer('line-multiples', 'lineMultiples', 'lineMultiple'),
			placer('flight-labels', 'flightLabels', 'flightLabel'),
		],
	};

	onMount(() => {
		// Until the game's App has mounted the flight layer, a flight lands at once: try again.
		const timer = setInterval(() => {
			void flyTo({ x: 300, y: 620 }, { x: 900, y: 620 }, 'toTotal', {
				label: '+2',
				trailless: true,
			});
			const flight = stateFlights.list.at(-1);
			if (!flight) return;
			flight.durationMs = 1e12;
			clearInterval(timer);
		}, 500);
		Object.assign(window, {
			__probe: () => ({
				stamps: {
					lineMultiple: boardStamp('lineMultiple') ?? null,
					inactiveCell: boardStamp('inactiveCell') ?? null,
					flightLabel: boardStamp('flightLabel') ?? null,
				},
				flights: stateFlights.list.map((flight) => flight.phase),
			}),
		});
		return () => clearInterval(timer);
	});
</script>

{#snippet stage(placed: boolean)}
	<StoryGameTemplate skipLoadingScreen={true} action={async () => {}}>
		<StoryLocale lang="en">
			<App>
				<Rectangle width={1200} height={720} backgroundColor={0x14213d} />
				{#if placed}
					<LayoutScene {scene} />
				{/if}
				<MainContainer>
					<BoardContainer>
						<CoinBoardLockedCells />
						<RespinHeldSymbol cell={HELD} entry={1} />
					</BoardContainer>
				</MainContainer>
				<Container>
					<FlightLayer />
				</Container>
			</App>
		</StoryLocale>
	</StoryGameTemplate>
{/snippet}

<Story name="as it ships (coded)">
	{@render stage(false)}
</Story>

<Story name="the stamps (plain nodes)">
	{@render stage(true)}
</Story>
