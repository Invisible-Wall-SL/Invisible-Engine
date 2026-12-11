<script lang="ts" module>
	import type { Snippet } from 'svelte';

	export type Props = {
		/** The key the content below is remounted on: a play of the timeline driving the screen. */
		play: () => unknown;
		children: Snippet;
	};
</script>

<script lang="ts">
	import { setComponentKeep } from './componentKeep';

	/**
	 * Around a screen remounted for each play of a timeline driving it: the component instances on
	 * it carry on across the remount instead of starting over (`componentKeep.ts`).
	 */
	const { play, children }: Props = $props();
	setComponentKeep(() => play());
</script>

{@render children()}
