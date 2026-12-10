<script lang="ts">
	import { onMount, onDestroy, type Snippet } from 'svelte';

	import { getContextApp } from '../context.svelte';

	import InitialiseApplication from './InitialiseApplication.svelte';
	import InitialiseParent from './InitialiseParent.svelte';
	import AssetsLoader from './AssetsLoader.svelte';
	import MemoryHud from './MemoryHud.svelte';

	type Props = {
		children: Snippet;
		/** The game's loading screen, drawn while the rest of the game loads (`AssetsLoader`). */
		loading?: Snippet;
	};

	const props: Props = $props();
	const context = getContextApp();

	onMount(() => context.stateApp.reset());
	onDestroy(() => context.stateApp.reset());
</script>

<InitialiseApplication>
	<InitialiseParent>
		<AssetsLoader loading={props.loading}>
			{@render props.children()}
		</AssetsLoader>
	</InitialiseParent>
</InitialiseApplication>

<!-- On-device memory readout — inert unless the URL carries `?memhud=1`. -->
<MemoryHud />
