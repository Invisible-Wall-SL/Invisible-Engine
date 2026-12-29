<script lang="ts">
	import {
		GPT_PICTURE_USD,
		MAX_PAID_PICTURES,
		MAX_PAINT_BATCH,
		type RepaintBatch,
		type RepaintRecipe,
	} from '$lib/repaintPaint';
	import InfoTip from '$lib/ui/InfoTip.svelte';

	interface Props {
		recipe: RepaintRecipe;
		paid: number;
		/** How many picked elements can be painted now, and how many of the page still need it. */
		picked: number;
		onPage: number;
		/** How many of every page still need it. */
		onAll: number;
		/** What the page shows that can't be painted. */
		left: { reason: string; labels: string[] }[];
		/** The page has pieces that were painted already. */
		pageDone: boolean;
		running?: RepaintBatch;
		/** Pictures of the running paint that are in. */
		arrived: number;
		/** Something else is being saved. */
		busy: boolean;
		error: string;
		disabled?: boolean;
		onrecipe: (recipe: RepaintRecipe) => void;
		onpaint: (what: 'picked' | 'page' | 'all') => void;
	}
	const {
		recipe,
		paid,
		picked,
		onPage,
		onAll,
		left,
		pageDone,
		running,
		arrived,
		busy,
		error,
		disabled = false,
		onrecipe,
		onpaint,
	}: Props = $props();

	const total = $derived(running ? Object.keys(running.regions).length : 0);
	const off = $derived(disabled || busy || running !== undefined);
	const cost = (n: number) =>
		recipe === 'gpt' ? ` · about $${(n * GPT_PICTURE_USD).toFixed(2)}` : '';
	/** What one press paints of `n`, and its price. */
	const batch = (n: number) => {
		const now = Math.min(n, MAX_PAINT_BATCH);
		return `(${now}${n > now ? ` of ${n}` : ''})${cost(now)}`;
	};
	const leftCount = $derived(left.reduce((sum, { labels }) => sum + labels.length, 0));
</script>

<section class="paint" aria-label="Paint">
	<div class="model">
		<span>Image AI</span>
		<InfoTip>
			GPT Image gives the better art. It is OpenAI’s, so the outline of each piece and its style
			picture are sent there, and every picture is paid: up to {MAX_PAID_PICTURES} per game, {paid}
			used so far. SDXL runs on our own GPU, and nothing leaves our servers.
		</InfoTip>
		<div class="seg" role="group" aria-label="Image AI">
			{#each [['sdxl', 'SDXL'], ['gpt', 'GPT Image']] as const as [value, label] (value)}
				<button
					type="button"
					aria-pressed={recipe === value}
					disabled={off || recipe === value}
					onclick={() => onrecipe(value)}>{label}</button
				>
			{/each}
		</div>
	</div>

	{#if running}
		<p class="running" role="status">
			Painting: {arrived} of {total} done
			<progress max={total} value={arrived}></progress>
		</p>
	{:else}
		<div class="go">
			<button
				type="button"
				class="main"
				disabled={off || !picked || picked > MAX_PAINT_BATCH}
				onclick={() => onpaint('picked')}
			>
				Paint {picked > 1 ? `these ${picked}` : 'this element'}{picked ? cost(picked) : ''}
			</button>
			<button type="button" disabled={off || !onPage} onclick={() => onpaint('page')}>
				{onPage
					? `Paint this page ${batch(onPage)}`
					: pageDone
						? 'This page is painted'
						: 'Nothing to paint on this page'}
			</button>
			{#if onAll > onPage}
				<button type="button" disabled={off} onclick={() => onpaint('all')}>
					Paint every page {batch(onAll)}
				</button>
			{/if}
		</div>
	{/if}
	{#if leftCount}
		<div class="left">
			<span>{leftCount} on this page {leftCount === 1 ? 'stays as it is' : 'stay as they are'}</span
			>
			<InfoTip>
				{#each left as { reason, labels } (reason)}
					<p><b>{reason}</b> {labels.join(', ')}</p>
				{/each}
			</InfoTip>
		</div>
	{/if}
	{#if error}<p class="error" role="alert">{error}</p>{/if}
</section>

<style>
	.paint {
		position: sticky;
		bottom: -12px;
		display: grid;
		gap: 10px;
		margin: 12px -12px -12px;
		padding: 12px;
		background: #181821;
		border-top: 1px solid #2c2c38;
	}
	.model {
		display: flex;
		align-items: center;
		gap: 4px;
		color: #b9b9c4;
		font-size: 12px;
	}
	.seg {
		display: flex;
		margin-left: auto;
		overflow: hidden;
		border: 1px solid #2c2c38;
		border-radius: 8px;
	}
	.seg button {
		padding: 5px 10px;
		background: #0d0d12;
		border: 0;
		border-radius: 0;
		color: #b9b9c4;
		font-size: 12px;
	}
	.seg button[aria-pressed='true'] {
		background: #2c2c3a;
		color: #fff;
		font-weight: 600;
	}
	.go {
		display: grid;
		gap: 6px;
	}
	button {
		padding: 9px 12px;
		background: #23232e;
		border: 1px solid #34343f;
		border-radius: 8px;
		color: #e8e8ee;
		font: inherit;
		cursor: pointer;
	}
	button.main {
		background: #3ecf8e;
		border-color: #3ecf8e;
		color: #06130d;
		font-weight: 600;
	}
	button:disabled:not([aria-pressed='true']) {
		opacity: 0.45;
		cursor: default;
	}
	button:focus-visible {
		outline: 2px solid #e8e8ee;
		outline-offset: 1px;
	}
	.left {
		display: flex;
		align-items: center;
		gap: 4px;
		color: #b9b9c4;
		font-size: 12px;
	}
	.left p {
		margin: 0 0 6px;
	}
	.running {
		display: grid;
		gap: 6px;
		margin: 0;
	}
	progress {
		width: 100%;
		height: 6px;
		accent-color: #3ecf8e;
	}
	.error {
		margin: 0;
		color: #ff9a8f;
	}
</style>
