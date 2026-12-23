<script lang="ts">
	import { PACK_FOILS, PACK_LIMITS, packDraft, type GameConfigDoc } from 'game-config';
	import {
		addPackRarity,
		addPackTier,
		movePackRarity,
		removePackRarity,
		removePackTier,
		renamePackRarity,
		rarityIdProblem,
		setPackRarity,
		setPackTier,
	} from './packDoc';
	import IconButton from '$lib/ui/IconButton.svelte';

	/** A pack game's shelf and rarity ladder, as `/config` and Invisible Pack Lab (`/packs`) edit them. */
	let { doc = $bindable() }: { doc: GameConfigDoc } = $props();
	const pack = $derived(packDraft(doc.pack));
	let idProblem = $state<string>();
</script>

<span class="legend">Shelf</span>
<table class="tbl">
	<thead>
		<tr
			><th>Id</th><th>Name</th><th>Price</th><th>Colour</th><th>Tagline</th><th
				title="Demo play: how many cards one pack holds. The game server decides for real."
				>Cards</th
			><th></th></tr
		>
	</thead>
	<tbody>
		{#each pack.tiers as tier, index (tier.id)}
			<tr>
				<td><code>{tier.id}</code></td>
				<td
					><input
						value={tier.name}
						aria-label="Name of {tier.id}"
						onchange={(e) => setPackTier(doc, index, 'name', e.currentTarget.value)}
					/></td
				>
				<td
					><input
						type="number"
						min="0"
						step="any"
						value={tier.price}
						aria-label="Price of {tier.id}"
						onchange={(e) => setPackTier(doc, index, 'price', e.currentTarget.value)}
					/></td
				>
				<td
					><input
						type="color"
						value={tier.color}
						aria-label="Colour of {tier.id}"
						onchange={(e) => setPackTier(doc, index, 'color', e.currentTarget.value)}
					/></td
				>
				<td
					><input
						value={tier.tagline ?? ''}
						aria-label="Tagline of {tier.id}"
						onchange={(e) => setPackTier(doc, index, 'tagline', e.currentTarget.value)}
					/></td
				>
				<td
					><input
						type="number"
						min="1"
						max={PACK_LIMITS.cards}
						value={tier.cards ?? 1}
						aria-label="Cards in {tier.id}"
						onchange={(e) => setPackTier(doc, index, 'cards', e.currentTarget.value)}
					/></td
				>
				<td
					><button
						class="del"
						title="Remove"
						disabled={pack.tiers.length <= 1}
						onclick={() => removePackTier(doc, index)}>×</button
					></td
				>
			</tr>
		{/each}
	</tbody>
</table>
<button
	class="small"
	disabled={pack.tiers.length >= PACK_LIMITS.tiers}
	onclick={() => addPackTier(doc)}>Add a tier</button
>
<span class="legend">Rarity ladder, lowest first</span>
<table class="tbl">
	<thead>
		<tr><th>Id</th><th>Label</th><th>Colour</th><th>Foil</th><th>Glow</th><th></th></tr>
	</thead>
	<tbody>
		{#each pack.rarities as rarity, index (rarity.id)}
			<tr>
				<td
					><input
						class="id"
						value={rarity.id}
						title="What the game server calls this rarity"
						aria-label="Id of {rarity.id}"
						onchange={(e) => {
							const id = e.currentTarget.value.trim();
							idProblem = rarityIdProblem(doc, index, id);
							if (idProblem) e.currentTarget.value = rarity.id;
							else renamePackRarity(doc, index, id);
						}}
					/></td
				>
				<td
					><input
						value={rarity.label}
						aria-label="Label of {rarity.id}"
						onchange={(e) => setPackRarity(doc, index, 'label', e.currentTarget.value)}
					/></td
				>
				<td
					><input
						type="color"
						value={rarity.color}
						aria-label="Colour of {rarity.id}"
						onchange={(e) => setPackRarity(doc, index, 'color', e.currentTarget.value)}
					/></td
				>
				<td
					><select
						value={rarity.foil}
						aria-label="Foil of {rarity.id}"
						onchange={(e) => setPackRarity(doc, index, 'foil', e.currentTarget.value)}
					>
						{#each PACK_FOILS as foil (foil)}
							<option value={foil}>{foil}</option>
						{/each}
					</select></td
				>
				<td
					><input
						type="number"
						min="0"
						max="1"
						step="0.05"
						value={rarity.glow}
						aria-label="Glow of {rarity.id}"
						onchange={(e) => setPackRarity(doc, index, 'glow', e.currentTarget.value)}
					/></td
				>
				<td class="moves">
					<IconButton
						icon="up"
						label="Move {rarity.label} earlier (more common)"
						disabled={index === 0}
						onclick={() => movePackRarity(doc, index, -1)}
					/>
					<IconButton
						icon="down"
						label="Move {rarity.label} later (rarer)"
						disabled={index === pack.rarities.length - 1}
						onclick={() => movePackRarity(doc, index, 1)}
					/>
					<button
						class="del"
						title="Remove"
						disabled={pack.rarities.length <= 1}
						onclick={() => removePackRarity(doc, index)}>×</button
					>
				</td>
			</tr>
		{/each}
	</tbody>
</table>
{#if idProblem}<p class="problem" role="alert">{idProblem}</p>{/if}
<button
	class="small"
	disabled={pack.rarities.length >= PACK_LIMITS.rarities}
	onclick={() => addPackRarity(doc)}>Add a rarity</button
>

<style>
	.problem {
		margin: 4px 0 8px;
		font-size: 12px;
		color: #ff9d9d;
	}
	.moves {
		white-space: nowrap;
	}
	.legend {
		display: block;
		font-size: 10px;
		text-transform: uppercase;
		letter-spacing: 0.08em;
		color: #8b8b98;
		margin: 12px 0 6px;
	}
	.tbl {
		border-collapse: collapse;
		margin-bottom: 6px;
	}
	.tbl th {
		font-size: 10px;
		font-weight: 700;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: #8b8b98;
		padding: 4px 3px;
		text-align: left;
		border-bottom: 1px solid #1c1c24;
	}
	.tbl td {
		padding: 4px 3px;
		border-bottom: 1px solid #16161d;
		vertical-align: middle;
		font-size: 12px;
		color: #b9b9c4;
	}
	button.small {
		background: #1b2a24;
		border: 1px solid #2f4a3f;
		color: #7ee0c0;
		border-radius: 6px;
		padding: 4px 10px;
		font-size: 11px;
		cursor: pointer;
	}
	.del {
		background: none;
		border: none;
		color: #8b8b98;
		font-size: 14px;
		line-height: 1;
		cursor: pointer;
		padding: 0 4px;
	}
	.del:hover:not(:disabled) {
		color: #7ee0c0;
	}
	input,
	select {
		background: #0e0e14;
		border: 1px solid #26262f;
		border-radius: 6px;
		color: #e8e8ee;
		padding: 4px;
		font: inherit;
		font-size: 12px;
		width: 100%;
		min-width: 72px;
		box-sizing: border-box;
	}
	input[type='number'] {
		width: 58px;
		min-width: 0;
	}
	input[type='color'] {
		width: 36px;
		min-width: 0;
		height: 26px;
		padding: 2px;
	}
</style>
