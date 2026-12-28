<script lang="ts">
	import { resolve } from '$app/paths';

	/** Director's two ways in: a new game, or new art for one that exists (ADR-0016 §1). */
	const { current }: { current: 'new' | 'repaint' } = $props();
</script>

<nav class="tabs" aria-label="Director">
	<a href={resolve('/(app)/director')} aria-current={current === 'new' ? 'page' : undefined}
		>New game</a
	>
	<a
		href={resolve('/(app)/director/repaint')}
		aria-current={current === 'repaint' ? 'page' : undefined}>Repaint</a
	>
</nav>

<style>
	.tabs {
		display: flex;
		gap: 4px;
	}
	a {
		padding: 6px 14px;
		border-radius: 8px;
		color: #b9b9c4;
		font-size: 13px;
		font-weight: 600;
		text-decoration: none;
	}
	a:hover {
		background: #1c1c26;
	}
	a[aria-current] {
		background: #23232e;
		color: #e8e8ee;
	}
</style>
