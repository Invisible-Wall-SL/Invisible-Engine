<script lang="ts">
	import SectionCard from '$lib/ui/SectionCard.svelte';

	/**
	 * The Components side's **Copy of** card: the built-in the open project component follows
	 * (`ComponentDef.copiedFrom`), and a one-click link for a copy made before links were recorded.
	 * The page owns the draft; this only shows the link and reports the choice.
	 */
	interface Props {
		/** The linked built-in's id, or `null` when the component follows nothing. */
		current: string | null;
		/** The built-ins a component can follow. */
		builtins: readonly { id: string; name: string }[];
		/** The built-in this component looks copied from, when it has no link yet. */
		guess: { id: string; name: string; added: number } | null;
		disabled: boolean;
		/** Follow the built-in `id`, or with `null` stop following. */
		onChoose: (id: string | null) => void;
	}
	const { current, builtins, guess, disabled, onChoose }: Props = $props();

	const known = $derived(current === null || builtins.some((b) => b.id === current));
	const options = (count: number): string => `${count} new option${count === 1 ? '' : 's'}`;
</script>

<SectionCard scope="editor" id="component-copy-of" title="Copy of">
	{#snippet info()}
		The built-in component this one was copied from. A copy keeps getting the options that built-in
		gains later: the new settings and what they are wired to. Nothing of yours is changed or
		removed. Only a built-in can be followed; a copy of one of your own components does not pick up
		its later edits. Choosing none stops following and keeps the options already added.
	{/snippet}
	<div class="row">
		<select
			aria-label="The built-in this component is a copy of"
			value={current ?? ''}
			{disabled}
			onchange={(e) => onChoose(e.currentTarget.value || null)}
		>
			<option value="">— none —</option>
			{#if !known && current !== null}
				<option value={current}>{current} (not in this build)</option>
			{/if}
			{#each builtins as b (b.id)}
				<option value={b.id}>{b.name}</option>
			{/each}
		</select>
	</div>
	{#if guess && current === null}
		<div class="row">
			<button
				type="button"
				class="follow"
				{disabled}
				title="This component looks like a copy of {guess.name}. Follow it to get the options it has gained since."
				onclick={() => onChoose(guess.id)}
			>
				Follow {guess.name}{guess.added > 0 ? ` · ${options(guess.added)}` : ''}
			</button>
		</div>
	{/if}
</SectionCard>

<style>
	.row {
		display: flex;
		gap: 6px;
		align-items: center;
		margin: 4px 0;
	}
	select {
		flex: 1;
		min-width: 0;
		padding: 4px 6px;
		border: 1px solid #2a2a36;
		border-radius: 6px;
		background: #15151c;
		color: #e8e8ee;
		font: inherit;
		font-size: 12px;
	}
	.follow {
		flex: 1;
		padding: 5px 8px;
		border: 1px solid #2f6f5c;
		border-radius: 6px;
		background: #12241f;
		color: #7ee0c0;
		font: inherit;
		font-size: 12px;
		cursor: pointer;
		text-align: left;
	}
	.follow:hover:not(:disabled) {
		background: #17302a;
	}
	select:disabled,
	.follow:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}
</style>
