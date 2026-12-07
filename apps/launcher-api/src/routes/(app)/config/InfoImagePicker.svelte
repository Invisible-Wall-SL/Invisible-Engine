<script lang="ts">
	import { resolve } from '$app/paths';
	import { askConfirm } from '$lib/dialogs.svelte';
	import IconButton from '$lib/ui/IconButton.svelte';
	import InfoTip from '$lib/ui/InfoTip.svelte';
	import { INFO_IMAGE_MAX_BYTES, INFO_IMAGE_MAX_COUNT, INFO_IMAGE_MAX_EDGE } from 'game-config';
	import InfoPicture from './InfoPicture.svelte';
	import {
		infoImageFacts,
		infoImageOrigin,
		infoImageRefusal,
		infoImagesFrom,
		type InfoImage,
		type InfoPictureSources,
	} from './infoPictures';

	/**
	 * The picture picker's Images tab (`docs/design/game-info-pages.md` §8.1): the project's info
	 * images as thumbnails, an upload (the + button, or files dropped on the tab) and a bin on an
	 * image no shown rule uses. A captured feature shot (§8.2) is tagged, and has no bin while a
	 * shown rule defaults to it. The server decides what an upload is and what it is stored as;
	 * what it refuses is said here, by file.
	 */
	let {
		images = $bindable(),
		projectKey,
		value,
		used,
		readOnly,
		sources,
		onSelect,
	}: {
		/** The project's images; `null` when their list could not be read. */
		images: InfoImage[] | null;
		projectKey: string;
		/** The key the rule shows now (`''` ⇒ not an image). */
		value: string;
		/** Keys a rule the game shows pictures, by hand or by default: those keep their file. */
		used: ReadonlySet<string>;
		readOnly: boolean;
		sources: InfoPictureSources;
		onSelect: (key: string) => void;
	} = $props();

	const THUMB = { w: 104, h: 62 };
	const route = $derived(
		`${resolve('/api/game-config/info-shots')}?project=${encodeURIComponent(projectKey)}`,
	);
	const full = $derived((images?.length ?? 0) >= INFO_IMAGE_MAX_COUNT);
	let busy = $state(false);
	let refusals = $state<string[]>([]);
	let fileInput = $state<HTMLInputElement>();
	let dropping = $state(false);

	/** Send one request; the list it answers replaces the picker's. Returns why it was refused. */
	async function send(url: string, init: RequestInit): Promise<string | null> {
		try {
			const res = await fetch(url, init);
			const body: unknown = await res.json().catch(() => null);
			if (!res.ok) return infoImageRefusal(res.status, body);
			images = infoImagesFrom(body) ?? images;
			return null;
		} catch {
			return 'The request did not reach the server.';
		}
	}

	async function upload(files: File[]): Promise<void> {
		if (readOnly || busy || !files.length) return;
		busy = true;
		refusals = [];
		for (const file of files) {
			const form = new FormData();
			form.set('file', file);
			const refused = await send(route, { method: 'POST', body: form });
			if (refused) refusals.push(`${file.name}: ${refused}`);
		}
		busy = false;
	}

	async function remove(image: InfoImage): Promise<void> {
		const ok = await askConfirm({
			title: `Delete ${image.key}?`,
			message: 'The image is removed from the project. This cannot be undone.',
			confirmLabel: 'Delete',
			danger: true,
		});
		if (!ok) return;
		busy = true;
		const refused = await send(`${route}&key=${encodeURIComponent(image.key)}`, {
			method: 'DELETE',
		});
		refusals = refused ? [refused] : [];
		busy = false;
	}

	async function readAgain(): Promise<void> {
		busy = true;
		const refused = await send(route, {});
		refusals = refused ? [refused] : [];
		busy = false;
	}

	function dropped(e: DragEvent): void {
		e.preventDefault();
		dropping = false;
		void upload([...(e.dataTransfer?.files ?? [])]);
	}
</script>

<div
	class="images"
	class:dropping
	role="group"
	aria-label="The project's info images"
	ondragover={(e) => {
		if (readOnly || !e.dataTransfer?.types.includes('Files')) return;
		e.preventDefault();
		dropping = true;
	}}
	ondragleave={() => (dropping = false)}
	ondrop={dropped}
