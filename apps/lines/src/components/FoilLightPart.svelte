<script lang="ts">
	/**
	 * The Foil Light's coded part (`docs/design/pack-template.md` S1): the rays and halo behind a pack
	 * or a card, as bright as its keyable parameters (`driven`) say. A lazy chunk, as the meshes are.
	 */
	import { untrack } from 'svelte';
	import { foilLightKeys, readFoilLightLook } from 'engine-layout';
	import { getComponentParams } from 'engine-layout/svelte';
	import { particleTimeScale } from 'pixi-svelte/particleClock';

	type Keys = ReturnType<typeof foilLightKeys>;

	const props: { driven?: () => Readonly<Record<string, unknown>> | undefined } = $props();
	const instanceParams = getComponentParams();
	const look = $derived(readFoilLightLook((key) => instanceParams[key]));
	const art = import('pixi-svelte/packReveal');

	/** Posed as it is made: it may be drawn before its first tick. */
	const lit = <Light extends { pose: (keys: Keys, color: number, time: number) => void }>(
		mesh: Light,
	) => {
		let time = 0;
		const pose = (seconds: number) => {
			time += seconds * particleTimeScale();
			mesh.pose(foilLightKeys(props.driven?.()), look.light, time);
		};
		untrack(() => pose(0));
		return { mesh, pose };
	};
</script>

{#await art then { PackLight, MeshView }}
	{#key look.size}
		{@const light = lit(new PackLight(untrack(() => look.size)))}
		<MeshView mesh={light.mesh} ontick={light.pose} />
	{/key}
{/await}
