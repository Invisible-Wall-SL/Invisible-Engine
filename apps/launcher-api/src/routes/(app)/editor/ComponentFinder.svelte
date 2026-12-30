<script lang="ts">
	/**
	 * The find bar over a component list: a search box, category and source chips, and the
	 * A to Z / library order switch. ONE implementation for every component list in the editor
	 * (the Scene side's two lists, the Components side's Browse and Library), so they find the
	 * same way. It renders the list itself through `children`, handed the components left.
	 *
	 * The bar shows from `MIN_TO_FIND` components up; a shorter list is only sorted.
	 */
	import type { ComponentDef } from 'engine-layout';
	import type { Snippet } from 'svelte';

	import {
		CATEGORIES,
		FIND_ALL,
		findComponents,
		isFinding,
		type ComponentFind,
	} from './componentList.client';
	import { componentSort } from './componentSort.client.svelte';

	const MIN_TO_FIND = 8;

	interface Props {
		components: ComponentDef[];
		children: Snippet<[ComponentDef[]]>;
	}
	const { components, children }: Props = $props();

	let filter = $state({ ...FIND_ALL });
	const find = $derived<ComponentFind>({ ...filter, sort: componentSort.value });
	const showBar = $derived(components.length >= MIN_TO_FIND);
	const found = $derived(
		findComponents(components, showBar ? find : { ...FIND_ALL, sort: find.sort }),
	);

	const categories = $derived(
		CATEGORIES.map((c) => ({
			...c,
			count: components.filter((d) => d.category === c.id).length,
		})).filter((c) => c.count > 0),
	);
	const projectCount = $derived(components.filter((d) => d.scope === 'project').length);
	const hasBothScopes = $derived(projectCount > 0 && projectCount < components.length);
	const byName = $derived(componentSort.value === 'name');

	function clear(): void {
		filter = { ...FIND_ALL };
	}
</script>

{#if showBar}
	<div class="finder">
		<div class="top">
			<input
				type="search"
				class="q"
				placeholder="Find a component"
				aria-label="Find a component by name"
				bind:value={filter.query}
				onkeydown={(e) => {
					if (e.key === 'Escape' && filter.query) {
						e.stopPropagation();
						filter.query = '';
					}
				}}
			/>
			<button
				type="button"
				class="sort"
				title={byName
					? 'Sorted A to Z. Click for the library order.'
					: 'In the library order. Click to sort A to Z.'}
				aria-label={byName ? 'Sorted A to Z' : 'In the library order'}
				aria-pressed={byName}
				onclick={() => componentSort.set(byName ? 'library' : 'name')}
			>
				A–Z
			</button>
		</div>
		{#if categories.length > 1 || hasBothScopes}
			<div class="chips">
				{#if categories.length > 1}
					<button
						type="button"
						class="chip"
						aria-pressed={filter.category === 'all'}
						onclick={() => (filter.category = 'all')}
					>
						All
					</button>
					{#each categories as c (c.id)}
						<button
							type="button"
							class="chip"
							aria-pressed={filter.category === c.id}
							onclick={() => (filter.category = filter.category === c.id ? 'all' : c.id)}
						>
							{c.label} <span class="n">{c.count}</span>
						</button>
					{/each}
				{/if}
				{#if hasBothScopes}
					<button
						type="button"
						class="chip project"
						title="Only the components this project made or copied"
						aria-pressed={filter.scope === 'project'}
						onclick={() => (filter.scope = filter.scope === 'project' ? 'all' : 'project')}
					>
						This project <span class="n">{projectCount}</span>
					</button>
				{/if}
			</div>
		{/if}
		{#if isFinding(find)}
			<p class="result" aria-live="polite">
				{found.length} of {components.length}
				<button type="button" class="clear" onclick={clear}>Clear</button>
			</p>
		{/if}
	</div>
{/if}

{#if found.length > 0 || !showBar}
	{@render children(found)}
{:else}
	<p class="none">No component matches.</p>
{/if}

<style>
	.finder {
		display: flex;
		flex-direction: column;
		gap: 6px;
		margin: 0 0 8px;
	}
	.top {
		display: flex;
		gap: 4px;
	}
	.q {
		flex: 1;
		min-width: 0;
		background: #101015;
		border: 1px solid #2a2a33;
		border-radius: 6px;
		padding: 5px 8px;
		color: #e4e4ea;
		font-size: 12px;
		font-family: inherit;
	}
	.q::placeholder {
		color: #666;
	}
	.q:focus-visible,
	.sort:focus-visible,
	.chip:focus-visible,
	.clear:focus-visible {
		outline: 1px solid #6b5bff;
		outline-offset: 1px;
	}
	.sort,
	.chip {
		background: transparent;
		border: 1px solid #2a2a33;
		color: #999;
		font-size: 10px;
		font-family: inherit;
		letter-spacing: 0.04em;
		cursor: pointer;
		white-space: nowrap;
	}
	.sort {
		border-radius: 6px;
		padding: 0 8px;
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
	}
	.chip {
		border-radius: 999px;
		padding: 3px 8px;
	}
	.sort:hover,
	.chip:hover {
		border-color: #3a3a48;
		color: #c8c8d0;
	}
	.sort[aria-pressed='true'],
	.chip[aria-pressed='true'] {
		border-color: #6b5bff;
		background: #1a1622;
		color: #c8a3ff;
	}
	.chip.project[aria-pressed='true'] {
		border-color: #2f6b5a;
		background: #12201c;
		color: #7ee0c0;
	}
	.n {
		color: #666;
	}
	.result {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin: 0;
		font-size: 11px;
		color: #888;
	}
	.clear {
		background: transparent;
		border: 0;
		padding: 0;
		color: #9cc4ff;
		font-size: 11px;
		font-family: inherit;
		cursor: pointer;
	}
	.clear:hover {
		text-decoration: underline;
	}
	.none {
		margin: 0 0 8px;
		color: #777;
		font-size: 12px;
	}
</style>
