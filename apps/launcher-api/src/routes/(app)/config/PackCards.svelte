<script lang="ts">
	import { PACK_CARD_FACTS, PACK_LIMITS, packDraft, type GameConfigDoc } from 'game-config';
	import { addPackCard, removePackCard, setPackCard, type PackCardField } from './packDoc';
	import RegionPicker from '../editor/RegionPicker.svelte';
	import CardArt from '../cards/CardArt.svelte';
	import IconButton from '$lib/ui/IconButton.svelte';
	import InfoTip from '$lib/ui/InfoTip.svelte';

	/** The cards a pack game's demo deals, each with what a collector wants to know of it. */
	let {
		doc = $bindable(),
		sheets,
	}: { doc: GameConfigDoc; sheets: { key: string; name: string }[] } = $props();
	const pack = $derived(packDraft(doc.pack));
	let open = $state<Record<string, boolean>>({});

	const set = (index: number, field: PackCardField) => (e: Event) =>
		setPackCard(doc, index, field, (e.currentTarget as HTMLInputElement).value);

	const FACTS: Record<(typeof PACK_CARD_FACTS)[number], [label: string, example: string]> = {
		game: ['Card game', 'Magic: The Gathering'],
		set: ['Set', 'Secret Lair Drop'],
		number: ['Number', '7212'],
		year: ['Year', '2026'],
		language: ['Language', 'English'],
		finish: ['Finish', 'Foil'],
		condition: ['Condition', 'Near mint'],
		grade: ['Grade', 'PSA 10'],
		artist: ['Artist', 'Owen Freeman'],
	};
</script>

<div class="head">
	<span class="legend">Cards</span>
	<InfoTip>
		The cards the demo deals, until the game server's own card database does. A card with no rarity
		can come at any. Its price is what the opening makes it worth. Open a card to say what a
		collector reads on it: a detail left empty is not shown.
	</InfoTip>
</div>
{#if !pack.cards.length}
	<p class="empty">No cards yet: the demo deals blank ones.</p>
{/if}
<ul>
	{#each pack.cards as card, index (card.id)}
		<li>
			<div class="card">
				<IconButton
					icon="chevron"
					label="Details of {card.name}"
					expanded={!!open[card.id]}
					onclick={() => (open[card.id] = !open[card.id])}
				/>
				<span class="thumb">
					{#if card.image}<CardArt value={card.image} size={40} />{/if}
				</span>
				<input
					class="name"
					value={card.name}
					maxlength={PACK_LIMITS.text}
					aria-label="Name of {card.id}"
					onchange={set(index, 'name')}
				/>
				<div class="picture">
					<RegionPicker
						{sheets}
						value={card.image ?? ''}
						scoped
						placeholder="Pick its picture…"
						onSelect={(image) => setPackCard(doc, index, 'image', image)}
					/>
				</div>
				<select
					value={card.rarity ?? ''}
					aria-label="Rarity of {card.id}"
					onchange={set(index, 'rarity')}
				>
					<option value="">Any rarity</option>
					{#each pack.rarities as rarity (rarity.id)}
						<option value={rarity.id}>{rarity.label}</option>
					{/each}
				</select>
				<IconButton
					icon="trash"
					label="Remove {card.name}"
					danger
					onclick={() => removePackCard(doc, index)}
				/>
			</div>
			{#if open[card.id]}
				<div class="facts">
					{#each PACK_CARD_FACTS as fact (fact)}
						<label
							>{FACTS[fact][0]}<input
								value={card[fact] ?? ''}
								placeholder={FACTS[fact][1]}
								maxlength={PACK_LIMITS.text}
								onchange={set(index, fact)}
							/></label
						>
					{/each}
				</div>
			{/if}
		</li>
	{/each}
</ul>
<IconButton
	icon="plus"
	label="Add a card"
	disabled={pack.cards.length >= PACK_LIMITS.cardList}
	onclick={() => addPackCard(doc)}
/>

<style>
	.head {
		display: flex;
		align-items: center;
		gap: 6px;
		margin: 12px 0 6px;
	}
	.legend {
		font-size: 10px;
		text-transform: uppercase;
		letter-spacing: 0.08em;
		color: #8b8b98;
	}
	.empty {
		margin: 0 0 6px;
		font-size: 12px;
		color: #8b8b98;
	}
	ul {
		list-style: none;
		margin: 0 0 6px;
		padding: 0;
	}
	li {
		border-bottom: 1px solid #16161d;
		padding: 5px 0;
	}
	.card {
		display: flex;
		align-items: flex-start;
		flex-wrap: wrap;
		gap: 8px;
	}
	.thumb {
		width: 40px;
		height: 40px;
	}
	.name {
		width: 220px;
	}
	.picture {
		width: 240px;
	}
	.facts {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
		gap: 8px;
		max-width: 760px;
		padding: 8px 0 6px 76px;
	}
	.facts label {
		display: flex;
		flex-direction: column;
		gap: 3px;
		font-size: 11px;
		color: #8b8b98;
	}
	input,
	select {
		background: #0e0e14;
		border: 1px solid #26262f;
		border-radius: 6px;
		color: #e8e8ee;
		padding: 5px;
		font: inherit;
		font-size: 12px;
		box-sizing: border-box;
	}
</style>
