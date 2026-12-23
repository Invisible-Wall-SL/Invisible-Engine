<script lang="ts">
	import {
		BUG_CLOSE_LABELS,
		BUG_CLOSE_REASONS,
		BUG_CLOSE_STATUS,
		bugAreaName,
		bugBrief,
		bugPath,
		bugRef,
		type BugCloseReason,
		type BugStatus,
	} from '$lib/bugReports';
	import type { BugSummary, FixTab } from '$lib/server/bugReports';
	import FixBanner from '../bugs/FixBanner.svelte';
	import FixRunControl from '../bugs/FixRunControl.svelte';
	import { linkTone, priorityLabel, priorityTone, statusLabel, statusTone } from '../bugs/view';
	import Pill from './Pill.svelte';
	import { apiErrorText, timeAgo } from './view';

	let {
		bugs,
		fix,
		onfixchanged,
		projects,
		openChanges,
		canOpenBugs,
		now,
		onopenchange,
	}: {
		/** Still to do first: the server's order. */
		bugs: BugSummary[];
		/** Fix runs per bug, and whether the viewer may start one (ADR-0013). */
		fix: FixTab;
		/** A run started or stopped: read the list again. */
		onfixchanged: () => void;
		projects: { key: string; name: string; clientName: string | null }[];
		/** The numbers the Changes tab lists, so a linked pull request opens there. */
		openChanges: Set<number>;
		/** The viewer has Invisible Pipeline Bug Reports, so each bug links to its page. */
		canOpenBugs: boolean;
		now: number;
		onopenchange: (number: number) => void;
	} = $props();

	const done = (b: BugSummary) => b.status === 'resolved' || b.status === 'wontFix';
	const todo = $derived(bugs.filter((b) => !done(b)));
	const finished = $derived(bugs.filter(done));
	const projectLabel = (key: string): string => {
		const p = projects.find((x) => x.key === key);
		return p ? (p.clientName ? `${p.clientName} · ${p.name}` : p.name) : key;
	};

	let copied = $state<number | null>(null);
	let copyFailed = $state(false);

	async function copyBrief(bug: BugSummary): Promise<void> {
		try {
			await navigator.clipboard.writeText(bugBrief(bug, window.location.origin));
			copied = bug.number;
			copyFailed = false;
		} catch {
			copyFailed = true;
		}
	}

	/** The card whose close reasons are showing. */
	let closing = $state<number | null>(null);
	let busy = $state<number | null>(null);
	let failure = $state<string | null>(null);

	async function setStatus(bug: BugSummary, status: BugStatus, because?: BugCloseReason) {
		busy = bug.number;
		failure = null;
		try {
			const res = await fetch(`/api/bugs/${bug.number}`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ action: 'status', status, because }),
			});
			if (!res.ok) {
				const answer: unknown = await res.json().catch(() => null);
				failure = `${bugRef(bug.number)}: ${apiErrorText(res.status, answer)}`;
				return;
			}
			closing = null;
			onfixchanged();
		} catch (err) {
			failure = `${bugRef(bug.number)}: ${err instanceof Error ? err.message : String(err)}`;
		} finally {
			busy = null;
		}
	}
</script>

