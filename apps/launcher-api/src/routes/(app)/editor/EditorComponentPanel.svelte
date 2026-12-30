<script lang="ts">
	import type { ComponentDef } from 'engine-layout';
	import InfoTip from '$lib/ui/InfoTip.svelte';

	import ComponentFinder from './ComponentFinder.svelte';
	import ComponentList from './ComponentList.svelte';

	interface Props {
		/** Components the project can use (shared + project; project shadows shared). */
		components: ComponentDef[];
		/** Drop a `componentInstance` of this component into the active scene. */
		onPlace: (def: ComponentDef) => void;
		/** Open the Components side of the editor; optionally on a specific component id. */
		onOpenTool: (id?: string) => void;
	}
	let { components, onPlace, onOpenTool }: Props = $props();
</script>

<section class="cmp">
	<div class="tool-link">
		<InfoTip label="Components">
			Reusable prefabs (overlays, UI groups, scenery). <strong>Place</strong> one into the active scene,
			or open one to edit it on the stage.
		</InfoTip>
		<button type="button" class="open-tool" onclick={() => onOpenTool()}>
			◇ Open components
		</button>
	</div>

	<h3 class="list-h">Components <span class="count">{components.length}</span></h3>
	{#if components.length === 0}
		<p class="muted">
			No components yet. Open the components to create one, or use "Edit as component" on a
			container in Properties.
		</p>
	{:else}
		<ComponentFinder {components}>
			{#snippet children(found)}
				<ComponentList
					components={found}
					onRowClick={(def) => onOpenTool(def.id)}
					rowTitle={(def) => `Edit ${def.name} on the stage`}
				>
					{#snippet actions(def)}
						<button
							type="button"
							class="place"
							title={`Drop a ${def.name} instance into the active scene`}
							onclick={() => onPlace(def)}
						>
							＋ place
						</button>
					{/snippet}
				</ComponentList>
			{/snippet}
		</ComponentFinder>
	{/if}
</section>

<style>
	.cmp {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.tool-link {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		padding: 10px;
		border: 1px solid #2a2433;
		border-radius: 8px;
		background: #16131c;
	}
	.open-tool {
		background: #1a1622;
		border: 1px solid #6b5bff;
		color: #c8a3ff;
		padding: 6px 12px;
		font-size: 12px;
		border-radius: 6px;
		cursor: pointer;
		font-family: inherit;
	}
	.open-tool:hover {
		border-color: #7ee0c0;
		color: #7ee0c0;
	}
	h3 {
		font-size: 11px;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: #aaa;
		margin: 0 0 8px;
	}
	.list-h {
		display: flex;
		justify-content: space-between;
		margin-top: 4px;
	}
	.count {
		color: #666;
		font-size: 11px;
	}
	.place {
		background: transparent;
		border: 1px solid #2a2a33;
		color: #c8a3ff;
		padding: 4px 8px;
		font-size: 10px;
		border-radius: 999px;
		cursor: pointer;
		font-family: inherit;
		white-space: nowrap;
	}
	.place:hover {
		border-color: #7ee0c0;
		color: #7ee0c0;
	}
	.muted {
		color: #777;
		font-size: 12px;
		line-height: 1.5;
	}
</style>
