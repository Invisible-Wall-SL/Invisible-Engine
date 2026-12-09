<script lang="ts">
	import type { ComponentInstanceNode } from 'engine-layout';
	import { ComponentInstance } from 'engine-layout/svelte';

	import { markInsideBoardStamp } from '../game/boardStamps.svelte';

	type Props = {
		/** The stamp's component (`boardStamp`). */
		component: string;
		/** Unique per spot. */
		id: string;
		/** What the spot feeds it (its `fedParams`). */
		params: Record<string, unknown>;
	};

	const props: Props = $props();

	/** One spot's stamp: its component, at the caller's origin, fed the spot's params. */
	markInsideBoardStamp();

	const node = $derived<ComponentInstanceNode>({
		kind: 'componentInstance',
		id: props.id,
		componentId: props.component,
		x: 0,
		y: 0,
		params: props.params,
	});
</script>

{#key props.component}
	<ComponentInstance {node} />
{/key}
