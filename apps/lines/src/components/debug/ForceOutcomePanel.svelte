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

	const COLLAPSED_KEY = 'ie.debug.force.collapsed';
	const readCollapsed = () => {
		try {
			return localStorage.getItem(COLLAPSED_KEY) === '1';
		} catch {
			return false;
		}
	};
	let collapsed = $state(readCollapsed());
	const toggleCollapsed = () => {
		collapsed = !collapsed;
		try {
			localStorage.setItem(COLLAPSED_KEY, collapsed ? '1' : '0');
		} catch {
			// Private mode or blocked storage: the window still folds, it just forgets on reload.
		}
	};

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
<div
	class="force"
	class:force--collapsed={collapsed}
	onkeydown={(event) => event.stopPropagation()}
>
	<div class="force__head">
		<button
			class="force__fold"
			title={collapsed ? 'Expand' : 'Collapse'}
			aria-expanded={!collapsed}
			onclick={toggleCollapsed}
		>
			<span class="force__chevron">{collapsed ? '▸' : '▾'}</span>
			<span class="force__title">Force outcome</span>
		</button>
		<span class="force__keys">` hides</span>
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
	{#if status && !collapsed}
		<div class="force__status">{status}</div>
	{/if}

	{#if allowed && !collapsed}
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
	// See-through, so the reels stay visible behind it; the blur and the text shadow keep it legible
	// over any art.
	.force {
		position: absolute;
		top: 12px;
		right: 12px;
		width: 340px;
		max-height: calc(100% - 80px);
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 10px;
		color: #fff;
		background: rgba(8, 10, 20, 0.5);
		backdrop-filter: blur(8px) saturate(1.3);
		-webkit-backdrop-filter: blur(8px) saturate(1.3);
		border: 1px solid rgba(255, 255, 255, 0.22);
		border-radius: 10px;
		box-shadow: 0 6px 24px rgba(0, 0, 0, 0.35);
		font-family: ui-monospace, 'SF Mono', Menlo, Consolas, monospace;
		font-size: 13px;
		line-height: 1.35;
		text-shadow: 0 1px 2px rgba(0, 0, 0, 0.95);
		pointer-events: auto;
	}

	.force--collapsed {
		width: auto;
		min-width: 220px;
		padding: 6px 8px;
	}

	.force__head {
		display: flex;
		align-items: center;
		gap: 6px;
	}

	.force__fold {
		flex: 1;
		display: flex;
		align-items: center;
		gap: 6px;
		padding: 2px 0;
		color: inherit;
		background: none;
		border: none;
		font: inherit;
		text-align: left;
		text-shadow: inherit;
		cursor: pointer;
	}

	.force__chevron {
		width: 12px;
		color: #9fd3ff;
	}

	.force__title {
		font-weight: 700;
		letter-spacing: 0.08em;
		color: #9fd3ff;
	}

	.force__keys {
		opacity: 0.75;
		font-size: 11px;
	}

	.force__icon {
		width: 26px;
		height: 26px;
		padding: 0;
		color: #fff;
		background: rgba(255, 255, 255, 0.08);
		border: 1px solid rgba(255, 255, 255, 0.25);
		border-radius: 5px;
		font-size: 14px;
		cursor: pointer;
	}

	.force__held {
		padding: 6px 8px;
		background: rgba(60, 170, 90, 0.45);
		border: 1px solid rgba(120, 230, 150, 0.5);
		border-radius: 5px;
	}

	.force__status {
		padding: 6px 8px;
		color: #ffd79a;
		background: rgba(0, 0, 0, 0.35);
		border-radius: 5px;
	}

	.force__list {
		overflow-y: auto;
		min-height: 0;
	}

	.force__group {
		padding: 8px 0 4px;
		font-size: 11px;
		font-weight: 700;
		letter-spacing: 0.1em;
		text-transform: uppercase;
		color: #cfe6ff;
	}

	.force__chips {
		display: flex;
		flex-wrap: wrap;
		gap: 5px;
	}

	.force__chip {
		padding: 5px 10px;
		color: #fff;
		background: rgba(255, 255, 255, 0.1);
		border: 1px solid rgba(255, 255, 255, 0.3);
		border-radius: 14px;
		font: inherit;
		text-shadow: inherit;
		cursor: pointer;

		&:hover {
			background: rgba(255, 255, 255, 0.2);
		}
	}

	.force__chip--on {
		background: rgba(60, 140, 230, 0.7);
		border-color: #9fd3ff;
	}

	.force__input {
		padding: 7px 8px;
		color: #fff;
		background: rgba(0, 0, 0, 0.45);
		border: 1px solid rgba(255, 255, 255, 0.3);
		border-radius: 5px;
		font: inherit;
	}

	.force__actions {
		display: flex;
		gap: 6px;

		button {
			flex: 1;
			padding: 9px;
			color: #fff;
			background: rgba(50, 120, 200, 0.85);
			border: 1px solid rgba(159, 211, 255, 0.6);
			border-radius: 5px;
			font: inherit;
			font-weight: 700;
			text-shadow: inherit;
			cursor: pointer;

			&:disabled {
				opacity: 0.45;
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
