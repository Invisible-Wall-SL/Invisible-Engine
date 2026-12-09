<script lang="ts" module>
	import { defineMeta } from '@storybook/addon-svelte-csf';

	const { Story } = defineMeta({
		title: 'PACK_REVEAL/component',
	});
</script>

<script lang="ts">
	import { App } from 'pixi-svelte';
	import { StoryLocale, StoryGameTemplate } from 'components-storybook';
	import { LayoutScene } from 'engine-layout/svelte';
	import {
		PACK_REVEAL_DEF,
		registerBoundComponents,
		registerComponents,
		type Scene,
	} from 'engine-layout';

	import PackRevealPart from '../components/PackRevealPart.svelte';
	import { setContext } from '../game/context';
	import { packRevealHost, readRevealCards } from '../game/packReveals';
	import { SAMPLE_CARDS, paintFoilMask, paintFront } from './packRevealArt';

	setContext();

	/**
	 * Pack reveal R3 (docs/design/pack-reveal.md): the built-in `packReveal` component placed in a
	 * scene and driven through the seam its Flow actions call, as a slot game drives it. The wrapper and the
	 * card back are unset, so their stand-ins draw; the card faces arrive as URLs (data URLs here),
	 * the last one broken on purpose. `window.__packRevealFlow` holds what the buttons did:
	 * `opened` counts openings and `finished` the blocking opens that resolved.
	 */
	registerComponents({ [PACK_REVEAL_DEF.id]: PACK_REVEAL_DEF });
	registerBoundComponents({ PackRevealPart });

	const scene: Scene = {
		id: 'packRevealStory',
		name: 'packRevealStory',
		nodes: [
			{
				id: 'pack',
				kind: 'componentInstance',
				componentId: PACK_REVEAL_DEF.id,
				x: 450,
				y: 420,
				params: { areaWidth: 900, areaHeight: 800 },
			},
		],
	};

	const foilMask = paintFoilMask().toDataURL();
	const cards = [
		...SAMPLE_CARDS.map((card) => ({
			id: card.id,
			name: card.name,
			image: paintFront(card).toDataURL(),
			rarity: card.rarity,
			value: card.hp,
			foilMask,
		})),
		{ id: 'lost', name: 'Lost Face', image: '/no-such-card.png', rarity: 'legendary', value: 500 },
	];
	const probe = { opened: 0, finished: 0 };
	(globalThis as { __packRevealFlow?: unknown }).__packRevealFlow = probe;

	// What `flowEffects.ts` `packRevealOpen` / `packRevealSkip` / `packRevealNext` do (that module
	// cannot be imported into a story on its own: it initialises with the whole book-event map).
	const open = (picked: typeof cards, auto: boolean) => {
		probe.opened += 1;
		const done = packRevealHost('packReveal')?.open({
			cards: readRevealCards(picked),
			auto,
			holdOnReveal: false,
		});
		void Promise.resolve(done).then(() => (probe.finished += 1));
	};
	const act = (name: 'skip' | 'next') => packRevealHost('packReveal')?.[name]();
</script>

<Story name="opened from Flow">
	<StoryGameTemplate skipLoadingScreen={true} action={async () => {}}>
		<StoryLocale lang="en">
			<App>
				<LayoutScene {scene} />
			</App>
		</StoryLocale>
	</StoryGameTemplate>
	<div class="bar">
		<button onclick={() => open([cards[3]], false)}>Open 1</button>
		<button onclick={() => open(cards, true)}>Open 5, auto</button>
		<button onclick={() => act('skip')}>Skip</button>
		<button onclick={() => act('next')}>Next</button>
	</div>
</Story>

<style>
	.bar {
		position: fixed;
		left: 50%;
		bottom: 16px;
		transform: translateX(-50%);
		display: flex;
		gap: 8px;
		z-index: 1000;
	}
	.bar button {
		padding: 6px 14px;
		border-radius: 999px;
		border: 1px solid #556;
		background: #111522;
		color: #dde;
		cursor: pointer;
	}
</style>
