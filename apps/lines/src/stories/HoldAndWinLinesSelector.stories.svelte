<script lang="ts" module>
	import { defineMeta } from '@storybook/addon-svelte-csf';

	const { Story } = defineMeta({
		title: 'MODE_HOLD_AND_WIN/lines selector',
	});
</script>

<script lang="ts">
	import { App, Rectangle } from 'pixi-svelte';
	import { StoryLocale, StoryGameTemplate } from 'components-storybook';
	import { boolSource, valueSource } from 'engine-game';
	import { LayoutScene } from 'engine-layout/svelte';
	import {
		getFullSceneSet,
		LINES_SELECTOR_DEF,
		LINES_STEP_DEF,
		registerComponentActions,
		registerComponents,
		registerComponentValues,
		registerComponentVisibility,
		TEXT_BOX_DEF,
		type Scene,
	} from 'engine-layout';

	import CoinBoardLinesSelector from '../components/CoinBoardLinesSelector.svelte';
	import {
		coinBoardLinesStep,
		setCoinBoardLineCount,
		startCoinBoardLines,
		stateCoinBoard,
	} from '../game/coinBoard.svelte';
	import { setContext } from '../game/context';
	import { stateXstate, stateXstateDerived } from '../game/stateXstate';

	setContext();

	/**
	 * A coin board's lines selector at its HUD spot, playing 1 of 1 / 5 / 10 lines, so its − is greyed
	 * out and its + is not. One story each:
	 * - as an older coin board draws it: the coded `CoinBoardLinesSelector`;
	 * - as a new coin board draws it: the template's Lines selector screen, a Lines Selector of plain
	 *   nodes fed as the game feeds it, which must draw what the first story draws.
	 * `window.__probe()` reads the lines played.
	 */
	registerComponents({
		linesSelector: LINES_SELECTOR_DEF,
		linesStep: LINES_STEP_DEF,
		textBox: TEXT_BOX_DEF,
	});

	(globalThis as { __IE_COIN_BOARD__?: unknown }).__IE_COIN_BOARD__ = {
		lines: { selection: 'player', choices: [1, 5, 10], default: 1 },
	};
	(globalThis as { __IE_COIN_BOARD_PICKS_LINES__?: unknown }).__IE_COIN_BOARD_PICKS_LINES__ = true;
	stateXstate.value = 'idle';
	startCoinBoardLines();

	const set = getFullSceneSet('holdAndWin', { coinBoard: true });
	const scene = (id: string): Scene | undefined => set?.scenes.find((s) => s.id === id);
	const bar = scene('hudBar');
	const screen = scene('linesSelector');

	registerComponentValues({ coinBoardLines: valueSource(() => stateCoinBoard.lineCount ?? 0) });
	registerComponentVisibility({ linesSelectorShow: boolSource(() => true) });
	const linesStepAction = (step: 1 | -1) => ({
		onpress: () => {
			const to = coinBoardLinesStep(step);
			if (to !== undefined) setCoinBoardLineCount(to);
		},
		disabled: boolSource(
			() => !stateXstateDerived.isIdle() || coinBoardLinesStep(step) === undefined,
		),
	});
	registerComponentActions({ linesFewer: linesStepAction(-1), linesMore: linesStepAction(1) });

	Object.assign(window, { __probe: () => ({ lines: stateCoinBoard.lineCount }) });
</script>

{#snippet stage(authored: boolean)}
	<StoryGameTemplate skipLoadingScreen={true} action={async () => {}}>
		<StoryLocale lang="en">
			<App>
				<Rectangle width={1200} height={720} backgroundColor={0x14213d} />
				{#if authored && screen}
					<LayoutScene scene={screen} />
				{:else if !authored}
					<CoinBoardLinesSelector {bar} />
				{/if}
			</App>
		</StoryLocale>
	</StoryGameTemplate>
{/snippet}

<Story name="as it ships (coded)">
	{@render stage(false)}
</Story>

<Story name="the Lines selector screen (plain nodes)">
	{@render stage(true)}
</Story>
