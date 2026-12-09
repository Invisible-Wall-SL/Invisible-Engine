<script lang="ts">
	import { getComponent, isBoardStampKind } from 'engine-layout';
	import { getComponentNestState, getComponentParams } from 'engine-layout/svelte';

	import { claimBoardStamp, insideBoardStamp } from '../game/boardStamps.svelte';

	/**
	 * The coded part of a stamp component (Line Multiples, Inactive Cells, Flight Labels). It draws
	 * nothing where it is placed: it hands its `component` to the game, which draws it at every spot
	 * of its `stamp` kind (`boardStamp`). A blank component, one that is not registered, or one this
	 * part sits in hands nothing over, so the coded piece draws. Mounted inside a drawn stamp, it
	 * publishes nothing.
	 */
	const props: Record<string, unknown> = $props();
	const instanceParams = getComponentParams();
	const nest = getComponentNestState();
	const component = (): string | undefined => {
		const value = instanceParams.component ?? props.component;
		if (typeof value !== 'string' || !value || nest.visited.has(value)) return undefined;
		return getComponent(value) ? value : undefined;
	};

	const kind = props.stamp;
	const claim = !isBoardStampKind(kind) || insideBoardStamp() ? undefined : claimBoardStamp(kind);

	$effect(() => {
		claim?.set(component());
	});
	$effect(() => claim?.release);
</script>
