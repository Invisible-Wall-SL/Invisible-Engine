<script lang="ts">
	/**
	 * The Foil Pack's coded part (`docs/design/pack-template.md` S1): a 3D wrapper at the node's place,
	 * cut, torn and lit by its keyable parameters (`driven`) and nothing else. The mesh is a lazy
	 * chunk, fetched when a pack is first shown.
	 */
	import { onDestroy, untrack } from 'svelte';
	import { foilPackKeys, readFoilPackLook } from 'engine-layout';
	import { getComponentParams } from 'engine-layout/svelte';
	import type { PointerLean } from 'pixi-svelte/packReveal';
	import { particleTimeScale } from 'pixi-svelte/particleClock';

	import { packArtTexture } from '../game/packArtTexture';

	const props: { driven?: () => Readonly<Record<string, unknown>> | undefined } = $props();
	const instanceParams = getComponentParams();
	const look = $derived(readFoilPackLook((key) => instanceParams[key]));
	// The mesh keeps its art and size for life, so only these make a new one.
	const shape = $derived(JSON.stringify([look.packImage, look.width, look.height]));

	let lean: PointerLean | undefined;
	onDestroy(() => lean?.destroy());

	const build = async (_shape: string) => {
		const { packImage, width, height } = untrack(() => look);
		const art = await import('pixi-svelte/packReveal');
		const wrapper = (await packArtTexture(art, packImage)) ?? art.placeholderPack(width, height);
		const mesh = new art.PackMesh({ art: wrapper, width, height });
		let time = 0;
		const pose = (seconds: number) => {
			time += seconds * particleTimeScale();
			const keys = foilPackKeys(props.driven?.());
			if (keys.follow && seconds) lean ??= new art.PointerLean();
			art.poseFoilPack(mesh, keys, look, time, lean?.step(seconds));
		};
		pose(0);
		return { mesh, pose, MeshView: art.MeshView };
	};
</script>

{#await build(shape) then { mesh, pose, MeshView }}
	<MeshView {mesh} ontick={pose} />
{/await}
