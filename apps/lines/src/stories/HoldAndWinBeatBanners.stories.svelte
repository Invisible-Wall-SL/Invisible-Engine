<script lang="ts" module>
	import { defineMeta } from '@storybook/addon-svelte-csf';

	const { Story } = defineMeta({
		title: 'MODE_HOLD_AND_WIN/beat banners',
	});
</script>

<script lang="ts">
	import { onMount, tick } from 'svelte';

	import { MainContainer } from 'components-layout';
	import { StoryGameTemplate, StoryLocale } from 'components-storybook';
	import { BoardContainer, textSource } from 'engine-game';
	import {
		BUILTIN_COMPONENTS,
		getFullSceneSet,
		registerComponents,
		registerComponentValues,
		type LayoutNode,
	} from 'engine-layout';
	import { LayoutNodeView } from 'engine-layout/svelte';
	import { App, Container, Rectangle } from 'pixi-svelte';

	import HoldAndWinBanner from '../components/HoldAndWinBanner.svelte';
	import { getContext, setContext } from '../game/context';
	import type { HoldAndWinBannerView } from '../game/holdAndWinBanner.svelte';
	import { showHoldAndWinBanner, stateHoldAndWinBanner } from '../game/holdAndWinBanner.svelte';

	setContext();
	const context = getContext();

	/**
	 * The four beat banners, each as the coded banner draws it and as the template's screen draws
	 * it: the banner screen's node at the coded banner's spot, its lines fed by the banner as in the
	 * game. `window.__show(screen)` puts one up; the two stories must draw the same pixels.
	 */
	const BANNERS: Record<string, Omit<HoldAndWinBannerView, 'id'>> = {
		luckySpin: { kind: 'luckySpin', title: 'LUCKY SPIN', size: 'large' },
		jackpotWin: { kind: 'jackpot', title: 'GRAND JACKPOT', detail: '$2,000.00', size: 'large' },
		featureIntroBanner: { kind: 'featureIntro', title: 'HOLD AND WIN', size: 'large' },
		featureOutroBanner: { kind: 'featureOutro', title: 'TOTAL WIN $20.00', size: 'large' },
	};

	const scenes = getFullSceneSet('holdAndWin')?.scenes ?? [];
	const bannerNode = (screen: string): LayoutNode => {
		const node = scenes.find((scene) => scene.id === screen)?.nodes[0];
		if (!node) throw new Error(`no ${screen} screen`);
		const { overrides: _overrides, screenAnchor: _anchor, ...rest } = node;
		return { ...rest, x: 0, y: 0 } as LayoutNode;
	};

	registerComponents(Object.fromEntries(BUILTIN_COMPONENTS.map((def) => [def.id, def])));
	registerComponentValues({
		holdAndWinBanner: textSource(() => stateHoldAndWinBanner.current?.title ?? ''),
		holdAndWinBannerDetail: textSource(() => stateHoldAndWinBanner.current?.detail ?? ''),
	});

	let screen = $state<string | undefined>();
	const centre = $derived.by(() => {
		const { width, height } = context.stateGameDerived.boardLayout();
		return { x: width / 2, y: height / 2 };
	});

	onMount(() => {
		Object.assign(window, {
			__show: async (id: string) => {
				stateHoldAndWinBanner.current = null;
				screen = id;
				await tick();
				await new Promise((resolve) => requestAnimationFrame(resolve));
				showHoldAndWinBanner(BANNERS[id]);
			},
		});
	});
</script>

{#snippet stage(authored: boolean)}
	<StoryGameTemplate skipLoadingScreen={true} action={async () => {}}>
		<StoryLocale lang="en">
			<App>
				<Rectangle width={4000} height={4000} backgroundColor={0x14213d} />
				{#if authored}
					{#if screen}
						<MainContainer>
							<BoardContainer>
								<Container x={centre.x} y={centre.y} visible={!!stateHoldAndWinBanner.current}>
									{#key screen}
										<LayoutNodeView node={bannerNode(screen)} />
									{/key}
								</Container>
							</BoardContainer>
						</MainContainer>
					{/if}
				{:else}
					<HoldAndWinBanner />
				{/if}
			</App>
		</StoryLocale>
	</StoryGameTemplate>
{/snippet}

<Story name="as it ships (coded banner)">
	{@render stage(false)}
</Story>

<Story name="the template's screens">
	{@render stage(true)}
</Story>
