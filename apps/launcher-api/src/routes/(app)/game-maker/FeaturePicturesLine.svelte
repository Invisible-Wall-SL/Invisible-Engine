<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import {
		infoShotJobCaptured,
		infoShotPublishLine,
		type InfoShotCaptureStatus,
		type InfoShotPublishCapture,
	} from '$lib/infoShotCapture';
	import { InfoShotCaptureWatch } from '$lib/infoShotCaptureWatch.svelte';
	import InfoTip from '$lib/ui/InfoTip.svelte';

	/**
	 * A game's FEATURE PICTURES after a publish (`docs/design/game-info-pages.md` §8.3): one line
	 * under the publish result. Publish queues the capture and returns; this follows the job with
	 * the reading `/config`'s button uses (`InfoShotCaptureWatch`: again every few seconds only
	 * while a job is active), and tells the page when the pictures reached the published game.
	 */
	let {
		projectKey,
		decision,
		onlive,
	}: {
		projectKey: string;
		/** What the publish just made on this page decided; null when the page found a capture
		 *  already running for the game. */
		decision: InfoShotPublishCapture | null;
		/** The published game now ships the captured pictures: its version list has changed. */
		onlive: () => void;
	} = $props();

	const route = $derived(
		`${resolve('/api/game-maker/feature-pictures')}?project=${encodeURIComponent(projectKey)}`,
	);
	const watch = new InfoShotCaptureWatch(
		() => route,
		(status: InfoShotCaptureStatus) => {
			if (status.job?.result?.restage === 'live' && infoShotJobCaptured(status.job.result))
				onlive();
		},
	);
	const follows = $derived(
		!decision || decision.state === 'started' || decision.state === 'attached',
	);
	const line = $derived(infoShotPublishLine(decision, watch.status));

	onMount(() => {
		if (follows) void watch.read();
	});
	onDestroy(() => watch.stop());
</script>

{#if line.text}
	<span class="pictures">
		<span class="status {line.tone}" role="status">{line.text}</span>
		{#if line.details.length}
			<InfoTip label="Why">
				{#each line.details as detail (detail)}
					<span class="line">{detail}</span>
				{/each}
			</InfoTip>
		{:else}
			<InfoTip label="Feature pictures">
				A feature picture is a screenshot of one of the game's features in play, shown beside its
				rule on the info pages. Publish takes them on the capture service when they are missing or
				the game's art has changed, after the game is live: it takes a few minutes, and the
				published game gets them when they land.
			</InfoTip>
		{/if}
	</span>
{/if}

<style>
	.pictures {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}
	.status {
		font-size: 12px;
		color: #9a9aa8;
	}
	.status.busy {
		color: #7ee0c0;
	}
	.status.warn {
		color: #ffc55a;
	}
	.status.error {
		color: #ff8a8a;
	}
	.status.off {
		color: #6f6f7d;
	}
	.line {
		display: block;
	}
	.line + .line {
		margin-top: 4px;
	}
</style>