>
	<div class="bar">
		<IconButton
			icon="plus"
			label={full
				? `A project holds at most ${INFO_IMAGE_MAX_COUNT} images: delete one first`
				: 'Upload images'}
			onclick={() => fileInput?.click()}
			disabled={readOnly || busy || full || images === null}
		/>
		<input
			bind:this={fileInput}
			type="file"
			accept="image/png,image/webp,image/jpeg"
			multiple
			hidden
			onchange={(e) => {
				const files = [...(e.currentTarget.files ?? [])];
				e.currentTarget.value = '';
				void upload(files);
			}}
		/>
		{#if images}<span class="count">{images.length} / {INFO_IMAGE_MAX_COUNT}</span>{/if}
		<InfoTip label="Images">
			An image file kept with this project, such as a screenshot of the feature a rule explains.
			PNG, WebP or JPEG, up to {INFO_IMAGE_MAX_BYTES / 1_000_000} MB and {INFO_IMAGE_MAX_EDGE} px on the
			longer side, {INFO_IMAGE_MAX_COUNT} per project; an animation is not taken. Use + or drop files
			here. The game ships only the images its shown rules use, and loads one when its info page first
			opens. An image no shown rule uses has a bin. One tagged captured was taken by the pipeline for
			a rule, which shows it by default: it has a bin once that rule has another picture or none.
		</InfoTip>
		{#if busy}<span class="count">Working…</span>{/if}
	</div>
	{#each refusals as refusal (refusal)}
		<p class="refusal">{refusal}</p>
	{/each}
	{#if images === null}
		<div class="bar">
			<p class="refusal">The project's images could not be read.</p>
			<IconButton icon="reset" label="Read the images again" onclick={readAgain} disabled={busy} />
		</div>
	{:else if images.length}
		<div class="grid">
			{#each images as image (image.key)}
				<div class="cell" class:sel={value === image.key}>
					<button
						type="button"
						class="pick"
						title="{image.key} — {infoImageFacts(image)}{infoImageOrigin(image)}"
						aria-pressed={value === image.key}
						onclick={() => onSelect(image.key)}
						disabled={readOnly}
					>
						<InfoPicture
							picture={{ kind: 'image', key: image.key }}
							size={THUMB.h}
							box={THUMB}
							{sources}
						/>
						<span class="name">{image.key}</span>
						{#if image.source === 'capture'}<span class="captured">captured</span>{/if}
					</button>
					{#if !used.has(image.key)}
						<span class="bin">
							<IconButton
								icon="trash"
								label="Delete {image.key} from the project"
								onclick={() => remove(image)}
								disabled={readOnly || busy}
								danger
							/>
						</span>
					{/if}
				</div>
			{/each}
		</div>
	{:else}
		<p class="count">No images in this project yet.</p>
	{/if}
</div>

<style>
	.images {
		display: flex;
		flex-direction: column;
		gap: 6px;
		border-radius: 4px;
		outline: 1px dashed transparent;
		outline-offset: 3px;
	}
	.images.dropping {
		outline-color: #7ee0c0;
	}
	.bar {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.count {
		margin: 0;
		font-size: 11px;
		color: #6f6f7d;
	}
	.refusal {
		margin: 0;
		font-size: 12px;
		color: #ff8a8a;
		overflow-wrap: anywhere;
	}
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(116px, 1fr));
		gap: 4px;
		max-height: 260px;
		overflow-y: auto;
	}
	.cell {
		position: relative;
		border: 1px solid #2a2a33;
		border-radius: 4px;
		background: #16161c;
	}
	.cell.sel,
	.cell:has(.pick:hover:not(:disabled)) {
		border-color: #7ee0c0;
	}
	.cell.sel {
		background: #14261f;
	}
	.pick {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 3px;
		width: 100%;
		padding: 5px;
		border: none;
		background: none;
		color: #aaa;
		font: inherit;
		cursor: pointer;
	}
	.pick:disabled {
		cursor: default;
	}
	.name {
		max-width: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: 10px;
	}
	.captured {
		padding: 0 5px;
		border-radius: 4px;
		background: #23232d;
		font-size: 10px;
		color: #9a9aa8;
	}
	.bin {
		position: absolute;
		top: 2px;
		right: 2px;
		border-radius: 4px;
		background: #0e0e13cc;
	}
</style>
