<script lang="ts" module>
	import { defineMeta } from '@storybook/addon-svelte-csf';

	const { Story } = defineMeta({
		title: 'PACK_REVEAL/foil parts',
	});
</script>

<script lang="ts">
	import { App } from 'pixi-svelte';
	import { StoryLocale, StoryGameTemplate } from 'components-storybook';
	import { LayoutScene } from 'engine-layout/svelte';
	import {
		FOIL_CARD_DEF,
		FOIL_PACK_DEF,
		registerBoundComponents,
		registerComponents,
		registerComponentTimelines,
		type CinematicDoc,
		type ComponentDef,
		type Scene,
	} from 'engine-layout';

	import FoilCardPart from '../components/FoilCardPart.svelte';
	import FoilPackPart from '../components/FoilPackPart.svelte';
	import { setContext } from '../game/context';
	import { SAMPLE_CARDS, paintFoilMask, paintFront } from './packRevealArt';

	setContext();

	/**
	 * Pack template S1 (docs/design/pack-template.md): a Foil Card and a Foil Pack animated only by a
	 * component timeline, as an author's are. The card turns from its back to its face and glows; the
	 * pack is cut, torn and lit. Both loop.
	 */
	const loop = (
		def: ComponentDef,
		channels: Record<string, [number, number][]>,
	): { def: ComponentDef; timeline: CinematicDoc } => ({
		def,
		timeline: {
			version: 1,
			id: `c_${def.id}_story`,
			name: 'story',
			host: { kind: 'component', componentId: def.id },
			playOn: 'enter',
			loop: 'loop',
			duration: 3,
			fps: 30,
			stage: { cast: [{ actorId: 'a', kind: 'node', target: def.root.children[0].label }] },
			tracks: [
				{
					kind: 'property',
					id: 'p',
					actorId: 'a',
					channels: Object.fromEntries(
						Object.entries(channels).map(([name, keys]) => [
							name,
							keys.map(([time, value]) => ({ time, value, ease: 'ease' })),
						]),
					),
				},
			],
		} as unknown as CinematicDoc,
	});
	const parts = [
		loop(FOIL_CARD_DEF, {
			alpha: [
				[0, 0],
				[0.4, 1],
			],
			'fx:flip': [
				[0.4, 180],
				[1.6, 0],
			],
			'fx:tiltX': [
				[1.6, 0],
				[2.2, 18],
				[3, 0],
			],
			'fx:tint': [
				[0, 0],
				[0.6, 1],
			],
			'fx:glow': [
				[0, 0],
				[0.6, 1],
			],
		}),
		loop(FOIL_PACK_DEF, {
			'fx:guide': [
				[0, 0],
				[0.3, 1],
			],
			'fx:cut': [
				[0.4, 0],
				[1.2, 1],
			],
			'fx:tear': [
				[1.2, 0],
				[2.2, 1],
			],
			'fx:light': [
				[1.2, 0],
				[1.6, 1],
			],
		}),
	];
	registerComponents(Object.fromEntries(parts.map(({ def }) => [def.id, def])));
	registerComponentTimelines(parts.map(({ timeline }) => timeline));
	registerBoundComponents({ FoilCardPart, FoilPackPart });

	const scene: Scene = {
		id: 'foilParts',
		name: 'foilParts',
		nodes: [
			{
				id: 'pack',
				kind: 'componentInstance',
				componentId: FOIL_PACK_DEF.id,
				x: 250,
				y: 420,
			},
			{
				id: 'card',
				kind: 'componentInstance',
				componentId: FOIL_CARD_DEF.id,
				x: 700,
				y: 420,
				params: {
					frontImage: paintFront(SAMPLE_CARDS[2]).toDataURL(),
					foilMaskImage: paintFoilMask().toDataURL(),
					tintColor: 0xb04dff,
					glowColor: 0xb04dff,
				},
			},
		],
	};
</script>

<Story name="keyed by a timeline">
	<StoryGameTemplate skipLoadingScreen={true} action={async () => {}}>
		<StoryLocale lang="en">
			<App>
				<LayoutScene {scene} />
			</App>
		</StoryLocale>
	</StoryGameTemplate>
</Story>
