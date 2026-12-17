<script lang="ts" module>
	import type { ReadoutTextPart } from './readoutText';

	export type Props = {
		/** Which of the readout's two texts this is — picks the `caption*` / `value*` params. */
		part: ReadoutTextPart;
		text: string;
		/** The bind node's own anchor (the editor's alignment knob). */
		anchor?: { x: number; y: number };
	};
</script>

<script lang="ts">
	import CatalogText from './CatalogText.svelte';
	import TextBox from './TextBox.svelte';
	import { getComponentParams } from './componentParamsContext';
	import { readoutTextLayout } from './readoutText';

	const props: Props = $props();
	const params = getComponentParams();
	const layout = $derived(readoutTextLayout(props.part, params, props.anchor));
</script>

{#if layout.box}
	<TextBox
		text={props.text}
		style={layout.style}
		boxWidth={layout.box.width}
		boxHeight={layout.box.height}
		padding={layout.box.padding}
		autoFit={layout.box.autoFit}
		x={0}
		y={0}
		anchor={layout.anchor}
		scale={undefined}
		rotation={undefined}
		alpha={undefined}
		zIndex={undefined}
	/>
{:else}
	<CatalogText x={layout.offsetX} anchor={layout.anchor} text={props.text} style={layout.style} />
{/if}
