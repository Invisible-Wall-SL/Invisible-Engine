<script lang="ts" module>
	export type Props = {
		/** The window y the content may not reach below (`viewFloorContext.ts`). */
		floor: () => number;
		/** Called with the room between this point and the floor, in this point's own px, whenever it
		 *  changes (negative when the point is already under the floor). */
		onroom: (room: number) => void;
	};
</script>

<script lang="ts">
	import * as PIXI from 'pixi.js';
	import { getContextParent } from 'pixi-svelte';

	// An empty point at its parent's origin that reports how far the floor is below it. Where it
	// sits in the window is the whole parent chain's doing (the screen's window scale, the node's
	// place, a layout change), so it is read off the live transform each rendered frame and reported
	// only on a change of half a pixel or more: a settled screen does one matrix read a frame.
	const props: Props = $props();
	const probe = new PIXI.Container();
	const world = new PIXI.Matrix();
	let last = Number.NaN;
	probe.onRender = () => {
		const { d, ty } = probe.getGlobalTransform(world, false);
		const room = (props.floor() - ty) / (Math.abs(d) || 1);
		if (Math.abs(room - last) < 0.5) return;
		last = room;
		props.onroom(room);
	};

	getContextParent().addToParent(probe);
</script>