{#if copyFailed}
	<div class="error" role="alert">The browser did not allow copying to the clipboard.</div>
{/if}
{#if failure}<div class="error" role="alert">{failure}</div>{/if}
{#snippet card(b: BugSummary)}
	<li class="bug">
		<div class="bug-top">
			<span class="mono">{bugRef(b.number)}</span>
			<span class="tags">
				<Pill tone={priorityTone(b.priority)}>{priorityLabel(b.priority)}</Pill>
				<Pill tone={statusTone(b.status)}>{statusLabel(b.status)}</Pill>
			</span>
		</div>
		<span class="bug-title">{b.title}</span>
		<span class="bug-meta">
			{bugAreaName(b.kind, b.area)}{b.projectKey ? ` · ${projectLabel(b.projectKey)}` : ''} · reported
			by {b.reporter}
			{timeAgo(b.createdAt, now)}{b.sentBy ? ` · sent by ${b.sentBy}` : ''}
		</span>
		{#if b.links.length}
			<ul class="links">
				{#each b.links as l (l.number)}
					<li>
						<Pill tone={linkTone(l.state)}>{l.state}</Pill>
						{#if openChanges.has(l.number)}
							<button type="button" class="linkish" onclick={() => onopenchange(l.number)}>
								#{l.number}
								{l.title}
							</button>
						{:else if l.url}
							<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
							<a href={l.url} target="_blank" rel="noopener noreferrer">#{l.number} {l.title} ↗</a>
						{:else}
							<span>#{l.number} {l.title}</span>
						{/if}
					</li>
				{/each}
			</ul>
		{:else}
			<span class="bug-meta">
				No pull request names {bugRef(b.number)} yet.
			</span>
		{/if}
		<div class="actions">
			<button type="button" class="btn" onclick={() => copyBrief(b)}>
				{copied === b.number ? 'Copied' : 'Copy fix brief'}
			</button>
			{#if canOpenBugs}
				<!-- A query on another route: `resolve()` cannot carry one. -->
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
				<a class="btn" href={bugPath(b)}>Open in Pipeline Bug Reports</a>
			{/if}
			{#if fix.triage}
				{#if done(b)}
					<button
						type="button"
						class="btn"
						disabled={busy !== null}
						onclick={() => setStatus(b, 'open')}
					>
						Reopen
					</button>
				{:else if closing !== b.number}
					<button type="button" class="btn" onclick={() => (closing = b.number)}>Close bug</button>
				{/if}
			{/if}
		</div>
		{#if closing === b.number && !done(b)}
			<div class="actions close" role="group" aria-label="Close {bugRef(b.number)} as">
				{#each BUG_CLOSE_REASONS as r (r)}
					<button
						type="button"
						class="btn"
						disabled={busy !== null}
						onclick={() => setStatus(b, BUG_CLOSE_STATUS[r], r)}
					>
						{BUG_CLOSE_LABELS[r]}
					</button>
				{/each}
				<button type="button" class="btn quiet" onclick={() => (closing = null)}>Cancel</button>
			</div>
		{/if}
		<FixBanner runs={fix.byBug[b.number]?.runs ?? []} compact />
		<FixRunControl
			number={b.number}
			sent={b.sentAt !== null}
			runs={fix.byBug[b.number]?.runs ?? []}
			facts={{
				may: fix.may,
				ready: fix.ready,
				refusal: fix.byBug[b.number]?.refusal ?? null,
				latestDiagnosis: fix.byBug[b.number]?.latestDiagnosis ?? null,
				canBuild: fix.byBug[b.number]?.canBuild ?? false,
			}}
			canFile={fix.triage && canOpenBugs}
			showControl={!done(b)}
			onchanged={onfixchanged}
		/>
	</li>
{/snippet}

{#if todo.length}
	<ul class="bugs">
		{#each todo as b (b.number)}{@render card(b)}{/each}
	</ul>
{:else}
	<p class="none">Nothing left to do: every bug sent here is resolved or won't be fixed.</p>
{/if}
{#if finished.length}
	<details class="done">
		<summary>Done · {finished.length}</summary>
		<ul class="bugs">
			{#each finished as b (b.number)}{@render card(b)}{/each}
		</ul>
	</details>
{/if}

<style>
	.none {
		margin: 0;
		color: #9a9aa6;
	}
	.done summary {
		cursor: pointer;
		padding: 6px 2px;
		font-size: 12px;
		font-weight: 700;
		letter-spacing: 0.04em;
		color: #b9b9c4;
	}
	.done .bugs {
		padding-top: 8px;
	}
	.bugs {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(340px, 1fr));
		gap: 10px;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.bug {
		display: flex;
		flex-direction: column;
		gap: 6px;
		padding: 14px;
		background: #14141b;
		border: 1px solid #23232e;
		border-radius: 12px;
		min-width: 0;
	}
	.bug-top {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 6px;
	}
	.mono {
		font-family: ui-monospace, 'Cascadia Mono', Consolas, monospace;
		font-size: 12px;
		color: #c9c9d1;
	}
	.tags,
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}
	.actions {
		padding-top: 4px;
	}
	.bug-title {
		font-size: 14px;
		font-weight: 700;
		color: #e8e8ee;
		overflow-wrap: anywhere;
	}
	.bug-meta {
		font-size: 12px;
		color: #9a9aa6;
		overflow-wrap: anywhere;
	}
	.links {
		display: flex;
		flex-direction: column;
		gap: 4px;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.links li {
		display: flex;
		align-items: center;
		gap: 6px;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	a,
	.linkish {
		color: #a9cfe4;
		font-size: 12px;
	}
	.linkish {
		padding: 0;
		background: none;
		border: none;
		font-family: inherit;
		text-align: left;
		text-decoration: underline;
		cursor: pointer;
	}
	.btn {
		display: inline-flex;
		align-items: center;
		min-height: 30px;
		padding: 0 12px;
		background: #1b1b22;
		border: 1px solid #2c2c38;
		border-radius: 8px;
		color: #e8e8ee;
		font-family: inherit;
		font-size: 12px;
		font-weight: 600;
		text-decoration: none;
		cursor: pointer;
	}
	.btn:hover {
		background: #23232e;
		border-color: #3a3a48;
	}
	.btn:disabled {
		opacity: 0.5;
		cursor: default;
	}
	.close {
		padding-top: 0;
	}
	.quiet {
		background: none;
		border-color: transparent;
		color: #9a9aa6;
	}
	.btn:focus-visible,
	.linkish:focus-visible {
		outline: 2px solid #6ea8ff;
		outline-offset: 2px;
	}
	.error {
		padding: 12px 14px;
		background: #2a1416;
		border: 1px solid #6b2f33;
		border-radius: 10px;
		color: #ff9d9d;
		font-size: 13px;
	}
</style>
