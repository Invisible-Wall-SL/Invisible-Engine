<script lang="ts" module>
	import type { Container } from 'pixi.js';

	export type Props = {
		/** The mesh to show; fixed at creation, destroyed with this component. */
		mesh: Container;
		/** Called on every tick of the app with the seconds since the last one. */
		ontick: (seconds: number) => void;
	};
</script>

<script lang="ts">
	import { onMount } from 'svelte';

	import { getContextApp, getContextParent } from '../context.svelte';

	const props: Props = $props();
	const app = getContextApp();

	getContextParent().addToParent(props.mesh);

	onMount(() => {
		const ticker = app.stateApp.pixiApplication?.ticker;
		const tick = () => props.ontick((ticker?.deltaMS ?? 0) / 1000);
		ticker?.add(tick);
		return () => ticker?.remove(tick);
	});
</script>
