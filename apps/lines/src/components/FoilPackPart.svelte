<script lang="ts">
	/**
	 * The Foil Pack's coded part (`docs/design/pack-template.md` S1): a 3D wrapper at the node's place,
	 * or several fanned out, cut, torn and lit by its keyable parameters (`driven`) and nothing else. The mesh is a lazy
	 * chunk, fetched when a pack is first shown.
	 */
	import { onDestroy, untrack } from 'svelte';
	import { foilPackKeys, foilPackShape, readFoilPackLook, readFoilPackSpread } from 'engine-layout';
	import { getComponentParams } from 'engine-layout/svelte';
	import type { PointerLean } from 'pixi-svelte/packReveal';
	import { particleTimeScale } from 'pixi-svelte/particleClock';

	import { getContext } from '../game/context';
	import { packArtTexture } from '../game/packArtTexture';

	const props: { driven?: () => Readonly<Record<string, unknown>> | undefined } = $props();
	const instanceParams = getComponentParams();
	const context = getContext();
	const look = $derived(readFoilPackLook((key) => instanceParams[key]));
	const spread = $derived(
		readFoilPackSpread(
			(key) => instanceParams[key],
			context.stateLayoutDerived.layoutType() === 'portrait',
		),
	);
	// The mesh keeps its art and size for life, so only these make a new one.
	const shape = $derived(foilPackShape(look, spread.count));

	let lean: PointerLean | undefined;
	onDestroy(() => lean?.destroy());

	const build = async () => {
		const { printed, count } = untrack(() => ({ printed: look, count: spread.count }));
		const { packImage, cardBackImage, width, height } = printed;
		const art = await import('pixi-svelte/packReveal');
		const [wrapper, cardBack] = await Promise.all([
			packArtTexture(art, packImage),
			packArtTexture(art, cardBackImage),
		]);
		const mesh = new art.PackSpread(
			{ art: wrapper ?? art.printedPack(printed), width, height },
			count,
			cardBack ?? art.printedBack(),
		);
		let time = 0;
		const pose = (seconds: number) => {
			time += seconds * particleTimeScale();
			const keys = foilPackKeys(props.driven?.());
			if (keys.follow && seconds) lean ??= new art.PointerLean();
			mesh.pose(keys, look, time, spread.room, lean?.step(seconds), spread.cardsInside);
		};
		pose(0);
		return { mesh, pose, MeshView: art.MeshView };
	};
</script>

<!-- Awaited inside a key: an await that reads `shape` itself runs again when it is set to the same. -->
{#key shape}
	{#await build() then { mesh, pose, MeshView }}
		<MeshView {mesh} ontick={pose} />
	{/await}
{/key}
