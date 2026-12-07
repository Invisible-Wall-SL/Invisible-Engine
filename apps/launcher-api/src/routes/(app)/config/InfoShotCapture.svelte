<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import {
		infoShotCaptureRefusal,
		infoShotCaptureStatusFrom,
		infoShotCaptureView,
		isInfoShotJobActive,
		type InfoShotCaptureStatus,
	} from '$lib/infoShotCapture';
	import IconButton from '$lib/ui/IconButton.svelte';
	import InfoTip from '$lib/ui/InfoTip.svelte';
	import { infoImagesFrom, type InfoImage } from './infoPictures';

	/**
	 * CAPTURE FEATURE PICTURES, in the Game info card's "Use captured pictures" row
	 * (`docs/design/game-info-pages.md` §8.2): the button that starts a capture and the status of
	 * the project's latest one. The job runs on the server and outlives the page; this reads its
	 * status when the card opens and, only while a job is active, again every few seconds. When a
	 * job ends the project's image list is read again, so its pictures show without a reload.
	 */
	let {
		projectKey,
		readOnly,
		dirty,
		images = $bindable(),
	}: {
		projectKey: string;
		readOnly: boolean;
		/** The config has unsaved edits: a capture plays the saved one, and never saves. */
		dirty: boolean;
		/** The project's info images, replaced when a capture lands. */
		images: InfoImage[] | null;
	} = $props();

	const POLL_MS = 4000;
	const RETRY_MS = 15_000;
	const query = $derived(`?project=${encodeURIComponent(projectKey)}`);
	const route = $derived(`${resolve('/api/game-config/info-shots/capture')}${query}`);
	const imagesRoute = $derived(`${resolve('/api/game-config/info-shots')}${query}`);

	let status = $state<InfoShotCaptureStatus | null>(null);
	let unread = $state('');
	let refused = $state('');
	let starting = $state(false);
	let timer: ReturnType<typeof setTimeout> | undefined;
	let gone = false;

	const view = $derived(infoShotCaptureView(status, { readOnly, starting, unread, refused }));
	const label = $derived(
		view.blocked
			? `Capture feature pictures: ${view.blocked}`
			: dirty
				? 'Capture feature pictures (plays the saved config, without your unsaved edits)'
				: 'Capture feature pictures',
	);

	const activeJob = (of: InfoShotCaptureStatus | null): string | null =>
		of?.job && isInfoShotJobActive(of.job.state) ? of.job.jobRef : null;

	function readLater(ms: number): void {
		clearTimeout(timer);
		if (!gone) timer = setTimeout(() => void read(), ms);
	}

	async function refreshImages(): Promise<void> {
		try {
			const res = await fetch(imagesRoute);
			if (res.ok && !gone) images = infoImagesFrom(await res.json()) ?? images;
		} catch {
			// The list stays as it is; the next capture or a reload reads it again.
		}
	}

	/** Read the status. While a job is active it is read again in a few seconds, and never
	 *  otherwise; a job seen active and now ended has landed. */
	async function read(): Promise<void> {
		let next: InfoShotCaptureStatus | null = null;
		let why = 'The capture status did not reach this page.';
		try {
			const res = await fetch(route);
			const body: unknown = await res.json().catch(() => null);
			if (res.ok) next = infoShotCaptureStatusFrom(body);
			if (!next) why = infoShotCaptureRefusal(res.status, body);
		} catch {
			// `why` already says it.
		}
		if (gone) return;
		if (!next) {
			if (!status) unread = why;
			readLater(status ? POLL_MS : RETRY_MS);
			return;
		}
		const was = activeJob(status);
		status = next;
		unread = '';
		if (was && activeJob(next) !== was) void refreshImages();
		if (activeJob(next)) readLater(POLL_MS);
	}

	async function start(): Promise<void> {
		if (starting || view.blocked) return;
		starting = true;
		refused = '';
		try {
			const res = await fetch(route, { method: 'POST' });
			if (!res.ok) refused = infoShotCaptureRefusal(res.status, await res.json().catch(() => null));
		} catch {
			refused = 'The request did not reach the server.';
		}
		await read();
		starting = false;
	}

	onMount(() => void read());
	onDestroy(() => {
		gone = true;
		clearTimeout(timer);
	});
</script>

<span class="capture" title={view.blocked || undefined}>
	<IconButton icon="capture" {label} onclick={() => void start()} disabled={view.blocked !== ''} />
	<InfoTip label="Capture feature pictures">
		Plays each feature of the game on the capture service and keeps a screenshot of the board for
		its rule, in the game's own art, as that rule's captured picture. It takes a few minutes and
		runs on the server: you can keep working, or leave the page and come back. It plays the config
		as last saved and saves nothing, so save first if the pictures should show your latest edits.
	</InfoTip>
	{#if view.text}
		<span class="status {view.tone}" role="status">{view.text}</span>
	{/if}
	{#if view.details.length}
		<InfoTip label="Why">
			{#each view.details as line (line)}
				<span class="line">{line}</span>
			{/each}
		</InfoTip>
	{/if}
</span>

<style>
	.capture {
		display: inline-flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px 8px;
	}
	.status {
		font-size: 11px;
		color: #6f6f7d;
	}
	.status.busy {
		color: #7ee0c0;
	}
	.status.done {
		color: #9a9aa8;
	}
	.status.warn {
		color: #ffc55a;
	}
	.status.error {
		color: #ff8a8a;
	}
	.line {
		display: block;
	}
	.line + .line {
		margin-top: 4px;
	}
</style>
