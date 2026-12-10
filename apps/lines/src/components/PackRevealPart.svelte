<script lang="ts">
	/**
	 * The `packReveal` component's coded part (`docs/design/pack-reveal.md`): the card-pack opening
	 * moment at the instance's place. It registers under the instance's `name` (`game/packReveals.ts`)
	 * and draws nothing until a Flow `packRevealOpen` hands it cards; then it fetches the drawing
	 * (`pixi-svelte/packReveal`, a lazy chunk no other game loads) and the card faces, plays one pack
	 * per card and raises the pack reveal's Flow events. The game's turbo shortens every beat.
	 */
	import { onDestroy, untrack } from 'svelte';
	import { parseScopedFrameRef, readPackRevealLook, type PackRevealLook } from 'engine-layout';
	import { getComponentParams } from 'engine-layout/svelte';
	import { particleTimeScale } from 'pixi-svelte/particleClock';
	import type {
		PackRevealEvent,
		PackRevealOptions,
		PackRevealStage,
		RevealCardArt,
	} from 'pixi-svelte/packReveal';

	import {
		raisePackReveal,
		registerPackReveal,
		type PackRevealRequest,
		type RevealCardData,
	} from '../game/packReveals';
	import { stateApp } from '../game/stateApp';

	type Drawing = typeof import('pixi-svelte/packReveal');
	type Opening = {
		request: PackRevealRequest;
		options: PackRevealOptions;
		arts: RevealCardArt[];
		finish: () => void;
	};

	const props: Record<string, unknown> = $props();
	const instanceParams = getComponentParams();
	const param = (key: string): unknown => instanceParams[key] ?? props[key];
	const look = $derived(readPackRevealLook(param));

	let drawing = $state.raw<Drawing>();
	let opening = $state.raw<Opening>();
	let stage: PackRevealStage | undefined;
	let serial = 0;

	const isUrl = (ref: string) => /^(https?:|data:|blob:|\/)/.test(ref);

	const texture = async (art: Drawing, ref: string | undefined) => {
		if (!ref) return undefined;
		if (isUrl(ref)) {
			try {
				return await art.loadTexture(ref);
			} catch (error) {
				console.warn(`[pack reveal] the image "${ref}" did not load; a stand-in is drawn`, error);
				return undefined;
			}
		}
		const assets = stateApp.loadedAssets as Record<string, unknown> | undefined;
		const found = assets?.[ref] ?? assets?.[parseScopedFrameRef(ref).region];
		return art.isTexture(found) ? found : undefined;
	};

	const prepare = async (
		art: Drawing,
		with_: PackRevealLook,
		cards: RevealCardData[],
	): Promise<{ options: PackRevealOptions; arts: RevealCardArt[] }> => {
		const [packArt, cardBack, faces] = await Promise.all([
			texture(art, with_.packImage),
			texture(art, with_.cardBackImage),
			Promise.all(
				cards.map(async (card) => ({
					front: await texture(art, card.image),
					foilMask: await texture(art, card.foilMask || undefined),
				})),
			),
		]);
		return {
			options: {
				packArt: packArt ?? art.placeholderPack(with_.packWidth, with_.packHeight),
				cardBack: cardBack ?? art.placeholderBack(with_.cardWidth, with_.cardHeight),
				packWidth: with_.packWidth,
				packHeight: with_.packHeight,
				cardWidth: with_.cardWidth,
				cardHeight: with_.cardHeight,
				cardRadius: with_.cardRadius,
				lightColor: with_.lightColor,
				rarityOrder: with_.rarities.map((rarity) => rarity.id),
				rarities: Object.fromEntries(with_.rarities.map((rarity) => [rarity.id, rarity])),
			},
			arts: cards.map((card, i) => ({
				id: card.id,
				rarity: card.rarity,
				front:
					faces[i].front ??
					art.placeholderFront(with_.cardWidth, with_.cardHeight, card.name || card.id),
				foilMask: faces[i].foilMask,
			})),
		};
	};

	const close = () => {
		const ended = opening;
		opening = undefined;
		stage = undefined;
		ended?.finish();
	};

	const open = (request: PackRevealRequest): Promise<void> => {
		close();
		const mine = ++serial;
		const with_ = look;
		return new Promise<void>((finish) => {
			(async () => {
				const art = drawing ?? (await import('pixi-svelte/packReveal'));
				drawing = art;
				const prepared = await prepare(art, with_, request.cards);
				if (mine !== serial) return finish();
				opening = { request, ...prepared, finish };
			})().catch((error: unknown) => {
				console.warn('[pack reveal] the opening did not start', error);
				finish();
			});
		});
	};

	const onevent = (event: PackRevealEvent) => {
		const current = opening;
		if (!current) return;
		const target = look.name;
		if (event.type === 'sliced')
			raisePackReveal('packRevealSliced', { target, index: event.index });
		if (event.type === 'teased') {
			raisePackReveal('packRevealTeased', {
				target,
				index: event.index,
				step: event.step,
				rarity: event.rarity,
			});
		}
		if (event.type === 'revealed') {
			const card = current.request.cards[event.index];
			raisePackReveal('packRevealRevealed', {
				target,
				index: event.index,
				id: card?.id ?? '',
				rarity: card?.rarity ?? '',
				value: card?.value ?? 0,
			});
		}
		if (event.type === 'done') {
			close();
			raisePackReveal('packRevealDone', { target, count: event.count });
		}
	};

	const oncreate = (created: PackRevealStage) => {
		stage = created;
		created.timeScale = particleTimeScale;
		if (opening) created.open(opening.arts);
	};

	$effect(() => {
		const name = look.name;
		return untrack(() =>
			registerPackReveal(name, {
				open,
				next: () => stage?.next(),
				skip: () => stage?.skip(),
				slam: () => {
					if (stage && stage.phase !== 'shown') stage.skip();
				},
			}),
		);
	});

	onDestroy(() => {
		serial++;
		close();
	});
</script>

{#if drawing && opening}
	{#key opening}
		<drawing.PackReveal
			options={opening.options}
			width={look.areaWidth}
			height={look.areaHeight}
			auto={opening.request.auto}
			holdOnReveal={opening.request.holdOnReveal}
			{onevent}
			{oncreate}
		/>
	{/key}
{/if}
