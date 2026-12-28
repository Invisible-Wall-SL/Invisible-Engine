<script lang="ts">
	/**
	 * The Foil Light's coded part (`docs/design/pack-template.md` S1): the rays and halo behind a pack
	 * or a card, as bright as its keyable parameters (`driven`) say. A lazy chunk, as the meshes are.
	 */
	import { foilLightKeys, readFoilLightLook } from 'engine-layout';
	import { getComponentParams } from 'engine-layout/svelte';
	import { particleTimeScale } from 'pixi-svelte/particleClock';

	const props: { driven?: () => Readonly<Record<string, unknown>> | undefined } = $props();
	const instanceParams = getComponentParams();
	const look = $derived(readFoilLightLook((key) => instanceParams[key]));
	// Its own value, so another colour keeps the mesh and glides to it.
	const size = $derived(look.size);

	const build = async (size: number) => {
		const { PackLight, MeshView } = await import('pixi-svelte/packReveal');
		const mesh = new PackLight(size);
		let time = 0;
		const pose = (seconds: number) => {
			time += seconds * particleTimeScale();
			mesh.pose(foilLightKeys(props.driven?.()), look.light, time);
		};
		return { mesh, pose, MeshView };
	};
</script>

{#await build(size) then { mesh, pose, MeshView }}
	<MeshView {mesh} ontick={pose} />
{/await}
