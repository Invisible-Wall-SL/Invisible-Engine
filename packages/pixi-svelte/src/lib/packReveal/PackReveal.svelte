<script lang="ts" module>
	import { PackRevealStage, type PackRevealEvent, type PackRevealOptions } from './PackRevealStage';

	export type Props = {
		/** The art and sizes; fixed at creation. */
		options: PackRevealOptions;
		/** The centre of the area the moment plays in, and that area's size. */
		x?: number;
		y?: number;
		width: number;
		height: number;
		/** Every beat is divided by this (turbo). */
		speed?: number;
		auto?: boolean;
		holdOnReveal?: boolean;
		onevent?: (event: PackRevealEvent) => void;
		oncreate?: (stage: PackRevealStage) => void;
	};
</script>

<script lang="ts">
	import { onMount } from 'svelte';

	import { getContextApp, getContextParent } from '../context.svelte';

	const props: Props = $props();
	const app = getContextApp();
	const parentContext = getContextParent();

	const stage = new PackRevealStage(props.options);
	stage.onEvent = props.onevent;
	parentContext.addToParent(stage);
	props.oncreate?.(stage);

	$effect(() => {
		stage.position.set(props.x ?? 0, props.y ?? 0);
		stage.layout(props.width, props.height);
		stage.speed = props.speed ?? 1;
		stage.auto = props.auto ?? false;
		stage.holdOnReveal = props.holdOnReveal ?? false;
		stage.onEvent = props.onevent;
	});

	onMount(() => {
		let last = performance.now();
		let frame = 0;
		const ticker = app.stateApp.pixiApplication?.ticker;
		const tick = () => stage.update((ticker?.deltaMS ?? 16.7) / 1000);
		const loop = (now: number) => {
			stage.update((now - last) / 1000);
			last = now;
			frame = requestAnimationFrame(loop);
		};
		if (ticker) ticker.add(tick);
		else frame = requestAnimationFrame(loop);
		return () => {
			ticker?.remove(tick);
			cancelAnimationFrame(frame);
		};
	});
</script>
