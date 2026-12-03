<script lang="ts">
	import { onMount } from 'svelte';
	import { stateDebug, stateUrlDerived } from 'state-shared';
	import { rgsSiblingUrl } from 'rgs-translator-eagaming/rgs-location';

	import { getContext } from '../../game/context';
	import { FORCE_TOOL_ID } from '../../game/debugForce';

	type ForceEntry = { spec: string; label: string; group: string };
	type ForcesAnswer = {
		ok?: boolean;
		allowed?: boolean;
		menu?: ForceEntry[];
		held?: string | null;
	};

	const context = getContext();

	let menu = $state<ForceEntry[]>([]);
	let allowed = $state(true);
	let held = $state<string | null>(null);
	let selected = $state<string[]>([]);
	let custom = $state('');
	let status = $state('Loading…');
	let busy = $state(false);

	const groups = $derived(
		[...new Set(menu.map((e) => e.group))].map((group) => ({
			group,
			entries: menu.filter((e) => e.group === group),
		})),
	);
	const spec = $derived([...selected, ...(custom.trim() ? [custom.trim()] : [])].join(','));
	const idle = $derived(context.stateXstateDerived.isIdle());

	const urlFor = (route: 'force' | 'forces', params: Record<string, string> = {}) =>
		rgsSiblingUrl(stateUrlDerived.rgsUrl(), route, {
			sid: stateUrlDerived.sessionID(),
			...params,
		});

	const refresh = async () => {
		const url = urlFor('forces');
		if (!url) {
			status = 'This RGS has no force route.';
			return;
		}
		try {
			const answer = (await (await fetch(url)).json()) as ForcesAnswer;
			allowed = answer.allowed !== false;
			menu = answer.menu ?? [];
			held = answer.held ?? null;
			status = allowed
				? menu.length
					? ''
					: 'This game offers no forced outcomes.'
				: 'Forcing is off on this channel. Open the authoring link of the game to force outcomes.';
		} catch {
			status = 'The RGS did not answer — forcing works against the Invisible Test Server only.';
		}
	};

	const hold = async (beat: string): Promise<boolean> => {
		const url = urlFor('force', { beat });
		if (!url) return false;
		busy = true;
		try {
			const response = await fetch(url, { method: 'POST' });
			const answer = (await response.json()) as { ok?: boolean; errors?: string[] };
			if (!response.ok || answer.ok === false) {
				status = (answer.errors ?? [`refused (${response.status})`]).join('; ');
				return false;
			}
			held = beat || null;
			status = '';
			return true;
		} catch {
			status = 'The RGS did not answer.';
			return false;
		} finally {
			busy = false;
		}
	};

	const toggle = (entry: string) => {
		selected = selected.includes(entry)
			? selected.filter((s) => s !== entry)
			: [...selected, entry];
	};

	const arm = async (spin: boolean) => {
		if (!spec) return;
		if (!(await hold(spec))) return;
		selected = [];
		custom = '';
		if (spin && context.stateXstateDerived.isIdle())
			context.eventEmitter.broadcast({ type: 'bet' });
	};

	const clear = async () => {
		if (await hold('')) selected = [];
	};

	// A held force is spent by the round that opens: read it again once that round's bet has been
	// answered, and when the game is idle again.
	$effect(() => {
		if (idle) {
			void refresh();
			return;
		}
		const timer = setTimeout(() => void refresh(), 1500);
		return () => clearTimeout(timer);
	});

	onMount(() => void refresh());
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="force" onkeydown={(event) => event.stopPropagation()}>
	<div class="force__head">
		<span class="force__title">Force outcome</span>
		<span class="force__keys">` to toggle</span>
		<button class="force__icon" title="Reload the list" onclick={() => void refresh()}>⟳</button>
		<button
			class="force__icon"
			title="Close"
			onclick={() => (stateDebug.active[FORCE_TOOL_ID] = false)}>×</button
		>
	</div>

	{#if held}
		<div class="force__held">
			Armed: <code>{held}</code> — plays on the next round
			<button class="force__link" disabled={busy} onclick={() => void clear()}>clear</button>
		</div>
	{/if}
	{#if status}
		<div class="force__status">{status}</div>
	{/if}

	{#if allowed}
		<div class="force__list">
			{#each groups as { group, entries } (group)}
				<div class="force__group">{group}</div>
				<div class="force__chips">
					{#each entries as entry (entry.spec)}
						<button
							class="force__chip"
							class:force__chip--on={selected.includes(entry.spec)}
							title={entry.spec}
							onclick={() => toggle(entry.spec)}>{entry.label}</button
						>
					{/each}
				</div>
			{/each}
		</div>

		<input
			class="force__input"
			placeholder="custom tokens, e.g. jackpot:GRAND,special:collector"
			bind:value={custom}
		/>
		<div class="force__actions">
			<button disabled={!spec || busy} onclick={() => void arm(false)}>Arm</button>
			<button disabled={!spec || busy || !idle} onclick={() => void arm(true)}
				>Arm &amp; spin</button
			>
		</div>
	{/if}
</div>

<style lang="scss">
	.force {
		position: absolute;
		top: 12px;
		right: 12px;
		width: 320px;
		max-height: calc(100% - 80px);
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 10px;
		color: #fff;
		background: rgba(10, 10, 18, 0.95);
		border: 1px solid #3a3a4a;
		border-radius: 8px;
		font-family: ui-monospace, 'SF Mono', Menlo, Consolas, monospace;
		font-size: 12px;
		pointer-events: auto;
	}

	.force__head {
		display: flex;
		align-items: center;
		gap: 6px;
	}

	.force__title {
		flex: 1;
		font-weight: 700;
		letter-spacing: 0.08em;
		color: #9fd3ff;
	}

	.force__keys {
		opacity: 0.5;
		font-size: 10px;
	}

	.force__icon {
		width: 24px;
		height: 24px;
		padding: 0;
		color: #fff;
		background: transparent;
		border: 1px solid #3a3a4a;
		border-radius: 4px;
		cursor: pointer;
	}

	.force__held {
		padding: 6px;
		background: rgba(80, 160, 90, 0.25);
		border-radius: 4px;
	}

	.force__status {
		padding: 6px;
		color: #ffcf8a;
	}

	.force__list {
		overflow-y: auto;
		min-height: 0;
	}

	.force__group {
		padding: 6px 0 4px;
		font-size: 10px;
		letter-spacing: 0.1em;
		text-transform: uppercase;
		opacity: 0.6;
	}

	.force__chips {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
	}

	.force__chip {
		padding: 4px 8px;
		color: #fff;
		background: #1a1a24;
		border: 1px solid #3a3a4a;
		border-radius: 12px;
		font: inherit;
		cursor: pointer;
	}

	.force__chip--on {
		background: #2a5a8a;
		border-color: #9fd3ff;
	}

	.force__input {
		padding: 6px;
		color: #fff;
		background: #1a1a24;
		border: 1px solid #3a3a4a;
		border-radius: 4px;
		font: inherit;
	}

	.force__actions {
		display: flex;
		gap: 6px;

		button {
			flex: 1;
			padding: 8px;
			color: #fff;
			background: #2a5a8a;
			border: none;
			border-radius: 4px;
			font: inherit;
			font-weight: 700;
			cursor: pointer;

			&:disabled {
				opacity: 0.4;
				cursor: default;
			}
		}
	}

	.force__link {
		margin-left: 6px;
		padding: 0;
		color: #9fd3ff;
		background: none;
		border: none;
		font: inherit;
		text-decoration: underline;
		cursor: pointer;
	}
</style>
