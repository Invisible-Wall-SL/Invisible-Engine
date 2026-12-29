<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { guardUnsavedWork } from '$lib/unsavedGuard';
	import ToolTopBar from '$lib/ToolTopBar.svelte';
	import { SaveState } from '$lib/saveState.svelte';
	import { LeaseState } from '$lib/leaseState.svelte';
	import PresenceBanner from '$lib/PresenceBanner.svelte';
	import InfoTip from '$lib/ui/InfoTip.svelte';
	import IconButton from '$lib/ui/IconButton.svelte';
	import DocHistoryModal from '$lib/DocHistoryModal.svelte';
	import {
		WIN_TEXT_FEATURE_FIELDS,
		WIN_TEXT_FEATURE_LABELS,
		WIN_TEXT_JACKPOT_FIELDS,
		WIN_TEXT_JACKPOT_LABELS,
		WIN_TEXT_MODE_FEATURE_FIELDS,
		WIN_TEXT_PLATFORM_JACKPOT_FIELDS,
		WIN_TEXT_PLACED_FEATURE_FIELDS,
		WIN_TEXT_PLACEMENTS,
		WIN_TEXT_PLACEMENT_DEFAULTS,
		WIN_TEXT_PLACEMENT_LABELS,
		WIN_TEXT_PLATFORM_JACKPOT_LABELS,
		WIN_TEXT_POT_FIELDS,
		WIN_TEXT_RESPIN_FIELDS,
		WIN_TEXT_RESPIN_LABELS,
		WIN_TEXT_WHEEL_FIELDS,
		WIN_TEXT_WHEEL_LABELS,
		collectorLevelCaption,
		potCaption,
		enhancementDisplayName,
		formatWinText,
		jackpotCaption,
		SYMBOL_IMAGE_SIZE_MAX,
		SYMBOL_IMAGE_SIZE_MIN,
		platformJackpotCaption,
		resolveSymbolName,
		resolveToastTemplate,
		resolveWinText,
		resolveWinTextForMode,
		hasRespinModeLines,
		hasSpinsModeLines,
		swapWinTextModeLines,
		resolveWinLineMessage,
		specialDisplayName,
		symbolDrawsWinLine,
		winTextCellKey,
	} from 'engine-layout';
	import type {
		WinTextDoc,
		WinTextFeatureField,
		WinTextJackpotField,
		WinTextFeatureMap,
		WinTextModeFeatureField,
		WinTextModeLines,
		WinTextPlacedFeatureField,
		WinTextPlacement,
		WinTextPlatformJackpotField,
		WinTextRespinField,
		WinTextWheelField,
	} from 'engine-layout';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	/**
	 * The live doc. Seeded from the server's sparse doc and PUT back verbatim — the resolution
	 * chain + defaults come from `engine-layout/winText.ts`, the SAME module the game resolves
	 * with, so what this grid shows is what the game will draw.
	 */
	let doc = $state<WinTextDoc>(structuredClone(data.doc));
	let savedAt = $state<string | null>(null);

	/** Compared against the doc to drive the dirty pill. `$state.snapshot` because a raw
	 *  `structuredClone` of a `$state` proxy throws `DataCloneError`. */
	let baseline = $state(JSON.stringify(data.doc));
	const dirty = $derived(JSON.stringify($state.snapshot(doc)) !== baseline);

	const resolved = $derived(resolveWinText($state.snapshot(doc)));

	/**
	 * The respin mode whose jackpot, respin, wheel and feature-frame lines the Hold and Win sections
	 * edit (`docs/design/bonus-games.md` §2.4). The primary's are the doc's own families; another
	 * mode's are `doc.modes[<id>]`, and a line it leaves blank reads the primary's.
	 */
	let editMode = $state(data.respinModes[0]?.mode ?? '');
	const editing = $derived(
		data.respinModes.find((m) => m.mode === editMode) ?? data.respinModes[0],
	);
	const onPrimary = $derived(!editing || editing === data.respinModes[0]);
	const jackpotTiers = $derived(editing?.jackpotTiers ?? []);
	/** What the edited mode speaks — its own lines over the primary's. */
	const modeResolved = $derived(
		resolveWinTextForMode($state.snapshot(doc), onPrimary ? undefined : editMode),
	);
	/** The edited mode's own lines, as stored (read side). Own keys only: a mode id may be
	 *  `constructor`. */
	const lines = $derived<WinTextModeLines | undefined>(
		onPrimary
			? doc
			: doc.modes && Object.hasOwn(doc.modes, editMode)
				? doc.modes[editMode]
				: undefined,
	);
	/** The edited mode's own lines, created on first write. */
	function linesToWrite(): WinTextModeLines {
		if (onPrimary) return doc;
		const modes = (doc.modes ??= {});
		if (!Object.hasOwn(modes, editMode)) modes[editMode] = {};
		return modes[editMode];
	}

	/**
	 * Mode lines no current mode reads: written for a respin or spins mode that was renamed or removed,
	 * or for a respin mode that has since become the primary (whose lines are the doc's families). They
	 * are saved and shipped but never played, so the page offers to move them to a current mode of the
	 * same kind — swapping with that mode's lines, so nothing is lost — or to remove them.
	 */
	const orphanModes = $derived(
		Object.keys(doc.modes ?? {}).filter(
			(id) =>
				!data.respinModes.slice(1).some((mode) => mode.mode === id) &&
				!data.spinsModes.some((mode) => mode.mode === id),
		),
	);
	/** The kind of lines an orphan holds — its Move targets are the current modes of that kind. A
	 *  spins mode's lines never move onto the respin primary (`swapWinTextModeLines` refuses it), and
	 *  an entry holding both kinds can only be removed. */
	const orphanKind = (orphan: string): 'respin' | 'spins' | 'both' => {
		const lines = doc.modes && Object.hasOwn(doc.modes, orphan) ? doc.modes[orphan] : undefined;
		const spins = hasSpinsModeLines(lines);
		return spins && hasRespinModeLines(lines) ? 'both' : spins ? 'spins' : 'respin';
	};
	/** An orphan's Move targets: `{ mode, label, primary }`, the default first. */
	const orphanTargets = (orphan: string) => {
		const kind = orphanKind(orphan);
		if (kind === 'spins') {
			return data.spinsModes.map((m) => ({ mode: m.mode, label: m.label, primary: false }));
		}
		if (kind === 'both') return [];
		return data.respinModes.map((m, i) => ({ mode: m.mode, label: m.label, primary: i === 0 }));
	};
	let moveTargets = $state<Record<string, string>>({});
	function moveOrphan(orphan: string) {
		const targets = orphanTargets(orphan);
		const target = targets.find((t) => t.mode === moveTargets[orphan]) ?? targets[0];
		if (!target) return;
		doc = swapWinTextModeLines(
			$state.snapshot(doc),
			orphan,
			target.primary ? undefined : target.mode,
		);
	}
	function removeOrphan(orphan: string) {
		if (!doc.modes) return;
		delete doc.modes[orphan];
		if (!Object.keys(doc.modes).length) delete doc.modes;
	}

	/**
	 * The board whose win-line message and win-tier captions those two sections edit: `''` is the base
	 * game (the doc's own families), a spins mode id its own lines (`doc.modes[<id>]`, bonus-games
	 * Phase 8). A spins mode plays another game, so it can speak its wins differently; a line it leaves
	 * blank reads the base game's.
	 */
	let board = $state('');
	const onBaseBoard = $derived(!data.spinsModes.some((mode) => mode.mode === board));
	/** What the edited board speaks — a spins mode's own lines over the base game's. */
	const boardResolved = $derived(
		onBaseBoard ? resolved : resolveWinTextForMode($state.snapshot(doc), board),
	);
	/** The edited board's own lines, as stored (read side; own keys only). */
	const boardLines = $derived<Pick<WinTextModeLines, 'lineMessage' | 'winLevels'> | undefined>(
		onBaseBoard ? doc : doc.modes && Object.hasOwn(doc.modes, board) ? doc.modes[board] : undefined,
	);
	/** The edited board's own lines, created on first write. */
	function boardLinesToWrite(): Pick<WinTextModeLines, 'lineMessage' | 'winLevels'> {
		if (onBaseBoard) return doc;
		const modes = (doc.modes ??= {});
		if (!Object.hasOwn(modes, board)) modes[board] = {};
		return modes[board];
	}

	/**
	 * The match counts the grid offers. Every current game template is a 5-reel board, so a line
	 * pays on 2–5 of a kind. The DOC accepts any count key, so a future wider board only needs
	 * this list widened — nothing downstream is bounded by it.
	 */
	const COUNTS = [2, 3, 4, 5];

	/**
	 * The win-level aliases offered: the project's big-win tiers from its Game Config (a caption is
	 * only ever drawn for a big tier), labelled with the tier's name. A config that authors no tiers
	 * runs on the coded `winLevelMap`, whose big tiers are these five. An alias the doc already
	 * holds is always listed, so a tier renamed in the config never strands what was written for it.
	 */
	const CODED_BIG_ALIASES = ['big', 'superwin', 'mega', 'epic', 'max'];
	const winLevelRows = $derived.by(() => {
		const rows = data.bigTiers.length
			? data.bigTiers.map((tier) => ({ alias: tier.alias, name: tier.name }))
			: CODED_BIG_ALIASES.map((alias) => ({ alias, name: alias }));
		for (const alias of Object.keys(boardLines?.winLevels ?? {})) {
			if (!rows.some((row) => row.alias === alias)) rows.push({ alias, name: alias });
		}
		return rows;
	});

	const TOKEN_HELP = '{amount} {count} {symbolName} {line}';

	/**
	 * A concrete rendering of a template, using the FIRST named symbol (or the first symbol at
	 * all) at 3 of a kind — the same `formatWinText` the game calls, so the preview can't drift
	 * from what ships. Localization is a no-op here (the launcher registers no catalog), which is
	 * exactly right: this previews the SOURCE language the templates are written in.
	 */
	const previewSymbol = $derived(
		data.symbols.find((s) => data.symbolNames[s]?.singular) ?? data.symbols[0] ?? 'H1',
	);
	const PREVIEW_COUNT = 3;
	const previewVars = $derived({
		amount: '4.00 $',
		count: PREVIEW_COUNT,
		symbol: previewSymbol,
		symbolName: resolveSymbolName(data.symbolNames, previewSymbol, PREVIEW_COUNT),
		line: 1,
	});
	const preview = (template: string): string => formatWinText(template, previewVars);

	/** How many of the project's symbols have a name — the whole `{symbolName}` feature is dark
	 *  until at least one does, so the page says so rather than silently previewing ids. */
	const namedCount = $derived(data.symbols.filter((s) => data.symbolNames[s]?.singular).length);

	/** The exact branch + text the info bar will show for a normal symbol win, resolved by the
	 *  game's own `resolveToastTemplate`. */
	const toastPreview = $derived(preview(resolveToastTemplate(resolved, previewVars) ?? ''));

	/** The same win, but EXPANDED — the branch a Book-of column morph takes. Previewed beside the
	 *  ordinary one because the whole point of the field is that the two must read differently. */
	const expandedToastPreview = $derived(
		preview(resolveToastTemplate(resolved, { ...previewVars, expanded: true }) ?? ''),
	);

	/**
	 * The symbols that can actually carry a win-line message. A scatter pays "anywhere" rather
	 * than along a payline, so the engine draws no line for it and never asks for its text — a row
	 * here would be a control that silently does nothing. The rule comes from `engine-layout`
	 * (the same predicate the engine gates on), never a literal `'S'` copied into this page.
	 */
	const lineSymbols = $derived(
		data.symbols.filter((s) => symbolDrawsWinLine(s) && !data.coins.includes(s)),
	);
	const excludedSymbols = $derived(data.symbols.filter((s) => !symbolDrawsWinLine(s)));

	/** Write a sparse nested value, deleting the key when the input is blank so a cleared
	 *  override falls back through the chain instead of persisting an empty string. */
	function setLineMessage(bucket: 'byCount' | 'bySymbol' | 'byCell', key: string, value: string) {
		const lm = (boardLinesToWrite().lineMessage ??= {});
		const map = (lm[bucket] ??= {});
		if (value.trim()) map[key] = value;
		else delete map[key];
	}

	function setDefault(value: string) {
		const lm = (boardLinesToWrite().lineMessage ??= {});
		if (value.trim()) lm.default = value;
		else delete lm.default;
	}

	function setWinLevel(alias: string, value: string) {
		const levels = (boardLinesToWrite().winLevels ??= {});
		if (value.trim()) levels[alias] = value;
		else delete levels[alias];
	}

	function setToast(branch: 'full' | 'expanded' | 'amountOnly' | 'countOnly', value: string) {
		const toast = (doc.toast ??= {});
		if (value.trim()) toast[branch] = value;
		else delete toast[branch];
	}

	function setSymbolAsImage(on: boolean) {
		const toast = (doc.toast ??= {});
		if (on) toast.symbolAsImage = true;
		else delete toast.symbolAsImage;
	}

	function setSymbolImageSize(percent: number) {
		const toast = (doc.toast ??= {});
		if (!Number.isFinite(percent)) return;
		const clamped = Math.round(
			Math.min(SYMBOL_IMAGE_SIZE_MAX, Math.max(SYMBOL_IMAGE_SIZE_MIN, percent)),
		);
		if (clamped === 100) delete toast.symbolImageSize;
		else toast.symbolImageSize = clamped;
	}

	function setFreeSpins(branch: 'retrigger', value: string) {
		const freeSpins = (doc.freeSpins ??= {});
		if (value.trim()) freeSpins[branch] = value;
		else delete freeSpins[branch];
	}

	function setJackpot(field: WinTextJackpotField, value: string) {
		const jackpots = (linesToWrite().jackpots ??= {});
		if (value.trim()) jackpots[field] = value;
		else delete jackpots[field];
	}

	function setJackpotCaption(tier: string, value: string) {
		const captions = ((linesToWrite().jackpots ??= {}).captions ??= {});
		if (value.trim()) captions[tier] = value;
		else delete captions[tier];
	}

	function setPlatformJackpot(field: WinTextPlatformJackpotField, value: string) {
		const platformJackpot = (doc.platformJackpot ??= {});
		if (value.trim()) platformJackpot[field] = value;
		else delete platformJackpot[field];
	}

	function setPlatformJackpotCaption(tier: string, value: string) {
		const captions = ((doc.platformJackpot ??= {}).captions ??= {});
		if (value.trim()) captions[tier] = value;
		else delete captions[tier];
	}

	/** The operator platform's tiers as the partner's platform names them (any kind). */
	const PLATFORM_TIERS = ['Mini', 'Minor', 'Major', 'Grand'];
	const platformJackpotPreview = (template: string): string =>
		formatWinText(template, {
			amount: '5,000.00 $',
			jackpot: platformJackpotCaption(resolved, PLATFORM_TIERS[3]),
		});

	function setRespins(field: WinTextRespinField, value: string) {
		const respins = (linesToWrite().respins ??= {});
		if (value.trim()) respins[field] = value;
		else delete respins[field];
	}

	function setFeature(field: WinTextFeatureField, value: string) {
		const feature = (doc.feature ??= {});
		if (value.trim()) feature[field] = value;
		else delete feature[field];
	}

	function setModeFeature(field: WinTextModeFeatureField, value: string) {
		const feature = (linesToWrite().feature ??= {});
		if (value.trim()) feature[field] = value;
		else delete feature[field];
	}

	const isPlaced = (field: WinTextFeatureField): field is WinTextPlacedFeatureField =>
		(WIN_TEXT_PLACED_FEATURE_FIELDS as readonly string[]).includes(field);

	/** Store where a line shows; its default stays unset, so the doc keeps only the lines moved. */
	function setPlacement(field: WinTextPlacedFeatureField, value: WinTextPlacement) {
		const placement = (doc.featurePlacement ??= {});
		if (value === WIN_TEXT_PLACEMENT_DEFAULTS[field]) delete placement[field];
		else placement[field] = value;
		if (!Object.keys(placement).length) delete doc.featurePlacement;
	}

	function setFeatureName(map: WinTextFeatureMap, key: string, value: string) {
		const names = ((doc.feature ??= {})[map] ??= {});
		if (value.trim()) names[key] = value;
		else delete names[key];
	}

	function setWheel(field: WinTextWheelField, value: string) {
		const wheel = (linesToWrite().wheel ??= {});
		if (value.trim()) wheel[field] = value;
		else delete wheel[field];
	}

	/** The name rows under the feature lines: one per special kind, per named collector level, and
	 *  per pot the config declares (its id is the key). */
	const nameRows = $derived([
		...Object.keys(resolved.feature.specialNames).map((key) => ({
			map: 'specialNames' as const,
			key,
			label: key,
			placeholder: specialDisplayName(resolved, key),
		})),
		...Object.keys(resolved.feature.collectorLevelNames).map((key) => ({
			map: 'collectorLevelNames' as const,
			key,
			label: `collector level ${key}`,
			placeholder: collectorLevelCaption(resolved, Number(key)),
		})),
		...data.meterIds.map((key) => ({
			map: 'potNames' as const,
			key,
			label: `pot ${key}`,
			placeholder: potCaption(resolved, key),
		})),
		...Object.keys(resolved.feature.enhancementNames).map((key) => ({
			map: 'enhancementNames' as const,
			key,
			label: `enhancement ${key}`,
			placeholder: enhancementDisplayName(resolved, key),
		})),
	]);

	/** The pot name rows alone — what a pots overlay host without the respin feature names. */
	const potNameRows = $derived(nameRows.filter((row) => row.map === 'potNames'));

	/**
	 * The Hold and Win preview values: the config's first jackpot tier, three respins, and the
	 * payer as the special a pot activates — rendered through the same resolver helpers the game
	 * calls, so a caption or special name authored here shows up in every line that uses it.
	 */
	const holdAndWinVars = $derived({
		amount: '4.00 $',
		count: 3,
		jackpot: jackpotCaption(modeResolved, jackpotTiers[0] ?? 'MINI'),
		meter: specialDisplayName(resolved, 'payer'),
		modifiers: ['payer', 'multiplier'].map((kind) => specialDisplayName(resolved, kind)).join(', '),
		level: collectorLevelCaption(resolved, 2),
		rows: 5,
		enhancements: ['boost', 'multiply']
			.map((kind) => enhancementDisplayName(resolved, kind))
			.join(' · '),
	});
	const holdAndWinPreview = (template: string): string => formatWinText(template, holdAndWinVars);
	/** A pots-only host's pot activates no special, so its `{meter}` is the pot's own name. */
	const potFullPreview = $derived(
		formatWinText(resolved.feature.meterFull, {
			meter: potCaption(resolved, data.meterIds[0] ?? 'red'),
		}),
	);
	/** A pot's `{level}` is its fill, not a collector name, so its row previews with pot values. */
	const potPreview = $derived(
		formatWinText(resolved.feature.potLabel, {
			pot: potCaption(resolved, data.meterIds[0] ?? 'red'),
			level: 5,
			max: 12,
		}),
	);

	function setAmountFormat(value: string) {
		if (value.trim()) doc.amountFormat = value;
		else delete doc.amountFormat;
	}

	/** What a `(symbol, count)` win will actually say, and which level of the chain said it —
	 *  the same call the game makes, so the badge can't drift from behaviour. */
	function effective(symbol: string, count: number) {
		return resolveWinLineMessage(boardResolved, symbol, count);
	}

	/**
	 * Persist the doc, conditional on the ETag we loaded.
	 *
	 * `force` drops the precondition — the explicit "overwrite with mine" after a conflict. On a
	 * conflict this NEVER reloads or discards the local doc: the author's unsaved work is the one
	 * thing that isn't recoverable, so it stays put and they choose.
	 */
	/**
	 * Save-state machine (multi-user-concurrency Phase 2a). Manual save; the transport owns
	 * the request + the caller-side create encoding (JSON `null` baseEtag). A 409 maps to
	 * `conflict` (the in-body banner, non-destructive — local edits are KEPT); `force` drops
	 * the precondition. The transport adopts the SERVER's normalized doc (it prunes blanks) so
	 * the baseline is exactly what persisted, or the page would read dirty after a clean save.
	 */
	/**
	 * Soft edit lease (multi-user-concurrency Phase 2c) over this project's win-text doc
	 * (`docKey:'winText'`). When another author holds it, `lease.readOnly` gates the doc
	 * `saveState` (its `blockWhen`) so a not-held tab can't save, the Save button hides behind
	 * `<PresenceBanner>`, and Take over is always reachable. The `If-Match` CAS stays the floor.
	 */
	const lease = new LeaseState({
		toolId: 'winText',
		clientKey: data.clientKey,
		projectKey: data.projectKey,
		docKey: 'winText',
		enabled: data.projectKey.length > 0,
	});

	const saveState = new SaveState({
		initialEtag: data.etag,
		conflictMessage: 'Someone else saved this win text while you were editing.',
		blockWhen: () => lease.readOnly,
		save: async ({ baseEtag, force }) => {
			const res = await fetch(`/api/win-text?project=${encodeURIComponent(data.projectKey)}`, {
				method: 'PUT',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ doc: $state.snapshot(doc), baseEtag, force }),
			});
			if (res.status === 409) {
				const c = (await res.json()) as { message?: string };
				return { ok: false, reason: 'conflict', message: c.message };
			}
			if (!res.ok) {
				return { ok: false, reason: 'error', message: (await res.text()) || `HTTP ${res.status}` };
			}
			const saved = (await res.json()) as { doc: WinTextDoc; etag: string | null };
			doc = structuredClone(saved.doc);
			baseline = JSON.stringify(saved.doc);
			savedAt = new Date().toLocaleTimeString();
			return { ok: true, etag: saved.etag };
		},
	});
	const save = (force = false) => void saveState.save({ force });

	// ── History ──
	let historyOpen = $state(false);
	const historyUrl = $derived(
		data.projectKey ? `/api/win-text/backups?project=${encodeURIComponent(data.projectKey)}` : '',
	);
	async function restoreBackup(id: string): Promise<string | null> {
		if (!historyUrl) return 'No project is open.';
		if (lease.readOnly)
			return 'Another author is editing this win text — take over before restoring.';
		if (saveState.busy) return 'A save is in progress — try again in a moment.';
		saveState.cancelAutosave();
		const res = await fetch(historyUrl, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ id, baseEtag: saveState.etag }),
		});
		const out = (await res.json().catch(() => ({}))) as {
			doc?: WinTextDoc;
			etag?: string | null;
			message?: string;
			error?: string;
		};
		if (!res.ok || !out.doc) return out.message ?? out.error ?? `Restore failed (${res.status}).`;
		doc = structuredClone(out.doc);
		baseline = JSON.stringify(out.doc);
		saveState.adoptEtag(out.etag ?? null);
		savedAt = null;
		historyOpen = false;
		return null;
	}

	onMount(() => {
		void lease.start();
		const onUnload = () => lease.release();
		window.addEventListener('pagehide', onUnload);
		return () => {
			window.removeEventListener('pagehide', onUnload);
			lease.release();
		};
	});

	guardUnsavedWork(() =>
		dirty
			? {
					title: 'This win text has unsaved changes',
					message: 'Leaving this page discards them.',
					confirmLabel: 'Leave anyway',
					danger: true,
				}
			: null,
	);
