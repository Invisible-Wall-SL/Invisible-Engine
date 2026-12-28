<script lang="ts">
	/**
	 * The Foil Card's coded part (`docs/design/pack-template.md` S1): a 3D card at the node's place,
	 * posed by its keyable parameters (`driven`) and nothing else. The mesh is a lazy chunk, fetched
	 * when a card is first shown.
	 */
	import { onDestroy, untrack } from 'svelte';
	import { foilCardKeys, readFoilCardLook } from 'engine-layout';
	import { getComponentParams } from 'engine-layout/svelte';
	import type { PointerLean } from 'pixi-svelte/packReveal';
	import { particleTimeScale } from 'pixi-svelte/particleClock';

	import { packArtTexture } from '../game/packArtTexture';

	const props: { driven?: () => Readonly<Record<string, unknown>> | undefined } = $props();
	const instanceParams = getComponentParams();
	const look = $derived(readFoilCardLook((key) => instanceParams[key]));
	// The mesh keeps its art and size for life, so only these make a new one.
	const shape = $derived(
		JSON.stringify([
			look.frontImage,
			look.backImage,
			look.foilMaskImage,
			look.width,
			look.height,
			look.radius,
		]),
	);

	let lean: PointerLean | undefined;
	onDestroy(() => lean?.destroy());

	const build = async (_shape: string) => {
		const { frontImage, backImage, foilMaskImage, width, height, radius } = untrack(() => look);
		const art = await import('pixi-svelte/packReveal');
		const [front, back, foilMask] = await Promise.all([
			packArtTexture(art, frontImage),
			packArtTexture(art, backImage),
			packArtTexture(art, foilMaskImage),
		]);
		const mesh = new art.CardMesh({
			front: front ?? art.placeholderFront(width, height, ''),
			back: back ?? art.placeholderBack(width, height),
			foilMask,
			width,
			height,
			radius,
		});
		let time = 0;
		const pose = (seconds: number) => {
			time += seconds * particleTimeScale();
			const keys = foilCardKeys(props.driven?.());
			if (keys.follow && seconds) lean ??= new art.PointerLean();
			art.poseFoilCard(mesh, keys, look, time, lean?.step(seconds));
		};
		pose(0);
		return { mesh, pose, MeshView: art.MeshView };
	};
</script>

{#await build(shape) then { mesh, pose, MeshView }}
	<MeshView {mesh} ontick={pose} />
{/await}
