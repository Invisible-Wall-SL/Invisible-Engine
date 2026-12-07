<script lang="ts" module>
	import { defineMeta } from '@storybook/addon-svelte-csf';

	const { Story } = defineMeta({
		title: 'MODE_HOLD_AND_WIN/locked cell',
	});
</script>

<script lang="ts">
	import { onMount } from 'svelte';

	import { Anchor, App, Container, Rectangle, resolveAnchor } from 'pixi-svelte';
	import { StoryLocale, StoryGameTemplate } from 'components-storybook';
	import { LayoutScene } from 'engine-layout/svelte';
	import {
		LOCKED_CELL_DEF,
		LOCKED_ROW_DEF,
		registerBoundComponents,
		registerComponents,
		type Scene,
	} from 'engine-layout';

	import RespinLockedCell from '../components/RespinLockedCell.svelte';
	import RespinLockedRows from '../components/RespinLockedRows.svelte';
	import { setContext } from '../game/context';
	import { respinLockedLook } from '../game/stateRespinBoard.svelte';

	setContext();

	/**
	 * The locked cells of an expanding respin board, a 3×2 block as the board stamps them, on a dark
	 * backdrop so the white ring shows. One story each:
	 * - as an older game draws them: no Locked Row placed, so the coded plate;
	 * - as a new game draws them: the Locked Row draws each as a Locked Cell, the coded plate as plain
	 *   nodes, which must draw what the first story draws.
	 * `window.__probe()` reads the look and the LOCKED texts drawn.
	 */
	registerComponents({ lockedRow: LOCKED_ROW_DEF, lockedCell: LOCKED_CELL_DEF });
	registerBoundComponents({ RespinLockedRows });

	const scene: Scene = {
		id: 'lockedRows',
		name: 'Locked rows',
		nodes: [
			{
				id: 'locked-rows',
				kind: 'componentInstance',
				componentId: 'lockedRow',
				x: 0,
				y: 0,
				params: { lockedComponent: 'lockedCell' },
			},
		],
	};

	const CELLS = [0, 1, 2].flatMap((reel) => [3, 4].map((row) => ({ reel, row })));

	type Node = NonNullable<ReturnType<typeof resolveAnchor>>;
	const textsUnder = (node: Node): Node[] =>
		node.children.flatMap((child: Node) => [
			...('text' in child ? [child] : []),
			...textsUnder(child),
		]);

	onMount(() => {
		Object.assign(window, {
			__probe: () => {
				const grid = resolveAnchor('grid');
				return {
					look: respinLockedLook(),
					locked: grid
						? textsUnder(grid).filter((node) => 'text' in node && node.text === 'LOCKED').length
						: 0,
				};
			},
		});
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
				<Container x={200} y={-200}>
					<Anchor name="grid" />
					{#each CELLS as cell (`${cell.reel}:${cell.row}`)}
						<RespinLockedCell reel={cell.reel} row={cell.row} />
					{/each}
				</Container>
			</App>
		</StoryLocale>
	</StoryGameTemplate>
{/snippet}

<Story name="as it ships (coded plate)">
	{@render stage(false)}
</Story>

<Story name="the Locked Cell (plain nodes)">
	{@render stage(true)}
</Story>