</script>

{#snippet placementPicker(field: WinTextPlacedFeatureField)}
	<select
		class="placement"
		aria-label="Where {WIN_TEXT_FEATURE_LABELS[field]} shows"
		value={resolved.featurePlacement[field]}
		onchange={(e) => setPlacement(field, e.currentTarget.value as WinTextPlacement)}
	>
		{#each WIN_TEXT_PLACEMENTS as placement (placement)}
			<option value={placement}>{WIN_TEXT_PLACEMENT_LABELS[placement]}</option>
		{/each}
	</select>
{/snippet}

{#snippet boardPicker()}
	{#if data.spinsModes.length}
		<label class="single">
			<span
				title="A spins bonus mode plays another game, so it can speak its wins its own way; a blank line reads the base game's (shown greyed)."
				>Board</span
			>
			<select bind:value={board}>
				<option value="">Base game</option>
				{#each data.spinsModes as mode (mode.mode)}
					<option value={mode.mode}
						>{mode.label}{mode.label === mode.mode ? '' : ` (${mode.mode})`} — spins mode</option
					>
				{/each}
			</select>
		</label>
	{/if}
{/snippet}

<svelte:head><title>Invisible Win Text — {data.projectKey}</title></svelte:head>

<div class="page">
	<ToolTopBar
		current="winText"
		tools={data.tools}
		clientKey={data.clientKey}
		projectKey={data.projectKey}
	>
		{#snippet meta()}
			{#if lease.readOnly}
				<!-- Another author (or your own other tab) holds the edit lease → read-only here.
				     The doc saveState refuses to save (its blockWhen); Take over is always offered. -->
				<PresenceBanner {lease} />
			{:else}
				{#if saveState.status === 'error'}<span class="err">{saveState.message}</span>{/if}
				{#if dirty}<span class="pill dirty">Unsaved</span>{:else if savedAt}<span class="pill"
						>Saved {savedAt}</span
					>{/if}
			{/if}
			<IconButton
				icon="history"
				label="Version history"
				disabled={!historyUrl}
				onclick={() => (historyOpen = true)}
			/>
			<button
				class="save"
				onclick={() => save()}
				disabled={lease.readOnly || saveState.busy || !dirty}
			>
				{saveState.busy ? 'Saving…' : 'Save'}
			</button>
		{/snippet}
	</ToolTopBar>

	<div class="body">
		{#if saveState.status === 'conflict'}
			<div class="conflict">
				<p>{saveState.message}</p>
				<p class="conflict-sub">
					Your edits are still on this page — nothing has been lost. Reload to take their version
					(your unsaved edits go), or overwrite with yours.
				</p>
				<div class="conflict-actions">
					<button onclick={() => location.reload()}>Reload theirs</button>
					<button class="danger" onclick={() => save(true)}>Overwrite with mine</button>
				</div>
			</div>
		{/if}
		{#if data.paysNoMoney}
			<p class="warn">
				This game pays no money, so there is no win text to author. It is free play: its own rules
				decide every round (Invisible Game Config → Game family), and it never shows a win.
			</p>
		{/if}
		<InfoTip label="Templates">
			What the game <em>says</em> about a win. Every field is a <strong>template</strong> — write
			<code>{TOKEN_HELP}</code>
			and the game fills them in. <code>{'{symbolName}'}</code> becomes the symbol's own name
			(plural when the count isn't 1), which you write in
			<a href={resolve('/symbols')}>Invisible Symbols</a> — rename a symbol there and every message
			here follows, with no edit. Templates are translated in
			<a href={resolve('/localization')}>Invisible Localization</a>; the currency in
			<code>{'{amount}'}</code> follows the player's own locale automatically.
		</InfoTip>
		{#if namedCount === 0}
			<p class="warn">
				<strong>None of this game's symbols has a name yet.</strong> Until you name them in
				<a href={resolve('/symbols')}>Invisible Symbols</a>, <code>{'{symbolName}'}</code> falls
				back to the raw id and the game will say “You win $4.00 with 4 {previewSymbol}”.
			</p>
		{/if}

		<section>
			<h2>
				Win-line message
				<InfoTip>
					The message drawn with the win line. A win uses the <strong>most specific</strong> cell
					that is filled in: an exact symbol × count beats <em>Any count</em>, which beats
					<em>Any symbol</em>, which beats the default in the corner. Leave a cell blank to inherit
					— the grey text shows what it will inherit.
				</InfoTip>
			</h2>
			{#if excludedSymbols.length}
				<p class="hint">
					<strong>{excludedSymbols.join(', ')}</strong>
					{excludedSymbols.length === 1 ? 'is not listed' : 'are not listed'}: a scatter pays
					anywhere rather than along a line, so the game draws no win line for it and this message
					would never appear. Use the
					<em>Info-bar message</em> below for those wins.
				</p>
			{/if}
			{#if data.coins.length}
				<p class="hint">
					<strong>{data.coins.join(', ')}</strong>
					{data.coins.length === 1 ? 'is not listed' : 'are not listed'}: a pots overlay drops its
					coins over a cell, never along a line, so no win line names them.
				</p>
			{/if}
			{@render boardPicker()}

			<div class="grid-wrap">
				<table class="grid">
					<thead>
						<tr>
							<th class="corner-head">Symbol</th>
							{#each COUNTS as count (count)}
								<th>{count} matching</th>
							{/each}
							<th class="any">Any count</th>
						</tr>
					</thead>
					<tbody>
						<tr class="any-row">
							<th class="row-head any">Any symbol</th>
							{#each COUNTS as count (count)}
								<td>
									<input
										value={boardLines?.lineMessage?.byCount?.[String(count)] ?? ''}
										placeholder={boardResolved.lineMessage.default || '—'}
										oninput={(e) => setLineMessage('byCount', String(count), e.currentTarget.value)}
									/>
								</td>
							{/each}
							<td class="corner">
								<input
									class="default-input"
									value={boardLines?.lineMessage?.default ?? ''}
									placeholder={onBaseBoard
										? `Default — e.g. {count} {symbolName}`
										: resolved.lineMessage.default || '—'}
									oninput={(e) => setDefault(e.currentTarget.value)}
								/>
							</td>
						</tr>

						{#each lineSymbols as symbol (symbol)}
							{@const name = data.symbolNames[symbol]?.singular}
							<tr>
								<th class="row-head">
									{symbol}
									<!-- The name is READ-ONLY here: `/symbols` owns it (one fact, one home). Shown
									     so the author can tell at a glance which rows will speak a word and which
									     will fall back to the id. -->
									{#if name}<span class="row-name">{name}</span>{/if}
								</th>
								{#each COUNTS as count (count)}
									{@const eff = effective(symbol, count)}
									<td>
										<input
											value={boardLines?.lineMessage?.byCell?.[winTextCellKey(symbol, count)] ?? ''}
											placeholder={eff.template || '—'}
											title={eff.source === 'cell'
												? 'Set here'
												: `Inherited from ${eff.source === 'default' ? 'the default' : eff.source}`}
											oninput={(e) =>
												setLineMessage(
													'byCell',
													winTextCellKey(symbol, count),
													e.currentTarget.value,
												)}
										/>
									</td>
								{/each}
								<td class="any-col">
									<input
										value={boardLines?.lineMessage?.bySymbol?.[symbol] ?? ''}
										placeholder={boardResolved.lineMessage.default || '—'}
										oninput={(e) => setLineMessage('bySymbol', symbol, e.currentTarget.value)}
									/>
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		</section>

		<section>
			<h2>
				Win amount
				<InfoTip>
					How the pay amount is stamped on the win line. <code>{'{amount}'}</code> is already formatted
					in the player's currency.
				</InfoTip>
			</h2>
			<label class="single">
				<span>Amount format</span>
				<input
					value={doc.amountFormat ?? ''}
					placeholder={'{amount}'}
					oninput={(e) => setAmountFormat(e.currentTarget.value)}
				/>
			</label>
		</section>

		<section>
			<h2>
				Info-bar message
				<InfoTip>
					<p>
						The transient message shown when a win pays. It <strong>names the symbol</strong> that
						paid — write <code>{'{symbolName}'}</code> and the game fills in the name from
						<a href={resolve('/symbols')}>Invisible Symbols</a>, so a win reads
						<em>“You win $4.00 with 4 Bananas”</em>. Three separate lines because the game shows
						whichever fits what it knows: a message fired without a symbol (any flow can fire one)
						falls back to the amount-only line rather than printing a blank name.
					</p>
					{#if data.capabilities.bookReveal}
						<p>
							A <strong>Book-of expanding symbol</strong> gets its own line. When the special symbol
							fills whole reels, <code>{'{count}'}</code> is the number of <strong>reels</strong> it covers
							— not the number of icons on screen — so the ordinary sentence miscounts what the player
							is looking at (four boots named over a board showing twelve). Leave it blank to fall back
							to the amount + symbol line.
						</p>
					{/if}
				</InfoTip>
			</h2>
			<p class="hint">
				Live preview for <code>{previewSymbol}</code> × {PREVIEW_COUNT}:
				<strong class="preview">{toastPreview || '—'}</strong>
			</p>
			{#if data.capabilities.bookReveal}
				<p class="hint">
					…and the same win <strong>expanded</strong>:
					<strong class="preview">{expandedToastPreview || '—'}</strong>
				</p>
			{/if}
			<label class="single">
				<span>Amount + symbol</span>
				<input
					value={doc.toast?.full ?? ''}
					placeholder={resolved.toast.full}
					oninput={(e) => setToast('full', e.currentTarget.value)}
				/>
			</label>
			{#if data.capabilities.bookReveal}
				<label class="single">
					<span>Expanded symbol win</span>
					<input
						value={doc.toast?.expanded ?? ''}
						placeholder={resolved.toast.expanded}
						oninput={(e) => setToast('expanded', e.currentTarget.value)}
					/>
				</label>
			{/if}
			<label class="single">
				<span>Amount only</span>
				<input
					value={doc.toast?.amountOnly ?? ''}
					placeholder={resolved.toast.amountOnly}
					oninput={(e) => setToast('amountOnly', e.currentTarget.value)}
				/>
			</label>
			<label class="single">
				<span>Symbol only</span>
				<input
					value={doc.toast?.countOnly ?? ''}
					placeholder={resolved.toast.countOnly}
					oninput={(e) => setToast('countOnly', e.currentTarget.value)}
				/>
			</label>
			<label class="toggle">
				<input
					type="checkbox"
					checked={doc.toast?.symbolAsImage ?? false}
					onchange={(e) => setSymbolAsImage(e.currentTarget.checked)}
				/>
				<span>Show the symbol as an <strong>image</strong> instead of its name</span>
				<InfoTip>
					The
					<code>{'{symbolName}'}</code> in the toast is drawn as the symbol itself, sized to the text.
					An animated symbol — flipbook or rig — is held on its first frame: the token stands in for a
					NAME, and something moving inside a sentence pulls the eye off the words. Falls back to the
					name if a symbol has no art.
				</InfoTip>
			</label>
			{#if doc.toast?.symbolAsImage}
				<label class="single size">
					<span>Symbol size</span>
					<input
						type="range"
						min={SYMBOL_IMAGE_SIZE_MIN}
						max={SYMBOL_IMAGE_SIZE_MAX}
						step="5"
						value={resolved.toast.symbolImageSize}
						oninput={(e) => setSymbolImageSize(e.currentTarget.valueAsNumber)}
					/>
					<input
						class="size-number"
						type="number"
						min={SYMBOL_IMAGE_SIZE_MIN}
						max={SYMBOL_IMAGE_SIZE_MAX}
						step="5"
						value={resolved.toast.symbolImageSize}
						onchange={(e) => setSymbolImageSize(e.currentTarget.valueAsNumber)}
					/>
					<em>% of the text height</em>
				</label>
				<InfoTip label="Symbol size">
					How tall the symbol is drawn in the <strong>info bar</strong> only — 100% stands as tall as
					the words, whatever the size of the bar's text box. The text keeps its size, unless a much wider
					symbol makes the line too long for the bar.
				</InfoTip>
			{/if}
		</section>

		{#if data.capabilities.freeSpins}
			<section>
				<h2>
					Free spins
					<InfoTip>
						The celebration line shown when a player wins <strong
							>extra free spins mid-feature</strong
						>
						(a retrigger). Write <code>{'{count}'}</code> where the number of extra spins goes, so
						it reads <em>“You won +10 Extra Free Spins”</em>. Authored as one sentence so it
						<a href={resolve('/localization')}>translates</a> correctly. Bind a text node's source
						to
						<code>freeSpinsAddedText</code> to show it (or <code>freeSpinsAdded</code> for a bare number).
					</InfoTip>
				</h2>
				<label class="single">
					<span>Retrigger (+N extra)</span>
					<input
						value={doc.freeSpins?.retrigger ?? ''}
						placeholder={resolved.freeSpins.retrigger}
						oninput={(e) => setFreeSpins('retrigger', e.currentTarget.value)}
					/>
				</label>
			</section>
		{/if}

		{#if orphanModes.length}
			<section>
				<h2>Lines for a mode that no longer exists</h2>
				<p class="hint">
					These lines belong to a mode this game's config no longer has: <em>Hold and Win lines</em>
					of a respin mode that was renamed or removed, or is now the primary, or a
					<em>spins mode's</em> win-line message and win-level captions for a spins mode that was
					renamed or removed. They are kept, but the game never shows them. <strong>Move</strong>
					them to a current mode of the same kind (its own lines take their place here, so nothing is
					lost) or <strong>Remove</strong> them, then save.
				</p>
				{#each orphanModes as orphan (orphan)}
					{@const kind = orphanKind(orphan)}
					{@const targets = orphanTargets(orphan)}
					<div class="single orphan">
						<span
							>{orphan}
							<em
								>({kind === 'spins'
									? 'spins mode lines'
									: kind === 'respin'
										? 'Hold and Win lines'
										: 'Hold and Win and spins mode lines — remove only'})</em
							></span
						>
						{#if targets.length}
							<select
								value={moveTargets[orphan] ?? targets[0].mode}
								onchange={(e) => (moveTargets[orphan] = e.currentTarget.value)}
							>
								{#each targets as target (target.mode)}
									<option value={target.mode}
										>{target.label}{target.primary ? ' — primary' : ''}</option
									>
								{/each}
							</select>
							<button onclick={() => moveOrphan(orphan)}>Move</button>
						{/if}
						<button class="danger" onclick={() => removeOrphan(orphan)}>Remove</button>
					</div>
				{/each}
			</section>
		{/if}

		{#if data.capabilities.holdAndWin}
			<InfoTip label="Hold and Win lines">
				Every line here is what the game draws. The respin counter lines — <em>Respin counter</em>,
				<em>Respins awarded</em>, <em>Respins reset</em>, <em>Last respin</em> — are what the coded
				counter shows, and what an authored Respin Counter shows when its source is
				<code>respinCounterText</code>. The intro and outro are empty until you write them, and draw
				nothing until then.
			</InfoTip>
			{#if data.respinModes.length > 1}
				<section>
					<h2>
						Respin mode
						<InfoTip>
							This game has several respin modes, and each speaks its own jackpot, respin, wheel and
							feature total / intro / outro lines. The primary's are every mode's fallback: a line
							another mode leaves blank reads the primary's (shown greyed in its field). The
							special, collector and pot names are the whole game's, written on the primary.
						</InfoTip>
					</h2>
					<label class="single">
						<span>Editing</span>
						<select bind:value={editMode}>
							{#each data.respinModes as mode, i (mode.mode)}
								<option value={mode.mode}
									>{mode.label}{mode.label === mode.mode ? '' : ` (${mode.mode})`}{i === 0
										? ' — primary'
										: ''}</option
								>
							{/each}
						</select>
					</label>
				</section>
			{/if}
			<section>
				<h2>
					Jackpots
					<InfoTip>
						What the player reads for each jackpot tier, and the banners a jackpot win shows. The
						tiers are this game's own, from <a href={resolve('/config')}>Invisible Game Config</a>;
						leave a tier blank and it is called by its config name. Write <code>{'{jackpot}'}</code>
						where the tier's caption goes (the tier it rose to, on an upgrade) and
						<code>{'{amount}'}</code> for what it paid — for a progressive tier, the live pool the server
						paid out, not its seed.
					</InfoTip>
				</h2>
				{#each jackpotTiers as tier (tier)}
					<label class="single">
						<span>{tier}</span>
						<input
							value={lines?.jackpots?.captions?.[tier] ?? ''}
							placeholder={onPrimary ? tier : resolved.jackpots.captions[tier] || tier}
							oninput={(e) => setJackpotCaption(tier, e.currentTarget.value)}
						/>
					</label>
				{:else}
					<p class="warn">
						This game's config names no jackpot tiers yet — add them in
						<a href={resolve('/config')}>Invisible Game Config</a> to caption them here.
					</p>
				{/each}
				{#each WIN_TEXT_JACKPOT_FIELDS as field (field)}
					<label class="single">
						<span>{WIN_TEXT_JACKPOT_LABELS[field]}</span>
						<input
							value={lines?.jackpots?.[field] ?? ''}
							placeholder={resolved.jackpots[field]}
							oninput={(e) => setJackpot(field, e.currentTarget.value)}
						/>
						<em class="row-preview">{holdAndWinPreview(modeResolved.jackpots[field]) || '—'}</em>
					</label>
				{/each}
			</section>

			<section>
				<h2>
					Respins
					<InfoTip>
						The respin counter and its moments. <code>{'{count}'}</code> is a number of respins — the
						respins left on the counter, the respins awarded when the feature starts, the respins an add-respins
						special adds.
					</InfoTip>
				</h2>
				{#each WIN_TEXT_RESPIN_FIELDS as field (field)}
					<label class="single">
						<span>{WIN_TEXT_RESPIN_LABELS[field]}</span>
						<input
							value={lines?.respins?.[field] ?? ''}
							placeholder={resolved.respins[field]}
							oninput={(e) => setRespins(field, e.currentTarget.value)}
						/>
						<em class="row-preview">{holdAndWinPreview(modeResolved.respins[field]) || '—'}</em>
					</label>
				{/each}
			</section>

			{#if onPrimary}
				<section>
					<h2>
						Hold and Win feature
						<InfoTip>
							The feature's own lines. <code>{'{amount}'}</code> is the feature's total,
							<code>{'{meter}'}</code> the special a full pot activates (a pot that starts free
							spins or another mode reads as its own pot name, below) and
							<code>{'{modifiers}'}</code> the specials a feature runs with — each written with the
							names below; <code>{'{rows}'}</code> is the rows an expanding board has open. The
							intro and outro draw nothing until you write them. Each announced line shows on the
							<em>Board banner</em>
							(the built-in plate, or its banner screen in the Scene Editor), in the
							<em>Info bar</em>
							with the game's other messages, in both, or nowhere (<em>Off</em>); the beat keeps its
							pacing either way.
						</InfoTip>
					</h2>
					{#each WIN_TEXT_FEATURE_FIELDS as field (field)}
						<label class="single">
							<span>{WIN_TEXT_FEATURE_LABELS[field]}</span>
							<input
								value={doc.feature?.[field] ?? ''}
								placeholder={resolved.feature[field] || 'not drawn'}
								oninput={(e) => setFeature(field, e.currentTarget.value)}
							/>
							{#if isPlaced(field)}
								{@render placementPicker(field)}
							{:else}
								<i class="placement-gap" aria-hidden="true"></i>
							{/if}
							<em class="row-preview"
								>{(isPlaced(field) && resolved.featurePlacement[field] === 'off'
									? 'not shown'
									: field === 'potLabel'
										? potPreview
										: holdAndWinPreview(resolved.feature[field])) || '—'}</em
							>
						</label>
					{/each}
					<InfoTip label="Names">
						Names: the specials (as <code>{'{meter}'}</code> and <code>{'{modifiers}'}</code> write
						them), the collector levels the wheel raises (<code>{'{level}'}</code>; an unnamed level
						reads ×4) and this game's pots (<code>{'{pot}'}</code>):
					</InfoTip>
					{#each nameRows as row (`${row.map}:${row.key}`)}
						<label class="single">
							<span>{row.label}</span>
							<input
								value={doc.feature?.[row.map]?.[row.key] ?? ''}
								placeholder={row.placeholder}
								oninput={(e) => setFeatureName(row.map, row.key, e.currentTarget.value)}
							/>
						</label>
					{/each}
				</section>
			{:else}
				<section>
					<h2>
						Hold and Win feature — {editing?.label}
						<InfoTip>
							This mode's total, intro and outro. <code>{'{amount}'}</code> is the feature's total
							and
							<code>{'{count}'}</code> the respins it opens with. The other feature lines and the names
							are the whole game's — switch to the primary to edit them.
						</InfoTip>
					</h2>
					{#each WIN_TEXT_MODE_FEATURE_FIELDS as field (field)}
						<label class="single">
							<span>{WIN_TEXT_FEATURE_LABELS[field]}</span>
							<input
								value={lines?.feature?.[field] ?? ''}
								placeholder={resolved.feature[field] || 'not drawn'}
								oninput={(e) => setModeFeature(field, e.currentTarget.value)}
							/>
							<em class="row-preview">{holdAndWinPreview(modeResolved.feature[field]) || '—'}</em>
						</label>
					{/each}
				</section>
			{/if}

			{#if editing?.hasWheel}
				<section>
					<h2>
						Wheel
						<InfoTip>
							The pre-feature wheel: its segment labels and the banner its prize shows.
							<code>{'{count}'}</code> is the boost multiplier or the number of extra collects,
							<code>{'{level}'}</code> the collector's new level. A jackpot segment reads its tier's caption
							from above.
						</InfoTip>
					</h2>
					{#each WIN_TEXT_WHEEL_FIELDS as field (field)}
						<label class="single">
							<span>{WIN_TEXT_WHEEL_LABELS[field]}</span>
							<input
								value={lines?.wheel?.[field] ?? ''}
								placeholder={resolved.wheel[field]}
								oninput={(e) => setWheel(field, e.currentTarget.value)}
							/>
							<em class="row-preview">{holdAndWinPreview(modeResolved.wheel[field]) || '—'}</em>
						</label>
					{/each}
				</section>
			{/if}
		{:else if data.capabilities.pots}
			<section>
				<h2>
					Pots
					<InfoTip>
						The pots overlay's lines. <code>{'{pot}'}</code> is a pot's name (below),
						<code>{'{level}'}</code> its fill and <code>{'{max}'}</code> the level that fills it;
						<code>{'{meter}'}</code> in <em>Pot full</em> is the full pot's own name, since a pot
						here starts free spins or another mode rather than a special. <em>Pot full</em> is saved and
						translated, and shows once a beat uses it.
					</InfoTip>
				</h2>
				{#each WIN_TEXT_POT_FIELDS as field (field)}
					<label class="single">
						<span>{WIN_TEXT_FEATURE_LABELS[field]}</span>
						<input
							value={doc.feature?.[field] ?? ''}
							placeholder={resolved.feature[field] || 'not drawn'}
							oninput={(e) => setFeature(field, e.currentTarget.value)}
						/>
						{#if isPlaced(field)}
							{@render placementPicker(field)}
						{/if}
						<em class="row-preview"
							>{(isPlaced(field) && resolved.featurePlacement[field] === 'off'
								? 'not shown'
								: field === 'potLabel'
									? potPreview
									: potFullPreview) || '—'}</em
						>
					</label>
				{/each}
				<InfoTip label="Pot names">
					This game's pots, from <a href={resolve('/config')}>Invisible Game Config</a> (<code
						>{'{pot}'}</code
					>; an unnamed pot reads its id in capitals):
				</InfoTip>
				{#each potNameRows as row (row.key)}
					<label class="single">
						<span>{row.label}</span>
						<input
							value={doc.feature?.potNames?.[row.key] ?? ''}
							placeholder={row.placeholder}
							oninput={(e) => setFeatureName('potNames', row.key, e.currentTarget.value)}
						/>
					</label>
				{/each}
			</section>
		{/if}

		<section>
			<h2>
				Platform jackpot
				<InfoTip>
					The operator's own jackpot, which runs above the game in any kind of game. It shows only
					where the casino's platform runs one. Its tiers are the platform's names. Leave one blank
					and it is written in capitals. <code>{'{jackpot}'}</code> is the tier's caption and
					<code>{'{amount}'}</code> is what the platform paid.
				</InfoTip>
			</h2>
			{#each PLATFORM_TIERS as tier (tier)}
				<label class="single">
					<span>{tier}</span>
					<input
						value={doc.platformJackpot?.captions?.[tier] ?? ''}
						placeholder={tier.toUpperCase()}
						oninput={(e) => setPlatformJackpotCaption(tier, e.currentTarget.value)}
					/>
				</label>
			{/each}
			{#each WIN_TEXT_PLATFORM_JACKPOT_FIELDS as field (field)}
				<label class="single">
					<span>{WIN_TEXT_PLATFORM_JACKPOT_LABELS[field]}</span>
					<input
						value={doc.platformJackpot?.[field] ?? ''}
						placeholder={resolved.platformJackpot[field]}
						oninput={(e) => setPlatformJackpot(field, e.currentTarget.value)}
					/>
					<em class="row-preview"
						>{platformJackpotPreview(resolved.platformJackpot[field]) || '—'}</em
					>
				</label>
			{/each}
		</section>

		<section>
			<h2>Win-level captions</h2>
			<p class="warn">
				<strong>Usually leave these blank.</strong> In most games the tier words are painted into
				the big-win artwork, and the game draws only the amount — so filling one in adds a
				<em>second</em> caption on top of art that already says it. Fill these in only for a game whose
				big-win art carries no words (which is also what lets the tier be translated without re-cutting
				the art per language).
			</p>
			{@render boardPicker()}
			{#each winLevelRows as row (row.alias)}
				<label class="single">
					<span title={row.alias}>{row.name}</span>
					<input
						value={boardLines?.winLevels?.[row.alias] ?? ''}
						placeholder={onBaseBoard ? 'not drawn' : resolved.winLevels[row.alias] || 'not drawn'}
						oninput={(e) => setWinLevel(row.alias, e.currentTarget.value)}
					/>
				</label>
			{/each}
		</section>
	</div>
</div>

<DocHistoryModal
	open={historyOpen}
	listUrl={historyUrl}
	docLabel="win text"
	readOnly={lease.readOnly}
	{dirty}
	onRestore={restoreBackup}
	onclose={() => (historyOpen = false)}
/>

<style>
	.page {
		display: flex;
		flex-direction: column;
		height: 100vh;
		background: #0b0b0f;
		color: #e8e8ee;
	}
	.body {
		flex: 1;
		overflow: auto;
		padding: 24px;
		max-width: 1400px;
		width: 100%;
		margin: 0 auto;
	}
	section {
		margin-bottom: 34px;
	}
	h2 {
		margin: 0 0 6px;
		font-size: 13px;
		font-weight: 700;
		letter-spacing: 0.1em;
		text-transform: uppercase;
		color: #7ee0c0;
	}
	.hint,
	.warn {
		margin: 0 0 12px;
		font-size: 12px;
		color: #8b8b98;
		line-height: 1.6;
		max-width: 900px;
	}
	.warn {
		padding: 10px 12px;
		border: 1px solid #5a4520;
		border-radius: 8px;
		background: #1e1810;
		color: #d3b483;
	}
	code {
		font-family: ui-monospace, monospace;
		background: #16161d;
		padding: 1px 5px;
		border-radius: 4px;
		color: #c8a3ff;
	}
	.grid-wrap {
		overflow-x: auto;
		border: 1px solid #1c1c24;
		border-radius: 10px;
	}
	.grid {
		border-collapse: collapse;
		width: 100%;
		min-width: 900px;
	}
	.grid th {
		font-size: 11px;
		font-weight: 700;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: #8b8b98;
		padding: 9px 10px;
		text-align: left;
		background: #101017;
		border-bottom: 1px solid #1c1c24;
		white-space: nowrap;
	}
	.grid th.any,
	.grid td.any-col,
	.grid td.corner {
		background: #121019;
	}
	.row-head {
		font-family: ui-monospace, monospace;
		color: #c8a3ff;
		background: #101017;
		border-right: 1px solid #1c1c24;
	}
	.row-name {
		display: block;
		margin-top: 2px;
		font-family: inherit;
		font-weight: 500;
		text-transform: none;
		letter-spacing: 0;
		color: #7ee0c0;
	}
	.preview {
		color: #7ee0c0;
	}
	.warn a {
		color: #e3c48f;
	}
	.any-row td {
		background: #121019;
	}
	.grid td {
		padding: 4px;
		border-bottom: 1px solid #16161d;
	}
	.grid input {
		width: 100%;
		min-width: 150px;
		padding: 6px 8px;
		border-radius: 6px;
		border: 1px solid #24242e;
		background: #0e0e13;
		color: #e8e8ee;
		font-size: 12px;
	}
	.grid input::placeholder {
		color: #4d4d5a;
		font-style: italic;
	}
	.grid input:focus {
		outline: none;
		border-color: #7ee0c0;
	}
	.default-input {
		border-color: #3a3358 !important;
	}
	.single {
		display: flex;
		align-items: center;
		gap: 12px;
		margin-bottom: 8px;
		max-width: 860px;
	}
	.single span {
		flex: none;
		width: 130px;
		font-size: 12px;
		color: #8b8b98;
		font-family: ui-monospace, monospace;
	}
	.single input {
		flex: 1;
		padding: 7px 9px;
		border-radius: 6px;
		border: 1px solid #24242e;
		background: #0e0e13;
		color: #e8e8ee;
		font-size: 12px;
	}
	.single.size input[type='number'].size-number {
		flex: none;
		width: 70px;
	}
	.single.size em {
		flex: none;
		font-size: 12px;
		font-style: normal;
		color: #8b8b98;
	}
	.single select {
		flex: 1;
		padding: 7px 9px;
		border-radius: 6px;
		border: 1px solid #24242e;
		background: #0e0e13;
		color: #e8e8ee;
		font-size: 12px;
	}
	.single select.placement,
	.placement-gap {
		flex: none;
		width: 120px;
	}
	.orphan button {
		flex: none;
		padding: 6px 12px;
		border-radius: 8px;
		border: 1px solid #3a3a48;
		background: #16161d;
		color: #e8e8ee;
		font-size: 12px;
		font-weight: 600;
		cursor: pointer;
	}
	.orphan .danger {
		border-color: #6b3030;
		background: #2c1618;
		color: #ffbdbd;
	}
	.single input::placeholder {
		color: #4d4d5a;
		font-style: italic;
	}
	.single input:focus {
		outline: none;
		border-color: #7ee0c0;
	}
	.row-preview {
		flex: none;
		width: 220px;
		font-size: 12px;
		color: #7ee0c0;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.toggle {
		display: flex;
		align-items: flex-start;
		gap: 10px;
		margin: 12px 0 4px;
		max-width: 720px;
		font-size: 12px;
		color: #8b8b98;
		line-height: 1.5;
		cursor: pointer;
	}
	.toggle input {
		flex: none;
		margin-top: 2px;
	}
	.toggle strong {
		color: #c7c7d2;
	}
	.save {
		padding: 6px 14px;
		border-radius: 8px;
		border: 1px solid #2b6f5a;
		background: #14241d;
		color: #7ee0c0;
		font-size: 12px;
		font-weight: 700;
		cursor: pointer;
	}
	.save:disabled {
		opacity: 0.45;
		cursor: default;
	}
	.pill {
		padding: 3px 9px;
		border-radius: 999px;
		background: #16161d;
		font-size: 11px;
		color: #8b8b98;
	}
	.pill.dirty {
		background: #2a2113;
		color: #d3b483;
	}
	.err {
		color: #ff9b9b;
		font-size: 11px;
		max-width: 320px;
	}
	.conflict {
		margin-bottom: 20px;
		padding: 14px 16px;
		border: 1px solid #6b3030;
		border-radius: 10px;
		background: #221214;
	}
	.conflict p {
		margin: 0 0 6px;
		font-size: 13px;
		color: #ffbdbd;
	}
	.conflict-sub {
		font-size: 12px !important;
		color: #b98d8d !important;
	}
	.conflict-actions {
		display: flex;
		gap: 8px;
		margin-top: 10px;
	}
	.conflict-actions button {
		padding: 6px 12px;
		border-radius: 8px;
		border: 1px solid #3a3a48;
		background: #16161d;
		color: #e8e8ee;
		font-size: 12px;
		font-weight: 600;
		cursor: pointer;
	}
	.conflict-actions .danger {
		border-color: #6b3030;
		background: #2c1618;
		color: #ffbdbd;
	}
</style>
