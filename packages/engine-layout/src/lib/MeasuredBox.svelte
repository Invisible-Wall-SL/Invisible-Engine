<script lang="ts" module>
	import type { Snippet } from 'svelte';

	export type Props = {
		x: number;
		y: number;
		/** Called with the content's drawn height (its local bottom edge) whenever it changes. */
		onmeasure: (height: number) => void;
		children: Snippet;
	};
</script>

<script lang="ts">
	import * as PIXI from 'pixi.js';
	import { createContextParent, getContextParent } from 'pixi-svelte';

	// A container that reports how tall its content draws — a repeater item whose height its design
	// box cannot tell (wrapping text), so a measured column stacks it by what it really drew.
	// Measured each rendered frame and reported only on a change of half a pixel or more, so a
	// settled list does no work beyond the bounds read.
	const props: Props = $props();
	const container = new PIXI.Container();
	$effect(() => {
		container.position.set(props.x, props.y);
	});
	let last = -1;
	container.onRender = () => {
		const height = Math.max(0, container.getLocalBounds().maxY);
		if (Math.abs(height - last) < 0.5) return;
		last = height;
		props.onmeasure(height);
	};

	getContextParent().addToParent(container);
	createContextParent(container);
</script>

<div hidden>{@render props.children()}</div>
