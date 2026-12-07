<script lang="ts">
	import { resolve } from '$app/paths';
	import SectionCard from '$lib/ui/SectionCard.svelte';
	import type { ConfigPartnerView } from './+page.server';

	interface Props {
		partner: ConfigPartnerView;
	}
	const { partner }: Props = $props();
</script>

<SectionCard scope="config" id="partnerRgs" title="Partner RGS">
	{#snippet info()}
		<p>
			Which game on a partner's RGS the ▶ Partner buttons play this project as. Set on the project's
			Game Maker card and shown here read-only: it is not part of the game config.
		</p>
		<p>
			It is read at every ▶ Partner click, so a change applies on the next launch, with no Publish.
			The game is handed only a session token; the partner game ID stays on the launcher.
		</p>
	{/snippet}
	{#if partner.launch}
		<dl class="partner">
			<dt>Partner</dt>
			<dd><code>{partner.profile ?? '—'}</code></dd>
			<dt>Partner game ID</dt>
			<dd><code>{partner.launch.gameId}</code></dd>
			<dt>Delivery alias</dt>
			<dd>
				<code>{partner.alias}</code>{#if !partner.launch.alias}
					<span class="muted">(the game card's name)</span>{/if}
			</dd>
			<dt>Player</dt>
			<dd>
				{#if partner.launch.player}<code>{partner.launch.player}</code>{:else}<span class="muted"
						>From the partner's player pool</span
					>{/if}
			</dd>
		</dl>
	{:else}
		<p class="muted">Not set: this project is not played on a partner's RGS.</p>
	{/if}
	{#if partner.refusal}
		<p class="warn">{partner.refusal}</p>
	{/if}
	<a class="edit" href={resolve('/game-maker')}>Edit in Game Maker →</a>
</SectionCard>

<style>
	.partner {
		display: grid;
		grid-template-columns: max-content 1fr;
		gap: 0.35rem 1rem;
		margin: 0 0 0.6rem;
	}
	dt {
		color: #8a8f98;
	}
	dd {
		margin: 0;
	}
	.muted {
		color: #8a8f98;
	}
	.warn {
		margin: 0 0 0.6rem;
		padding: 8px 12px;
		border: 1px solid #5a4520;
		border-radius: 8px;
		background: #1e1810;
		color: #d3b483;
	}
	.edit {
		font-size: 0.9em;
	}
</style>
