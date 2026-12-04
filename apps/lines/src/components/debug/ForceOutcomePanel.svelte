<script lang="ts">
	import { onMount } from 'svelte';
	import { stateDebug, stateUrlDerived } from 'state-shared';
	import { rgsSiblingUrl } from 'rgs-translator-eagaming/rgs-location';

	import { getContext } from '../../game/context';
	import { FORCE_TOOL_ID } from '../../game/debugForce';
	import { activeBigTiers, getActiveGameConfig } from '../../game/gameConfig';

	/** `symbol`: the server name a symbol win pays, relabelled with this game's own name. */
	type ForceEntry = { spec: string; label: string; group: string; symbol?: string };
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

	let query = $state('');

	// What is folded, remembered per browser. Private mode or blocked storage: it still folds, it
	// just forgets on reload.
	const COLLAPSED_KEY = 'ie.debug.force.collapsed';
	const FOLDED_GROUPS_KEY = 'ie.debug.force.folded';
	const readStored = <T,>(key: string, fallback: T): T => {
		try {
			const raw = localStorage.getItem(key);
			return raw === null ? fallback : (JSON.parse(raw) as T);
		} catch {
			return fallback;
		}
	};
	const store = (key: string, value: unknown) => {
		try {
			localStorage.setItem(key, JSON.stringify(value));
		} catch {
			// See above.
		}
	};
	let collapsed = $state(readStored(COLLAPSED_KEY, false));
	let folded = $state<string[]>(readStored(FOLDED_GROUPS_KEY, []));
	const toggleCollapsed = () => {
		collapsed = !collapsed;
		store(COLLAPSED_KEY, collapsed);
	};
	const toggleGroup = (group: string) => {
		folded = folded.includes(group) ? folded.filter((g) => g !== group) : [...folded, group];
		store(FOLDED_GROUPS_KEY, folded);
	};

	/**
	 * The game's own big-win tiers as forced wins of at least each tier's threshold, when the mock
	 * forces a win multiple at all (`win:<x>`).
	 */
	const bigWinEntries = (offered: ForceEntry[]): ForceEntry[] =>
		offered.some((e) => e.spec.startsWith('win:'))
			? activeBigTiers().map((tier) => ({
					spec: `win:${tier.threshold}`,
					label: `${tier.name} (≥ ${tier.threshold}×)`,
					group: 'Big wins',
				}))
			: [];

	/** Server symbol name → this game's own name (`/config`'s H / M / L naming), when it has one. */
	const ourSymbolName = (server: string): string => {
		const names = getActiveGameConfig().serverSymbolNames ?? {};
		return Object.entries(names).find(([, name]) => name === server)?.[0] ?? server;
	};

	const entries = $derived(
		[...bigWinEntries(menu), ...menu].map((entry) =>
			entry.symbol
				? { ...entry, label: entry.label.replace(entry.symbol, ourSymbolName(entry.symbol)) }
				: entry,
		),
	);
	const terms = $derived(query.toLowerCase().split(/\s+/).filter(Boolean));
	const matches = (entry: ForceEntry) =>
		terms.every((term) =>
			`${entry.label} ${entry.spec} ${entry.group}`.toLowerCase().includes(term),
		);
	const groups = $derived(
		[...new Set(entries.map((e) => e.group))]
			.map((group) => ({
				group,
				all: entries.filter((e) => e.group === group).length,
				shown: entries.filter((e) => e.group === group && matches(e)),
			}))
			.filter(({ shown }) => shown.length > 0),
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
		<input
			class="force__input force__search"
			type="search"
			placeholder="Search, e.g. PIC1 5, free spins, mega"
			bind:value={query}
		/>
		<div class="force__list">
			{#each groups as { group, all, shown } (group)}
				{@const open = terms.length > 0 || !folded.includes(group)}
				<button class="force__group" aria-expanded={open} onclick={() => toggleGroup(group)}>
					<span class="force__chevron">{open ? '▾' : '▸'}</span>
					{group}
					<span class="force__count">{terms.length ? `${shown.length}/${all}` : all}</span>
				</button>
				{#if open}
					<div class="force__chips">
						{#each shown as entry (entry.spec)}
							<button
								class="force__chip"
								class:force__chip--on={selected.includes(entry.spec)}
								title={entry.spec}
								onclick={() => toggle(entry.spec)}>{entry.label}</button
							>
						{/each}
					</div>
				{/if}
			{:else}
				<div class="force__status">Nothing matches “{query}”.</div>
			{/each}
		</div>

		{#if selected.length}
			<div class="force__picked">
				Picked: <code>{selected.join(',')}</code>
				<button class="force__link" onclick={() => (selected = [])}>clear</button>
			</div>
		{/if}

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
		display: flex;
		align-items: center;
		gap: 4px;
		width: 100%;
		padding: 8px 0 4px;
		color: #cfe6ff;
		background: none;
		border: none;
		font: inherit;
		font-size: 11px;
		font-weight: 700;
		letter-spacing: 0.1em;
		text-align: left;
		text-transform: uppercase;
		text-shadow: inherit;
		cursor: pointer;
	}

	.force__count {
		margin-left: auto;
		font-weight: 400;
		letter-spacing: 0;
		opacity: 0.75;
	}

	.force__picked {
		padding: 4px 0;
		font-size: 12px;
		word-break: break-all;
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
