<script lang="ts">
	import { Container, Graphics } from 'pixi-svelte';
	import { SYMBOL_SIZE } from 'engine-game';
	import { CELL_TILE_SIZE } from 'engine-layout';

	import BoardStampView from './BoardStampView.svelte';
	import { boardStamp } from '../game/boardStamps.svelte';
	import { coinBoardInactiveOverlay, coinBoardLockedCells } from '../game/coinBoard.svelte';
	import { pieceRemoved } from '../game/holdAndWinBannerScreen.svelte';
	import { cellWindow, getSymbolSeat, stateGameDerived } from '../game/stateGame.svelte';

	/**
	 * A COIN BOARD's locked cells (`docs/design/hold-and-win-coin-board.md` §1.4) — the cells no
	 * active payline crosses, which never spin and stay blank. Each draws as the Inactive Cells'
	 * component (`boardStamp`), fitted to its cell and fed the Game Config's `inactiveOverlay` as
	 * `color` and `alpha`; else the coded look, that colour over the lot in one fill, redrawn when the
	 * active lines change — unless the author deleted the Inactive cells screen.
	 */
	const overlay = $derived(coinBoardInactiveOverlay());
	const cells = $derived(coinBoardLockedCells());
	const columnPitch = $derived(SYMBOL_SIZE + stateGameDerived.boardGeometry().columnExtraLocal);
	const stamp = $derived(boardStamp('inactiveCell'));
	const stampParams = $derived(
		overlay ? { color: parseInt(overlay.color.slice(1), 16), alpha: overlay.alpha } : {},
	);
</script>

{#if overlay && cells.length > 0}
	{#if stamp}
		{#each cells as { reel, row } (`${reel}:${row}`)}
			{@const box = cellWindow(reel, row)}
			<Container
				x={getSymbolSeat(reel, row).x}
				y={box.top + box.height / 2}
				scale={{ x: columnPitch / CELL_TILE_SIZE, y: box.height / CELL_TILE_SIZE }}
			>
				<BoardStampView
					component={stamp}
					id={`inactiveCell-${reel}-${row}`}
					params={{ reel, row, ...stampParams }}
				/>
			</Container>
		{/each}
	{:else if !pieceRemoved('inactiveCells')}
		<Graphics
			draw={(graphics) => {
				for (const { reel, row } of cells) {
					const seat = getSymbolSeat(reel, row);
					const box = cellWindow(reel, row);
					graphics.rect(seat.x - columnPitch / 2, box.top, columnPitch, box.height);
				}
				graphics.fill({ color: overlay.color, alpha: overlay.alpha });
			}}
		/>
	{/if}
{/if}
