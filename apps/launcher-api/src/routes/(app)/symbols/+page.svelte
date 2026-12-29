<script lang="ts">
	import { resolve } from '$app/paths';
	import { onMount, untrack } from 'svelte';
	import { registerCustomElementFx } from '$lib/customElementFx.svelte';
	import ColorField from '$lib/ColorField.svelte';
	import {
		BUILTIN_SHEETS,
		builtinSheetKey,
		builtinRigMeta,
		FLIGHT_EASE_LABELS,
		FLIGHT_EASES,
		FLIGHT_HEAD_ALIGN_LABELS,
		FLIGHT_HEAD_ALIGNS,
		FLIGHT_KIND_LABELS,
		FLIGHT_KINDS,
		FLIGHT_LIMITS,
		FLIGHT_METER_PREFIX,
		isJackpotArtKey,
		jackpotArtKey,
		jackpotArtKeyParts,
		kindCapabilities,
		FLIGHT_AMOUNT_KINDS,
		meterFlightKey,
		normalizeFlightHead,
		parseScopedFrameRef,
		resolveFlightStyle,
		SYMBOL_STATE_LABELS,
		scopedFrameRef,
		symbolStatesPlayed,
		type FlightEase,
		type FlightHead,
		type FlightHeadAlign,
		type FlightHeadKind,
		type FlightStyle,
		normalizeWinLineTip,
		WIN_LINE_STYLE_LIMITS,
		WIN_LINE_TIP_END_LABELS,
		WIN_LINE_TIP_ENDS,
		WIN_LINE_TIP_KIND_LABELS,
		WIN_LINE_TIP_KINDS,
		WIN_LINE_TRAIL_FX_MAX,
		type WinLineTip,
		type WinLineTipEnd,
		type WinLineTipKind,
	} from 'engine-layout';
	import { invalidateAll } from '$app/navigation';
	import ToolTopBar from '$lib/ToolTopBar.svelte';
	import EditorPreviewLayout from '$lib/ui/EditorPreviewLayout.svelte';
	import IconButton from '$lib/ui/IconButton.svelte';
	import InfoTip from '$lib/ui/InfoTip.svelte';
	import SectionCard from '$lib/ui/SectionCard.svelte';
	import { SaveState } from '$lib/saveState.svelte';
	import { LeaseState } from '$lib/leaseState.svelte';
	import PresenceBanner from '$lib/PresenceBanner.svelte';
	import { pickSheetsFrom } from '$lib/pickSheets';
	import { askConfirm } from '$lib/dialogs.svelte';
	import { guardUnsavedWork } from '$lib/unsavedGuard';
	import RegionPicker from '../editor/RegionPicker.svelte';
	import { clearRegionCache, fetchRegions } from '../editor/editorRegions.client';
	import { builtinRigKey, hasBuiltinRig } from '../editor/editorRig.client';
	import DocHistoryModal from '$lib/DocHistoryModal.svelte';
	import {
		findElementFxSpec,
		readElementFxEntry,
		type ElementFxEntry,
	} from 'constants-shared/elementFx';
	import { SYMBOL_FX_MAX, SYMBOL_FX_TRIGGER_TEXT, SYMBOL_FX_TRIGGERS } from '$lib/symbolFx';
	import EditorElementFx from '../editor/EditorElementFx.svelte';
	import FlightPreview from './FlightPreview.svelte';
	import PaylinePreview from './PaylinePreview.svelte';
	import { resolvePreviewLine } from './paylinePreview';
	import SymbolFxPreview from './SymbolFxPreview.svelte';
	import SymbolRigPreview from './SymbolRigPreview.svelte';
	import SymbolRigStage from './SymbolRigStage.svelte';
	import { spriteIndexOf, type SpriteHit } from './spriteIndex';
	import SymbolSpritePreview from './SymbolSpritePreview.svelte';
	import { playOnPreview, previewCanvas } from './symbolFxPreview.client';
	import {
		POTS_TOKEN_STATE_HINTS,
		STATE_HINTS,
		STATE_LABELS,
		unplayedStates,
		visibleStatesFor,
		anticipationFieldValue,
		clearAnticipation,
		clearBoardGlow,
		clearBookVfxLayer,
		clearHighlight,
		clearOverride,
		copyStaticToStates,
		clearWinLineLineStyle,
		clearWinLineTextStyle,
		docSignature,
		effectiveCell,
		effectiveHighlight,
		saveSymbolsDoc,
		SymbolsConflictError,
		setAnticipationAnimationSet,
		setAnticipationOverlayCells,
		setAnticipationRigKey,
		setAnticipationTierFx,
		setBoardGlow,
		setBookVfxLayer,
		setFlightStyle,
		setHighlight,
		setSymbolsPartOff,
		setOverride,
		setSymbolName,
		setWinCycleDelay,
		setWinCycleDimNonWinning,
		setWinCycleEnabled,
		setWinCycleHoldAfterBigWin,
		setWinCycleSpinButtonHold,
		setWinExplodeEnabled,
		setWinBeatMaxMs,
		setArrivalReleaseEnabled,
		setRespinLandOnStop,
		setJackpotCoinArt,
		setSymbolFx,
		symbolFxOf,
		SYMBOL_STATES,
		setWinCycleShowLine,
		setWinCycleShowMessage,
		setWinCycleShowText,
		setWinLineEnabled,
		setWinLineLine,
		setWinLineText,
		setWinLineTextEnabled,
		setStackedPicturesEnabled,
		setStackedFullHeightOnly,
		setStackedEdgeCutoffs,
		stackedPicturesEnabled,
		stackedSymbols,
		addStackedSymbol,
		removeStackedSymbol,
		setStackedSymbolHeight,
		setStackedSymbolArt,
		clearStackedSymbolWinArt,
		setStackedWinHoldMs,
		STACKED_WIN_HOLD_MS_DEFAULT,
		winCycleDimNonWinning,
		winCycleEnabled,
		winCycleHoldAfterBigWin,
		winCycleSpinButtonHold,
		winExplodeEnabled,
		winBeatMaxMs,
		arrivalReleaseEnabled,
		respinLandOnStopEnabled,
		jackpotCoinArtEnabled,
		WIN_BEAT_MAX_MS_MIN,
		WIN_BEAT_MAX_MS_MAX,
		winCycleShowLine,
		winCycleShowMessage,
		winCycleShowText,
		winLineEnabled,
		winLineTextEnabled,
		winLineTextPlacement,
		WIN_CYCLE_DELAY_DEFAULT,
		SYMBOL_CELL_TYPES,
		SYMBOL_CELL_TYPE_LABELS,
		BOOK_VFX_KINDS,
		BOOK_VFX_KIND_LABELS,
		BLEND_MODES,
		BLEND_MODE_LABELS,
		canBlendLayerKind,
		SYMBOL_LAYER_MAX,
		TRANSITION_KINDS,
		TRANSITION_KIND_LABELS,
		setTransition,
		clearTransition,
		setTumblePattern,
		setTumbleStepMs,
		tumblePatternName,
		tumbleStepMs,
		TUMBLE_PATTERN_HINTS,
		TUMBLE_PATTERN_LABELS,
		TUMBLE_PATTERNS,
		TUMBLE_PATTERNS_PER_SEAT,
		TUMBLE_STEP_MS_DEFAULT,
		TUMBLE_STEP_MS_MAX,
		isTumblePattern,
		tumbleExplosionDelays,
		type AnticipationTier,
		type AnticipationTierFx,
		type BoardGlowConfig,
		type HighlightCell,
		type SymbolsOffPart,
		type HighlightTintMode,
		type BlendMode,
		type BookVfxKind,
		type BookVfxLayer,
		type BookVfxSlot,
		type SymbolTransition,
		type TransitionKind,
		type SymbolCell,
		type StackedArtSlot,
		type SymbolCellType,
		type SymbolState,
		type SymbolsDoc,
		COIN_LABEL_BOUNDS,
		COIN_LABEL_DEFAULTS,
		clearCoinLabel,
		coinLabelTiers,
		setCoinLabel,
		type CoinLabelConfig,
	} from './symbols.client';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
	// The project's shader effects, so a state's Element FX picker lists them and its ▶ plays them.
	$effect.pre(() => registerCustomElementFx(data.customElementFx));

	/** One row of `data.clips`. Taken off `PageData` rather than imported from
	 *  `$lib/server/flipbookStorage` — that is a server module and importing it here would drag
	 *  R2 into the client bundle. */
	type ClipRow = PageData['clips'][number];

	/** How an inherited walk is NAMED in the override picker. A clip that declares nothing walks
	 *  forward, so the absent case has a word too — "Clip's own ( )" would say nothing. */
	const DIRECTION_WORD: Record<'forward' | 'reverse' | 'pingpong', string> = {
		forward: 'forward',
		reverse: 'reverse',
		pingpong: 'ping-pong',
	};

	/**
	 * The symbols this page lists: exactly the ones Invisible Game Config does not badge unused — on a
	 * reel strip, or a pots overlay's token — read from the config that page opens with, the project's
	 * own or its kind's template (`symbolGrid`). /config is where a symbol's existence is decided; this
	 * page follows it, for every kind.
	 *
	 * NOTHING IS DELETED. A hidden symbol keeps its authored states in the doc, untouched: only the
	 * rendered rows narrow (no save path reads this — saving writes `doc`). Put the symbol back on a
	 * strip in /config and its row returns with its art intact.
	 */
	const symbolNames = $derived(data.symbols);
	const shownSymbols = $derived(new Set(symbolNames));
	// The pots overlay's coins (its tokens) are drawn as their own group, in pot order, after the
	// symbols.
	const coinSet = $derived(new Set(data.coins));
	// The respin feature's coins and specials are a group of their own too, between the two: they play
	// their own states.
	const holdAndWinSet = $derived(new Set(data.holdAndWinRows));
	const symbolRows = $derived(
		symbolNames.filter((name) => !coinSet.has(name) && !holdAndWinSet.has(name)),
	);
	const holdAndWinRows = $derived(data.holdAndWinRows);
	const coinRows = $derived(data.coins);

	// Whether stacked-picture authoring is on for this project — a per-project master toggle (default
	// OFF) that both shows the "Stacked pictures" config block below and gates whether the stacked config
	// bakes. The tall art + height + which-symbols are authored in that block, NOT as a grid column.
	const stackedOn = $derived(stackedPicturesEnabled(doc));
	// The global "tall picture only at full height" flag (default off ⇒ partial runs crop the picture).
	const stackedFullHeightOnly = $derived(doc.stackedPictures?.fullHeightOnly ?? false);
	// The global "edge cut-offs" flag (independent of full-height only): a partial stack at the board's
	// top/bottom edge renders a cut-off tall picture. Default off.
	const stackedEdgeCutoffs = $derived(doc.stackedPictures?.edgeCutoffs ?? false);
	// The authored stacked symbols the grid lists (a hidden symbol's entry stays in the doc, like its
	// cells) + a fast membership set for the multi-select.
	const stackedList = $derived(stackedSymbols(doc).filter((s) => shownSymbols.has(s.name)));
	const stackedSet = $derived(new Set(stackedList.map((s) => s.name)));

	// The state columns the grid renders: the base states, plus the two book-only ones
	// (`bookIntro`/`bookIdle`) ONLY for a book game, `clearReel` for a project that cascades OR
	// clears its board on a swap, and `intro` ONLY for a project whose swap style is the emerge. The
	// `stacked` state is never a grid column — its tall art lives in the "Stacked pictures" section.
	// Every gate comes from the server, RESOLVED (`resolveCascade` / `resolveReelBehaviour`), so
	// /config's own switches drive the columns rather than the game kind.
	// What this project's kind offers, with its config's add-ons (a Hold and Win bonus, a pots
	// overlay). The four sections below that a Hold and Win game has no use for (Book symbol VFX,
	// Stacked pictures, Explosion pattern, Transition) hide on its flags — but each stays while the
	// doc still authors it, so an author can always reach the switch that turns it off.
	const caps = $derived(kindCapabilities(data.gameType, data.addOns));
	/** Each symbol only a spins bonus mode deals → the labels of the modes that deal it (a chip on its
	 *  row head). Empty for a project without a spins mode. */
	const spinsOnly = $derived.by(() => {
		const out: Record<string, string[]> = {};
		for (const mode of data.spinsModes) {
			for (const symbol of mode.symbols) (out[symbol] ??= []).push(mode.label);
		}
		return out;
	});
	const visibleStates = $derived(
		visibleStatesFor(data.gameType, {
			cascade: data.cascade,
			emerge: data.reelBehaviour.emerge,
			clears: data.reelBehaviour.clears,
			...data.addOns,
		}),
	);
	/** A column's tooltip — the coin group, and a pots host without the respin feature, read the token
	 *  states as a token's. */
	const stateHint = (state: SymbolState, tokens = false): string | undefined =>
		(tokens || (!caps.holdAndWin && caps.pots) ? POTS_TOKEN_STATE_HINTS[state] : undefined) ??
		STATE_HINTS[state];

	/** The states the game plays for `symbol` — its row's cells. Every column when the page has no
	 *  config to tell. */
	const playedStates = $derived.by(() => {
		const out: Record<string, readonly SymbolState[]> = {};
		for (const symbol of symbolNames) {
			const facts = data.plays?.[symbol];
			out[symbol] = facts
				? symbolStatesPlayed(visibleStates, facts, {
						bookReveal: caps.bookReveal,
						clearsBoard: Boolean(data.cascade || data.reelBehaviour.clears),
					})
				: visibleStates;
		}
		return out;
	});
	/** A group's columns: every state one of its rows plays, in column order. */
	const groupColumns = (rows: readonly string[]): SymbolState[] =>
		visibleStates.filter((state) => rows.some((symbol) => playedStates[symbol]?.includes(state)));
	const symbolColumns = $derived(groupColumns(symbolRows));
	const holdAndWinColumns = $derived(groupColumns(holdAndWinRows));
	const coinColumns = $derived(groupColumns(coinRows));
	const gridColumns = $derived(
		Math.max(1, symbolColumns.length, holdAndWinColumns.length, coinColumns.length),
	);
	/** One `<col>` per column of the widest group: a fixed-layout table takes its column count from
	 *  them, since each group's header row has only its own. */
	const gridColumnIds = $derived(Array.from({ length: gridColumns }, (_, i) => i));

	/** Each row's authored art and Element FX the game never draws for it (`unplayedStates`). None
	 *  when the page has no config to tell what plays. */
	const unplayed = $derived.by(() => {
		const out: Record<string, ReturnType<typeof unplayedStates>> = {};
		for (const symbol of symbolNames) {
			if (!data.plays?.[symbol]) continue;
			const found = unplayedStates(
				doc,
				data.defaults,
				symbol,
				playedStates[symbol] ?? [],
				visibleStates,
			);
			if (found.states.length) out[symbol] = found;
		}
		return out;
	});
	const unplayedCount = $derived(
		Object.values(unplayed).reduce((sum, { states }) => sum + states.length, 0),
	);

	/** Clear what `symbol`'s row lists as never played — every row's with no symbol given. */
	function clearUnplayed(symbol?: string): void {
		for (const [name, { cells, fx }] of Object.entries(unplayed)) {
			if (symbol !== undefined && name !== symbol) continue;
			for (const state of cells) doc = clearOverride(doc, name, state);
			for (const state of fx) doc = setSymbolFx(doc, name, state, undefined);
			if (focus?.symbol === name && (cells.includes(focus.state) || fx.includes(focus.state))) {
				closeCell();
			}
		}
	}

	// ── Explosion pattern ──────────────────────────────────────────────────────
	// The order the winning seats pop in. Shown on exactly the projects that have an explosion step
	// to order — the SAME gate the `Clear reel` grid column uses, and for the same two reasons:
	// a cascade removes the winning symbols, and a swap-in-place board CLEARS itself before the new
	// symbols arrive. Both run through `tumbleBoardExplode`, so both are patterned by this one pick.
	const explodesSeats = $derived(Boolean(data.cascade || data.reelBehaviour.clears));
	const tumblePattern = $derived(tumblePatternName(doc));
	const tumbleStep = $derived(tumbleStepMs(doc));
	const tumblePerSeat = $derived(TUMBLE_PATTERNS_PER_SEAT.includes(tumblePattern));

	/** The preview board — a plain 5×3, not the project's real grid. The point is to read the SHAPE
	 *  of the wave, and a fixed board makes every pattern comparable while you flick through them. */
	const PATTERN_PREVIEW_BOUNDS = { reels: 5, rows: 3 };
	const patternPreviewSeats = Array.from({ length: PATTERN_PREVIEW_BOUNDS.rows }, (_, row) =>
		Array.from({ length: PATTERN_PREVIEW_BOUNDS.reels }, (_, reel) => ({ reel, row })),
	).flat();
	/** Bumped when a preview run finishes, so `random` re-rolls its shuffle on every loop instead of
	 *  replaying one frozen order — the `$derived` below reads it purely as a dependency. */
	let patternPlayToken = $state(0);
	/** The wave currently reached, `-1` before the run starts. A seat is lit once its own wave has
	 *  been reached, and stays lit until the loop restarts — a board coming apart, not a chase. */
	let patternWave = $state(-1);
	/** The WAVE INDEX per seat, straight from the engine's own ordering. Asked for with a 1 ms step so
	 *  the returned delay IS the wave number — the preview then can't drift from what the game plays,
	 *  because it is the same function answering. */
	const patternPreviewWaves = $derived.by(() => {
		void patternPlayToken;
		return tumbleExplosionDelays(
			patternPreviewSeats,
			{ pattern: tumblePattern, stepMs: 1 },
			PATTERN_PREVIEW_BOUNDS,
		);
	});

	$effect(() => {
		// The panel is not rendered at all for a project with no explosion step to order, and neither
		// is this loop then: an ungated effect would keep a `setTimeout` chain alive writing
		// `patternWave` for the lifetime of every lines/book-of tab, driving nothing.
		if (!explodesSeats) return;
		const waves = patternPreviewWaves;
		// The authored gap is the preview's pace, floored only so a 0 ms step still shows something
		// rather than resolving in one frame. Read UNTRACKED: tracking it would restart the run from
		// wave -1 on every `input` event, so the preview would stutter for as long as the slider is
		// being dragged. The loop re-reads it when it comes round again, which is soon enough.
		const stepMs = Math.max(
			untrack(() => tumbleStep),
			16,
		);
		const last = waves.reduce((max, wave) => Math.max(max, wave), 0);
		let wave = 0;
		let timer: ReturnType<typeof setTimeout>;
		const tick = () => {
			patternWave = wave;
			wave += 1;
			// The pause before the loop restarts — long enough to read the finished board, which is
			// what a pattern is judged on.
			timer =
				wave <= last ? setTimeout(tick, stepMs) : setTimeout(() => (patternPlayToken += 1), 900);
		};
		patternWave = -1;
		timer = setTimeout(tick, 250);
		return () => clearTimeout(timer);
	});

	/**
	 * Cells whose EFFECTIVE binding is a RIG left on `(first animation)`.
	 *
	 * CANDIDATES, not warnings. Leaving the animation unpicked is a supported choice — it is an
	 * option in this tool's own dropdown, `SymbolRigPreview` honours it, and since
	 * `pixi-svelte`'s `RigTrack` gained its fallback the game plays
	 * `skeletonData.animations[0]` rather than drawing the setup pose. So a rig that carries ONE
	 * animation (an explosion, most symbol rigs) renders exactly what picking it by hand would.
	 *
	 * It only bites when the skeleton does not make that choice for you — see
	 * {@link rigAnimWarnings}. Keyed by `previewKey ?? assetKey` because a shared-atlas bundle
	 * holds several skeletons and only the `previewKey` names the one this cell draws.
	 */
	const animlessRigCells = $derived.by(() => {
		const out: { symbol: string; state: SymbolState; key: string }[] = [];
		for (const symbol of symbolNames) {
			for (const state of playedStates[symbol] ?? []) {
				const { cell } = effectiveCell(doc, data.defaults, symbol, state);
				if (cell?.type === 'spine' && cell.assetKey && !cell.animationName) {
					out.push({ symbol, state, key: cell.previewKey ?? cell.assetKey });
				}
			}
		}
		return out;
	});

	/** How many animations each candidate bundle carries, parsed from the skeleton in R2 (the same
	 *  `/api/editor/rig/meta` the editor's rig dropdowns read — no WebGL, no bundle download).
	 *  `null` = asked and could not tell (unknown bundle, or a binary `.skel` only a live render can
	 *  read) ⇒ never warn. A banner that fires on "don't know" is what teaches an author to ignore it. */
	let rigAnimCounts = $state<Record<string, number | null>>({});
	/** Keys already requested. A plain record, deliberately NOT `$state`: the effect below reads it to
	 *  decide what to fetch, and a reactive read-then-write of the same value re-triggers that effect
	 *  forever. It also dedupes the key list, so the fetch runs once per bundle however many cells
	 *  bind it. */
	const requestedAnimCounts: Record<string, true> = {};

	$effect(() => {
		for (const { key } of animlessRigCells) {
			if (requestedAnimCounts[key]) continue;
			requestedAnimCounts[key] = true;
			void (async () => {
				try {
					const res = await fetch(`/api/editor/rig/meta?key=${encodeURIComponent(key)}`);
					const meta = res.ok ? await res.json() : null;
					rigAnimCounts[key] =
						meta?.found && Array.isArray(meta.animations) ? meta.animations.length : null;
				} catch {
					rigAnimCounts[key] = null;
				}
			})();
		}
	});

	/**
	 * The candidates that actually warrant saying something, grouped by symbol AND bundle so the
	 * count quoted is the count of the rig named beside it.
	 *
	 * - `0` animations ⇒ the cell really does draw its setup pose: a blank symbol in-game.
	 * - `2+` ⇒ it plays whichever one the export happened to list first, which is the trap this
	 *   check was written for (a UI rig bound to `W`) — silently WRONG, not blank.
	 * - `1` (and an unresolved count) says nothing and is dropped.
	 */
	const rigAnimWarnings = $derived.by(() => {
		const groups: Record<
			string,
			{ symbol: string; bundle: string; count: number; states: string[] }
		> = {};
		for (const c of animlessRigCells) {
			const count = rigAnimCounts[c.key];
			if (typeof count !== 'number' || count === 1) continue;
			const id = `${c.symbol}\n${c.key}`;
			const trimmed = c.key.replace(/\/$/, '');
			groups[id] ??= {
				symbol: c.symbol,
				bundle: trimmed.split('/').pop() ?? trimmed,
				count,
				states: [],
			};
			groups[id].states.push(STATE_LABELS[c.state] ?? c.state);
		}
		return Object.values(groups);
	});

	// Responsive cell sizing — the grid fills the page WIDTH so it no longer sits tiny
	// in the top-left, and each preview scales with its widest group's columns. Width-driven
	// (with vertical scroll for the symbol rows, like the in-game debug grid) so cells
	// stay large and legible; clamped so they're crisp on small screens and don't blow
	// up on ultra-wide ones. A ResizeObserver on the scroll area tracks window resize +
	// the side panel opening/closing live.
	// Wide enough for the row head's display-name boxes, not just the id — the grid's cell sizing
	// divides what's left, so this must match the `th.rowhead` width in the stylesheet.
	const LABEL_COL = 148;
	const GRID_GAP = 10;
	const GRID_PAD = 36;
	const MIN_CELL = 72;
	const MAX_CELL = 168;
	let viewW = $state(1280);
	let gridScroll = $state<HTMLElement | null>(null);
	const previewSize = $derived.by(() => {
		const cols = gridColumns;
		const byWidth = (viewW - LABEL_COL - GRID_GAP * (cols + 1) - GRID_PAD) / cols;
		return Math.round(Math.max(MIN_CELL, Math.min(MAX_CELL, byWidth)));
	});

	onMount(() => {
		void lease.start();
		const onUnload = () => lease.release();
		window.addEventListener('pagehide', onUnload);
		const ro = gridScroll
			? new ResizeObserver((entries) => {
					const rect = entries[0]?.contentRect;
					if (rect) viewW = rect.width;
				})
			: null;
		if (ro && gridScroll) ro.observe(gridScroll);
		return () => {
			window.removeEventListener('pagehide', onUnload);
			ro?.disconnect();
			lease.release();
			endSymbolFxPreview();
		};
	});

	/** Atlases + sheets a sprite frame can be picked from (mirrors the editor). */
	const pickSheets = $derived(pickSheetsFrom(data.assets));

	/** The engine's BUILT-IN sheets, which carry the coded-default symbol art (`w.png`,
	 * `s.png`, `explodedW.png`, the h1-h5 / l1-l4 frames) — engine art every game bundles +
	 * registers (so it renders in-game) but that lives in NO project atlas. Vendored under the
	 * launcher's `/builtin/sheets/`; folded into the preview index only (not the author's source
	 * picker) so a coded-default sprite cell resolves. Mirrors the editor canvas' fallback. */
	const builtinSheets = Object.keys(BUILTIN_SHEETS).map((id) => ({
		key: builtinSheetKey(id),
		name: id,
	}));

	/** Rig bundles available for rig cells (project + shared). */
	const rigBundles = $derived(data.assets.spines.map((s) => ({ name: s.name, key: s.key })));

	/** Invisible Flipbook clips available for flipbook cells. Empty for a project that has
	 *  never authored one — the Flipbook option then shows disabled with a pointer at /flipbook
	 *  rather than an empty select the author can't act on. */
	const clips = $derived(data.clips);
	const clipsById = $derived(new Map(clips.map((c) => [c.id, c])));

	/**
	 * The frame a flipbook cell previews — its clip's FIRST frame, returned as an
	 * `<assetKey>::<region>` SCOPED ref so it hits the clip's own sheet (mirroring the runtime's
	 * scoped-then-bare precedence). A frame may itself be scoped (a clip can span several sheets);
	 * its embedded sheet wins, falling back to the clip's primary `assetKey`. `spriteIndex` carries
	 * both a scoped and a bare entry per region, so the returned ref resolves without collision.
	 */
	function clipFirstFrame(clipId: string | undefined): string {
		if (!clipId) return '';
		const clip = clipsById.get(clipId);
		if (!clip?.firstFrame) return '';
		const parsed = parseScopedFrameRef(clip.firstFrame);
		return scopedFrameRef(parsed.assetKey ?? clip.assetKey, parsed.region);
	}

	/** A clip's author-facing label with its frame count, for the picker + cell chips. */
	function clipLabel(clipId: string | undefined): string {
		if (!clipId) return 'no clip';
		const clip = clipsById.get(clipId);
		// A clip deleted in /flipbook after being bound here leaves a dangling id — say so
		// loudly instead of rendering a blank option the author reads as "fine".
		if (!clip) return `${clipId} (missing)`;
		return `${clip.name} · ${clip.frames} frame${clip.frames === 1 ? '' : 's'}`;
	}

	/**
	 * The bundle used to PREVIEW a coded default (the board glow, the win frame). Prefers a real R2
	 * bundle matching the key, so a project carrying its own copy previews THAT; otherwise falls back
	 * to the engine rig vendored into the launcher's `static/builtin/`. The coded defaults ship as
	 * local game assets and are not in R2, so before that fallback they could only ever render a
	 * "not in R2, can't be previewed" placeholder — the tool documented a default it couldn't show.
	 */
	function resolveBuiltinBundle(assetKey: string): { key: string; name: string } | undefined {
		const fromR2 = rigBundles.find(
			(b) => b.name === assetKey || b.key === assetKey || b.key.split('/').includes(assetKey),
		);
		if (fromR2) return fromR2;
		return hasBuiltinRig(assetKey) ? { key: builtinRigKey(assetKey), name: assetKey } : undefined;
	}

	// Frame name → its region, built ONCE for the whole grid by fetching every sheet
	// in PARALLEL. Previously each sprite cell scanned the sheet list itself, and
	// because they all awaited the shared region cache in the same order the fetches
	// serialised (everyone blocked on sheet 1 before requesting sheet 2) — ~N heavy
	// `/api/editor/regions` calls back-to-back. Now it's one parallel burst; cells are
	// O(1) lookups. `null` while the first build is in flight → cells show a loading bar.
	let spriteIndex = $state<Map<string, SpriteHit> | null>(null);
	$effect(() => {
		// Project sheets FIRST, built-ins appended: the first sheet to pack a name wins
		// (`spriteIndexOf`), so a project atlas overrides the engine default, matching EditorCanvas.
		const list = [...pickSheets, ...builtinSheets];
		let cancelled = false;
		spriteIndex = null;
		void (async () => {
			const sets = await Promise.all(list.map((s) => fetchRegions(s.key)));
			if (cancelled) return;
			spriteIndex = spriteIndexOf(list, sets);
		})();
		return () => {
			cancelled = true;
		};
	});

	// The working doc (sparse overrides). Cloned so edits don't mutate `data`.
	let doc = $state<SymbolsDoc>(structuredClone(data.doc) as SymbolsDoc);

	// ── Jackpot coin art ───────────────────────────────────────────────────────
	// "Jackpot coins have their own art": each Hold and Win coin (or jackpot symbol) gets one more
	// grid row per jackpot tier, keyed `<coin>:<TIER>` in the doc's own `symbols` map — edited with
	// the same cells as every row, and shipped with them. Offered where a row can carry a tier, or
	// once on so a project that lost its coins can still turn it off.
	const jcaOn = $derived(jackpotCoinArtEnabled(doc));
	const jackpotArtCoins = $derived(
		holdAndWinRows.filter((name) =>
			data.holdAndWinRoles[name]?.some((role) => role === 'coin' || role === 'jackpot'),
		),
	);
	// Every tier any respin mode declares, in declaration order; none ⇒ the four the presets use.
	const jackpotArtTiers = $derived(
		coinLabelTiers([...new Set(data.respinModes.flatMap((mode) => mode.jackpotTiers))]),
	);
	const jackpotArtShown = $derived(jackpotArtCoins.length > 0 || jcaOn);
	/** `coin`'s tier rows, listed under it while the switch is on. */
	const tierRowsOf = (coin: string): string[] =>
		jcaOn && jackpotArtCoins.includes(coin)
			? jackpotArtTiers.map((tier) => jackpotArtKey(coin, tier))
			: [];
	/** A tier row's coin, so it offers the coin's states; the row itself for any other. */
	const rowSymbol = (row: string): string => jackpotArtKeyParts(row)?.coin ?? row;
	/** A row's offered states — a tier row's are its coin's. */
	const rowStates = (row: string): readonly SymbolState[] => playedStates[rowSymbol(row)] ?? [];
	const savedSig = $state({ value: docSignature(structuredClone(data.doc) as SymbolsDoc) });
	const dirty = $derived(docSignature(doc) !== savedSig.value);

	guardUnsavedWork(() =>
		dirty
			? {
					title: 'The symbols doc has unsaved changes',
					message: 'Leaving this page discards them.',
					confirmLabel: 'Leave anyway',
					danger: true,
				}
			: null,
	);

	let savedAt = $state<string | null>(data.doc.updatedAt ?? null);

	/**
	 * Save-state machine (multi-user-concurrency Phase 2a). Manual save; the transport calls
	 * `saveSymbolsDoc` (which owns the CAS + create encoding via the `null` etag) and adopts the
	 * server's normalized doc + new etag together, so the next save CASes against what was just
	 * written. A `SymbolsConflictError` maps to `reason:'conflict'`, surfaced by the wrapper's
	 * overwrite ask; `force` overwrites.
	 */
	/**
	 * Soft edit lease (multi-user-concurrency Phase 2c) over this project's symbols doc
	 * (`docKey:'symbols'`). When another author holds it, `lease.readOnly` gates the doc
	 * `saveState` (its `blockWhen`) so a not-held tab can't save, the Save button hides behind
	 * `<PresenceBanner>`, and Take over is always reachable. The `If-Match` CAS stays the floor.
	 */
	const lease = new LeaseState({
		toolId: 'symbols',
		clientKey: data.clientKey,
		projectKey: data.projectKey,
		docKey: 'symbols',
		enabled: data.projectKey.length > 0,
	});

	const saveState = new SaveState({
		initialEtag: data.docEtag,
		blockWhen: () => lease.readOnly,
		save: async ({ baseEtag, force }) => {
			try {
				const out = await saveSymbolsDoc(data.projectKey, doc, baseEtag, force);
				doc = structuredClone(out.doc);
				savedSig.value = docSignature(doc);
				savedAt = out.doc.updatedAt ?? new Date().toISOString();
				return { ok: true, etag: out.etag };
			} catch (e) {
				if (e instanceof SymbolsConflictError) {
					return { ok: false, reason: 'conflict', message: e.message };
				}
				return { ok: false, reason: 'error', message: e instanceof Error ? e.message : String(e) };
			}
		},
	});

	// Version history: rolling server-side backups of `symbols.json`. The restore is the same
	// guarded write as a save (this tab's ETag — a stale tab gets a 409, not a free overwrite), and
	// it preserves the version it replaces, so it is undoable from the same list. Reload after, so
	// the restored doc, its ETag and every derived preview come from one fresh load.
	let historyOpen = $state(false);
	const historyUrl = $derived(
		`/api/editor/symbols/backups?project=${encodeURIComponent(data.projectKey)}`,
	);

	async function restoreBackup(id: string): Promise<string | null> {
		if (lease.readOnly) return 'Another author is editing these symbols — take over first.';
		if (saveState.busy) return 'A save is in progress — try again in a moment.';
		saveState.cancelAutosave();
		const res = await fetch(historyUrl, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ id, baseEtag: saveState.etag }),
		});
		if (res.ok) {
			// The history dialog already warned that restoring discards unsaved edits; mark them
			// settled so the leave guard does not ask again over a restore the server has applied.
			savedSig.value = docSignature(doc);
			location.reload();
			return null;
		}
		const out = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
		return out.message ?? out.error ?? `Restore failed (${res.status}).`;
	}

	// "Reload from R2": after re-exporting/replacing a rig in R2 (e.g. from the
	// Rigger), the previews + picker would otherwise keep the cached bundle — the
	// skeleton/page fetches are HTTP-cached and the bundle list comes from the server
	// `load`. Bumping `reloadToken` drops the in-session rig caches and re-fetches
	// with a fresh `?v=`; `invalidateAll()` re-runs `load` so a brand-new bundle
	// (and refreshed animation names) shows up too. Local doc edits survive — `doc`
	// is its own `$state`, not derived from `data`.
	let reloadToken = $state(0);
	let reloading = $state(false);
	async function reloadFromR2(): Promise<void> {
		if (reloading) return;
		reloading = true;
		reloadToken++;
		// Drop the module-level region cache (keyed by sheet key, survives `invalidateAll`)
		// so the sprite-cell rects + page keys re-resolve from R2 — otherwise a re-authored
		// sheet stays stale on the sprite path until a hard page reload. The rig path is
		// busted by `reloadToken`; the server self-heals the frozen bundle geometry.
		clearRegionCache();
		// Same reason, for the animation COUNTS behind the no-animation warning: a re-exported rig can
		// gain or lose animations, and both answers are cached per bundle key for the page's lifetime.
		for (const key of Object.keys(requestedAnimCounts)) delete requestedAnimCounts[key];
		rigAnimCounts = {};
		try {
			await invalidateAll();
		} finally {
			reloading = false;
		}
	}

	// The focused cell — opens the cell editor panel (with its single live rig
	// preview). Grid rig cells animate via the shared <SymbolRigStage>, not focus.
	let focus = $state<{ symbol: string; state: SymbolState } | null>(null);
	const focusCell = $derived(
		focus ? effectiveCell(doc, data.defaults, focus.symbol, focus.state) : null,
	);

	// Draft of the focused cell, edited in the panel before "Apply".
	let draft = $state<SymbolCell | null>(null);
	// Animation names of the draft's rig bundle (filled by the preview load).
	let draftAnimations = $state<string[]>([]);

	function openCell(symbol: string, state: SymbolState): void {
		endSymbolFxPreview();
		stackedEdit = null; // the grid cell and the stacked art share the panel — one at a time
		focus = { symbol, state };
		const eff = effectiveCell(doc, data.defaults, symbol, state);
		// `$state.snapshot` (NOT `structuredClone`): an OVERRIDDEN cell is read from the `doc`
		// `$state` proxy, and `structuredClone` throws `DataCloneError` on a proxy — which left the
		// panel blank for any cell with a non-default binding. Default cells (plain page data) were
		// unaffected, which is why only edited cells broke. A brand-new override inherits the global
		// size by default (no `sizeRatios`).
		draft = eff.cell ? ($state.snapshot(eff.cell) as SymbolCell) : { type: 'sprite', assetKey: '' };
		draftAnimations = [];
		layerEditing = null;
		layerAnimations = [];
	}

	function closeCell(): void {
		endSymbolFxPreview();
		focus = null;
		draft = null;
		draftAnimations = [];
		layerEditing = null;
		layerAnimations = [];
	}

	// ── The focused state's ELEMENT FX ────────────────────────────────────────────────────────
	// Their own doc section (`symbolFx`), not part of the cell, so they are edited on `doc` directly,
	// as `symbolSounds` is: no Apply, and Reset to default leaves them. ▶ plays one over the panel's
	// Preview of the draft (`symbolFxPreview.client.ts`).

	/** The panel's Preview box (sprite, flipbook or rig), which ▶ plays over. */
	let draftPreviewBox = $state<HTMLElement | null>(null);
	/** The panel's rig preview: its frames are copied in its own frame (`snapshot`). */
	let draftRigPreview = $state<ReturnType<typeof SymbolRigPreview> | undefined>();
	let stopSymbolFxPreview: (() => void) | null = null;

	function endSymbolFxPreview(): void {
		const stop = stopSymbolFxPreview;
		stopSymbolFxPreview = null;
		stop?.();
	}

	/** What the panel's Preview draws for `cell`: a change while ▶ plays ends it. */
	const previewedArt = (cell: SymbolCell | null): string =>
		cell
			? [cell.type, cell.previewKey ?? cell.assetKey, cell.clipId, cell.animationName].join('\n')
			: '';

	/** Play `entry` over the panel's Preview; false when it shows nothing to play on. */
	function previewSymbolFx(entry: ElementFxEntry): boolean {
		endSymbolFxPreview();
		const box = draftPreviewBox;
		const canvas = previewCanvas(box);
		const rig = draft?.type === 'spine' ? draftRigPreview : undefined;
		if (!box || !canvas || !draft || (draft.type === 'spine' && !rig?.isReady())) return false;
		const shown = previewedArt(draft);
		const stop = playOnPreview({
			box,
			canvas,
			entry,
			copy: () => (rig ? rig.snapshot() : Promise.resolve(canvas)),
			stale: () => previewedArt(draft) !== shown,
			finished: () => {
				if (stopSymbolFxPreview === stop) stopSymbolFxPreview = null;
			},
		});
		stopSymbolFxPreview = stop;
		return true;
	}

	/** The states of `symbol` that carry Element FX, in grid order. */
	const symbolFxStates = (symbol: string): SymbolState[] =>
		SYMBOL_STATES.filter((state) => symbolFxOf(doc, symbol, state)?.length);

	/** A grid cell's ✦ tooltip: each effect and when it plays. */
	function symbolFxTitle(entries: readonly ElementFxEntry[]): string {
		const lines = entries.map((raw) => {
			const entry = readElementFxEntry(raw);
			const kind = (raw as { kind?: unknown }).kind;
			if (!entry) return `⚠ ${String(kind ?? 'unknown')} (this build cannot play it)`;
			const when =
				entry.trigger === 'enter' || entry.trigger === 'always'
					? SYMBOL_FX_TRIGGER_TEXT[entry.trigger].summary
					: entry.trigger;
			return `${findElementFxSpec(entry.kind)?.label ?? entry.kind}, ${when}${entry.disabled ? ' (off)' : ''}`;
		});
		return ['Element FX in this state:', ...lines].join('\n');
	}

	function setDraftType(type: SymbolCellType): void {
		if (!draft || draft.type === type) return;
		// Switching kind clears the asset binding (a frame name ≠ a rig bundle ≠ a clip's
		// sheet) AND every field that no longer applies. That last part is load-bearing: the
		// server schema is `.strict()` with a `.refine()` rejecting a flipbook cell without a
		// `clipId`, so a leftover `animationName` (or a stale `clipId` on a sprite cell) would
		// 400 a save the author has every reason to think is valid.
		draft = {
			type,
			assetKey: '',
			animationName: type === 'spine' ? '' : undefined,
			clipId: undefined,
			sizeRatios: draft.sizeRatios,
			// Survives a kind switch: “repeat or hold” is about the STATE, not about which
			// renderer draws it, so retyping a cell should not silently re-loop a one-shot.
			loop: draft.loop,
			// These do NOT survive, unlike `loop`: they describe how a FRAME LIST is walked and
			// mirrored, which only a flipbook has. Kept across a retype they would sit in the doc
			// meaning nothing, and come back if the author ever retyped to flipbook again.
			fps: undefined,
			direction: undefined,
			flipX: undefined,
			flipY: undefined,
			// Survive a kind switch for the same reason `loop` does: a layer is extra art drawn WITH
			// the cell, and nothing about it depends on which renderer draws the cell's own picture.
			// Dropping them would silently discard the author's composition on a retype.
			layers: draft.layers,
		};
		draftAnimations = [];
	}

	/** Bind the draft to a clip: the clip supplies BOTH the `clipId` and the `assetKey` (its
	 *  primary sheet), so a flipbook cell is never assetless and every consumer reading
	 *  `assetKey` keeps working. */
	function setDraftClip(clipId: string): void {
		if (!draft) return;
		const clip = clipsById.get(clipId);
		draft.clipId = clipId || undefined;
		draft.assetKey = clip?.assetKey ?? '';
	}

	// ── The focused cell's LAYERS ─────────────────────────────────────────────────────────────
	// Extra art drawn WITH the cell's own, each layer carrying its own blend mode. Edited straight
	// on `draft.layers` (a deep `$state`), so nothing reaches the doc until Apply — the same
	// contract every other control in this panel has.

	/** Which layer's editor is expanded (an index into `draft.layers`), or `null` for none. Only one
	 *  at a time, so the rig-animation list below can be a single value. */
	let layerEditing = $state<number | null>(null);
	/** Animation names of the open layer's rig bundle (filled by its preview load), mirroring
	 *  `draftAnimations` for the cell's own binding. */
	let layerAnimations = $state<string[]>([]);

	/** A layer is bindable once it carries the ONE field its kind needs — the same rule the server's
	 *  shared `.refine()` applies, mirrored here so Apply is disabled instead of the save 400ing and
	 *  taking the whole doc with it (the publish double-fail). */
	function layerBindable(layer: BookVfxLayer): boolean {
		switch (layer.kind) {
			case 'spine':
				return !!layer.assetKey && !!layer.animationName;
			case 'flipbook':
				return !!layer.clipId;
			case 'sprite':
				return !!layer.assetKey;
			case 'fx':
				return !!layer.effectId;
			default:
				return false;
		}
	}

	/**
	 * Reduce ONE authored layer to the fields its kind actually uses — the whitelist, shared by the
	 * cell's `layers` and the two Book-VFX slots so the two can never disagree about what a layer
	 * persists. The shared schema is `.strict()` with a per-kind `.refine()`, so a stale
	 * `animationName` on a retyped layer is not a cosmetic leftover: it 400s the save.
	 *
	 * Sparse throughout — a `normal` blend, a `behind` of false, a `dimWithSymbol` of true and a
	 * zeroed size/offset all persist as NOTHING, so a layer the author only looked at round-trips to
	 * the bytes it arrived with.
	 * `blendMode` is dropped for a kind that cannot blend (`spine`), because storing a mode the game
	 * ignores would make the doc claim something the render never does.
	 */
	function reduceLayer(l: BookVfxLayer): BookVfxLayer {
		const layer: BookVfxLayer = { kind: l.kind };
		if (l.kind === 'sprite') {
			layer.assetKey = l.assetKey;
		} else if (l.kind === 'spine') {
			layer.assetKey = l.assetKey;
			layer.animationName = l.animationName;
		} else if (l.kind === 'flipbook') {
			layer.clipId = l.clipId;
			if (l.assetKey) layer.assetKey = l.assetKey;
		} else if (l.kind === 'fx') {
			layer.effectId = l.effectId;
		}
		const sr = l.sizeRatios;
		if (sr && Number(sr.width) > 0 && Number(sr.height) > 0) {
			layer.sizeRatios = { width: Number(sr.width), height: Number(sr.height) };
		}
		const off = l.offset;
		if (off && (Number(off.x) || Number(off.y))) {
			layer.offset = { x: Number(off.x) || 0, y: Number(off.y) || 0 };
		}
		if (l.blendMode && l.blendMode !== 'normal' && canBlendLayerKind(l.kind)) {
			layer.blendMode = l.blendMode;
		}
		if (l.behind === true) layer.behind = true;
		// Default is "dims with the symbol", so only the OPT-OUT is written — that is what keeps a doc
		// authored before this field existed byte-identical through a save that touched the layer.
		if (l.dimWithSymbol === false) layer.dimWithSymbol = false;
		return layer;
	}

	/** Short "kind · what it is bound to" label for a collapsed layer row. */
	function layerLabel(layer: BookVfxLayer): string {
		const bound =
			layer.kind === 'flipbook'
				? clipLabel(layer.clipId)
				: layer.kind === 'fx'
					? (effects.find((fx) => fx.id === layer.effectId)?.name ?? 'unset')
					: layer.kind === 'spine'
						? [layer.assetKey?.replace(/\/$/, '').split('/').pop(), layer.animationName]
								.filter(Boolean)
								.join(' · ') || 'unset'
						: parseScopedFrameRef(layer.assetKey ?? '').region || 'unset';
		return `${BOOK_VFX_KIND_LABELS[layer.kind]} · ${bound}`;
	}

	/** Append a new, UNBOUND sprite layer and open its editor. Unbound is deliberate: the author
	 *  picks the art next, and `draftBindable` keeps Apply disabled until they have. */
	function addLayer(): void {
		if (!draft) return;
		const layers = [...(draft.layers ?? [])];
		if (layers.length >= SYMBOL_LAYER_MAX) return;
		layers.push({ kind: 'sprite' });
		draft.layers = layers;
		layerEditing = layers.length - 1;
		layerAnimations = [];
	}

	function removeLayer(index: number): void {
		if (!draft?.layers) return;
		const layers = draft.layers.filter((_, i) => i !== index);
		// Sparse: the LAST layer removed leaves no `layers` key at all, so the cell round-trips to
		// exactly the bytes it had before anyone opened this section.
		draft.layers = layers.length ? layers : undefined;
		layerEditing = null;
		layerAnimations = [];
	}

	/** Move a layer one place up or down. ARRAY ORDER IS DRAW ORDER, so this is the whole "which one
	 *  is on top" control — there is no separate z field to disagree with it. */
	function moveLayer(index: number, delta: number): void {
		if (!draft?.layers) return;
		const target = index + delta;
		if (target < 0 || target >= draft.layers.length) return;
		const layers = [...draft.layers];
		const [moved] = layers.splice(index, 1);
		layers.splice(target, 0, moved);
		draft.layers = layers;
		if (layerEditing === index) layerEditing = target;
		else if (layerEditing === target) layerEditing = index;
	}

	/** Retype a layer, clearing every field the new kind does not use — the same reason
	 *  `setDraftType` does it for the cell: the server schema is `.strict()` with a per-kind
	 *  `.refine()`, so a leftover `animationName` on an `fx` layer would 400 an otherwise valid save.
	 *  `blendMode` is dropped when the new kind cannot blend, so a doc never stores a mode the game
	 *  would ignore. */
	function setLayerKind(index: number, kind: BookVfxKind): void {
		if (!draft?.layers) return;
		const current = draft.layers[index];
		if (!current || current.kind === kind) return;
		draft.layers[index] = {
			kind,
			behind: current.behind,
			dimWithSymbol: current.dimWithSymbol,
			blendMode: canBlendLayerKind(kind) ? current.blendMode : undefined,
			sizeRatios: current.sizeRatios,
			offset: current.offset,
		};
		layerAnimations = [];
	}

	/** Bind a layer to a clip — the clip supplies BOTH `clipId` and `assetKey` (its primary sheet),
	 *  exactly as `setDraftClip` does for the cell. */
	function setLayerClip(index: number, clipId: string): void {
		if (!draft?.layers) return;
		const layer = draft.layers[index];
		if (!layer) return;
		layer.clipId = clipId || undefined;
		layer.assetKey = clipId ? (clipsById.get(clipId)?.assetKey ?? undefined) : undefined;
	}

	/** Write one axis of a layer's size hint, dropping the pair when either box is emptied (sparse —
	 *  absent means "fit the cell"). Mirrors `setBookVfxSize`. */
	function setLayerSize(index: number, axis: 'width' | 'height', raw: string): void {
		if (!draft?.layers) return;
		const layer = draft.layers[index];
		if (!layer) return;
		const other = axis === 'width' ? layer.sizeRatios?.height : layer.sizeRatios?.width;
		const n = Number(raw);
		if (raw.trim() === '' || !(n > 0)) {
			layer.sizeRatios = undefined;
			return;
		}
		layer.sizeRatios =
			axis === 'width'
				? { width: n, height: other && other > 0 ? other : n }
				: { width: other && other > 0 ? other : n, height: n };
	}

	/** Write one axis of a layer's offset, dropping a pair that is back at 0,0 (sparse). */
	function setLayerOffset(index: number, axis: 'x' | 'y', raw: string): void {
		if (!draft?.layers) return;
		const layer = draft.layers[index];
		if (!layer) return;
		const next = { x: layer.offset?.x ?? 0, y: layer.offset?.y ?? 0, [axis]: Number(raw) || 0 };
		layer.offset = next.x === 0 && next.y === 0 ? undefined : { x: next.x, y: next.y };
	}

	/**
	 * A draft is bindable once it has an asset — and, for a flipbook, a clip (the server `.refine()`
	 * rejects a clip-less flipbook cell, so the button gates on it too).
	 *
	 * EVERY LAYER has to be bound too, and loudly: dropping a half-authored layer at Apply would let
	 * the author add one, not finish it, hit Apply, and watch it vanish with no explanation — while
	 * SENDING it would 400 the save and lose the whole doc's edit (the publish double-fail this tool
	 * has already been bitten by). Disabled-with-a-reason is the only honest third option.
	 */
	const draftBindable = $derived(
		!!draft?.assetKey &&
			(draft.type !== 'flipbook' || !!draft.clipId) &&
			(draft.layers ?? []).every(layerBindable),
	);
	const unboundLayers = $derived((draft?.layers ?? []).filter((l) => !layerBindable(l)).length);

	function applyDraft(): void {
		if (!focus || !draft || !draftBindable) return;
		// Rebuilt field-by-field rather than spread: the schema is `.strict()`, so this is the
		// whitelist that keeps tool-only state (`previewKey`) and stale kind-specific fields out
		// of the saved doc.
		const cell: SymbolCell = {
			type: draft.type,
			assetKey: draft.assetKey,
		};
		// Only persist a per-cell size when the author opted out of the global (sparse:
		// an absent `sizeRatios` = inherit `defaultSizeRatios`).
		if (draft.sizeRatios) {
			cell.sizeRatios = {
				width: Number(draft.sizeRatios.width) || 0,
				height: Number(draft.sizeRatios.height) || 0,
			};
		}
		if (draft.type === 'spine' && draft.animationName) cell.animationName = draft.animationName;
		// Sparse: absent MEANS loop, so only a deliberate one-shot is written. A sprite cell is a
		// single frame with nothing to repeat, so it never carries the field.
		if (draft.type !== 'sprite' && draft.loop === false) cell.loop = false;
		if (draft.type === 'flipbook' && draft.clipId) cell.clipId = draft.clipId;
		// Per-state playback overrides. Sparse: only a value that differs from the clip's own is
		// written, so an untouched cell round-trips byte-identical and a clip re-authored in
		// /flipbook still moves every binding that never overrode it.
		if (draft.type === 'flipbook') {
			if (draft.fps !== undefined) cell.fps = draft.fps;
			if (draft.direction !== undefined) cell.direction = draft.direction;
			if (draft.flipX !== undefined) cell.flipX = draft.flipX;
			if (draft.flipY !== undefined) cell.flipY = draft.flipY;
		}
		// The cell's own LAYERS, each rebuilt field-by-field through the same whitelist `applyBookVfx`
		// uses — the shared layer schema is `.strict()` too, so a stale `animationName` left on a
		// retyped layer would 400 the save. `draftBindable` has already refused a half-authored one.
		// Sparse: no layers ⇒ NO key (never `[]`), so a cell that never had one signs and ships
		// byte-identical to before this section existed.
		const layers = (draft.layers ?? []).map(reduceLayer);
		if (layers.length) cell.layers = layers;
		doc = setOverride(doc, focus.symbol, focus.state, cell);
		closeCell();
	}

	function resetCell(symbol: string, state: SymbolState): void {
		doc = clearOverride(doc, symbol, state);
		if (focus && focus.symbol === symbol && focus.state === state) closeCell();
	}

	/**
	 * The reskin shortcut: bind each symbol's Static art to every other state its row shows, so a new
	 * picture reads everywhere before any state gets its own animation. Asks first when it would
	 * replace edits already made — only then, since an unedited state just shows a default.
	 */
	async function copyStatic(symbols: readonly string[]): Promise<void> {
		const targets = symbols
			.filter((symbol) => effectiveCell(doc, data.defaults, symbol, 'static').cell)
			.map((symbol) => ({
				symbol,
				states: rowStates(symbol).filter((state) => state !== 'static'),
			}));
		const replaced = targets.reduce(
			(n, t) => n + t.states.filter((state) => doc.symbols[t.symbol]?.[state]).length,
			0,
		);
		if (replaced) {
			const ok = await askConfirm({
				title: 'Copy Static to every state',
				message: `${replaced} edited ${replaced === 1 ? 'cell' : 'cells'} will be replaced by the Static art. Nothing is saved until you press Save.`,
				confirmLabel: 'Replace',
				danger: true,
			});
			if (!ok) return;
		}
		for (const t of targets) doc = copyStaticToStates(doc, data.defaults, t.symbol, t.states);
		if (focus && targets.some((t) => t.symbol === focus!.symbol)) closeCell();
	}

	/**
	 * Persist the overrides. `force` is the author answering the conflict prompt with
	 * "overwrite theirs" — the only way past the guard, and always a deliberate choice.
	 */
	async function save(force = false): Promise<void> {
		if ((!dirty && !force) || saveState.busy) return;
		await saveState.save({ force });
		// Never discard the local doc — ask. Declining leaves the edits on screen and `dirty`
		// true, so nothing is lost by saying no; the sticky conflict re-prompts on the next Save.
		if (!force && saveState.status === 'conflict') {
			const overwrite = await askConfirm({
				title: 'Someone else saved these symbols',
				message: saveState.message,
				confirmLabel: 'Overwrite theirs',
				danger: true,
			});
			if (overwrite) await save(true);
		}
	}

	/** Last path segment of a full rig-bundle R2 prefix, for a readable chip. The
	 *  STORED `assetKey` stays the full prefix (resolution needs it); this is display
	 *  only. Sprite frame keys have no trailing slash, so they pass through unchanged. */
	function displayKey(cell: SymbolCell): string {
		const trimmed = cell.assetKey.replace(/\/$/, '');
		return cell.type === 'spine' ? (trimmed.split('/').pop() ?? trimmed) : trimmed;
	}

	/** Short binding label for a cell chip (`type · assetKey · anim|clip`). */
	function cellLabel(cell: SymbolCell | undefined): string {
		if (!cell) return 'unset';
		const parts = [cell.type, cell.assetKey];
		if (cell.animationName) parts.push(cell.animationName);
		if (cell.type === 'flipbook') parts.push(clipLabel(cell.clipId));
		return parts.join(' · ');
	}

	/** The cell button's tooltip: its binding, plus WHERE that binding comes from when it is not the
	 *  cell's own. Two cases the grid alone can't show — a state that INHERITS another's binding
	 *  (`effectiveCell`), and an unbound one, which the engine's `resolveSymbolState` resolves to the
	 *  symbol's `static` art rather than drawing nothing. The grid keeps showing "unset" (its only
	 *  signal that nothing is authored here); the tooltip is where the rest of the truth goes. */
	function cellTitle(
		eff: { cell: SymbolCell | undefined; inheritedFrom?: SymbolState },
		state: SymbolState,
	): string {
		if (eff.inheritedFrom) {
			const from = STATE_LABELS[eff.inheritedFrom] ?? eff.inheritedFrom;
			const here = STATE_LABELS[state] ?? state;
			return `${cellLabel(eff.cell)}\n(nothing bound for ${here} — inherited from ${from})`;
		}
		if (!eff.cell) return `unset — the game falls back to this symbol's ${STATE_LABELS.static} art`;
		return cellLabel(eff.cell);
	}

	function isFocused(symbol: string, state: SymbolState): boolean {
		return !!focus && focus.symbol === symbol && focus.state === state;
	}

	// ── Global highlight (win frame) ──────────────────────────────────────────
	// A single rig that loops over winning symbols. The game's built-in default is the
	// engine's coded frame (`anticipation`/`payframe`, see SymbolWinFrame.svelte). That key
	// ships as a LOCAL game asset, but most projects ALSO have the bundle in R2 — so when a
	// matching R2 bundle exists we preview the real default; otherwise we fall back to a
	// "Default (payframe)" label. The user can still OVERRIDE with any R2 rig.
	const BUILTIN_FRAME = { assetKey: 'anticipation', animationName: 'payframe' };
	const highlight = $derived(effectiveHighlight(doc, data.defaults));
	// The project's R2 bundle that matches the built-in default frame, if any (matched by
	// name/key so we don't depend on the exact prefix). Used to preview the default.
	const defaultFrameBundle = $derived(
		highlight.overridden ? undefined : resolveBuiltinBundle(BUILTIN_FRAME.assetKey),
	);
	let highlightEditing = $state(false);
	let highlightDraft = $state<HighlightCell | null>(null);
	let highlightAnimations = $state<string[]>([]);

	/** The highlight tint MODE the draft's radio group binds to. `'none'` is the UI-only absence of a
	 *  tint — it maps to `tintMode: undefined` on the saved cell (kept sparse). */
	type HighlightTintChoice = 'none' | HighlightTintMode;
	const HIGHLIGHT_TINT_CHOICES: { value: HighlightTintChoice; label: string }[] = [
		{ value: 'none', label: 'No tint' },
		{ value: 'fixed', label: 'Fixed colour' },
		{ value: 'winLine', label: 'Win-line colour' },
	];
	/** The default swatch shown when the author first switches to Fixed with no colour yet. */
	const HIGHLIGHT_TINT_DEFAULT_COLOR = '#ffffff';

	function openHighlight(): void {
		// Seed the draft from an existing override, else a blank rig cell (we never
		// seed from the local default — it isn't an R2 bundle the picker can resolve).
		// `$state.snapshot` (NOT `structuredClone`): `doc.highlight` is a `$state` proxy and
		// `structuredClone` throws `DataCloneError` on a proxy (same bug as `openCell`).
		highlightDraft = doc.highlight
			? ($state.snapshot(doc.highlight) as HighlightCell)
			: { type: 'spine', assetKey: '', animationName: '', sizeRatios: { width: 1, height: 1 } };
		highlightAnimations = [];
		highlightEditing = true;
	}

	/** Switch the draft's tint mode. Fixed seeds a colour so the picker never opens on an empty
	 *  value; None/Win-line drop the fixed colour so a reset stays sparse. */
	function setHighlightTintChoice(choice: HighlightTintChoice): void {
		if (!highlightDraft) return;
		if (choice === 'none') {
			highlightDraft.tintMode = undefined;
			highlightDraft.tintColor = undefined;
		} else if (choice === 'fixed') {
			highlightDraft.tintMode = 'fixed';
			highlightDraft.tintColor = highlightDraft.tintColor || HIGHLIGHT_TINT_DEFAULT_COLOR;
		} else {
			highlightDraft.tintMode = 'winLine';
			highlightDraft.tintColor = undefined;
		}
	}

	function closeHighlight(): void {
		highlightEditing = false;
		highlightDraft = null;
		highlightAnimations = [];
	}

	function applyHighlight(): void {
		if (!highlightDraft || !highlightDraft.assetKey) return;
		const sr = highlightDraft.sizeRatios ?? { width: 1, height: 1 };
		const cell: HighlightCell = {
			type: 'spine',
			assetKey: highlightDraft.assetKey,
			sizeRatios: {
				width: Number(sr.width) || 0,
				height: Number(sr.height) || 0,
			},
		};
		if (highlightDraft.animationName) cell.animationName = highlightDraft.animationName;
		// Carry the tint choice, kept sparse: only a chosen mode persists, and `tintColor` only rides
		// the `fixed` mode (`winLine` reads its colour from the config at win time).
		if (highlightDraft.tintMode === 'fixed') {
			cell.tintMode = 'fixed';
			cell.tintColor = highlightDraft.tintColor || HIGHLIGHT_TINT_DEFAULT_COLOR;
		} else if (highlightDraft.tintMode === 'winLine') {
			cell.tintMode = 'winLine';
		}
		doc = setHighlight(doc, cell);
		closeHighlight();
	}

	function resetHighlight(): void {
		doc = clearHighlight(doc);
		closeHighlight();
	}

	// ── Free-spin board glow ──────────────────────────────────────────────────
	// The reel-house backdrop rig BEHIND the reels during free spins. The game's built-in
	// default is the coded `reelhouse` glow (BoardFrame.svelte), which plays a fixed
	// start→idle→exit chain. That key ships as a LOCAL game asset, so — exactly like the
	// highlight's payframe — we can only preview it when a matching R2 bundle happens to exist.
	// An override swaps the ART (any R2 rig bundle, Rigger `.irig` rigs included) and may
	// rename the three tracks; the ENGINE still owns the chaining.
	const BUILTIN_GLOW = {
		assetKey: 'reelhouse',
		animations: {
			start: 'reelhouse_glow_start',
			idle: 'reelhouse_glow_idle',
			exit: 'reelhouse_glow_exit',
		},
	};
	const GLOW_TRACKS = [
		{ track: 'start', label: 'Start animation' },
		{ track: 'idle', label: 'Idle (loop)' },
		{ track: 'exit', label: 'Exit animation' },
	] as const;
	const defaultGlowBundle = $derived(
		doc.boardGlow ? undefined : resolveBuiltinBundle(BUILTIN_GLOW.assetKey),
	);
	let glowEditing = $state(false);
	let glowDraft = $state<BoardGlowConfig | null>(null);
	let glowAnimations = $state<string[]>([]);

	function openGlow(): void {
		// `$state.snapshot` (NOT `structuredClone`) — `doc.boardGlow` is a `$state` proxy and
		// `structuredClone` throws `DataCloneError` on one (same trap as `openCell`/`openHighlight`).
		glowDraft = doc.boardGlow
			? ($state.snapshot(doc.boardGlow) as BoardGlowConfig)
			: { type: 'spine', assetKey: '', animations: {} };
		glowAnimations = [];
		glowEditing = true;
	}

	function closeGlow(): void {
		glowEditing = false;
		glowDraft = null;
		glowAnimations = [];
	}

	/** Keep the doc SPARSE: only write a track the author actually named, and drop `animations`
	 *  entirely when none are set, so an art-only swap ships `{ type, assetKey }` and every
	 *  animation still falls through to its coded `reelhouse_glow_*` name. */
	function applyGlow(): void {
		if (!glowDraft || !glowDraft.assetKey) return;
		const animations: NonNullable<BoardGlowConfig['animations']> = {};
		if (glowDraft.animations?.start) animations.start = glowDraft.animations.start;
		if (glowDraft.animations?.idle) animations.idle = glowDraft.animations.idle;
		if (glowDraft.animations?.exit) animations.exit = glowDraft.animations.exit;
		const glow: BoardGlowConfig = { type: 'spine', assetKey: glowDraft.assetKey };
		if (Object.keys(animations).length) glow.animations = animations;
		const sr = glowDraft.sizeRatios;
		if (sr && Number(sr.width) > 0 && Number(sr.height) > 0) {
			glow.sizeRatios = { width: Number(sr.width), height: Number(sr.height) };
		}
		doc = setBoardGlow(doc, glow);
		closeGlow();
	}

	function resetGlow(): void {
		doc = clearBoardGlow(doc);
		closeGlow();
	}

	/** Set one sparse animation track on the draft. */
	function setGlowTrack(track: 'start' | 'idle' | 'exit', value: string): void {
		if (!glowDraft) return;
		glowDraft.animations = { ...(glowDraft.animations ?? {}), [track]: value };
	}

	// ── Book-symbol VFX (background + foreground layers) ───────────────────────
	// Two authored presentation layers the game draws BEHIND / IN FRONT OF the book symbol during
	// free spins. Each layer is one of four kinds (sprite / rig / flipbook / fx) and REUSES the
	// pickers already on this page — RegionPicker (sprite), the rig-bundle select + animation
	// (rig), the clip select (flipbook), plus a plain effect select (fx). Sparse: an unset slot
	// writes nothing; each layer carries only its kind's fields (the server `.refine()` enforces it).
	const BOOK_VFX_SLOT_META: { slot: BookVfxSlot; label: string; sub: string }[] = [
		{ slot: 'background', label: 'Background', sub: 'Drawn BEHIND the book symbol.' },
		{ slot: 'foreground', label: 'Foreground', sub: 'Drawn IN FRONT of the book symbol.' },
	];

	/** The project's Invisible FX effects, for the fx-kind picker. */
	const effects = $derived(data.effects);

	// ── Hold and Win FLIGHTS ────────────────────────────────────────────────────────────────────
	// One style per flight kind, edited in place (every change goes straight through
	// `setFlightStyle`, which runs the server's own `normalizeFlights`). Shown for a project with pots
	// (a Hold and Win feature or a pots overlay), or for any project that already authored the block
	// — hiding authored data would make it impossible to clear.
	const flightsShown = $derived(caps.pots || !!doc.flights);
	/** A pots host without the respin feature flies only into its pots; a respin kind it still
	 *  authors stays listed so it can be cleared. */
	const potsOnly = $derived(caps.pots && !caps.holdAndWin);

	const FLIGHT_HEAD_LABELS: Record<FlightHeadKind, string> = {
		glow: 'Glow',
		sprite: 'Sprite',
		spine: 'Rig',
		flipbook: 'Flipbook',
		none: 'None',
	};
	const FLIGHT_HEAD_CHOICES: (FlightHeadKind | 'coded')[] = [
		'coded',
		'glow',
		'sprite',
		'spine',
		'flipbook',
		'none',
	];

	/** A pots-only host's meters are all pots, so its rows say "pot"; a Hold and Win game keeps
	 *  "meter". */
	const toMeterLabel = $derived(potsOnly ? 'Into a pot (every pot)' : FLIGHT_KIND_LABELS.toMeter);
	const intoMeterLabel = (id: string): string =>
		potsOnly ? `Into pot “${id}”` : `Into meter “${id}”`;

	/** The kinds, then one row per Game Config meter, then any authored meter the config no longer
	 *  declares (kept visible so it can be cleared). */
	const flightRows = $derived.by(() => {
		const kinds = potsOnly
			? FLIGHT_KINDS.filter(
					(kind) => kind === 'toMeter' || kind === flightPick || doc.flights?.[kind],
				)
			: FLIGHT_KINDS;
		const rows: { key: string; label: string; orphan: boolean }[] = kinds.map((kind) => ({
			key: kind,
			label: kind === 'toMeter' ? toMeterLabel : FLIGHT_KIND_LABELS[kind],
			orphan: false,
		}));
		const meters = new Set(data.meterIds);
		for (const id of data.meterIds) {
			rows.push({ key: meterFlightKey(id), label: intoMeterLabel(id), orphan: false });
		}
		for (const key of Object.keys(doc.flights ?? {})) {
			const id = key.startsWith(FLIGHT_METER_PREFIX) ? key.slice(FLIGHT_METER_PREFIX.length) : '';
			if (id && !meters.has(id)) rows.push({ key, label: intoMeterLabel(id), orphan: true });
		}
		// A pots-only host lists only what it authors, so the picked row stays listed while it is
		// picked: clearing its last field must not move the panel (and a pending head draft) elsewhere.
		if (potsOnly && flightPick && !rows.some((row) => row.key === flightPick)) {
			const id = flightPick.slice(FLIGHT_METER_PREFIX.length);
			rows.push({ key: flightPick, label: intoMeterLabel(id), orphan: true });
		}
		return rows;
	});

	let flightPick = $state<string | null>(null);
	/** The picked flight; before a pick, the first a host has (a pots-only host has no `toTotal`). */
	const flightKey = $derived(flightPick ?? (potsOnly ? 'toMeter' : 'toTotal'));
	/** A head whose kind needs an asset that is not picked yet — held here until it is complete,
	 *  because the normalizer drops an incomplete head and the choice would vanish. */
	let flightHeadDraft = $state<FlightHead | null>(null);
	let flightHeadAnimations = $state<string[]>([]);

	const flightOwn = $derived<FlightStyle>(doc.flights?.[flightKey] ?? {});
	const flightResolved = $derived(resolveFlightStyle(doc.flights, flightKey));
	/** What each field falls back to when this kind leaves it unset (the family, then coded). */
	const flightInherited = $derived.by(() => {
		const rest = { ...doc.flights };
		delete rest[flightKey];
		return resolveFlightStyle(rest, flightKey);
	});
	const flightHead = $derived<FlightHead | undefined>(flightHeadDraft ?? flightOwn.head);
	const flightInheritLabel = $derived(
		flightKey.startsWith(FLIGHT_METER_PREFIX) && doc.flights?.toMeter ? toMeterLabel : 'coded',
	);

	/** The pots overlay token a meter flight carries — it IS the head in the game, whatever head the
	 *  style picks. `toMeter` (every meter) shows the first token. */
	const flightToken = $derived.by(() => {
		if (!flightKey.startsWith('toMeter')) return undefined;
		const meter = flightKey.startsWith(FLIGHT_METER_PREFIX)
			? flightKey.slice(FLIGHT_METER_PREFIX.length)
			: undefined;
		return Object.entries(data.tokenPots).find(([, pots]) => !meter || pots.includes(meter))?.[0];
	});
	/** The token's art as it flies: its `flyToMeter` binding, else what that state falls back to. */
	const flightTokenCell = $derived(
		flightToken
			? (effectiveCell(doc, data.defaults, flightToken, 'flyToMeter').cell ??
					effectiveCell(doc, data.defaults, flightToken, 'static').cell)
			: undefined,
	);

	/** This kind collects money, so its amount can fly with the head — or it carries the field
	 *  already, and must stay clearable. */
	const flightAmountOffered = $derived(
		(FLIGHT_AMOUNT_KINDS as readonly string[]).includes(flightKey) ||
			flightOwn.amount !== undefined,
	);

	/** Why the turn this kind asks for shows nothing on its current head (a draft one too), if it
	 *  does not: the fields stay offered, so the author is told what would make them visible. */
	const flightTurnNote = $derived.by(() => {
		if (flightResolved.headAlign === 'off' && flightResolved.headRotation === 0) return undefined;
		if (flightToken) return undefined;
		const kind = (flightHeadDraft ?? flightResolved.head)?.kind;
		if (kind === 'none') {
			return 'This head is None — only the trail flies. Use “Trail follows the arc” below, or pick a Sprite, Rig or Flipbook head.';
		}
		if (kind === undefined || kind === 'glow') {
			return 'The glow is round, so turning it shows nothing. Pick a Sprite, Rig or Flipbook head to see it follow the curve.';
		}
		return undefined;
	});

	function selectFlight(key: string): void {
		flightPick = key;
		flightHeadDraft = null;
		flightHeadAnimations = [];
	}

	function patchFlight(edit: (style: FlightStyle) => void): void {
		const next = $state.snapshot(flightOwn) as FlightStyle;
		edit(next);
		doc = setFlightStyle(doc, flightKey, next);
	}

	function resetFlight(): void {
		flightHeadDraft = null;
		doc = setFlightStyle(doc, flightKey, undefined);
	}

	/** Writes a complete head to the doc; holds an incomplete one as the draft. */
	function setFlightHead(head: FlightHead | undefined): void {
		const valid = head ? normalizeFlightHead(head) : undefined;
		if (head && !valid) {
			flightHeadDraft = head;
			return;
		}
		flightHeadDraft = null;
		patchFlight((style) => {
			if (valid) style.head = valid;
			else delete style.head;
		});
	}

	function pickFlightHeadKind(kind: FlightHeadKind | 'coded'): void {
		flightHeadAnimations = [];
		if (kind === 'coded') {
			setFlightHead(undefined);
			return;
		}
		const current = flightHead ? ($state.snapshot(flightHead) as FlightHead) : undefined;
		setFlightHead({ kind, scale: current?.scale, tint: current?.tint });
	}

	function patchFlightHead(fields: Partial<FlightHead>): void {
		if (!flightHead) return;
		setFlightHead({ ...($state.snapshot(flightHead) as FlightHead), ...fields });
	}

	const numberOrUndefined = (value: string): number | undefined => {
		const trimmed = value.trim();
		if (!trimmed) return undefined;
		const n = Number(trimmed);
		return Number.isFinite(n) ? n : undefined;
	};

	function setFlightNumber(
		field:
			| 'speed'
			| 'minMs'
			| 'maxMs'
			| 'stagger'
			| 'size'
			| 'trailRotation'
			| 'headRotation'
			| 'depth'
			| 'slowdown',
		value: number | undefined,
	): void {
		patchFlight((style) => {
			if (value === undefined) delete style[field];
			else style[field] = value;
		});
	}

	/** Board units in one cell (`SYMBOL_SIZE`). The doc stores speed in board units per ms; the
	 *  page shows cells per second, which an author can picture. */
	const FLIGHT_CELL = 120;
	const cellsPerSecond = (speed: number): number =>
		Math.round(((speed * 1000) / FLIGHT_CELL) * 100) / 100;

	function setFlightPathNumber(field: 'arc' | 'bend' | 'padding', value: string): void {
		patchFlight((style) => {
			const n = numberOrUndefined(value);
			const path = { ...style.path };
			if (n === undefined) delete path[field];
			else path[field] = n;
			style.path = path;
		});
	}

	function setFlightPathFlag(field: 'overRoute' | 'avoid', value: string): void {
		patchFlight((style) => {
			const path = { ...style.path };
			if (value === 'on') path[field] = true;
			else if (value === 'off') path[field] = false;
			else delete path[field];
			style.path = path;
		});
	}

	function setFlightTrailAlign(value: string): void {
		patchFlight((style) => {
			if (value === 'on') style.trailAlign = true;
			else if (value === 'off') style.trailAlign = false;
			else delete style.trailAlign;
		});
	}

	function setFlightAmount(value: string): void {
		patchFlight((style) => {
			if (value === 'on') style.amount = true;
			else if (value === 'off') style.amount = false;
			else delete style.amount;
		});
	}

	function setFlightHeadAlign(value: string): void {
		patchFlight((style) => {
			if ((FLIGHT_HEAD_ALIGNS as readonly string[]).includes(value)) {
				style.headAlign = value as FlightHeadAlign;
			} else delete style.headAlign;
		});
	}

	function setFlightEase(value: string): void {
		patchFlight((style) => {
			if ((FLIGHT_EASES as readonly string[]).includes(value)) style.ease = value as FlightEase;
			else delete style.ease;
		});
	}

	const FLIGHT_TRAIL_OFF = '__off';
	const flightTrailValue = $derived(
		flightOwn.trail ? ('off' in flightOwn.trail ? FLIGHT_TRAIL_OFF : flightOwn.trail.effectId) : '',
	);
	function setFlightTrail(value: string): void {
		patchFlight((style) => {
			if (value === FLIGHT_TRAIL_OFF) style.trail = { off: true };
			else if (value) style.trail = { effectId: value };
			else delete style.trail;
		});
	}
	function setFlightArrival(value: string): void {
		patchFlight((style) => {
			if (value) style.arrival = { effectId: value };
			else delete style.arrival;
		});
	}

	const flagValue = (flag: boolean | undefined): string =>
		flag === undefined ? '' : flag ? 'on' : 'off';
	const effectName = (id: string): string => effects.find((e) => e.id === id)?.name ?? id;
	const trailLabel = (style: { trail?: FlightStyle['trail'] }): string =>
		!style.trail
			? 'coded gold glow'
			: 'off' in style.trail
				? 'no trail'
				: effectName(style.trail.effectId);

	/** A short chip label for an authored Book-VFX layer. */
	function bookVfxLabel(layer: BookVfxLayer): string {
		switch (layer.kind) {
			case 'spine':
				return `${displayKey({ type: 'spine', assetKey: layer.assetKey ?? '' })}${
					layer.animationName ? ` · ${layer.animationName}` : ''
				}`;
			case 'flipbook':
				return clipLabel(layer.clipId);
			case 'fx':
				return effects.find((e) => e.id === layer.effectId)?.name ?? layer.effectId ?? 'no effect';
			default:
				return layer.assetKey ?? 'unset';
		}
	}

	let bookVfxEditing = $state<BookVfxSlot | null>(null);
	let bookVfxDraft = $state<BookVfxLayer | null>(null);
	let bookVfxAnimations = $state<string[]>([]);

	function openBookVfx(slot: BookVfxSlot): void {
		// `$state.snapshot` (NOT `structuredClone`) — `doc.bookVfx` is a `$state` proxy (same trap as
		// `openCell`/`openHighlight`/`openGlow`).
		const existing = doc.bookVfx?.[slot];
		bookVfxDraft = existing ? ($state.snapshot(existing) as BookVfxLayer) : { kind: 'sprite' };
		bookVfxAnimations = [];
		bookVfxEditing = slot;
	}

	function closeBookVfx(): void {
		bookVfxEditing = null;
		bookVfxDraft = null;
		bookVfxAnimations = [];
	}

	/** Switch the draft's kind, dropping every field the new kind doesn't use (keeping the optional
	 *  size/offset hints) so a stale `animationName`/`clipId`/`effectId` can't 400 the save. */
	function setBookVfxKind(kind: BookVfxKind): void {
		if (!bookVfxDraft || bookVfxDraft.kind === kind) return;
		bookVfxDraft = { kind, sizeRatios: bookVfxDraft.sizeRatios, offset: bookVfxDraft.offset };
		bookVfxAnimations = [];
	}

	/** Bind the draft to a clip: the clip supplies both `clipId` and its primary sheet `assetKey`. */
	function setBookVfxClip(clipId: string): void {
		if (!bookVfxDraft) return;
		const clip = clipsById.get(clipId);
		bookVfxDraft.clipId = clipId || undefined;
		bookVfxDraft.assetKey = clip?.assetKey ?? undefined;
	}

	/** A draft is bindable once it has the field its kind requires (mirrors the server `.refine()`). */
	const bookVfxBindable = $derived.by(() => {
		const l = bookVfxDraft;
		if (!l) return false;
		switch (l.kind) {
			case 'sprite':
				return !!l.assetKey;
			case 'spine':
				return !!l.assetKey && !!l.animationName;
			case 'flipbook':
				return !!l.clipId;
			case 'fx':
				return !!l.effectId;
			default:
				return false;
		}
	});

	/** Rebuild the layer field-by-field (a whitelist, like `applyDraft`): only the kind's own fields
	 *  plus the optional size/offset hints reach the saved doc. Shares `reduceLayer` with the cell's
	 *  own layers — same object, same rules. */
	function applyBookVfx(): void {
		if (!bookVfxEditing || !bookVfxDraft || !bookVfxBindable) return;
		doc = setBookVfxLayer(doc, bookVfxEditing, reduceLayer(bookVfxDraft));
		closeBookVfx();
	}

	function resetBookVfx(slot: BookVfxSlot): void {
		doc = clearBookVfxLayer(doc, slot);
		if (bookVfxEditing === slot) closeBookVfx();
	}

	/** Set one axis of the draft's optional × cell size hint. Blank ⇒ clear (falls back to unset). */
	function setBookVfxSize(axis: 'width' | 'height', value: string): void {
		if (!bookVfxDraft) return;
		const cur = bookVfxDraft.sizeRatios ?? { width: 0, height: 0 };
		const next = { ...cur, [axis]: value === '' ? 0 : Number(value) };
		bookVfxDraft.sizeRatios = next.width || next.height ? next : undefined;
	}

	/** Set one axis of the draft's optional × cell offset hint. Blank/zero both ⇒ clear. */
	function setBookVfxOffset(axis: 'x' | 'y', value: string): void {
		if (!bookVfxDraft) return;
		const cur = bookVfxDraft.offset ?? { x: 0, y: 0 };
		const next = { ...cur, [axis]: value === '' ? 0 : Number(value) };
		bookVfxDraft.offset = next.x || next.y ? next : undefined;
	}

	// ── Explosion → intro transition (emerge boards only) ──────────────────────
	// One project-global layer the game mounts at every exploding seat under the `emerge` swap
	// style, `delayMs` after the pop fires, so the explosion's end and the intro's start overlap
	// instead of cutting. The Book-VFX pickers minus Sprite (a transition has a duration), plus the
	// delay. Sparse: unset writes nothing, and a zero delay is left OUT — the server prunes it, and
	// the dirty signature must agree. The section shows for a project that emerges — the gate is
	// resolved server-side (`data.reelBehaviour.emerge`), the way the `Intro` column's is — and
	// for one that still carries a saved transition from when it did, because that binding still
	// ships and a setting that ships must never be invisible in the tool.
	let transitionEditing = $state(false);
	let transitionDraft = $state<SymbolTransition | null>(null);
	let transitionAnimations = $state<string[]>([]);

	function openTransition(): void {
		// `$state.snapshot` (NOT `structuredClone`) — `doc.transition` is a `$state` proxy (same trap
		// as `openCell`/`openHighlight`/`openGlow`/`openBookVfx`).
		const existing = doc.transition;
		transitionDraft = existing
			? ($state.snapshot(existing) as SymbolTransition)
			: { kind: 'spine' };
		transitionAnimations = [];
		transitionEditing = true;
	}

	function closeTransition(): void {
		transitionEditing = false;
		transitionDraft = null;
		transitionAnimations = [];
	}

	/** Switch the draft's kind, dropping every field the new kind doesn't use (keeping the delay) so
	 *  a stale `animationName`/`clipId`/`effectId` can't 400 the save. */
	function setTransitionKind(kind: TransitionKind): void {
		if (!transitionDraft || transitionDraft.kind === kind) return;
		transitionDraft = { kind, delayMs: transitionDraft.delayMs };
		transitionAnimations = [];
	}

	/** Bind the draft to a clip: the clip supplies both `clipId` and its primary sheet `assetKey`. */
	function setTransitionClip(clipId: string): void {
		if (!transitionDraft) return;
		const clip = clipsById.get(clipId);
		transitionDraft.clipId = clipId || undefined;
		transitionDraft.assetKey = clip?.assetKey ?? undefined;
	}

	/** Blank, zero, or not a number ⇒ no delay (absent) — what the server persists for "none". */
	function setTransitionDelay(value: string): void {
		if (!transitionDraft) return;
		const ms = Math.floor(Number(value));
		transitionDraft.delayMs = Number.isFinite(ms) && ms > 0 ? ms : undefined;
	}

	/** A draft is bindable once it has the field its kind requires (mirrors the server `.refine()`). */
	const transitionBindable = $derived.by(() => {
		const t = transitionDraft;
		if (!t) return false;
		switch (t.kind) {
			case 'spine':
				return !!t.assetKey && !!t.animationName;
			case 'flipbook':
				return !!t.clipId;
			case 'fx':
				return !!t.effectId;
			default:
				return false;
		}
	});

	/** Rebuild field-by-field (a whitelist, like `applyBookVfx`): only the kind's own fields plus a
	 *  non-zero delay reach the saved doc. */
	function applyTransition(): void {
		if (!transitionDraft || !transitionBindable) return;
		const t = transitionDraft;
		const transition: SymbolTransition = { kind: t.kind };
		if (t.kind === 'spine') {
			transition.assetKey = t.assetKey;
			transition.animationName = t.animationName;
		} else if (t.kind === 'flipbook') {
			transition.clipId = t.clipId;
			if (t.assetKey) transition.assetKey = t.assetKey;
		} else {
			transition.effectId = t.effectId;
		}
		if (t.delayMs && t.delayMs > 0) transition.delayMs = Math.floor(t.delayMs);
		doc = setTransition(doc, transition);
		closeTransition();
	}

	function resetTransition(): void {
		doc = clearTransition(doc);
		closeTransition();
	}

	// ── Win-line overlay: the LINE and the AMOUNT TEXT, two independent sections ──
	// Pure config, no asset. The traced line and the stamped amount each own their switch, so a
	// project can stamp the amount with no line under it (or draw the line and say nothing). The
	// text's switch DEFAULTS to the line's — exactly what the single toggle these replaced meant —
	// so an existing project reads unchanged until the author touches the text section. Every style
	// field falls through to the coded defaults below when unset, keeping the doc sparse.
	const winLineOn = $derived(winLineEnabled(doc));
	const winTextOn = $derived(winLineTextEnabled(doc));
	const winTextPlacement = $derived(winLineTextPlacement(doc));

	// The game's coded win-line defaults (mirror Book of Borut's WinLine.svelte). Shown as
	// the input values when the author hasn't overridden a field.
	const WL_DEFAULTS = {
		color: '#ffcc00',
		width: 0.03,
		glow: false,
		glowColor: '#ffcc00',
		animated: false,
		speed: 1,
		fullPayline: false,
		fullPaylineColor: '#4a90d9',
		useConfigColor: true,
		allAtOnce: false,
		allAtOnceDelay: 0.12,
		font: 'gold',
		size: 0.5,
		textColor: '#ffffff',
		countUp: false,
		countUpDuration: 0.6,
		cueBigWin: false,
		fadeIn: false,
		fadeInDuration: 0.3,
	} as const;

	// Engine builtin bitmap fonts (declared in each game's Game.svelte, not in the R2
	// catalog) unioned with the project's Font-Maker fonts for the text font dropdown.
	const BUILTIN_FONTS = ['gold', 'goldblur', 'silver', 'purple'];
	const fontOptions = $derived.by(() => {
		const names = new Set(BUILTIN_FONTS);
		for (const f of data.fonts) names.add(f.name);
		return [...names];
	});

	// ── Coin value label ───────────────────────────────────────────────────────
	// How a coin prints its value or jackpot tier on itself. Shown for a kind with coin symbols
	// (`kindCapabilities().coinSymbols`), for any project whose config gives a symbol a coin role (a
	// coin overlay's coins print their value without a respin mode) — or wherever a label is already
	// authored, so a project whose kind changed can still see and clear what it ships.
	const coinLabelShown = $derived(
		caps.coinSymbols || data.coinLabelSymbols.length > 0 || !!doc.coinLabel,
	);
	const cl = $derived(doc.coinLabel ?? {});
	// Whose placement the sliders edit: every coin's (undefined) or one symbol's own, over it. The
	// symbols offered are the config's coin-role ones, plus any already placed so it can be reset.
	let clPlaceSymbol = $state<string | undefined>(undefined);
	const clPlaceSymbols = $derived([
		...new Set([...data.coinLabelSymbols, ...Object.keys(cl.symbols ?? {})]),
	]);
	const clOwnPlacement = $derived(
		clPlaceSymbol === undefined ? undefined : cl.symbols?.[clPlaceSymbol]?.placement,
	);
	const clPlacement = $derived({ ...cl.placement, ...clOwnPlacement });
	// The jackpot tiers listed are the respin mode being edited's: the primary first, a picker when
	// the project declares several. A label is keyed by tier name, so modes sharing a tier share it.
	let clModeId = $state<string | undefined>(undefined);
	const clMode = $derived(
		data.respinModes.find((mode) => mode.id === clModeId) ?? data.respinModes[0],
	);
	const clTiers = $derived(coinLabelTiers(clMode?.jackpotTiers ?? []));
	const CL_POPS = [
		{ key: 'landPop', label: 'Pop as the coin sticks', on: false },
		{ key: 'boostPop', label: 'Pop when a count lands', on: false },
		{ key: 'hitPop', label: 'Pop as an enhancement hit shows (×N / +$X)', on: true },
	] as const;
	const CL_AXES = [
		{ key: 'x', label: 'Offset X' },
		{ key: 'y', label: 'Offset Y' },
	] as const;

	/** Edit a COPY of the label and hand it to `setCoinLabel`, which prunes it the way the server
	 *  will — so a field dragged back to its default leaves no key behind. */
	function patchCoinLabel(mutate: (draft: CoinLabelConfig) => void): void {
		const draft: CoinLabelConfig = $state.snapshot(doc.coinLabel) ?? {};
		mutate(draft);
		doc = setCoinLabel(doc, draft);
	}
	function patchCoinLabelStyle(patch: NonNullable<CoinLabelConfig['style']>): void {
		patchCoinLabel((d) => (d.style = { ...d.style, ...patch }));
	}
	/** Set placement fields on the target the picker names: every coin's, or one symbol's own. */
	function patchCoinLabelPlacement(patch: NonNullable<CoinLabelConfig['placement']>): void {
		const symbol = clPlaceSymbol;
		patchCoinLabel((d) => {
			if (symbol === undefined) {
				d.placement = { ...d.placement, ...patch };
				return;
			}
			const own = d.symbols?.[symbol]?.placement;
			d.symbols = { ...d.symbols, [symbol]: { placement: { ...own, ...patch } } };
		});
	}
	function resetCoinLabelSymbolPlacement(symbol: string): void {
		patchCoinLabel((d) => {
			const { [symbol]: _dropped, ...rest } = d.symbols ?? {};
			d.symbols = rest;
		});
	}
	function patchCoinLabelTier(
		tier: string,
		patch: { text?: string; style?: NonNullable<CoinLabelConfig['style']> },
	): void {
		patchCoinLabel((d) => {
			const entry = d.jackpots?.[tier] ?? {};
			d.jackpots = {
				...d.jackpots,
				[tier]: {
					...entry,
					...(patch.text !== undefined ? { text: patch.text } : {}),
					...(patch.style ? { style: { ...entry.style, ...patch.style } } : {}),
				},
			};
		});
	}
	function patchCoinLabelPop(
		key: 'landPop' | 'boostPop' | 'hitPop',
		patch: { enabled?: boolean; scale?: number; ms?: number },
	): void {
		patchCoinLabel((d) => {
			d.animation = { ...d.animation, [key]: { ...d.animation?.[key], ...patch } };
		});
	}

	const wlLine = $derived(doc.winLine?.line ?? {});
	const wlText = $derived(doc.winLine?.text ?? {});

	function patchWinLineLine(patch: Partial<NonNullable<SymbolsDoc['winLine']>['line']>): void {
		doc = setWinLineLine(doc, patch ?? {});
	}
	function patchWinLineText(patch: Partial<NonNullable<SymbolsDoc['winLine']>['text']>): void {
		doc = setWinLineText(doc, patch ?? {});
	}

	function toggleWinLine(enabled: boolean): void {
		doc = setWinLineEnabled(doc, enabled);
	}

	function toggleWinLineText(enabled: boolean): void {
		doc = setWinLineTextEnabled(doc, enabled);
	}

	// ── Payline style (the styled win line: hot core, additive glow, tail fade, tip, trail) ──────
	// Every field sparse and pruned by `engine-layout` `pruneWinLineStyle` (through `setWinLineLine`),
	// the same prune the server saves with. A tip needs its kind's asset before it exists: a kind
	// picked with no asset yet is held here as a draft, like a flight head, and applied once picked.
	let tipDraft = $state<WinLineTip | null>(null);
	const wlTip = $derived<WinLineTip | undefined>(tipDraft ?? wlLine.tip);
	const wlTaperAlpha = $derived(wlLine.taper?.alpha ?? 1);
	const wlTaperWidth = $derived(wlLine.taper?.width ?? 1);
	const wlTrailFx = $derived(wlLine.trailFx ?? []);
	const wlAnimated = $derived(wlLine.animated ?? WL_DEFAULTS.animated);
	/** The line the Payline style preview draws: the doc's, resolved as the game resolves it, with
	 *  a tip still waiting for its asset drawn as no tip. */
	const wlPreviewLine = $derived(resolvePreviewLine($state.snapshot(wlLine), winLineOn));

	function setWinLineTip(tip: WinLineTip | undefined): void {
		const valid = tip ? normalizeWinLineTip(tip) : undefined;
		if (tip && !valid) {
			tipDraft = tip;
			return;
		}
		tipDraft = null;
		patchWinLineLine({ tip: valid });
	}

	function pickWinLineTipKind(kind: WinLineTipKind | ''): void {
		if (!kind) return setWinLineTip(undefined);
		const current = wlTip ? ($state.snapshot(wlTip) as WinLineTip) : undefined;
		setWinLineTip({
			kind,
			scale: current?.scale,
			rotateWithLine: current?.rotateWithLine,
			blend: current?.blend,
			atEnd: current?.atEnd,
			endEffectId: current?.endEffectId,
		});
	}

	function patchWinLineTip(fields: Partial<WinLineTip>): void {
		if (!wlTip) return;
		setWinLineTip({ ...($state.snapshot(wlTip) as WinLineTip), ...fields });
	}

	// Every sound picker on this page offers the engine's own sounds PLUS this project's uploads
	// (`data.soundNames`, the one-shots of `soundOptionsFor`).
	const WL_SOUNDS = [
		{
			key: 'drawSound',
			label: 'While it draws',
			tip: 'Plays once as an animated line starts drawing — a whoosh. Every line plays its own when all win lines show at once. A skipped round draws the line at once and plays none, and the resting win cycle replays the line silently.',
		},
		{
			key: 'endSound',
			label: 'When it lands',
			tip: 'Plays once as the line is drawn complete — an impact. A skipped round plays none, nor does a line cleared before it finished drawing or a resting win-cycle replay.',
		},
	] as const;

	function setWinLineTaper(key: 'alpha' | 'width', value: number): void {
		patchWinLineLine({ taper: { ...(wlLine.taper ?? {}), [key]: value } });
	}

	function setWinLineTrailFx(ids: string[]): void {
		patchWinLineLine({ trailFx: ids });
	}

	function resetWinLinePaylineStyle(): void {
		tipDraft = null;
		patchWinLineLine({
			coreColor: undefined,
			blend: undefined,
			taper: undefined,
			tip: undefined,
			trailFx: undefined,
			drawSound: undefined,
			endSound: undefined,
		});
	}

	// ── Stacked pictures (master toggle + per-symbol tall art + height) ────────
	// The master toggle shows this block AND gates whether the stacked config bakes; the block is where
	// ALL stacked config lives now (which symbols, how tall, the tall picture). Sparse like the win-line
	// switch: ON persists `{ enabled: true }`, OFF drops the flag while PRESERVING authored symbols.
	function toggleStackedPictures(enabled: boolean): void {
		doc = setStackedPicturesEnabled(doc, enabled);
	}

	// Global "full-height only" flag: sparse — persist `true`, drop the key when off. Reassign `doc`
	// via the setter (like every sibling stacked control) so the change is tracked by `docSignature`
	// and survives `withStackedPictures`; an in-place mutation would leave Save disabled and get
	// stripped by the next stacked edit.
	function toggleStackedFullHeightOnly(value: boolean): void {
		doc = setStackedFullHeightOnly(doc, value);
	}

	// Global "edge cut-offs" flag: sparse, tracked via the setter like every sibling stacked control.
	// Independent of full-height only — a partial stack at the top/bottom edge renders a cut-off picture.
	function toggleStackedEdgeCutoffs(value: boolean): void {
		doc = setStackedEdgeCutoffs(doc, value);
	}

	/** Seed a stacked symbol's tall art from the symbol's effective binding, so the picker opens on the
	 *  real symbol instead of a blank cell — and, crucially, so the entry is never created assetless (the
	 *  schema's `art.assetKey` is required; a blank one would 400 the save). The state ORDER is the slot's:
	 *  the resting picture prefers the still `static`, the win picture prefers the animated `win`, so each
	 *  slot opens on the binding it is most likely to want. */
	function seedStackedArt(symbol: string, slot: StackedArtSlot = 'art'): SymbolCell {
		const order: SymbolState[] =
			slot === 'winArt'
				? (['win', 'static', 'land', 'spin'] as SymbolState[])
				: (['static', 'win', 'land', 'spin'] as SymbolState[]);
		for (const state of order) {
			const eff = effectiveCell(doc, data.defaults, symbol, state);
			if (eff.cell?.assetKey) {
				const c = $state.snapshot(eff.cell) as SymbolCell;
				const art: SymbolCell = { type: c.type, assetKey: c.assetKey };
				if (c.animationName) art.animationName = c.animationName;
				if (c.clipId) art.clipId = c.clipId;
				return art;
			}
		}
		return { type: 'sprite', assetKey: '' };
	}

	/** Toggle a symbol in/out of the stacked set (the multi-select). Adding seeds its tall art; removing
	 *  drops it and closes its art editor if open. */
	function toggleStackedSymbol(symbol: string): void {
		if (stackedSet.has(symbol)) {
			doc = removeStackedSymbol(doc, symbol);
			if (stackedEdit?.symbol === symbol) closeStackedArt();
		} else {
			doc = addStackedSymbol(doc, symbol, seedStackedArt(symbol));
		}
	}

	function setStackedHeight(symbol: string, value: string): void {
		doc = setStackedSymbolHeight(doc, symbol, Number(value) || 1);
	}

	// The tall-art editor reuses the SAME side panel + `draft` machinery as a grid cell (a stacked art is
	// just a `SymbolCell`), but Apply writes to the stacked symbol instead of a grid override. `slot` says
	// WHICH of the symbol's two pictures is open — the resting `art` or the winning `winArt` — so one
	// panel serves both.
	let stackedEdit = $state<{ symbol: string; slot: StackedArtSlot } | null>(null);

	function openStackedArt(symbol: string, slot: StackedArtSlot = 'art'): void {
		closeCell(); // a grid cell and the stacked art share the panel — only one is open at a time
		const entry = doc.stackedPictures?.symbols?.find((s) => s.name === symbol);
		const existing = slot === 'winArt' ? entry?.winArt : entry?.art;
		// `$state.snapshot` (NOT `structuredClone`): the doc is a `$state` proxy and clone throws on it
		// (same trap as `openCell`/`openHighlight`).
		draft = existing ? ($state.snapshot(existing) as SymbolCell) : seedStackedArt(symbol, slot);
		draftAnimations = [];
		stackedEdit = { symbol, slot };
	}

	/** Drop a symbol's WIN picture — the stack then keeps showing its resting picture while it pays. */
	function clearStackedWinArt(symbol: string): void {
		doc = clearStackedSymbolWinArt(doc, symbol);
		if (stackedEdit?.symbol === symbol && stackedEdit.slot === 'winArt') closeStackedArt();
	}

	/** The stacked win-beat hold (ms). A blank box drops the key ⇒ the game's coded default. */
	function setStackedWinHold(value: string): void {
		const trimmed = value.trim();
		doc = setStackedWinHoldMs(doc, trimmed === '' ? undefined : Number(trimmed));
	}

	function closeStackedArt(): void {
		stackedEdit = null;
		draft = null;
		draftAnimations = [];
	}

	function applyStackedArt(): void {
		if (!stackedEdit || !draft || !draftBindable) return;
		// Rebuilt field-by-field (a whitelist, like `applyDraft`): only the kind's own fields, and never
		// a per-cell `sizeRatios` — stacked art is sized by `height` (cells), not a ratio.
		const art: SymbolCell = { type: draft.type, assetKey: draft.assetKey };
		if (draft.type === 'spine' && draft.animationName) art.animationName = draft.animationName;
		if (draft.type === 'flipbook' && draft.clipId) art.clipId = draft.clipId;
		doc = setStackedSymbolArt(doc, stackedEdit.symbol, art, stackedEdit.slot);
		closeStackedArt();
	}

	// ── Winning-symbol replay (the game's win-symbol cycle) ───────────────────
	// Its OWN section, not part of the win-line block: the replay re-animates the winning
	// symbols only — it never redraws the line or its stamped amount — so it stays available
	// with win lines switched off.
	const wcOn = $derived(winCycleEnabled(doc));
	const wcDelay = $derived(doc.winCycle?.delay ?? WIN_CYCLE_DELAY_DEFAULT);
	const wcShowLine = $derived(winCycleShowLine(doc));
	const wcShowText = $derived(winCycleShowText(doc));
	const wcShowMessage = $derived(winCycleShowMessage(doc));
	const wcDim = $derived(winCycleDimNonWinning(doc));
	const wcHold = $derived(winCycleHoldAfterBigWin(doc));
	const wcSpinHold = $derived(winCycleSpinButtonHold(doc));
	// "Winning symbols explode" — its OWN section, not a `winCycle` field: the pop belongs to the
	// round's win presentation, while `winCycle` is what happens on the resting board afterwards.
	const weOn = $derived(winExplodeEnabled(doc));
	// The authored ceiling on ONE win/explosion beat. `null` — a blank box — is a real state, not a
	// default standing in for one: unset means the authored animation keeps setting the pace.
	const wbMaxMs = $derived(winBeatMaxMs(doc));
	// "Let the next spin start as soon as the symbols are back" — the emerge arrival stops gating the
	// round. Sibling of the ceiling above, not the same knob: that one SHORTENS a beat, this one
	// leaves the beat alone and stops waiting on it.
	const arOn = $derived(arrivalReleaseEnabled(doc));
	// "Play Land as each cell stops" — offered wherever there is a respin board, or once authored so
	// a project that lost its Hold and Win mode can still turn it off.
	const rlOn = $derived(respinLandOnStopEnabled(doc));
	const respinLandShown = $derived(caps.holdAndWin || rlOn);

	/** The win-beat ceiling (ms). A blank box clears it. Committed on CHANGE rather than on every
	 *  keystroke, because the setter clamps into the range the server accepts and a mid-typing clamp
	 *  would rewrite "5" to "50" under the cursor on the way to 500. */
	function setWinBeatMax(value: string): void {
		const trimmed = value.trim();
		doc = setWinBeatMaxMs(doc, trimmed === '' ? null : Number(trimmed));
	}

	function resetWinLineStyle(): void {
		tipDraft = null;
		doc = clearWinLineLineStyle(doc);
	}

	function resetWinTextStyle(): void {
		doc = clearWinLineTextStyle(doc);
	}

	// ── Reel anticipation (the escalating tease mode's presentation FX) ────────
	// A game-level panel (not per-symbol): ONE FX column per configured BIG-win tier (`/config`), keyed
	// by the tier's alias, the client-computed anticipation mode plays as the reachable win climbs. The
	// editable twin of the engine's coded `codedTierFx` ramp; every field falls through to the ramp
	// default for that tier's rank when unset, so the doc stays sparse and an un-authored project is
	// byte-identical. The mode itself is turned on/off from Flow — this only styles it. The columns
	// mirror the config big tiers, so they grow/shrink with `/config` (a note shows when there are none).
	const bigTiers = $derived(data.bigTiers);
	const anticipationOverridden = $derived(!!doc.anticipation);

	/** The overlay rig bundles the author can swap in — the same R2 rig list the highlight /
	 *  board-glow pickers use. Empty picks the coded `anticipation` rig. */
	const anticipationRigBundles = $derived(rigBundles);

	/** The animation names of the RESOLVED overlay rig — the coded `anticipation` rig's built-in
	 *  meta (`builtinRigMeta`, a pure static read, NO WebGL context: an always-mounted preview would
	 *  fight the page's other previews for the browser's ~16-context cap and lose). A swapped R2 `spineKey`
	 *  isn't in the builtin meta, so it resolves to `[]` ⇒ the field falls back to a free-text base input
	 *  (the swapped rig's animation names are author-known). */
	const anticipationRigKey = $derived(doc.anticipation?.spineKey || 'anticipation');
	const anticipationAnimations = $derived(builtinRigMeta(anticipationRigKey)?.animations ?? []);
	/** The COMPLETE animation SETS the resolved rig exposes — a base whose `_intro`/`_loop`/`_out` all
	 *  exist (the engine chains all three). The unnumbered `anticipation` base is KEPT and listed
	 *  explicitly (it sorts first) — selecting it clears the override (= the coded default), so the author
	 *  can pick it by name instead of guessing it hides behind a "Default" label. Empty (rig not
	 *  enumerated) ⇒ the field falls back to a free-text base input. */
	const anticipationSets = $derived.by(() => {
		const names = new Set(anticipationAnimations);
		const bases = new Set<string>();
		for (const name of anticipationAnimations) {
			if (!name.endsWith('_intro')) continue;
			const base = name.slice(0, -'_intro'.length);
			if (names.has(`${base}_loop`) && names.has(`${base}_out`)) bases.add(base);
		}
		return [...bases].sort();
	});

	function patchAnticipationTier(tier: AnticipationTier, patch: Partial<AnticipationTierFx>): void {
		doc = setAnticipationTierFx(doc, tier, patch);
	}

	function setAnticipationRig(key: string): void {
		doc = setAnticipationRigKey(doc, key || undefined);
	}

	function setAnticipationAnimation(base: string): void {
		doc = setAnticipationAnimationSet(doc, base || undefined);
	}

	function setAnticipationOverlaySize(axis: 'width' | 'height', raw: string): void {
		const n = parseFloat(raw);
		doc = setAnticipationOverlayCells(doc, axis, Number.isFinite(n) && n > 0 ? n : undefined);
	}

	function resetAnticipation(): void {
		doc = clearAnticipation(doc);
	}

	/** Rename a symbol for the PLAYER (the id never changes — bindings, book events and every
	 *  other tool keep referring to `H1`). Feeds Invisible Win Text's `{symbolName}`. */
	function setName(symbol: string, form: 'singular' | 'plural', value: string): void {
		doc = setSymbolName(doc, symbol, form, value);
	}
</script>

<!-- At-a-glance thumbnail of ONE authored layer — a Book-VFX slot or the explosion transition, which
     is structurally a layer without the sprite kind. -->
{#snippet layerThumb(layer: BookVfxLayer, size: number)}
	{#if layer.kind === 'sprite' && layer.assetKey}
		<SymbolSpritePreview frame={layer.assetKey} index={spriteIndex} {size} />
	{:else if layer.kind === 'spine' && layer.assetKey}
		<SymbolRigPreview
			assetKey={layer.assetKey}
			animationName={layer.animationName}
			{size}
			{reloadToken}
		/>
	{:else if layer.kind === 'flipbook' && layer.clipId}
		{@const frame = clipFirstFrame(layer.clipId)}
		{#if frame}<SymbolSpritePreview {frame} index={spriteIndex} {size} />{/if}
	{:else if layer.kind === 'fx' && layer.effectId}
		<SymbolFxPreview effectId={layer.effectId} {size} />
	{/if}
{/snippet}

<!-- Repeat-or-hold for one symbol state. Shared by the rig and flipbook editors because the
     question is about the STATE, not about which renderer draws it — a sprite cell is a single
     frame and has nothing to repeat, so it is the one kind that never shows this. -->
{#snippet loopToggle()}
	{#if draft}
		<div class="field">
			<span class="label">Playback</span>
			<label class="loop-toggle">
				<input
					type="checkbox"
					checked={draft.loop !== false}
					onchange={(e) => {
						// Sparse by design: looping is the default, so ticking it ON clears the field
						// rather than writing `true`.
						if (draft) draft.loop = e.currentTarget.checked ? undefined : false;
					}}
				/>
				<span>Loop</span>
			</label>
			<InfoTip alignEnd>
				{draft.loop === false
					? 'Plays once, then holds on its last frame.'
					: 'Repeats for as long as the symbol is in this state.'}
			</InfoTip>
		</div>
	{/if}
{/snippet}

<!-- PER-STATE playback overrides for a flipbook cell — the same block a placed clip carries in
     the Scene Editor. They exist so one authored clip can serve several states: a symbol that
     assembles on `land` and comes apart on `explosion` is ONE animation walked forwards and then
     backwards. Saying that with a second clip forks the frame list, and with it the referential
     integrity a clip exists to hold — a renamed region would then need repairing in both.

     Every control is SPARSE and names what it inherits: absent means "whatever the clip says",
     which is what keeps a clip re-authored in /flipbook moving every binding that never
     overrode it. -->
{#snippet clipPlayback(own: ClipRow | undefined)}
	{#if draft}
		{@const ownDir = own?.direction ?? 'forward'}
		{@const ownFlipX = own?.flipX === true}
		{@const ownFlipY = own?.flipY === true}
		<div class="field">
			<span class="label">Walk</span>
			<select
				value={draft.direction ?? ''}
				onchange={(e) => {
					if (draft)
						draft.direction = (e.currentTarget.value || undefined) as SymbolCell['direction'];
				}}
			>
				<option value="">Clip's own ({DIRECTION_WORD[ownDir]})</option>
				<option value="forward">Forward</option>
				<option value="reverse">Reverse</option>
				<option value="pingpong">Ping-pong</option>
			</select>
			<InfoTip alignEnd>
				{draft.direction === 'reverse'
					? 'Plays the clip’s frames backwards — no second clip, no duplicated art.'
					: draft.direction === 'pingpong'
						? 'Runs to the end and back. One cycle is nearly twice the frame count, and the state waits for the whole bounce.'
						: draft.direction === 'forward'
							? 'Plays in the authored order.'
							: 'Follows the clip. Change it in /flipbook and every state that never overrode it follows.'}
			</InfoTip>
		</div>
		<div class="field">
			<span class="label">Mirror</span>
			<div class="mirror-row">
				<label class="loop-toggle">
					<input
						type="checkbox"
						checked={draft.flipX ?? ownFlipX}
						onchange={(e) => {
							// Sparse, but still able to say NO: an explicit `false` is written only when
							// it differs from the clip's own value, so a state can un-mirror a clip that
							// IS mirrored — which a write-true-or-nothing checkbox could never express.
							if (draft) {
								const next = e.currentTarget.checked;
								draft.flipX = next === ownFlipX ? undefined : next;
							}
						}}
					/>
					<span>Flip X</span>
				</label>
				<label class="loop-toggle">
					<input
						type="checkbox"
						checked={draft.flipY ?? ownFlipY}
						onchange={(e) => {
							if (draft) {
								const next = e.currentTarget.checked;
								draft.flipY = next === ownFlipY ? undefined : next;
							}
						}}
					/>
					<span>Flip Y</span>
				</label>
			</div>
			<InfoTip alignEnd>
				Flips the drawn frames about the cell's centre — a render transform, so it needs no second
				set of art.
			</InfoTip>
		</div>
		<div class="field">
			<span class="label">Speed</span>
			<input
				type="number"
				min="1"
				max="240"
				step="1"
				placeholder={`Clip's own (${own?.fps ?? 24} fps)`}
				value={draft.fps ?? ''}
				oninput={(e) => {
					if (!draft) return;
					const n = Number(e.currentTarget.value);
					draft.fps = e.currentTarget.value.trim() === '' || !(n > 0) ? undefined : n;
				}}
			/>
			<InfoTip alignEnd>Frames per second for this state only. Empty follows the clip.</InfoTip>
		</div>
	{/if}
{/snippet}

<div class="shell">
	<ToolTopBar
		current="symbols"
		tools={data.tools}
		clientKey={data.clientKey}
		projectKey={data.projectKey}
	>
		{#snippet meta()}
			<div class="save-area">
				{#if lease.readOnly}
					<!-- Another author (or your own other tab) holds the edit lease → read-only here.
					     The doc saveState refuses to save (its blockWhen); Take over is always offered. -->
					<PresenceBanner {lease} />
				{:else}
					{#if saveState.status === 'error' || saveState.status === 'conflict'}<span
							class="save-err">{saveState.message}</span
						>{/if}
					{#if !dirty && savedAt}<span class="saved">Saved</span>{/if}
				{/if}
				<button
					class="reload"
					type="button"
					disabled={reloading}
					title="Re-fetch rig bundles + previews from R2 (after re-exporting art)"
					onclick={reloadFromR2}
				>
					{reloading ? 'Reloading…' : '↻ Reload from R2'}
				</button>
				{#if data.projectKey}
					<button
						class="reload"
						type="button"
						title="Browse and restore earlier saved versions of these symbols"
						onclick={() => (historyOpen = true)}
					>
						History…
					</button>
				{/if}
				<button
					class="save"
					type="button"
					disabled={lease.readOnly || !dirty || saveState.busy}
					onclick={() => save()}
				>
					{saveState.busy ? 'Saving…' : dirty ? 'Save' : 'Saved'}
				</button>
			</div>
		{/snippet}
	</ToolTopBar>

	<div class="body" class:has-panel={!!focus}>
		<div class="grid-area">
			<div class="grid-scroll" bind:this={gridScroll}>
				{#if rigAnimWarnings.length}
					<div class="anim-warn">
						<strong>⚠ rig binding with no animation picked</strong> — these cells are on
						<code>(first animation)</code>, and their rig does not make that choice for you. Pick
						one explicitly (or switch the cell to a sprite/flipbook):
						<ul>
							{#each rigAnimWarnings as w (w.symbol + w.bundle)}
								<li>
									<code>{w.symbol}</code> — {w.states.join(', ')}
									<span class="why">
										{#if w.count === 0}
											<code>{w.bundle}</code> has no animations at all, so the cell draws its setup
											pose — a <strong>blank</strong> symbol in-game.
										{:else}
											<code>{w.bundle}</code> has {w.count} animations; the cell plays whichever the export
											listed <strong>first</strong>.
										{/if}
									</span>
								</li>
							{/each}
						</ul>
					</div>
				{/if}
				{#snippet partSwitch(part: SymbolsOffPart, label: string)}
					<label class="switch" class:on={!doc.off?.[part]}>
						<input
							type="checkbox"
							aria-label={`${label} in this game`}
							checked={!doc.off?.[part]}
							onchange={(e) => {
								const on = e.currentTarget.checked;
								doc = setSymbolsPartOff(doc, part, !on);
								if (!on && part === 'highlight') closeHighlight();
								if (!on && part === 'boardGlow') closeGlow();
							}}
						/>
						<span class="track"><span class="knob"></span></span>
						<span class="switch-label">{doc.off?.[part] ? 'Off' : 'On'}</span>
					</label>
				{/snippet}
				<section class="highlight" class:editing={highlightEditing}>
					<div class="hl-head">
						<div class="hl-title">
							<h2>
								Highlight (win frame) <InfoTip>
									A single global rig that loops over winning symbols. Shared by every symbol.
								</InfoTip>
							</h2>
						</div>
						<div class="hl-actions">
							{@render partSwitch('highlight', 'Win frame')}
							{#if !doc.off?.highlight && highlight.overridden}
								<span class="badge">overridden</span>
							{/if}
							{#if doc.off?.highlight}
								<!-- Off: nothing to change until it is back on. -->
							{:else if highlightEditing}
								<button type="button" class="ghost" onclick={closeHighlight}>Cancel</button>
							{:else}
								<button type="button" class="hl-change" onclick={openHighlight}>Change</button>
								{#if highlight.overridden}
									<button type="button" class="ghost" onclick={resetHighlight}>
										Reset to default
									</button>
								{/if}
							{/if}
						</div>
					</div>

					{#if doc.off?.highlight}
						<p class="hl-off">Off — winning symbols get no frame, and none of its art ships.</p>
					{:else}
						<div class="hl-body">
							<div class="hl-current">
								{#if highlight.overridden && highlight.cell}
									<div class="hl-preview">
										<SymbolRigPreview
											assetKey={highlight.cell.assetKey}
											animationName={highlight.cell.animationName}
											size={96}
											{reloadToken}
										/>
									</div>
									<div class="hl-meta">
										<span class="hl-label">Override</span>
										<span class="hl-chip">{displayKey(highlight.cell)}</span>
										{#if highlight.cell.animationName}
											<span class="hl-anim">{highlight.cell.animationName}</span>
										{/if}
										{#if highlight.cell.tintMode === 'winLine'}
											<span class="hl-anim">tint: win-line colour</span>
										{:else if highlight.cell.tintMode === 'fixed'}
											<span class="hl-anim">
												tint:
												<span
													class="hl-swatch"
													style={`background:${highlight.cell.tintColor ?? '#ffffff'}`}
												></span>
												{highlight.cell.tintColor}
											</span>
										{/if}
									</div>
								{:else if defaultFrameBundle}
									<div class="hl-preview">
										<SymbolRigPreview
											assetKey={defaultFrameBundle.key}
											animationName={BUILTIN_FRAME.animationName}
											size={96}
											{reloadToken}
										/>
									</div>
									<div class="hl-meta">
										<span class="hl-label">Default (payframe)</span>
										<span class="hl-chip">{defaultFrameBundle.name}</span>
										<span class="hl-anim">{BUILTIN_FRAME.animationName}</span>
									</div>
								{:else}
									<div class="hl-preview default">
										<span class="hl-default-mark">payframe</span>
									</div>
									<div class="hl-meta">
										<span class="hl-label">Default (payframe)</span>
										<span class="hl-note">
											The coded default ships with the game and still renders in-game; the launcher
											just has no copy to preview. Pick an R2 rig to override it.
										</span>
									</div>
								{/if}
							</div>

							{#if highlightEditing && highlightDraft}
								<div class="hl-editor">
									<div class="field">
										<span class="label">Rig bundle</span>
										<select
											value={highlightDraft.assetKey}
											onchange={(e) => {
												if (!highlightDraft) return;
												highlightDraft.assetKey = e.currentTarget.value;
												highlightDraft.animationName = '';
												highlightAnimations = [];
											}}
										>
											<option value="">Pick a bundle…</option>
											{#each rigBundles as b (b.key)}
												<option value={b.key}>{b.name}</option>
											{/each}
										</select>
									</div>
									{#if highlightDraft.assetKey}
										<div class="field">
											<span class="label">Animation</span>
											{#if highlightAnimations.length}
												<select
													value={highlightDraft.animationName ?? ''}
													onchange={(e) => {
														if (highlightDraft)
															highlightDraft.animationName = e.currentTarget.value;
													}}
												>
													<option value="">(first animation)</option>
													{#each highlightAnimations as anim (anim)}
														<option value={anim}>{anim}</option>
													{/each}
												</select>
											{:else}
												<input
													type="text"
													placeholder="animation name"
													value={highlightDraft.animationName ?? ''}
													oninput={(e) => {
														if (highlightDraft)
															highlightDraft.animationName = e.currentTarget.value;
													}}
												/>
											{/if}
										</div>
										<div class="field">
											<span class="label">Preview</span>
											<div class="hl-preview">
												<SymbolRigPreview
													assetKey={highlightDraft.assetKey}
													animationName={highlightDraft.animationName}
													size={96}
													{reloadToken}
													onAnimations={(names) => (highlightAnimations = names)}
												/>
											</div>
										</div>
										<div class="field">
											<span class="label">Tint</span>
											<select
												value={highlightDraft.tintMode ?? 'none'}
												onchange={(e) =>
													setHighlightTintChoice(e.currentTarget.value as HighlightTintChoice)}
											>
												{#each HIGHLIGHT_TINT_CHOICES as choice (choice.value)}
													<option value={choice.value}>{choice.label}</option>
												{/each}
											</select>
											<InfoTip>
												Multiplies the win frame's colour over the winning symbols. "Win-line
												colour" uses each paying line's colour from the game config; "Fixed colour"
												uses the swatch below.
											</InfoTip>
										</div>
										{#if highlightDraft.tintMode === 'fixed'}
											<div class="field">
												<span class="label">Tint colour</span>
												<ColorField
													value={highlightDraft.tintColor ?? HIGHLIGHT_TINT_DEFAULT_COLOR}
													oninput={(hex) => {
														if (highlightDraft) highlightDraft.tintColor = hex;
													}}
												/>
											</div>
										{/if}
									{/if}
									<button
										type="button"
										class="apply"
										disabled={!highlightDraft.assetKey}
										onclick={applyHighlight}
									>
										Apply highlight
									</button>
								</div>
							{/if}
						</div>
					{/if}
				</section>

				{#if !data.coinBoard || doc.boardGlow}
					<section class="highlight" class:editing={glowEditing}>
						<div class="hl-head">
							<div class="hl-title">
								<h2>
									Free-spin board glow <InfoTip>
										The glow behind the reels during free spins. Swap the art for any R2 rig bundle
										(a Rigger rig included); the game still plays it start → idle → exit.
									</InfoTip>
								</h2>
							</div>
							<div class="hl-actions">
								{@render partSwitch('boardGlow', 'Board glow')}
								{#if !doc.off?.boardGlow && doc.boardGlow}
									<span class="badge">overridden</span>
								{/if}
								{#if doc.off?.boardGlow}
									<!-- Off: nothing to change until it is back on. -->
								{:else if glowEditing}
									<button type="button" class="ghost" onclick={closeGlow}>Cancel</button>
								{:else}
									<button type="button" class="hl-change" onclick={openGlow}>Change</button>
									{#if doc.boardGlow}
										<button type="button" class="ghost" onclick={resetGlow}>Reset to default</button
										>
									{/if}
								{/if}
							</div>
						</div>

						{#if doc.off?.boardGlow}
							<p class="hl-off">
								Off — free spins play with no glow behind the reels, and none of its art ships.
							</p>
						{:else}
							<div class="hl-body">
								<div class="hl-current">
									{#if doc.boardGlow}
										<div class="hl-preview">
											<SymbolRigPreview
												assetKey={doc.boardGlow.assetKey}
												animationName={doc.boardGlow.animations?.idle ??
													doc.boardGlow.animations?.start}
												size={96}
												{reloadToken}
											/>
										</div>
										<div class="hl-meta">
											<span class="hl-label">Override</span>
											<span class="hl-chip">
												{doc.boardGlow.assetKey.split('/').filter(Boolean).pop()}
											</span>
											{#if doc.boardGlow.animations?.idle}
												<span class="hl-anim">{doc.boardGlow.animations.idle}</span>
											{/if}
										</div>
									{:else if defaultGlowBundle}
										<div class="hl-preview">
											<SymbolRigPreview
												assetKey={defaultGlowBundle.key}
												animationName={BUILTIN_GLOW.animations.idle}
												size={96}
												{reloadToken}
											/>
										</div>
										<div class="hl-meta">
											<span class="hl-label">Default (reelhouse)</span>
											<span class="hl-chip">{defaultGlowBundle.name}</span>
											<span class="hl-anim">{BUILTIN_GLOW.animations.idle}</span>
										</div>
									{:else}
										<div class="hl-preview default">
											<span class="hl-default-mark">reelhouse</span>
										</div>
										<div class="hl-meta">
											<span class="hl-label">Default (reelhouse)</span>
											<span class="hl-note">
												The coded default ships with the game and still renders in-game; the
												launcher just has no copy to preview. Pick an R2 rig to override it.
											</span>
										</div>
									{/if}
								</div>

								{#if glowEditing && glowDraft}
									<div class="hl-editor">
										<div class="field">
											<span class="label">Rig bundle</span>
											<select
												value={glowDraft.assetKey}
												onchange={(e) => {
													if (!glowDraft) return;
													glowDraft.assetKey = e.currentTarget.value;
													glowDraft.animations = {};
													glowAnimations = [];
												}}
											>
												<option value="">Pick a bundle…</option>
												{#each rigBundles as b (b.key)}
													<option value={b.key}>{b.name}</option>
												{/each}
											</select>
										</div>
										{#if glowDraft.assetKey}
											<!-- Three sparse tracks — each left blank keeps its coded `reelhouse_glow_*`
												 name, so a rig that only renames its loop needs one field. -->
											{#each GLOW_TRACKS as row (row.track)}
												<div class="field">
													<span class="label">{row.label}</span>
													{#if glowAnimations.length}
														<select
															value={glowDraft.animations?.[row.track] ?? ''}
															onchange={(e) => setGlowTrack(row.track, e.currentTarget.value)}
														>
															<option value="">(coded default)</option>
															{#each glowAnimations as anim (anim)}
																<option value={anim}>{anim}</option>
															{/each}
														</select>
													{:else}
														<input
															type="text"
															placeholder={BUILTIN_GLOW.animations[row.track]}
															value={glowDraft.animations?.[row.track] ?? ''}
															oninput={(e) => setGlowTrack(row.track, e.currentTarget.value)}
														/>
													{/if}
												</div>
											{/each}
											<div class="field">
												<span class="label">Preview</span>
												<div class="hl-preview">
													<SymbolRigPreview
														assetKey={glowDraft.assetKey}
														animationName={glowDraft.animations?.idle ??
															glowDraft.animations?.start}
														size={96}
														{reloadToken}
														onAnimations={(names) => (glowAnimations = names)}
													/>
												</div>
											</div>
										{/if}
										<button
											type="button"
											class="apply"
											disabled={!glowDraft.assetKey}
											onclick={applyGlow}
										>
											Apply board glow
										</button>
									</div>
								{/if}
							</div>
						{/if}
					</section>
				{/if}

				{#if explodesSeats && (caps.tumblePattern || doc.tumblePattern)}
					<section class="winline tumblepattern" class:expanded={tumblePattern !== 'all'}>
						<div class="wl-head">
							<div class="wl-text">
								<h2>
									Explosion pattern <InfoTip>
										The order the winning symbols blow up in. By default the whole board explodes in
										one frame; pick a pattern and it comes apart in waves instead — column by
										column, row by row, out from the middle — with a gap between each wave. Purely
										how it looks: the same symbols explode, pay the same, and are replaced the same
										way. The board-clear step of a swap-in-place board follows this too.
									</InfoTip>
								</h2>
							</div>
							<label class="field tp-pick">
								<span class="label">Pattern</span>
								<select
									value={tumblePattern}
									onchange={(e) => {
										// Narrowed, not cast: a launcher type error compiles and ships green (see
										// `apps/launcher-api/CLAUDE.md`), so the one guard on a DOM string is a runtime one.
										const picked = e.currentTarget.value;
										if (isTumblePattern(picked)) doc = setTumblePattern(doc, picked);
									}}
								>
									{#each TUMBLE_PATTERNS as name (name)}
										<option value={name}>{TUMBLE_PATTERN_LABELS[name]}</option>
									{/each}
								</select>
							</label>
						</div>

						<div class="wl-config">
							<div class="wl-group">
								<div class="tp-preview">
									<div
										class="tp-grid"
										style="--tp-reels: {PATTERN_PREVIEW_BOUNDS.reels}"
										aria-hidden="true"
									>
										{#each patternPreviewSeats as seat, index (`${seat.reel}:${seat.row}`)}
											<span class="tp-cell" class:lit={patternWave >= patternPreviewWaves[index]}>
												{patternPreviewWaves[index] + 1}
											</span>
										{/each}
									</div>
									<div class="tp-legend">
										<InfoTip label="Pattern"
											><p>{TUMBLE_PATTERN_HINTS[tumblePattern]}</p>
											<p>
												The number in each cell is the wave it pops on, replayed here on a 5×3 board
												at the gap you picked. Your game's own grid drives the real thing, and the
												waves are counted over the symbols that actually won — a win on three reels
												pops in three waves, never with two empty ones in front of it.
											</p></InfoTip
										>
									</div>
								</div>
							</div>
						</div>

						{#if tumblePattern !== 'all'}
							<div class="wl-config">
								<div class="wl-group">
									<div class="wl-fields">
										<label class="field">
											<span class="label">Gap between waves {tumbleStep} ms</span>
											<input
												type="range"
												min="0"
												max={TUMBLE_STEP_MS_MAX}
												step="10"
												value={tumbleStep}
												oninput={(e) => (doc = setTumbleStepMs(doc, Number(e.currentTarget.value)))}
											/>
										</label>
									</div>
									<InfoTip label="Gap cost">
										Default {TUMBLE_STEP_MS_DEFAULT} ms. The gap is added to the explosion step the player
										waits through on every cascading spin, so the whole step grows by the gap times one
										less than the number of waves — a 5-column sweep at 80 ms costs 320 ms.
									</InfoTip>
									{#if tumblePerSeat}
										<p class="wl-note">
											<strong> This pattern pops one symbol at a time,</strong>
											so its cost grows with the size of the win rather than with the board: a 15-symbol
											win at {tumbleStep} ms adds {14 * tumbleStep} ms. Keep the gap short.
										</p>
									{/if}
								</div>
							</div>
						{/if}
					</section>
				{/if}

				<!-- `|| arOn` widens the section's own gate ONLY so the arrival-release switch below it
					 stays reachable: a project that authored the flag and then left `emerge` would otherwise
					 have nowhere to switch it back off, and the flag persists sparsely. -->
				{#if (caps.symbolTransition && data.reelBehaviour.emerge) || doc.transition || arOn}
					<section class="bookvfx">
						<div class="hl-head">
							<div class="hl-title">
								<h2>
									Transition <InfoTip>
										Plays at the seat when a symbol explodes, over the explosion's end and the
										intro's start. Delay = ms after the explosion fires.
									</InfoTip>
								</h2>
							</div>
							<div class="hl-actions">
								{#if doc.transition}<span class="badge">set</span>{/if}
								{#if transitionEditing}
									<button type="button" class="ghost" onclick={closeTransition}>Cancel</button>
								{:else}
									<button type="button" class="hl-change" onclick={openTransition}>
										{doc.transition ? 'Change' : 'Add'}
									</button>
									{#if doc.transition}
										<button type="button" class="ghost" onclick={resetTransition}>↺ Clear</button>
									{/if}
								{/if}
							</div>
						</div>

						<div class="bv-current">
							{#if doc.transition}
								<div class="bv-thumb">{@render layerThumb(doc.transition, 72)}</div>
								<div class="bv-meta">
									<span class="hl-label">{TRANSITION_KIND_LABELS[doc.transition.kind]}</span>
									<span class="hl-chip">{bookVfxLabel(doc.transition)}</span>
									<span class="hl-chip">delay {doc.transition.delayMs ?? 0} ms</span>
								</div>
							{:else}
								<span class="hl-note">Off — the intro cuts in the moment the explosion ends.</span>
							{/if}
						</div>

						{#if transitionEditing && transitionDraft}
							<div class="bv-editor">
								<div class="field">
									<span class="label">Type</span>
									<div class="seg">
										{#each TRANSITION_KINDS as kind (kind)}
											{@const noClips = kind === 'flipbook' && clips.length === 0}
											{@const noFx = kind === 'fx' && effects.length === 0}
											<button
												type="button"
												class:active={transitionDraft.kind === kind}
												disabled={noClips || noFx}
												title={noClips
													? 'This project has no Flipbook clips yet'
													: noFx
														? 'This project has no FX effects yet'
														: ''}
												onclick={() => setTransitionKind(kind)}
												>{TRANSITION_KIND_LABELS[kind]}</button
											>
										{/each}
									</div>
								</div>

								{#if transitionDraft.kind === 'spine'}
									<div class="field">
										<span class="label">Rig bundle</span>
										<select
											value={transitionDraft.assetKey ?? ''}
											onchange={(e) => {
												if (!transitionDraft) return;
												transitionDraft.assetKey = e.currentTarget.value || undefined;
												transitionDraft.animationName = undefined;
												transitionAnimations = [];
											}}
										>
											<option value="">Pick a bundle…</option>
											{#each rigBundles as b (b.key)}
												<option value={b.key}>{b.name}</option>
											{/each}
										</select>
									</div>
									{#if transitionDraft.assetKey}
										<div class="field">
											<span class="label">Animation</span>
											{#if transitionAnimations.length}
												<select
													value={transitionDraft.animationName ?? ''}
													onchange={(e) => {
														if (transitionDraft)
															transitionDraft.animationName = e.currentTarget.value || undefined;
													}}
												>
													<option value="">Pick an animation…</option>
													{#each transitionAnimations as anim (anim)}
														<option value={anim}>{anim}</option>
													{/each}
												</select>
											{:else}
												<input
													type="text"
													placeholder="animation name"
													value={transitionDraft.animationName ?? ''}
													oninput={(e) => {
														if (transitionDraft)
															transitionDraft.animationName = e.currentTarget.value || undefined;
													}}
												/>
											{/if}
										</div>
										<div class="field">
											<span class="label">Preview</span>
											<div class="panel-preview">
												<SymbolRigPreview
													assetKey={transitionDraft.assetKey}
													animationName={transitionDraft.animationName}
													size={110}
													{reloadToken}
													onAnimations={(names) => (transitionAnimations = names)}
												/>
											</div>
										</div>
									{/if}
								{:else if transitionDraft.kind === 'flipbook'}
									<div class="field">
										<span class="label">Clip</span>
										<select
											value={transitionDraft.clipId ?? ''}
											onchange={(e) => setTransitionClip(e.currentTarget.value)}
										>
											<option value="">Pick a clip…</option>
											{#each clips as c (c.id)}
												<option value={c.id}>{clipLabel(c.id)}</option>
											{/each}
										</select>
									</div>
									{#if transitionDraft.clipId}
										{@const frame = clipFirstFrame(transitionDraft.clipId)}
										<div class="field">
											<span class="label">Preview</span>
											<div class="panel-preview">
												{#if frame}
													<SymbolSpritePreview {frame} index={spriteIndex} size={110} />
												{:else}
													<span class="chip">no frames</span>
												{/if}
											</div>
										</div>
									{/if}
								{:else}
									<div class="field">
										<span class="label">Effect</span>
										<select
											value={transitionDraft.effectId ?? ''}
											onchange={(e) => {
												if (transitionDraft)
													transitionDraft.effectId = e.currentTarget.value || undefined;
											}}
										>
											<option value="">Pick an effect…</option>
											{#each effects as fx (fx.id)}
												<option value={fx.id}>{fx.name}</option>
											{/each}
										</select>
										<InfoTip label="Effect">
											The effect plays once from Invisible FX — open <a href={resolve('/fx')}
												>Invisible FX</a
											>
											to edit it. It emits for its authored duration (or one explosion beat when it has
											none) and then lets its particles die out.
										</InfoTip>
									</div>
									{#if transitionDraft.effectId}
										<div class="field">
											<span class="label">Preview</span>
											<div class="panel-preview">
												<SymbolFxPreview effectId={transitionDraft.effectId} size={140} />
											</div>
										</div>
									{/if}
								{/if}

								<div class="field">
									<span class="label">Delay (ms)</span>
									<input
										type="number"
										min="0"
										step="1"
										placeholder="0"
										value={transitionDraft.delayMs ?? ''}
										oninput={(e) => setTransitionDelay(e.currentTarget.value)}
									/>
								</div>

								<button
									type="button"
									class="apply"
									disabled={!transitionBindable}
									onclick={applyTransition}
								>
									Apply transition
								</button>
							</div>
						{/if}

						<!-- The arrival release lives HERE, with the transition, because that is where an author
							 goes when the swap between two boards feels slow. It is NOT part of the transition and
							 deliberately not gated on one being bound: the transition FX is fire-and-forget and
							 never holds the round, whereas the emerge arrival beat is awaited whether or not a
							 transition exists — so an emerge project with no transition needs this switch too. -->
						<div class="wl-config">
							<div class="wl-group">
								<label class="switch" class:on={arOn}>
									<input
										type="checkbox"
										checked={arOn}
										onchange={(e) => (doc = setArrivalReleaseEnabled(doc, e.currentTarget.checked))}
									/>
									<span class="track"><span class="knob"></span></span>
									<span class="switch-label">
										Let the next spin start as soon as the symbols are back
									</span>
								</label>
								<InfoTip label="Arrival release">
									<p>
										Separate from the transition above. On a board whose new symbols
										<strong>emerge</strong> in place, the round is held until the last symbol has
										finished its <strong>Intro</strong>. Turn this on and it is released the moment
										every symbol is back on screen instead. Nothing is shortened: every intro still
										plays in full and still settles into its resting art, whether or not its
										animation reports finishing — only what the round WAITS for changes.
									</p>
									{#if arOn}
										<p>
											The trade is that the next spin may begin over an intro still rising — worth
											watching once at speed before shipping it. Measured on the live
											<code>test6</code>: a spin's symbol clips were done 2.1 s in and the round
											released at 3.4 s, the gap being the arrival beat running out its two-second
											cap. A cascade step pays the same wait again, which is why the pause between
											two wins of one spin feels like the pause after it.
										</p>
									{/if}
								</InfoTip>
								{#if !data.reelBehaviour.emerge}
									<p class="hint">
										This project does not use the <strong>emerge</strong> swap style (<strong
											>Game Config → Reel behaviour</strong
										>), so the switch changes nothing as things stand — a board that drops or spins
										its symbols in has no arrival to wait on.{#if arOn}
											It is on because it was authored; turn it off to drop it from the project
											entirely.{/if}
									</p>
								{/if}
							</div>
						</div>
					</section>
				{/if}

				{#if caps.bookSymbolVfx || doc.bookVfx}
					<section class="bookvfx">
						<div class="hl-head">
							<div class="hl-title">
								<h2>
									Book symbol VFX <InfoTip>
										Two layers drawn behind and in front of the book symbol during free spins. Each
										can be a sprite frame, a rig animation, an Invisible Flipbook clip, or an
										Invisible FX effect. Leave a layer unset to draw nothing.
									</InfoTip>
								</h2>
							</div>
						</div>

						<div class="bv-slots">
							{#each BOOK_VFX_SLOT_META as meta (meta.slot)}
								{@const layer = doc.bookVfx?.[meta.slot]}
								{@const editing = bookVfxEditing === meta.slot}
								<div class="bv-slot" class:editing>
									<div class="bv-slot-head">
										<div class="bv-slot-title">
											<h3>{meta.label}</h3>
											<p class="bv-sub">{meta.sub}</p>
										</div>
										<div class="hl-actions">
											{#if layer}<span class="badge">set</span>{/if}
											{#if editing}
												<button type="button" class="ghost" onclick={closeBookVfx}>Cancel</button>
											{:else}
												<button
													type="button"
													class="hl-change"
													onclick={() => openBookVfx(meta.slot)}
												>
													{layer ? 'Change' : 'Add'}
												</button>
												{#if layer}
													<button
														type="button"
														class="ghost"
														onclick={() => resetBookVfx(meta.slot)}
													>
														↺ Clear
													</button>
												{/if}
											{/if}
										</div>
									</div>

									<div class="bv-current">
										{#if layer}
											<div class="bv-thumb">{@render layerThumb(layer, 72)}</div>
											<div class="bv-meta">
												<span class="hl-label">{BOOK_VFX_KIND_LABELS[layer.kind]}</span>
												<span class="hl-chip">{bookVfxLabel(layer)}</span>
											</div>
										{:else}
											<span class="hl-note">No layer — the game draws nothing here.</span>
										{/if}
									</div>

									{#if editing && bookVfxDraft}
										<div class="bv-editor">
											<div class="field">
												<span class="label">Type</span>
												<div class="seg">
													{#each BOOK_VFX_KINDS as kind (kind)}
														{@const noClips = kind === 'flipbook' && clips.length === 0}
														{@const noFx = kind === 'fx' && effects.length === 0}
														<button
															type="button"
															class:active={bookVfxDraft.kind === kind}
															disabled={noClips || noFx}
															title={noClips
																? 'This project has no Flipbook clips yet'
																: noFx
																	? 'This project has no FX effects yet'
																	: ''}
															onclick={() => setBookVfxKind(kind)}
															>{BOOK_VFX_KIND_LABELS[kind]}</button
														>
													{/each}
												</div>
											</div>

											{#if bookVfxDraft.kind === 'sprite'}
												<div class="field">
													<span class="label">Frame</span>
													<RegionPicker
														scoped
														sheets={pickSheets}
														value={bookVfxDraft.assetKey ?? ''}
														onSelect={(region) => {
															if (bookVfxDraft) bookVfxDraft.assetKey = region;
														}}
													/>
												</div>
												{#if bookVfxDraft.assetKey}
													<div class="field">
														<span class="label">Preview</span>
														<div class="panel-preview">
															<SymbolSpritePreview
																frame={bookVfxDraft.assetKey}
																index={spriteIndex}
																size={110}
															/>
														</div>
													</div>
												{/if}
											{:else if bookVfxDraft.kind === 'spine'}
												<div class="field">
													<span class="label">Rig bundle</span>
													<select
														value={bookVfxDraft.assetKey ?? ''}
														onchange={(e) => {
															if (!bookVfxDraft) return;
															bookVfxDraft.assetKey = e.currentTarget.value || undefined;
															bookVfxDraft.animationName = undefined;
															bookVfxAnimations = [];
														}}
													>
														<option value="">Pick a bundle…</option>
														{#each rigBundles as b (b.key)}
															<option value={b.key}>{b.name}</option>
														{/each}
													</select>
												</div>
												{#if bookVfxDraft.assetKey}
													<div class="field">
														<span class="label">Animation</span>
														{#if bookVfxAnimations.length}
															<select
																value={bookVfxDraft.animationName ?? ''}
																onchange={(e) => {
																	if (bookVfxDraft)
																		bookVfxDraft.animationName = e.currentTarget.value || undefined;
																}}
															>
																<option value="">Pick an animation…</option>
																{#each bookVfxAnimations as anim (anim)}
																	<option value={anim}>{anim}</option>
																{/each}
															</select>
														{:else}
															<input
																type="text"
																placeholder="animation name"
																value={bookVfxDraft.animationName ?? ''}
																oninput={(e) => {
																	if (bookVfxDraft)
																		bookVfxDraft.animationName = e.currentTarget.value || undefined;
																}}
															/>
														{/if}
													</div>
													<div class="field">
														<span class="label">Preview</span>
														<div class="panel-preview">
															<SymbolRigPreview
																assetKey={bookVfxDraft.assetKey}
																animationName={bookVfxDraft.animationName}
																size={110}
																{reloadToken}
																onAnimations={(names) => (bookVfxAnimations = names)}
															/>
														</div>
													</div>
												{/if}
											{:else if bookVfxDraft.kind === 'flipbook'}
												<div class="field">
													<span class="label">Clip</span>
													<select
														value={bookVfxDraft.clipId ?? ''}
														onchange={(e) => setBookVfxClip(e.currentTarget.value)}
													>
														<option value="">Pick a clip…</option>
														{#each clips as c (c.id)}
															<option value={c.id}>{clipLabel(c.id)}</option>
														{/each}
													</select>
												</div>
												{#if bookVfxDraft.clipId}
													{@const frame = clipFirstFrame(bookVfxDraft.clipId)}
													<div class="field">
														<span class="label">Preview</span>
														<div class="panel-preview">
															{#if frame}
																<SymbolSpritePreview {frame} index={spriteIndex} size={110} />
															{:else}
																<span class="chip">no frames</span>
															{/if}
														</div>
													</div>
												{/if}
											{:else}
												<div class="field">
													<span class="label">Effect</span>
													<select
														value={bookVfxDraft.effectId ?? ''}
														onchange={(e) => {
															if (bookVfxDraft)
																bookVfxDraft.effectId = e.currentTarget.value || undefined;
														}}
													>
														<option value="">Pick an effect…</option>
														{#each effects as fx (fx.id)}
															<option value={fx.id}>{fx.name}</option>
														{/each}
													</select>
													<InfoTip label="FX size">
														The effect plays from Invisible FX — open <a href={resolve('/fx')}
															>Invisible FX</a
														>
														to edit it. For an FX layer, <strong>Size</strong> below is a scale multiplier
														on the effect's authored size (1 = as authored), not a cell fit — so 10 is
														10× (huge); dial it down (e.g. 0.5) to fit the cell.
													</InfoTip>
												</div>
												{#if bookVfxDraft.effectId}
													<div class="field">
														<span class="label">Preview</span>
														<div class="panel-preview">
															<SymbolFxPreview effectId={bookVfxDraft.effectId} size={140} />
														</div>
													</div>
												{/if}
											{/if}

											<div class="bv-fit">
												<div class="field">
													<span class="label">Size × cell (w × h)</span>
													<div class="bv-pair">
														<input
															type="number"
															step="0.05"
															min="0"
															placeholder="auto"
															value={bookVfxDraft.sizeRatios?.width ?? ''}
															oninput={(e) => setBookVfxSize('width', e.currentTarget.value)}
														/>
														<input
															type="number"
															step="0.05"
															min="0"
															placeholder="auto"
															value={bookVfxDraft.sizeRatios?.height ?? ''}
															oninput={(e) => setBookVfxSize('height', e.currentTarget.value)}
														/>
													</div>
												</div>
												<div class="field">
													<span class="label">Offset × cell (x, y)</span>
													<div class="bv-pair">
														<input
															type="number"
															step="0.05"
															placeholder="0"
															value={bookVfxDraft.offset?.x ?? ''}
															oninput={(e) => setBookVfxOffset('x', e.currentTarget.value)}
														/>
														<input
															type="number"
															step="0.05"
															placeholder="0"
															value={bookVfxDraft.offset?.y ?? ''}
															oninput={(e) => setBookVfxOffset('y', e.currentTarget.value)}
														/>
													</div>
												</div>
											</div>

											<button
												type="button"
												class="apply"
												disabled={!bookVfxBindable}
												onclick={applyBookVfx}
											>
												Apply {meta.label.toLowerCase()}
											</button>
										</div>
									{/if}
								</div>
							{/each}
						</div>
					</section>
				{/if}

				{#if flightsShown}
					{#snippet flightHeadArt(size: number)}
						{#if flightToken}
							{@render stackedArtPreview(flightTokenCell, size)}
						{:else if flightResolved.head && flightResolved.head.kind !== 'glow' && flightResolved.head.kind !== 'none'}
							{@render layerThumb(
								{
									kind: flightResolved.head.kind,
									assetKey: flightResolved.head.assetKey,
									animationName: flightResolved.head.animationName,
									clipId: flightResolved.head.clipId,
								},
								size,
							)}
						{/if}
					{/snippet}
					<section class="bookvfx flights">
						<div class="hl-head">
							<div class="hl-title">
								<h2>
									Flights <InfoTip>
										{#if potsOnly}
											How a pots overlay token flies into its pot. Per pot (or every pot at once):
											the head that travels, the trail it leaves (an Invisible FX effect), the
											effect on impact, the shape of the route and the timing. Anything left unset
											flies the built-in gold glow; a single pot falls back to “every pot” first.
										{:else}
											How things fly in Hold and Win — a coin into the total win, a coin into a
											collector, a special into its meter, a boost beam, an add-respins' "+N" into
											the respin counter, an upgrade's beam at each coin it raises, an unlock symbol
											into the row it opens. Per kind: the head that travels, the trail it leaves
											(an Invisible FX effect), the effect on impact, the shape of the route around
											the winning cells, and the timing. Anything left unset flies the built-in gold
											glow; a single meter falls back to “every meter” first.
										{/if}
									</InfoTip>
								</h2>
							</div>
						</div>

						<EditorPreviewLayout>
							{#snippet list()}
								<div class="fl-kinds" role="listbox" aria-label="Flight kinds">
									{#each flightRows as row (row.key)}
										<button
											type="button"
											role="option"
											aria-selected={flightKey === row.key}
											class="fl-kind"
											class:active={flightKey === row.key}
											onclick={() => selectFlight(row.key)}
										>
											<span>{row.label}</span>
											{#if doc.flights?.[row.key]}<span class="badge">set</span>{/if}
											{#if row.orphan}<span class="fl-orphan">not in Game Config</span>{/if}
										</button>
									{/each}
								</div>
							{/snippet}

							{#snippet editor()}
								<div class="bv-slot-head">
									<div class="bv-slot-title">
										<h3>{flightRows.find((r) => r.key === flightKey)?.label ?? flightKey}</h3>
										<p class="bv-sub">
											Flight kind <code>{flightKey}</code> · unset fields use the {flightInheritLabel}
											value.
										</p>
									</div>
									{#if doc.flights?.[flightKey]}
										<button type="button" class="ghost" onclick={resetFlight}>↺ Reset</button>
									{/if}
								</div>

								<div class="field">
									<span class="label">Head</span>
									<div class="seg">
										{#each FLIGHT_HEAD_CHOICES as choice (choice)}
											{@const active =
												choice === 'coded' ? !flightHead : flightHead?.kind === choice}
											{@const noClips = choice === 'flipbook' && clips.length === 0}
											<button
												type="button"
												class:active
												disabled={noClips}
												title={noClips ? 'This project has no Flipbook clips yet' : ''}
												onclick={() => pickFlightHeadKind(choice)}
												>{choice === 'coded'
													? flightInheritLabel === 'coded'
														? 'Built-in'
														: 'Inherit'
													: FLIGHT_HEAD_LABELS[choice]}</button
											>
										{/each}
									</div>
									{#if flightHeadDraft}
										<p class="hint">Pick the asset below to apply this head.</p>
									{/if}
								</div>

								{#if flightHead?.kind === 'sprite'}
									<div class="field">
										<span class="label">Frame</span>
										<RegionPicker
											scoped
											sheets={pickSheets}
											value={flightHead.assetKey ?? ''}
											onSelect={(region) => patchFlightHead({ assetKey: region })}
										/>
									</div>
								{:else if flightHead?.kind === 'spine'}
									<div class="field">
										<span class="label">Rig bundle</span>
										<select
											value={flightHead.assetKey ?? ''}
											onchange={(e) => {
												flightHeadAnimations = [];
												patchFlightHead({
													assetKey: e.currentTarget.value || undefined,
													animationName: undefined,
												});
											}}
										>
											<option value="">Pick a bundle…</option>
											{#each rigBundles as b (b.key)}
												<option value={b.key}>{b.name}</option>
											{/each}
										</select>
									</div>
									{#if flightHead.assetKey}
										<div class="field">
											<span class="label">Animation (loops while it flies)</span>
											{#if flightHeadAnimations.length}
												<select
													value={flightHead.animationName ?? ''}
													onchange={(e) =>
														patchFlightHead({ animationName: e.currentTarget.value || undefined })}
												>
													<option value="">Pick an animation…</option>
													{#each flightHeadAnimations as anim (anim)}
														<option value={anim}>{anim}</option>
													{/each}
												</select>
											{:else}
												<input
													type="text"
													placeholder="animation name"
													value={flightHead.animationName ?? ''}
													onchange={(e) =>
														patchFlightHead({ animationName: e.currentTarget.value || undefined })}
												/>
											{/if}
											<div class="panel-preview">
												<SymbolRigPreview
													assetKey={flightHead.assetKey}
													animationName={flightHead.animationName}
													size={90}
													{reloadToken}
													onAnimations={(names) => (flightHeadAnimations = names)}
												/>
											</div>
										</div>
									{/if}
								{:else if flightHead?.kind === 'flipbook'}
									<div class="field">
										<span class="label">Clip</span>
										<select
											value={flightHead.clipId ?? ''}
											onchange={(e) => {
												const id = e.currentTarget.value;
												patchFlightHead({
													clipId: id || undefined,
													assetKey: clipsById.get(id)?.assetKey ?? undefined,
												});
											}}
										>
											<option value="">Pick a clip…</option>
											{#each clips as c (c.id)}
												<option value={c.id}>{clipLabel(c.id)}</option>
											{/each}
										</select>
									</div>
								{/if}

								<div class="bv-fit">
									<div class="field">
										<span
											class="label"
											title="Scales everything that flies at the head — the built-in glow, a pots overlay’s token, an add-respins “+N” label — and an authored head on top of its own head size."
											>Size (×)</span
										>
										<input
											class="fl-num"
											type="number"
											step="0.05"
											min={FLIGHT_LIMITS.size.min}
											max={FLIGHT_LIMITS.size.max}
											placeholder={String(flightInherited.size)}
											value={flightOwn.size ?? ''}
											onchange={(e) =>
												setFlightNumber('size', numberOrUndefined(e.currentTarget.value))}
										/>
									</div>
									{#if flightHead && flightHead.kind !== 'none'}
										<div class="field">
											<span class="label"
												>Head size ({flightHead.kind === 'glow' ? '× the glow' : '× a cell'})</span
											>
											<input
												class="fl-num"
												type="number"
												step="0.05"
												min={FLIGHT_LIMITS.headScale.min}
												max={FLIGHT_LIMITS.headScale.max}
												placeholder="1"
												value={flightHead.scale ?? ''}
												onchange={(e) =>
													patchFlightHead({ scale: numberOrUndefined(e.currentTarget.value) })}
											/>
										</div>
										<div class="field">
											<span class="label">Tint</span>
											<div class="bv-pair">
												<ColorField
													value={flightHead.tint ??
														(flightHead.kind === 'glow' ? '#ffd45a' : '#ffffff')}
													oninput={(hex) => patchFlightHead({ tint: hex })}
												/>
												{#if flightHead.tint}
													<button
														type="button"
														class="ghost"
														onclick={() => patchFlightHead({ tint: undefined })}>↺</button
													>
												{/if}
											</div>
										</div>
									{/if}
								</div>

								<div class="bv-fit">
									<div class="field">
										<span
											class="label"
											title="Turns the head to the direction it is flying, so a comet, an arrow or a fish points along the arc — draw the art pointing right, or turn it with Head rotation. “Stay upright” mirrors it instead of turning it upside down while it flies left. A pots overlay’s token turns too; its value stays upright."
											>Head follows the curve</span
										>
										<select
											value={flightOwn.headAlign ?? ''}
											onchange={(e) => setFlightHeadAlign(e.currentTarget.value)}
										>
											<option value=""
												>Inherit ({FLIGHT_HEAD_ALIGN_LABELS[
													flightInherited.headAlign
												].toLowerCase()})</option
											>
											{#each FLIGHT_HEAD_ALIGNS as align (align)}
												<option value={align}>{FLIGHT_HEAD_ALIGN_LABELS[align]}</option>
											{/each}
										</select>
									</div>
									<div class="field">
										<span
											class="label"
											title="Turns the head art by this many degrees — on top of the curve when it follows it. Use it when the art points another way than right."
											>Head rotation (°)</span
										>
										<input
											class="fl-num"
											type="number"
											step="15"
											min={FLIGHT_LIMITS.headRotation.min}
											max={FLIGHT_LIMITS.headRotation.max}
											placeholder={String(flightInherited.headRotation)}
											value={flightOwn.headRotation ?? ''}
											onchange={(e) =>
												setFlightNumber('headRotation', numberOrUndefined(e.currentTarget.value))}
										/>
									</div>
									<div class="field">
										<span
											class="label"
											title="Makes the flight look like it travels through 3D space. Positive lifts the head toward the player at mid-flight (it grows — twice its size at 1); negative sends it away into the screen (it shrinks — to two thirds at −1). It is its own size as it leaves and as it lands. A head that follows the curve also leans into and out of the screen. The route on screen and the trail stay as they are; 0 flies flat."
											>3D depth (−1–1)</span
										>
										<input
											class="fl-num"
											type="number"
											step="0.05"
											min={FLIGHT_LIMITS.depth.min}
											max={FLIGHT_LIMITS.depth.max}
											placeholder={String(flightInherited.depth)}
											value={flightOwn.depth ?? ''}
											onchange={(e) =>
												setFlightNumber('depth', numberOrUndefined(e.currentTarget.value))}
										/>
									</div>
								</div>
								{#if flightTurnNote}
									<p class="hint">{flightTurnNote}</p>
								{/if}

								{#if flightAmountOffered}
									<div class="bv-fit">
										<div class="field">
											<span
												class="label"
												title="Fly the amount the coin is worth along with the head, drawn over the trail so the player reads the number being collected. It uses the coin label's font, tint and cash format, and follows the flight's size."
												>Fly the value amount</span
											>
											<select
												value={flagValue(flightOwn.amount)}
												onchange={(e) => setFlightAmount(e.currentTarget.value)}
											>
												<option value="">Inherit ({flightInherited.amount ? 'on' : 'off'})</option>
												<option value="on">On</option>
												<option value="off">Off</option>
											</select>
										</div>
									</div>
								{/if}
								<div class="bv-fit">
									<div class="field fl-grow">
										<span class="label">Trail</span>
										<select
											value={flightTrailValue}
											onchange={(e) => setFlightTrail(e.currentTarget.value)}
										>
											<option value="">Inherit ({trailLabel(flightInherited)})</option>
											<option value={FLIGHT_TRAIL_OFF}>No trail</option>
											{#each effects as fx (fx.id)}
												<option value={fx.id}>{fx.name}</option>
											{/each}
										</select>
									</div>
									<div class="field fl-grow">
										<span class="label">On arrival</span>
										<select
											value={flightOwn.arrival?.effectId ?? ''}
											onchange={(e) => setFlightArrival(e.currentTarget.value)}
										>
											<option value=""
												>Inherit ({flightInherited.arrival
													? effectName(flightInherited.arrival.effectId)
													: 'nothing'})</option
											>
											{#each effects as fx (fx.id)}
												<option value={fx.id}>{fx.name}</option>
											{/each}
										</select>
									</div>
								</div>
								<div class="bv-fit">
									<div class="field">
										<span
											class="label"
											title="Turn each trail particle to the direction the head is flying as it spawns, so a streak or arrow art follows the arc. A round glow looks the same either way. A layer with its rotation locked in Invisible FX keeps its art still."
											>Trail follows the arc</span
										>
										<select
											value={flagValue(flightOwn.trailAlign)}
											onchange={(e) => setFlightTrailAlign(e.currentTarget.value)}
										>
											<option value="">Inherit ({flightInherited.trailAlign ? 'on' : 'off'})</option
											>
											<option value="on">On</option>
											<option value="off">Off</option>
										</select>
									</div>
									<div class="field">
										<span
											class="label"
											title="Turns every trail particle by this many degrees as it spawns — on top of the arc when the trail follows it. Use it when the particle art points another way than right."
											>Trail rotation (°)</span
										>
										<input
											class="fl-num"
											type="number"
											step="15"
											min={FLIGHT_LIMITS.trailRotation.min}
											max={FLIGHT_LIMITS.trailRotation.max}
											placeholder={String(flightInherited.trailRotation)}
											value={flightOwn.trailRotation ?? ''}
											onchange={(e) =>
												setFlightNumber('trailRotation', numberOrUndefined(e.currentTarget.value))}
										/>
									</div>
								</div>
								{#if flightOwn.arrival?.effectId}
									<div class="field">
										<span class="label">Arrival effect</span>
										<div class="panel-preview">
											<SymbolFxPreview effectId={flightOwn.arrival.effectId} size={110} />
										</div>
									</div>
								{/if}

								<div class="bv-fit">
									<div class="field">
										<span class="label">Avoid win cells</span>
										<select
											value={flagValue(flightOwn.path?.avoid)}
											onchange={(e) => setFlightPathFlag('avoid', e.currentTarget.value)}
										>
											<option value="">Inherit ({flightInherited.avoid ? 'on' : 'off'})</option>
											<option value="on">On</option>
											<option value="off">Off</option>
										</select>
									</div>
									<div class="field">
										<span class="label">Over-route</span>
										<select
											value={flagValue(flightOwn.path?.overRoute)}
											onchange={(e) => setFlightPathFlag('overRoute', e.currentTarget.value)}
										>
											<option value=""
												>Inherit ({flightInherited.overRoute ? 'allowed' : 'never'})</option
											>
											<option value="on">Allowed</option>
											<option value="off">Never</option>
										</select>
									</div>
									<div class="field">
										<span
											class="label"
											title="Curves the route even with nothing in the way — a share of the straight distance. Positive bows it up on screen, negative down (a near-vertical flight bows sideways); 0 flies straight. A win cell in the way still gets the detour below."
											>Arc (−1–1)</span
										>
										<input
											class="fl-num"
											type="number"
											step="0.05"
											min={FLIGHT_LIMITS.arc.min}
											max={FLIGHT_LIMITS.arc.max}
											placeholder={flightInherited.arc === undefined
												? '0'
												: String(flightInherited.arc)}
											value={flightOwn.path?.arc ?? ''}
											onchange={(e) => setFlightPathNumber('arc', e.currentTarget.value)}
										/>
									</div>
									<div class="field">
										<span
											class="label"
											title="The largest detour a route may take to miss the cells showing a win. It bends a route only when something is in the way — with avoidance off, or nothing to avoid (the feature-end volley), every route flies straight."
											>Max detour (0–1)</span
										>
										<input
											class="fl-num"
											type="number"
											step="0.05"
											min={FLIGHT_LIMITS.bend.min}
											max={FLIGHT_LIMITS.bend.max}
											placeholder={flightInherited.bend === undefined
												? '0.55'
												: String(flightInherited.bend)}
											value={flightOwn.path?.bend ?? ''}
											onchange={(e) => setFlightPathNumber('bend', e.currentTarget.value)}
										/>
									</div>
									<div class="field">
										<span class="label">Padding (cells)</span>
										<input
											class="fl-num"
											type="number"
											step="0.05"
											min={FLIGHT_LIMITS.padding.min}
											max={FLIGHT_LIMITS.padding.max}
											placeholder={String(flightInherited.padding)}
											value={flightOwn.path?.padding ?? ''}
											onchange={(e) => setFlightPathNumber('padding', e.currentTarget.value)}
										/>
									</div>
								</div>

								<div class="bv-fit">
									<div class="field">
										<span class="label">Speed (cells / s)</span>
										<input
											class="fl-num"
											type="number"
											step="0.5"
											min="0"
											placeholder={String(cellsPerSecond(flightInherited.speed))}
											value={flightOwn.speed === undefined ? '' : cellsPerSecond(flightOwn.speed)}
											onchange={(e) => {
												const cellsPerSecond = numberOrUndefined(e.currentTarget.value);
												setFlightNumber(
													'speed',
													cellsPerSecond === undefined
														? undefined
														: (cellsPerSecond * FLIGHT_CELL) / 1000,
												);
											}}
										/>
									</div>
									<div class="field">
										<span class="label">Min ms</span>
										<input
											class="fl-num"
											type="number"
											step="10"
											min={FLIGHT_LIMITS.ms.min}
											placeholder={String(flightInherited.minMs)}
											value={flightOwn.minMs ?? ''}
											onchange={(e) =>
												setFlightNumber('minMs', numberOrUndefined(e.currentTarget.value))}
										/>
									</div>
									<div class="field">
										<span class="label">Max ms</span>
										<input
											class="fl-num"
											type="number"
											step="10"
											min={FLIGHT_LIMITS.ms.min}
											placeholder={String(flightInherited.maxMs)}
											value={flightOwn.maxMs ?? ''}
											onchange={(e) =>
												setFlightNumber('maxMs', numberOrUndefined(e.currentTarget.value))}
										/>
									</div>
									<div class="field">
										<span class="label">Stagger ms</span>
										<input
											class="fl-num"
											type="number"
											step="10"
											min="0"
											placeholder={String(flightInherited.stagger)}
											value={flightOwn.stagger ?? ''}
											onchange={(e) =>
												setFlightNumber('stagger', numberOrUndefined(e.currentTarget.value))}
										/>
									</div>
									<div class="field">
										<span class="label">Ease</span>
										<select
											value={flightOwn.ease ?? ''}
											onchange={(e) => setFlightEase(e.currentTarget.value)}
										>
											<option value="">Inherit ({FLIGHT_EASE_LABELS[flightInherited.ease]})</option>
											{#each FLIGHT_EASES as ease (ease)}
												<option value={ease}>{FLIGHT_EASE_LABELS[ease]}</option>
											{/each}
										</select>
									</div>
									{#if flightResolved.ease === 'easeOutIn' || flightOwn.slowdown !== undefined}
										<div class="field">
											<span
												class="label"
												title="How much a fast-slow-fast flight slows at mid-flight. 0 keeps a steady speed; 1 stops the head for an instant before it rushes on. In between it still slows, but never stops."
												>Slowdown (0–1)</span
											>
											<input
												class="fl-num"
												type="number"
												step="0.05"
												min={FLIGHT_LIMITS.slowdown.min}
												max={FLIGHT_LIMITS.slowdown.max}
												placeholder={String(flightInherited.slowdown)}
												value={flightOwn.slowdown ?? ''}
												onchange={(e) =>
													setFlightNumber('slowdown', numberOrUndefined(e.currentTarget.value))}
											/>
										</div>
									{/if}
								</div>
							{/snippet}

							{#snippet preview()}
								<FlightPreview
									style={flightResolved}
									headArt={flightHeadArt}
									token={!!flightToken}
									label={flightKey === 'toCounter'
										? '+2'
										: flightResolved.amount && flightAmountOffered
											? '1.50'
											: undefined}
								/>
							{/snippet}
							{#snippet about()}
								The route is planned by the same code the game flies with, and the head, its size,
								tint, trail and arrival effect are the ones picked above. The coded trail is drawn
								as an approximation of the in-game gold glow.{#if flightToken}
									A pots token flies as itself in place of the head: it is drawn here as
									<strong>{flightToken}</strong>.{/if}
							{/snippet}
						</EditorPreviewLayout>
					</section>
				{/if}

				{#snippet stackedArtPreview(art: SymbolCell | undefined, size: number)}
					{#if !art?.assetKey}
						<span class="chip">unset</span>
					{:else if art.type === 'sprite'}
						<SymbolSpritePreview frame={art.assetKey} index={spriteIndex} {size} />
					{:else if art.type === 'flipbook'}
						{@const frame = clipFirstFrame(art.clipId)}
						{#if frame}
							<SymbolSpritePreview {frame} index={spriteIndex} {size} />
						{:else}
							<span class="chip">no frames</span>
						{/if}
					{:else}
						<SymbolRigPreview
							assetKey={art.assetKey}
							animationName={art.animationName}
							{size}
							{reloadToken}
						/>
					{/if}
				{/snippet}

				{#if caps.stackedPictures || stackedOn}
					<section class="winline" class:expanded={stackedOn}>
						<div class="wl-head">
							<div class="wl-text">
								<h2>
									Stacked pictures <InfoTip>
										Turn a symbol into a single <strong>tall picture</strong> that fills several
										cells for the stacked-picture reel mode. Pick which symbols are stacked, how
										many cells tall each is, and each one's two pictures: the <em>resting</em>
										picture it normally shows, and an optional <em>winning</em> picture it swaps to
										while it pays. A tall picture is the <em>only</em> thing a stacked symbol shows. Off
										by default.
									</InfoTip>
								</h2>
							</div>
							<label class="switch" class:on={stackedOn}>
								<input
									type="checkbox"
									checked={stackedOn}
									onchange={(e) => toggleStackedPictures(e.currentTarget.checked)}
								/>
								<span class="track"><span class="knob"></span></span>
								<span class="switch-label">{stackedOn ? 'On' : 'Off'}</span>
							</label>
						</div>

						{#if stackedOn}
							<div class="wl-config">
								<div class="wl-group">
									<label class="switch" class:on={stackedFullHeightOnly}>
										<input
											type="checkbox"
											checked={stackedFullHeightOnly}
											onchange={(e) => toggleStackedFullHeightOnly(e.currentTarget.checked)}
										/>
										<span class="track"><span class="knob"></span></span>
										<span class="switch-label">Show the tall picture only at full height</span>
									</label>
									<InfoTip>
										On: a landed stack shorter than the symbol's height shows the normal single
										symbols instead of a cropped tall picture. Off: a partial stack shows the top of
										the picture.
									</InfoTip>
								</div>
								<div class="wl-group">
									<label class="switch" class:on={stackedEdgeCutoffs}>
										<input
											type="checkbox"
											checked={stackedEdgeCutoffs}
											onchange={(e) => toggleStackedEdgeCutoffs(e.currentTarget.checked)}
										/>
										<span class="track"><span class="knob"></span></span>
										<span class="switch-label">Cut-off tall pictures at the board edges</span>
									</label>
									<InfoTip>
										On: a stacked symbol touching the TOP or BOTTOM edge draws a cut-off tall
										picture — the visible slice of a symbol scrolled partly off-screen (top edge
										shows the bottom of the picture, bottom edge the top), for any run length. This
										overrides "full-height only" at the edges. Off: edge stacks follow the setting
										above.
									</InfoTip>
								</div>
								<div class="wl-group">
									<h3>Stacked symbols</h3>
									{#if symbolNames.length === 0}
										<p class="hint">No symbols defined for this game type.</p>
									{:else}
										<div class="stacked-pick">
											{#each symbolNames as name (name)}
												<button
													type="button"
													class="stacked-chip"
													class:on={stackedSet.has(name)}
													onclick={() => toggleStackedSymbol(name)}
													title={stackedSet.has(name)
														? 'Stacked — click to un-stack'
														: 'Make stacked'}
												>
													{name}
												</button>
											{/each}
										</div>
									{/if}
								</div>

								<div class="wl-group">
									<label class="field">
										<span class="label">Win beat (ms)</span>
										<input
											type="number"
											min="0"
											step="50"
											placeholder={String(STACKED_WIN_HOLD_MS_DEFAULT)}
											value={doc.stackedPictures?.winHoldMs ?? ''}
											oninput={(e) => setStackedWinHold(e.currentTarget.value)}
										/>
									</label>
									<InfoTip>
										How long a winning stack stays lit — the beat its win picture plays for. The
										cells under a tall picture have no per-symbol win animation to wait on, so the
										game holds this fixed time instead. Blank ⇒ {STACKED_WIN_HOLD_MS_DEFAULT}ms.
									</InfoTip>
								</div>

								{#each stackedList as s (s.name)}
									<div class="wl-group stacked-row">
										<div class="stacked-art-preview">
											{@render stackedArtPreview(s.art, 96)}
										</div>
										<div class="stacked-controls">
											<h3>{s.name}</h3>
											<label class="field">
												<span class="label">Height (cells tall)</span>
												<input
													type="number"
													min="1"
													step="1"
													value={s.height}
													oninput={(e) => setStackedHeight(s.name, e.currentTarget.value)}
												/>
											</label>
											<div class="stacked-art-actions">
												<button
													type="button"
													class="apply"
													class:editing={stackedEdit?.symbol === s.name &&
														stackedEdit.slot === 'art'}
													onclick={() => openStackedArt(s.name, 'art')}
												>
													{stackedEdit?.symbol === s.name && stackedEdit.slot === 'art'
														? 'Editing picture…'
														: 'Edit picture'}
												</button>
												<button
													type="button"
													class="ghost"
													onclick={() => toggleStackedSymbol(s.name)}
												>
													Remove
												</button>
											</div>
											<p class="hint mono">{cellLabel(s.art)}</p>
										</div>
										<!--
										The WIN picture — the same authoring surface as the resting one, in its own slot.
										Optional: unset, the stack simply keeps showing its resting picture while it pays,
										which is exactly how this behaved before the slot existed.
									-->
										<div class="stacked-art-preview">
											{@render stackedArtPreview(s.winArt, 96)}
										</div>
										<div class="stacked-controls">
											<h3>{s.name} · winning</h3>
											<InfoTip>
												Shown while this stack is part of a paying line — the animation it pays out
												with. Unset ⇒ it keeps showing the picture on the left.
											</InfoTip>
											<div class="stacked-art-actions">
												<button
													type="button"
													class="apply"
													class:editing={stackedEdit?.symbol === s.name &&
														stackedEdit.slot === 'winArt'}
													onclick={() => openStackedArt(s.name, 'winArt')}
												>
													{stackedEdit?.symbol === s.name && stackedEdit.slot === 'winArt'
														? 'Editing win picture…'
														: s.winArt
															? 'Edit win picture'
															: 'Add win picture'}
												</button>
												{#if s.winArt}
													<button
														type="button"
														class="ghost"
														onclick={() => clearStackedWinArt(s.name)}
													>
														Clear
													</button>
												{/if}
											</div>
											<p class="hint mono">
												{s.winArt ? cellLabel(s.winArt) : 'inherits the picture'}
											</p>
										</div>
									</div>
								{/each}
							</div>
						{/if}
					</section>
				{/if}

				<section class="winline" class:expanded={winLineOn}>
					<div class="wl-head">
						<div class="wl-text">
							<h2>
								Win lines <InfoTip>
									The line traced across each winning payline. On by default; turn it off to draw no
									line, or style it below. The stamped win amount is its own section underneath —
									turn this one off and that one on to show the amount with no line under it.
								</InfoTip>
							</h2>
						</div>
						<label class="switch" class:on={winLineOn}>
							<input
								type="checkbox"
								checked={winLineOn}
								onchange={(e) => toggleWinLine(e.currentTarget.checked)}
							/>
							<span class="track"><span class="knob"></span></span>
							<span class="switch-label">{winLineOn ? 'On' : 'Off'}</span>
						</label>
					</div>

					{#if winLineOn}
						<div class="wl-config">
							<div class="wl-group">
								<h3>Line</h3>
								<div class="wl-fields">
									<div class="field wl-span">
										<span class="label">Use payline colour from config</span>
										<label
											class="switch sm"
											class:on={wlLine.useConfigColor ?? WL_DEFAULTS.useConfigColor}
										>
											<input
												type="checkbox"
												checked={wlLine.useConfigColor ?? WL_DEFAULTS.useConfigColor}
												onchange={(e) =>
													patchWinLineLine({ useConfigColor: e.currentTarget.checked })}
											/>
											<span class="track"><span class="knob"></span></span>
											<span class="switch-label"
												>{(wlLine.useConfigColor ?? WL_DEFAULTS.useConfigColor)
													? 'On'
													: 'Off'}</span
											>
										</label>
										<InfoTip>
											When on (default), each winning line draws in that payline's colour from the
											Invisible Game Config, falling back to the swatch below. Turn off to make the
											swatch authoritative and ignore the config colour.
										</InfoTip>
									</div>
									<label
										class="field"
										class:disabled={wlLine.useConfigColor ?? WL_DEFAULTS.useConfigColor}
									>
										<span class="label">Colour</span>
										<ColorField
											disabled={wlLine.useConfigColor ?? WL_DEFAULTS.useConfigColor}
											value={wlLine.color ?? WL_DEFAULTS.color}
											oninput={(hex) => patchWinLineLine({ color: hex })}
										/>
										{#if wlLine.useConfigColor ?? WL_DEFAULTS.useConfigColor}
											<span class="hint">Overridden by the config payline colour.</span>
										{/if}
									</label>
									<label class="field">
										<span class="label"
											>Thickness {(wlLine.width ?? WL_DEFAULTS.width).toFixed(3)}</span
										>
										<input
											type="range"
											min="0.005"
											max="0.12"
											step="0.005"
											value={wlLine.width ?? WL_DEFAULTS.width}
											oninput={(e) => patchWinLineLine({ width: Number(e.currentTarget.value) })}
										/>
									</label>
									<div class="field">
										<span class="label">Glow</span>
										<label class="switch sm" class:on={wlLine.glow ?? WL_DEFAULTS.glow}>
											<input
												type="checkbox"
												checked={wlLine.glow ?? WL_DEFAULTS.glow}
												onchange={(e) => patchWinLineLine({ glow: e.currentTarget.checked })}
											/>
											<span class="track"><span class="knob"></span></span>
											<span class="switch-label"
												>{(wlLine.glow ?? WL_DEFAULTS.glow) ? 'On' : 'Off'}</span
											>
										</label>
									</div>
									<label class="field" class:disabled={!(wlLine.glow ?? WL_DEFAULTS.glow)}>
										<span class="label">Glow colour</span>
										<ColorField
											disabled={!(wlLine.glow ?? WL_DEFAULTS.glow)}
											value={wlLine.glowColor ?? wlLine.color ?? WL_DEFAULTS.glowColor}
											oninput={(hex) => patchWinLineLine({ glowColor: hex })}
										/>
									</label>
									<div class="field">
										<span class="label">Animated draw</span>
										<label class="switch sm" class:on={wlLine.animated ?? WL_DEFAULTS.animated}>
											<input
												type="checkbox"
												checked={wlLine.animated ?? WL_DEFAULTS.animated}
												onchange={(e) => patchWinLineLine({ animated: e.currentTarget.checked })}
											/>
											<span class="track"><span class="knob"></span></span>
											<span class="switch-label"
												>{(wlLine.animated ?? WL_DEFAULTS.animated) ? 'On' : 'Off'}</span
											>
										</label>
									</div>
									<label class="field" class:disabled={!(wlLine.animated ?? WL_DEFAULTS.animated)}>
										<span class="label"
											>Speed ×{(wlLine.speed ?? WL_DEFAULTS.speed).toFixed(2)}</span
										>
										<input
											type="range"
											min="0.25"
											max="4"
											step="0.25"
											disabled={!(wlLine.animated ?? WL_DEFAULTS.animated)}
											value={wlLine.speed ?? WL_DEFAULTS.speed}
											oninput={(e) => patchWinLineLine({ speed: Number(e.currentTarget.value) })}
										/>
									</label>
									<div class="field">
										<span class="label">Show full payline</span>
										<label
											class="switch sm"
											class:on={wlLine.fullPayline ?? WL_DEFAULTS.fullPayline}
										>
											<input
												type="checkbox"
												checked={wlLine.fullPayline ?? WL_DEFAULTS.fullPayline}
												onchange={(e) => patchWinLineLine({ fullPayline: e.currentTarget.checked })}
											/>
											<span class="track"><span class="knob"></span></span>
											<span class="switch-label"
												>{(wlLine.fullPayline ?? WL_DEFAULTS.fullPayline) ? 'On' : 'Off'}</span
											>
										</label>
									</div>
									<label
										class="field"
										class:disabled={!(wlLine.fullPayline ?? WL_DEFAULTS.fullPayline)}
									>
										<span class="label">Full payline colour</span>
										<ColorField
											disabled={!(wlLine.fullPayline ?? WL_DEFAULTS.fullPayline)}
											value={wlLine.fullPaylineColor ?? WL_DEFAULTS.fullPaylineColor}
											oninput={(hex) => patchWinLineLine({ fullPaylineColor: hex })}
										/>
									</label>
									<div class="field">
										<span class="label">Show all win lines at once</span>
										<label class="switch sm" class:on={wlLine.allAtOnce ?? WL_DEFAULTS.allAtOnce}>
											<input
												type="checkbox"
												checked={wlLine.allAtOnce ?? WL_DEFAULTS.allAtOnce}
												onchange={(e) => patchWinLineLine({ allAtOnce: e.currentTarget.checked })}
											/>
											<span class="track"><span class="knob"></span></span>
											<span class="switch-label"
												>{(wlLine.allAtOnce ?? WL_DEFAULTS.allAtOnce) ? 'On' : 'Off'}</span
											>
										</label>
									</div>
									<label
										class="field"
										class:disabled={!(wlLine.allAtOnce ?? WL_DEFAULTS.allAtOnce)}
									>
										<span class="label"
											>Delay between lines {(
												wlLine.allAtOnceDelay ?? WL_DEFAULTS.allAtOnceDelay
											).toFixed(2)}s</span
										>
										<input
											type="range"
											min="0"
											max="0.5"
											step="0.02"
											disabled={!(wlLine.allAtOnce ?? WL_DEFAULTS.allAtOnce)}
											value={wlLine.allAtOnceDelay ?? WL_DEFAULTS.allAtOnceDelay}
											oninput={(e) =>
												patchWinLineLine({ allAtOnceDelay: Number(e.currentTarget.value) })}
										/>
									</label>
								</div>
								<InfoTip label="Line options"
									><p>
										Off (the default), the line traces only the winning symbols, up to where the
										amount is stamped. On, the WHOLE payline is drawn across all reels in the colour
										above, with the winning segment on top.
									</p>
									<p>
										<strong>Show all win lines at once</strong> changes how a multi-line win is told:
										instead of one line at a time — draw, light its symbols, clear, next — every paying
										line of the spin appears together, each one a short beat after the last, each in its
										own payline colour from the Game Config, and they all STAY on screen until the next
										spin. The symbols still celebrate one win at a time underneath them. Set the beat
										to 0s to have every line appear in the same frame.
									</p></InfoTip
								>
							</div>

							{#snippet paylineTipArt(size: number)}
								{#if wlTip?.kind === 'sprite' || wlTip?.kind === 'flipbook'}
									{@render layerThumb(
										{ kind: wlTip.kind, assetKey: wlTip.assetKey, clipId: wlTip.clipId },
										size,
									)}
								{/if}
							{/snippet}
							<SectionCard scope="symbols" id="winline-payline-style" title="Payline style">
								{#snippet info()}
									<p>
										Dress the traced line: a white-hot centre, a glow that adds light, a tail that
										fades toward where the line starts, an asset riding its moving tip and effects
										trailing it. Every setting is off until you set it, and the line draws as it
										always did. Tip, trail and tail fade apply to an ordinary payline (a traced
										path), not to the per-reel or per-cell bars of a ways or cluster win.
									</p>
								{/snippet}
								{#snippet actions()}
									<IconButton
										icon="reset"
										label="Reset payline style"
										onclick={resetWinLinePaylineStyle}
									/>
								{/snippet}
								<EditorPreviewLayout>
									{#snippet editor()}
										<div class="wl-fields">
											<div class="field">
												<span class="label"
													>Hot core <InfoTip
														>A thinner stroke drawn on top of the line, in its own colour — white
														for a white-hot centre.</InfoTip
													></span
												>
												<label class="switch sm" class:on={!!wlLine.coreColor}>
													<input
														type="checkbox"
														checked={!!wlLine.coreColor}
														onchange={(e) =>
															patchWinLineLine({
																coreColor: e.currentTarget.checked ? '#ffffff' : undefined,
															})}
													/>
													<span class="track"><span class="knob"></span></span>
													<span class="switch-label">{wlLine.coreColor ? 'On' : 'Off'}</span>
												</label>
											</div>
											<label class="field" class:disabled={!wlLine.coreColor}>
												<span class="label">Core colour</span>
												<ColorField
													disabled={!wlLine.coreColor}
													value={wlLine.coreColor ?? '#ffffff'}
													oninput={(hex) => patchWinLineLine({ coreColor: hex })}
												/>
											</label>
											<div class="field" class:disabled={!(wlLine.glow ?? WL_DEFAULTS.glow)}>
												<span class="label"
													>Additive glow <InfoTip
														>Adds the glow's light to the board instead of laying it over, so it
														burns brighter where it crosses the symbols. Needs Glow on.</InfoTip
													></span
												>
												<label class="switch sm" class:on={wlLine.blend === 'add'}>
													<input
														type="checkbox"
														disabled={!(wlLine.glow ?? WL_DEFAULTS.glow)}
														checked={wlLine.blend === 'add'}
														onchange={(e) =>
															patchWinLineLine({
																blend: e.currentTarget.checked ? 'add' : undefined,
															})}
													/>
													<span class="track"><span class="knob"></span></span>
													<span class="switch-label">{wlLine.blend === 'add' ? 'On' : 'Off'}</span>
												</label>
											</div>
											<div class="field">
												<span class="label"
													>Tail opacity {Math.round(wlTaperAlpha * 100)}% <InfoTip
														>How opaque the line is where it starts, rising to full at its tip. 100%
														= no fade.</InfoTip
													></span
												>
												<input
													type="range"
													min={WIN_LINE_STYLE_LIMITS.taper.min}
													max={WIN_LINE_STYLE_LIMITS.taper.max}
													step="0.05"
													value={wlTaperAlpha}
													oninput={(e) => setWinLineTaper('alpha', Number(e.currentTarget.value))}
												/>
											</div>
											<div class="field">
												<span class="label"
													>Tail width {Math.round(wlTaperWidth * 100)}% <InfoTip
														>How thick the line is where it starts, as a share of its thickness at
														the tip. 100% = even.</InfoTip
													></span
												>
												<input
													type="range"
													min={WIN_LINE_STYLE_LIMITS.taper.min}
													max={WIN_LINE_STYLE_LIMITS.taper.max}
													step="0.05"
													value={wlTaperWidth}
													oninput={(e) => setWinLineTaper('width', Number(e.currentTarget.value))}
												/>
											</div>
										</div>

										<h3 class="wl-heading">Tip</h3>
										<div class="wl-fields">
											<div class="field">
												<span class="label"
													>Tip <InfoTip
														>An asset riding the line's moving head: an atlas frame, a Flipbook clip
														or an Invisible FX effect (a lens flare, a spark). One cell big at size
														1.</InfoTip
													></span
												>
												<select
													value={wlTip?.kind ?? ''}
													onchange={(e) =>
														pickWinLineTipKind(e.currentTarget.value as WinLineTipKind | '')}
												>
													<option value="">None</option>
													{#each WIN_LINE_TIP_KINDS as kind (kind)}
														<option
															value={kind}
															disabled={kind === 'flipbook' && clips.length === 0}
															>{WIN_LINE_TIP_KIND_LABELS[kind]}</option
														>
													{/each}
												</select>
											</div>
											{#if wlTip?.kind === 'sprite'}
												<div class="field wl-span">
													<span class="label">Frame</span>
													<RegionPicker
														scoped
														sheets={pickSheets}
														value={wlTip.assetKey ?? ''}
														onSelect={(region) => patchWinLineTip({ assetKey: region })}
													/>
												</div>
											{:else if wlTip?.kind === 'flipbook'}
												<label class="field">
													<span class="label">Clip</span>
													<select
														value={wlTip.clipId ?? ''}
														onchange={(e) =>
															patchWinLineTip({ clipId: e.currentTarget.value || undefined })}
													>
														<option value="">Pick a clip…</option>
														{#each clips as c (c.id)}
															<option value={c.id}>{clipLabel(c.id)}</option>
														{/each}
													</select>
												</label>
											{:else if wlTip?.kind === 'effect'}
												<label class="field">
													<span class="label">Effect</span>
													<select
														value={wlTip.effectId ?? ''}
														onchange={(e) =>
															patchWinLineTip({ effectId: e.currentTarget.value || undefined })}
													>
														<option value="">Pick an effect…</option>
														{#each effects as fx (fx.id)}
															<option value={fx.id}>{fx.name}</option>
														{/each}
													</select>
												</label>
											{/if}
											{#if wlTip}
												<label class="field">
													<span class="label">Size (× a cell)</span>
													<input
														class="fl-num"
														type="number"
														step="0.05"
														min={WIN_LINE_STYLE_LIMITS.tipScale.min}
														max={WIN_LINE_STYLE_LIMITS.tipScale.max}
														placeholder="1"
														value={wlTip.scale ?? ''}
														onchange={(e) =>
															patchWinLineTip({ scale: numberOrUndefined(e.currentTarget.value) })}
													/>
												</label>
												<div class="field">
													<span class="label"
														>Turn with the line <InfoTip
															>Turns the tip to the direction the line runs at its head. Draw the
															art pointing right.</InfoTip
														></span
													>
													<label class="switch sm" class:on={!!wlTip.rotateWithLine}>
														<input
															type="checkbox"
															checked={!!wlTip.rotateWithLine}
															onchange={(e) =>
																patchWinLineTip({
																	rotateWithLine: e.currentTarget.checked || undefined,
																})}
														/>
														<span class="track"><span class="knob"></span></span>
														<span class="switch-label">{wlTip.rotateWithLine ? 'On' : 'Off'}</span>
													</label>
												</div>
												<div class="field">
													<span class="label">Additive</span>
													<label class="switch sm" class:on={wlTip.blend === 'add'}>
														<input
															type="checkbox"
															checked={wlTip.blend === 'add'}
															onchange={(e) =>
																patchWinLineTip({
																	blend: e.currentTarget.checked ? 'add' : undefined,
																})}
														/>
														<span class="track"><span class="knob"></span></span>
														<span class="switch-label">{wlTip.blend === 'add' ? 'On' : 'Off'}</span>
													</label>
												</div>
												<div class="field">
													<span class="label"
														>When the line is drawn <InfoTip
															>Stay: the tip waits at the line's end until the line clears. Fade
															out: it fades away. Burst and go: it is removed, playing the burst
															effect at the end point if you pick one.</InfoTip
														></span
													>
													<select
														value={wlTip.atEnd ?? 'stay'}
														onchange={(e) =>
															patchWinLineTip({ atEnd: e.currentTarget.value as WinLineTipEnd })}
													>
														{#each WIN_LINE_TIP_ENDS as end (end)}
															<option value={end}>{WIN_LINE_TIP_END_LABELS[end]}</option>
														{/each}
													</select>
												</div>
												{#if wlTip.atEnd === 'burst'}
													<label class="field">
														<span class="label">Burst effect</span>
														<select
															value={wlTip.endEffectId ?? ''}
															onchange={(e) =>
																patchWinLineTip({
																	endEffectId: e.currentTarget.value || undefined,
																})}
														>
															<option value="">None</option>
															{#each effects as fx (fx.id)}
																<option value={fx.id}>{fx.name}</option>
															{/each}
														</select>
													</label>
												{/if}
											{/if}
										</div>
										{#if tipDraft}
											<p class="hint">Pick the asset to apply this tip.</p>
										{/if}

										<h3 class="wl-heading">
											Trail <InfoTip
												>Invisible FX effects played while the line draws, emitting from its moving
												tip. Each particle stays where it was born and lives out its life; emission
												stops when the line is drawn, and everything clears with the line. A skipped
												round draws the line at once and plays no trail.</InfoTip
											>
										</h3>
										{#if wlTrailFx.length && !wlAnimated}
											<p class="hint">
												The trail plays only while the line draws — turn on Animated draw.
											</p>
										{/if}
										<div class="wl-trail">
											{#each wlTrailFx as id, index (id)}
												<div class="wl-trail-row">
													<select
														value={id}
														onchange={(e) =>
															setWinLineTrailFx(
																wlTrailFx.map((other, at) =>
																	at === index ? e.currentTarget.value : other,
																),
															)}
													>
														{#if !effects.some((fx) => fx.id === id)}
															<option value={id}>{id} (missing)</option>
														{/if}
														{#each effects as fx (fx.id)}
															<option value={fx.id}>{fx.name}</option>
														{/each}
													</select>
													<IconButton
														icon="trash"
														danger
														label="Remove this trail effect"
														onclick={() =>
															setWinLineTrailFx(wlTrailFx.filter((other) => other !== id))}
													/>
												</div>
											{/each}
											{#if wlTrailFx.length < WIN_LINE_TRAIL_FX_MAX}
												<select
													value=""
													disabled={effects.length === 0}
													onchange={(e) => {
														const next = e.currentTarget.value;
														e.currentTarget.value = '';
														if (next) setWinLineTrailFx([...wlTrailFx, next]);
													}}
												>
													<option value=""
														>{effects.length
															? '＋ Add a trail effect…'
															: 'No effects in this project'}</option
													>
													{#each effects.filter((fx) => !wlTrailFx.includes(fx.id)) as fx (fx.id)}
														<option value={fx.id}>{fx.name}</option>
													{/each}
												</select>
											{/if}
										</div>
										<h3 class="wl-heading">Sound</h3>
										<div class="wl-fields">
											{#each WL_SOUNDS as slot (slot.key)}
												{@const current = wlLine[slot.key]}
												<div class="field">
													<span class="label">{slot.label} <InfoTip>{slot.tip}</InfoTip></span>
													<select
														value={current ?? ''}
														onchange={(e) =>
															patchWinLineLine({ [slot.key]: e.currentTarget.value || undefined })}
													>
														<option value="">None</option>
														{#if current && !data.soundNames.includes(current)}
															<option value={current}>{current} (missing)</option>
														{/if}
														{#each data.soundNames as name (name)}
															<option value={name}>{name}</option>
														{/each}
													</select>
												</div>
											{/each}
										</div>
										{#if wlLine.drawSound && !wlAnimated}
											<p class="hint">The draw sound plays only with Animated draw on.</p>
										{/if}
									{/snippet}

									{#snippet preview()}
										<PaylinePreview
											line={wlPreviewLine}
											board={data.paylineBoard}
											tipArt={paylineTipArt}
											auditions={data.soundAuditions}
											projectKey={data.projectKey}
										/>
									{/snippet}
									{#snippet about()}
										A win on one of this project's paylines, drawn the way the game draws it — the
										same strokes, head and draw time — with the tip and trail effects you pick in
										the panel. It replays whenever a line setting changes. A flipbook tip shows its
										first frame.
									{/snippet}
								</EditorPreviewLayout>
							</SectionCard>

							<button type="button" class="ghost wl-reset" onclick={resetWinLineStyle}>
								Reset line style
							</button>
						</div>
					{/if}
				</section>

				<section class="winline" class:expanded={winTextOn}>
					<div class="wl-head">
						<div class="wl-text">
							<h2>
								Win amount text <InfoTip>
									The win amount stamped for each paying line, with the authored win message above
									it. Its own switch, separate from the line: leave this on with Win lines off to
									announce the amount without drawing anything across the reels.
								</InfoTip>
							</h2>
						</div>
						<label class="switch" class:on={winTextOn}>
							<input
								type="checkbox"
								checked={winTextOn}
								onchange={(e) => toggleWinLineText(e.currentTarget.checked)}
							/>
							<span class="track"><span class="knob"></span></span>
							<span class="switch-label">{winTextOn ? 'On' : 'Off'}</span>
						</label>
					</div>

					{#if winTextOn}
						<div class="wl-config">
							<div class="wl-group">
								<h3>Style</h3>
								<div class="wl-fields">
									<label class="field">
										<span class="label">Font</span>
										<select
											value={wlText.font ?? WL_DEFAULTS.font}
											onchange={(e) => patchWinLineText({ font: e.currentTarget.value })}
										>
											{#each fontOptions as name (name)}
												<option value={name}>{name}</option>
											{/each}
										</select>
									</label>
									<label class="field">
										<span class="label">Size {(wlText.size ?? WL_DEFAULTS.size).toFixed(2)}</span>
										<input
											type="range"
											min="0.2"
											max="1.5"
											step="0.05"
											value={wlText.size ?? WL_DEFAULTS.size}
											oninput={(e) => patchWinLineText({ size: Number(e.currentTarget.value) })}
										/>
									</label>
									<label class="field">
										<span class="label">Colour (tint)</span>
										<ColorField
											value={wlText.color ?? WL_DEFAULTS.textColor}
											oninput={(hex) => patchWinLineText({ color: hex })}
										/>
									</label>
									<label class="field">
										<span class="label">Position</span>
										<select
											value={winTextPlacement}
											onchange={(e) =>
												patchWinLineText({
													placement: e.currentTarget.value as 'line' | 'boardCenter',
												})}
										>
											<option value="line">At the winning line</option>
											<option value="boardCenter">Centre of the reels</option>
										</select>
									</label>
								</div>
								<InfoTip label="Font and position"
									><p>
										The amount uses a bitmap font, so the colour tints it — clean on a light font,
										but tinting an already-coloured font (e.g. gold) just darkens it. To recolour
										cleanly, pick a differently-coloured font.
									</p>
									<p>
										<strong>Position</strong> decides where the amount lands.
										<em>At the winning line</em> (the default) stamps it just past the last paying
										symbol, flipping above the line when there is no room below.
										<em>Centre of the reels</em> ignores where the win landed and puts it in the middle
										of the reel window instead — one amount at a time, so with "show all win lines at
										once" on you read the win being announced rather than every amount piled on the same
										spot.
									</p></InfoTip
								>
							</div>

							<div class="wl-group">
								<h3>Count up</h3>
								<div class="wl-fields">
									<div class="field">
										<span class="label">Count the amount up</span>
										<label class="switch sm" class:on={wlText.countUp ?? WL_DEFAULTS.countUp}>
											<input
												type="checkbox"
												checked={wlText.countUp ?? WL_DEFAULTS.countUp}
												onchange={(e) => patchWinLineText({ countUp: e.currentTarget.checked })}
											/>
											<span class="track"><span class="knob"></span></span>
											<span class="switch-label"
												>{(wlText.countUp ?? WL_DEFAULTS.countUp) ? 'On' : 'Off'}</span
											>
										</label>
									</div>
									<label class="field" class:disabled={!(wlText.countUp ?? WL_DEFAULTS.countUp)}>
										<span class="label"
											>Count-up length {(
												wlText.countUpDuration ?? WL_DEFAULTS.countUpDuration
											).toFixed(2)}s</span
										>
										<input
											type="range"
											min="0.1"
											max="3"
											step="0.05"
											disabled={!(wlText.countUp ?? WL_DEFAULTS.countUp)}
											value={wlText.countUpDuration ?? WL_DEFAULTS.countUpDuration}
											oninput={(e) =>
												patchWinLineText({ countUpDuration: Number(e.currentTarget.value) })}
										/>
									</label>
									<div class="field" class:disabled={!(wlText.countUp ?? WL_DEFAULTS.countUp)}>
										<span class="label">Count up to cue the big win</span>
										<label class="switch sm" class:on={wlText.cueBigWin ?? WL_DEFAULTS.cueBigWin}>
											<input
												type="checkbox"
												disabled={!(wlText.countUp ?? WL_DEFAULTS.countUp)}
												checked={wlText.cueBigWin ?? WL_DEFAULTS.cueBigWin}
												onchange={(e) => patchWinLineText({ cueBigWin: e.currentTarget.checked })}
											/>
											<span class="track"><span class="knob"></span></span>
											<span class="switch-label"
												>{(wlText.cueBigWin ?? WL_DEFAULTS.cueBigWin) ? 'On' : 'Off'}</span
											>
										</label>
									</div>
									<div class="field">
										<span class="label">Fade the amount in</span>
										<label class="switch sm" class:on={wlText.fadeIn ?? WL_DEFAULTS.fadeIn}>
											<input
												type="checkbox"
												checked={wlText.fadeIn ?? WL_DEFAULTS.fadeIn}
												onchange={(e) => patchWinLineText({ fadeIn: e.currentTarget.checked })}
											/>
											<span class="track"><span class="knob"></span></span>
											<span class="switch-label"
												>{(wlText.fadeIn ?? WL_DEFAULTS.fadeIn) ? 'On' : 'Off'}</span
											>
										</label>
									</div>
									<label class="field" class:disabled={!(wlText.fadeIn ?? WL_DEFAULTS.fadeIn)}>
										<span class="label"
											>Fade length {(wlText.fadeInDuration ?? WL_DEFAULTS.fadeInDuration).toFixed(
												2,
											)}s</span
										>
										<input
											type="range"
											min="0.05"
											max="1.5"
											step="0.05"
											disabled={!(wlText.fadeIn ?? WL_DEFAULTS.fadeIn)}
											value={wlText.fadeInDuration ?? WL_DEFAULTS.fadeInDuration}
											oninput={(e) =>
												patchWinLineText({ fadeInDuration: Number(e.currentTarget.value) })}
										/>
									</label>
								</div>
								<InfoTip label="Count-up and fade"
									><p>
										Off (the default), the amount appears at its full value the moment the line
										lands. On, it runs up from zero over the length above — and the win narration
										WAITS for it: the symbols only start celebrating once the number has landed, so
										the count is read rather than talked over. A slammed spin skips the count
										entirely and stamps the final amount.
									</p>
									<p>
										<strong>Count up to cue the big win</strong> turns that count into the big win's run-up,
										and only on a round that actually reaches a big-win tier — every other spin keeps
										the ordinary per-line amounts. On such a round the stamp shows the ROUND TOTAL (not
										one payline's payout), centred on the reels, counting from zero up to the big-win
										threshold; at that number it hides and the big-win overlay comes up and carries the
										count the rest of the way to the total. A project with no big-win tiers in the Game
										Config has nothing to cue, so nothing changes.
									</p>
									<p>
										<strong>Fade the amount in</strong> brings the stamp up from transparent over the
										fade length, WHILE the count is already running — the number is moving as it arrives,
										not after. Independent of the count: a stamp that appears whole can fade in too.
									</p></InfoTip
								>
							</div>

							<button type="button" class="ghost wl-reset" onclick={resetWinTextStyle}>
								Reset text style
							</button>
						</div>
					{/if}
				</section>

				{#if respinLandShown}
					<section class="winline" class:expanded={rlOn}>
						<div class="wl-head">
							<div class="wl-text">
								<h2>
									Coins landing on the respin board <InfoTip>
										By default a coin plays its <strong>Land</strong> animation as it sticks, and
										the coins stick together once the <em>last</em> cell of the respin has stopped.
										Turn this on and each coin plays <strong>Land</strong> the moment its own cell stops,
										with its landing sound.
									</InfoTip>
								</h2>
							</div>
							<label class="switch" class:on={rlOn}>
								<input
									type="checkbox"
									checked={rlOn}
									onchange={(e) => (doc = setRespinLandOnStop(doc, e.currentTarget.checked))}
								/>
								<span class="track"><span class="knob"></span></span>
								<span class="switch-label">Play Land as each cell stops</span>
							</label>
						</div>

						{#if rlOn}
							<div class="wl-config">
								<div class="wl-group">
									<InfoTip label="Land at the stop">
										Sticking then does not play <strong>Land</strong> again: a coin with
										<strong>Coin stick</strong> left empty just settles into its resting art (the
										coin label's "Pop as the coin sticks" still pops then). Bind
										<strong>Coin stick</strong>
										and it still plays as the coins stick; bind <strong>Coin land</strong> and that
										plays at the stop instead of <strong>Land</strong>. A mystery or a multiplier
										turning into a coin has no cell stop, so it still lands as it sticks. The coins
										stick once the last coin's <strong>Land</strong> has finished. On a coin board
										the base game spins on this board too, so its coins also play
										<strong>Land</strong> as their cells stop.
									</InfoTip>
								</div>
							</div>
						{/if}
					</section>
				{/if}

				{#if jackpotArtShown}
					<section class="winline" class:expanded={jcaOn}>
						<div class="wl-head">
							<div class="wl-text">
								<h2>
									Jackpot coins <InfoTip>
										A coin carrying a jackpot tier draws the coin's art, and only its label says
										which tier it is. Turn this on and each tier gets a row of its own under the
										coin below, with the coin's states, so a <strong>MINI</strong> can look like a
										different coin from a <strong>GRAND</strong>.
									</InfoTip>
								</h2>
							</div>
							<label class="switch" class:on={jcaOn}>
								<input
									type="checkbox"
									checked={jcaOn}
									onchange={(e) => (doc = setJackpotCoinArt(doc, e.currentTarget.checked))}
								/>
								<span class="track"><span class="knob"></span></span>
								<span class="switch-label">Jackpot coins have their own art</span>
							</label>
						</div>

						{#if jcaOn}
							<div class="wl-config">
								<div class="wl-group">
									<p class="wl-note">
										Tiers: {jackpotArtTiers.join(' · ')}{data.respinModes.some(
											(mode) => mode.jackpotTiers.length,
										)
											? ' (from Invisible Game Config)'
											: ' (Game Config declares none, so the four the presets use)'}.
									</p>
									<InfoTip label="Tier rows">
										A tier row left empty, or a state left empty in it, draws the coin's art. An
										upgrade changes the art when its beam lands, together with the label. Element FX
										and sounds stay the coin's. Turning this off keeps the rows here but ships none
										of them.
									</InfoTip>
								</div>
							</div>
						{/if}
					</section>
				{/if}

				{#if coinLabelShown}
					<section class="winline" class:expanded={true}>
						<div class="wl-head">
							<div class="wl-text">
								<h2>
									Coin value label <InfoTip>
										The value a coin prints on itself — its cash, a payer's or an upgrade's "+", a
										multiplier's "×", an add-respins' "+N", or its jackpot tier. Every field left
										alone keeps the game's coded label.
									</InfoTip>
								</h2>
							</div>
						</div>
						<div class="wl-config">
							<div class="wl-group">
								<h3>Style</h3>
								<div class="wl-fields">
									<label class="field">
										<span class="label">Font</span>
										<select
											value={cl.style?.font ?? COIN_LABEL_DEFAULTS.font}
											onchange={(e) => patchCoinLabelStyle({ font: e.currentTarget.value })}
										>
											{#each fontOptions as name (name)}
												<option value={name}>{name}</option>
											{/each}
										</select>
									</label>
									<label class="field">
										<span class="label"
											>Size {(cl.style?.size ?? COIN_LABEL_DEFAULTS.size).toFixed(2)}</span
										>
										<input
											type="range"
											min={COIN_LABEL_BOUNDS.size[0]}
											max={COIN_LABEL_BOUNDS.size[1]}
											step="0.01"
											value={cl.style?.size ?? COIN_LABEL_DEFAULTS.size}
											oninput={(e) => patchCoinLabelStyle({ size: Number(e.currentTarget.value) })}
										/>
									</label>
									<label class="field">
										<span class="label">Colour (tint)</span>
										<ColorField
											value={cl.style?.tint ?? '#ffffff'}
											oninput={(hex) => patchCoinLabelStyle({ tint: hex })}
										/>
									</label>
								</div>
								<InfoTip label="Size and colour">
									Cash coins, collectors, payers and multipliers. The size is a multiple of the
									symbol. The label is bitmap text, so the colour MULTIPLIES the font's own colours:
									over the gold builtin, cyan reads green and pink reads orange. For a colour that
									reads true, pick the neutral <strong>silver</strong> builtin (it keeps its shading)
									or a white Font Maker font.
								</InfoTip>
							</div>

							<div class="wl-group">
								<h3>Cash format</h3>
								<div class="wl-fields">
									<label class="field">
										<span class="label">Show cash as</span>
										<select
											value={cl.cash?.format ?? 'money'}
											onchange={(e) => {
												const format = e.currentTarget.value as 'money' | 'betMultiple';
												patchCoinLabel((d) => (d.cash = { ...d.cash, format }));
											}}
										>
											<option value="money">Money (1.50 $)</option>
											<option value="betMultiple">× bet (1.5×)</option>
										</select>
									</label>
									<label class="field">
										<span class="label">Decimals</span>
										<select
											value={cl.cash?.decimals === undefined ? '' : String(cl.cash.decimals)}
											onchange={(e) => {
												const v = e.currentTarget.value;
												const decimals = v === '' ? undefined : Number(v);
												patchCoinLabel((d) => (d.cash = { ...d.cash, decimals }));
											}}
										>
											<option value="">Default</option>
											{#each [0, 1, 2, 3, 4] as n (n)}
												<option value={String(n)}>At least {n}</option>
											{/each}
										</select>
									</label>
									<div class="field">
										<span class="label">Trim trailing zeros</span>
										<label class="switch sm" class:on={cl.cash?.trimZeros === true}>
											<input
												type="checkbox"
												checked={cl.cash?.trimZeros === true}
												onchange={(e) => {
													const trimZeros = e.currentTarget.checked;
													patchCoinLabel((d) => (d.cash = { ...d.cash, trimZeros }));
												}}
											/>
											<span class="track"><span class="knob"></span></span>
											<span class="switch-label">{cl.cash?.trimZeros === true ? 'On' : 'Off'}</span>
										</label>
									</div>
								</div>
								<InfoTip label="Decimals and trim">
									<strong>Decimals</strong> is the fewest printed; a digit that is not zero is never
									cut, so the label can never read as a different amount. <strong>Trim</strong> drops
									every trailing zero (3.00 $ → 3 $, 1.50 $ → 1.5 $).
								</InfoTip>
							</div>

							<div class="wl-group">
								<h3>Jackpots</h3>
								{#if data.respinModes.length > 1}
									<div class="wl-fields">
										<label class="field">
											<span class="label">Mode</span>
											<select
												value={clMode?.id}
												onchange={(e) => (clModeId = e.currentTarget.value)}
											>
												{#each data.respinModes as mode (mode.id)}
													<option value={mode.id}>{mode.label}</option>
												{/each}
											</select>
										</label>
									</div>
									<InfoTip label="Tiers">
										The tiers of the respin mode picked here. A label is kept by tier name, so a
										tier two modes share shares its label.
									</InfoTip>
								{/if}
								{#each clTiers as tier (tier)}
									{@const entry = cl.jackpots?.[tier]}
									<div class="wl-fields">
										<label class="field">
											<span class="label">{tier} text</span>
											<input
												type="text"
												placeholder={tier}
												value={entry?.text ?? ''}
												onchange={(e) => patchCoinLabelTier(tier, { text: e.currentTarget.value })}
											/>
										</label>
										<label class="field">
											<span class="label">Font</span>
											<select
												value={entry?.style?.font ?? ''}
												onchange={(e) =>
													patchCoinLabelTier(tier, { style: { font: e.currentTarget.value } })}
											>
												<option value="">Same as cash</option>
												{#each fontOptions as name (name)}
													<option value={name}>{name}</option>
												{/each}
											</select>
										</label>
										<label class="field">
											<span class="label"
												>Size {(
													entry?.style?.size ??
													cl.style?.size ??
													COIN_LABEL_DEFAULTS.size
												).toFixed(2)}</span
											>
											<input
												type="range"
												min={COIN_LABEL_BOUNDS.size[0]}
												max={COIN_LABEL_BOUNDS.size[1]}
												step="0.01"
												value={entry?.style?.size ?? cl.style?.size ?? COIN_LABEL_DEFAULTS.size}
												oninput={(e) =>
													patchCoinLabelTier(tier, {
														style: { size: Number(e.currentTarget.value) },
													})}
											/>
										</label>
										<label class="field">
											<span class="label">Colour (tint)</span>
											<ColorField
												value={entry?.style?.tint ?? cl.style?.tint ?? '#ffffff'}
												oninput={(hex) => patchCoinLabelTier(tier, { style: { tint: hex } })}
											/>
										</label>
									</div>
								{/each}
								<InfoTip label="Jackpot labels">
									One row per jackpot tier in the Game Config (MINI, MINOR, MAJOR and GRAND when it
									declares none). Blank text prints the tier's name; a multiplied jackpot keeps its
									"×2". An unset style uses the cash style above.
								</InfoTip>
							</div>

							<div class="wl-group">
								<h3>Placement</h3>
								{#if clPlaceSymbols.length}
									<div class="wl-fields">
										<label class="field">
											<span class="label">Placement for</span>
											<select
												value={clPlaceSymbol ?? ''}
												onchange={(e) => (clPlaceSymbol = e.currentTarget.value || undefined)}
											>
												<option value="">Every coin</option>
												{#each clPlaceSymbols as name (name)}
													<option value={name}
														>{name}{cl.symbols?.[name] ? ' (own placement)' : ''}</option
													>
												{/each}
											</select>
										</label>
										{#if clPlaceSymbol !== undefined && clOwnPlacement}
											{@const placed = clPlaceSymbol}
											<IconButton
												icon="reset"
												label={`Use every coin's placement for ${placed}`}
												onclick={() => resetCoinLabelSymbolPlacement(placed)}
											/>
										{/if}
									</div>
									<InfoTip label="Placement for">
										<strong>Every coin</strong> places the label on every coin symbol. Pick a symbol to
										give it its own placement — a collector whose art puts the value's plate elsewhere.
										A field you leave alone there follows every coin's.
									</InfoTip>
								{/if}
								<div class="wl-fields">
									{#each CL_AXES as axis (axis.key)}
										<label class="field">
											<span class="label"
												>{axis.label}
												{(clPlacement[axis.key] ?? COIN_LABEL_DEFAULTS[axis.key]).toFixed(2)}</span
											>
											<input
												type="range"
												min={COIN_LABEL_BOUNDS.offset[0]}
												max={COIN_LABEL_BOUNDS.offset[1]}
												step="0.01"
												value={clPlacement[axis.key] ?? COIN_LABEL_DEFAULTS[axis.key]}
												oninput={(e) =>
													patchCoinLabelPlacement({ [axis.key]: Number(e.currentTarget.value) })}
											/>
										</label>
									{/each}
									<label class="field">
										<span class="label"
											>Scale {(clPlacement.scale ?? COIN_LABEL_DEFAULTS.scale).toFixed(2)}</span
										>
										<input
											type="range"
											min={COIN_LABEL_BOUNDS.scale[0]}
											max="2"
											step="0.05"
											value={clPlacement.scale ?? COIN_LABEL_DEFAULTS.scale}
											oninput={(e) =>
												patchCoinLabelPlacement({ scale: Number(e.currentTarget.value) })}
										/>
									</label>
									<label class="field">
										<span class="label"
											>Max width {(clPlacement.maxWidth ?? COIN_LABEL_DEFAULTS.maxWidth).toFixed(
												2,
											)}</span
										>
										<input
											type="range"
											min={COIN_LABEL_BOUNDS.maxWidth[0]}
											max={COIN_LABEL_BOUNDS.maxWidth[1]}
											step="0.05"
											value={clPlacement.maxWidth ?? COIN_LABEL_DEFAULTS.maxWidth}
											oninput={(e) =>
												patchCoinLabelPlacement({ maxWidth: Number(e.currentTarget.value) })}
										/>
									</label>
								</div>
								<InfoTip label="Offsets">
									Offsets move the label from the centre of the cell, in symbol sizes (Y down). A
									label wider than <strong>Max width</strong> shrinks to fit it.
								</InfoTip>
							</div>

							<div class="wl-group">
								<h3>Animation</h3>
								<div class="wl-fields">
									{#each CL_POPS as popRow (popRow.key)}
										{@const pop = cl.animation?.[popRow.key]}
										{@const popOn = popRow.on ? pop?.enabled !== false : pop?.enabled === true}
										<div class="field">
											<span class="label">{popRow.label}</span>
											<label class="switch sm" class:on={popOn}>
												<input
													type="checkbox"
													checked={popOn}
													onchange={(e) =>
														patchCoinLabelPop(popRow.key, { enabled: e.currentTarget.checked })}
												/>
												<span class="track"><span class="knob"></span></span>
												<span class="switch-label">{popOn ? 'On' : 'Off'}</span>
											</label>
										</div>
										<label class="field" class:disabled={!popOn}>
											<span class="label"
												>Pop scale {(pop?.scale ?? COIN_LABEL_DEFAULTS.popScale).toFixed(2)}</span
											>
											<input
												type="range"
												min={COIN_LABEL_BOUNDS.popScale[0]}
												max="2"
												step="0.05"
												disabled={!popOn}
												value={pop?.scale ?? COIN_LABEL_DEFAULTS.popScale}
												oninput={(e) =>
													patchCoinLabelPop(popRow.key, { scale: Number(e.currentTarget.value) })}
											/>
										</label>
										<label class="field" class:disabled={!popOn}>
											<span class="label">Pop length {pop?.ms ?? COIN_LABEL_DEFAULTS.popMs}ms</span>
											<input
												type="range"
												min="60"
												max="1000"
												step="20"
												disabled={!popOn}
												value={pop?.ms ?? COIN_LABEL_DEFAULTS.popMs}
												oninput={(e) =>
													patchCoinLabelPop(popRow.key, { ms: Number(e.currentTarget.value) })}
											/>
										</label>
									{/each}
									<label class="field">
										<span class="label">Count-up length (ms)</span>
										<input
											type="number"
											min={COIN_LABEL_BOUNDS.countMs[0]}
											max={COIN_LABEL_BOUNDS.countMs[1]}
											step="10"
											placeholder="Coded"
											value={cl.animation?.countMs ?? ''}
											onchange={(e) => {
												const v = e.currentTarget.value;
												const countMs = v === '' ? undefined : Number(v);
												patchCoinLabel((d) => (d.animation = { ...d.animation, countMs }));
											}}
										/>
									</label>
									<label class="field">
										<span class="label">Hit readout hold (ms)</span>
										<input
											type="number"
											min={COIN_LABEL_BOUNDS.hitMs[0]}
											max={COIN_LABEL_BOUNDS.hitMs[1]}
											step="10"
											placeholder={`Coded (${COIN_LABEL_DEFAULTS.hitMs})`}
											value={cl.animation?.hitMs ?? ''}
											onchange={(e) => {
												const v = e.currentTarget.value;
												const hitMs = v === '' ? undefined : Number(v);
												patchCoinLabel((d) => (d.animation = { ...d.animation, hitMs }));
											}}
										/>
									</label>
								</div>
								<InfoTip label="Pops and timing">
									The first two pops are off by default. <strong>Count-up length</strong> is how
									long a label takes to count to its new value when a payer pays it or a multiplier
									boosts it (coded 600 ms). Each step of a collector's collect scales with it —
									350/600 of the length, as coded (350 ms) — so the collect stays quicker. Blank
									keeps the coded lengths. When a Boost or Multiply enhancement hits a coin, the
									coin first shows what hit it ("×3", "+5.00 $", worded in Win Text) in this label's
									look for the
									<strong>hit readout hold</strong> (0 = straight to the count), with its own pop — on
									unless you turn it off.
								</InfoTip>
							</div>

							{#if doc.coinLabel}
								<button
									type="button"
									class="ghost wl-reset"
									onclick={() => (doc = clearCoinLabel(doc))}
								>
									Reset coin label
								</button>
							{/if}
						</div>
					</section>
				{/if}

				{#if !data.coinBoard || doc.winCycle}
					<section class="winline" class:expanded={wcOn}>
						<div class="wl-head">
							<div class="wl-text">
								<h2>
									Winning symbols after the spin <InfoTip>
										Keep the round's winning symbols animating on the resting board until the player
										spins again, instead of freezing on their post-win frame. A spin that paid
										several lines steps through them one line at a time, in the order the round paid
										them, then starts over. Autoplay and space-hold skip it, since the next spin is
										already on its way.
									</InfoTip>
								</h2>
							</div>
							<label class="switch" class:on={wcOn}>
								<input
									type="checkbox"
									checked={wcOn}
									onchange={(e) => (doc = setWinCycleEnabled(doc, e.currentTarget.checked))}
								/>
								<span class="track"><span class="knob"></span></span>
								<span class="switch-label">{wcOn ? 'On' : 'Off'}</span>
							</label>
						</div>

						<div class="wl-config">
							<div class="wl-group">
								<div class="wl-fields">
									<div class="field">
										<span class="label">Darken the non-winning symbols</span>
										<label class="switch sm" class:on={wcDim}>
											<input
												type="checkbox"
												checked={wcDim}
												onchange={(e) =>
													(doc = setWinCycleDimNonWinning(doc, e.currentTarget.checked))}
											/>
											<span class="track"><span class="knob"></span></span>
											<span class="switch-label">{wcDim ? 'On' : 'Off'}</span>
										</label>
									</div>
								</div>
								<InfoTip label="Darken">
									While the win is celebrated — and until the player spins again — every symbol that
									is not part of a paying line is drawn darkened, so the winning line stands out.
									This is independent of the replay above: it applies even with "Winning symbols
									after the spin" off. A losing spin leaves the whole board at full brightness.
								</InfoTip>
							</div>

							<div class="wl-group">
								<div class="wl-fields">
									<div class="field">
										<span class="label">Wait for a spin press after a big win (free spins)</span>
										<label class="switch sm" class:on={wcHold}>
											<input
												type="checkbox"
												checked={wcHold}
												onchange={(e) =>
													(doc = setWinCycleHoldAfterBigWin(doc, e.currentTarget.checked))}
											/>
											<span class="track"><span class="knob"></span></span>
											<span class="switch-label">{wcHold ? 'On' : 'Off'}</span>
										</label>
									</div>
								</div>
								<InfoTip label="Hold after a big win">
									Free spins normally run one after another on their own, so closing a big win in
									the middle of a feature hands straight over to the next spin and the reels start
									rolling before the player has read the board. Turn this on and the feature rests
									on the winning board instead — with the replay above narrating its paying lines —
									and the next free spin only starts when the player presses spin. The button stays
									live and reads SPIN for as long as the game waits. The last free spin's big win is
									not held (the free-spin outro follows it, and that already waits for a press), and
									autoplay or space-hold skips the wait, since the player has asked for hands-off
									play.
								</InfoTip>
							</div>

							<div class="wl-group">
								<div class="wl-fields">
									<div class="field">
										<span class="label">Hold the spin button to keep spinning</span>
										<label class="switch sm" class:on={wcSpinHold}>
											<input
												type="checkbox"
												checked={wcSpinHold}
												onchange={(e) =>
													(doc = setWinCycleSpinButtonHold(doc, e.currentTarget.checked))}
											/>
											<span class="track"><span class="knob"></span></span>
											<span class="switch-label">{wcSpinHold ? 'On' : 'Off'}</span>
										</label>
									</div>
								</div>
								<InfoTip label="Hold to spin">
									Turn this on and pressing and holding the spin button plays like holding Space:
									after a moment the button spins (or stops a spin already rolling), then rounds
									keep coming in turbo until the player lets go. A quick press stays an ordinary
									spin. Off, the button only takes a click. Holding Space works either way, and
									neither is offered where the jurisdiction forbids autoplay.
								</InfoTip>
							</div>
						</div>

						{#if wcOn}
							<div class="wl-config">
								<div class="wl-group">
									<div class="wl-fields">
										<label class="field">
											<span class="label">Gap between lines {wcDelay.toFixed(2)}s</span>
											<input
												type="range"
												min="0"
												max="3"
												step="0.05"
												value={wcDelay}
												oninput={(e) =>
													(doc = setWinCycleDelay(doc, Number(e.currentTarget.value)))}
											/>
										</label>
										<div class="field">
											<span class="label">Replay the win line too</span>
											<label class="switch sm" class:on={wcShowLine}>
												<input
													type="checkbox"
													checked={wcShowLine}
													onchange={(e) =>
														(doc = setWinCycleShowLine(doc, e.currentTarget.checked))}
												/>
												<span class="track"><span class="knob"></span></span>
												<span class="switch-label">{wcShowLine ? 'On' : 'Off'}</span>
											</label>
										</div>
										<div class="field" class:disabled={!wcShowLine}>
											<span class="label">Replay the win text too</span>
											<label class="switch sm" class:on={wcShowText && wcShowLine}>
												<input
													type="checkbox"
													disabled={!wcShowLine}
													checked={wcShowText}
													onchange={(e) =>
														(doc = setWinCycleShowText(doc, e.currentTarget.checked))}
												/>
												<span class="track"><span class="knob"></span></span>
												<span class="switch-label">{wcShowText ? 'On' : 'Off'}</span>
											</label>
										</div>
										<div class="field">
											<span class="label">Replay the win message too</span>
											<label class="switch sm" class:on={wcShowMessage}>
												<input
													type="checkbox"
													checked={wcShowMessage}
													onchange={(e) =>
														(doc = setWinCycleShowMessage(doc, e.currentTarget.checked))}
												/>
												<span class="track"><span class="knob"></span></span>
												<span class="switch-label">{wcShowMessage ? 'On' : 'Off'}</span>
											</label>
										</div>
									</div>
									<InfoTip label="Replay options">
										On (the default), each pass also draws that line and stamps its amount — the
										full per-win narration on repeat. Off, the replay re-animates the winning
										symbols only and leaves the board's line as the spin left it. "Replay the win
										text too" gates just the stamped amount, so you can keep the line replaying
										without the number. The Win lines section above still has the final say: with
										the overlay off, nothing is drawn either way, and a scatter win never draws a
										line but still lights its symbols. "Replay the win message too" is independent
										of the line and defaults OFF: turn it on to re-show that win's info toast ("You
										win $X with N Bananas") on every pass, otherwise the message only shows once
										when the round first presents.
									</InfoTip>
								</div>
							</div>
						{/if}
					</section>
				{/if}

				{#if !data.coinBoard || doc.winExplode}
					<section class="winline" class:expanded={weOn}>
						<div class="wl-head">
							<div class="wl-text">
								<h2>
									Winning symbols explode <InfoTip>
										When a win has finished playing, each winning symbol plays its <strong
											>Explosion</strong
										> animation before settling back into its post-win art — the symbol goes out with
										a pop instead of simply stopping. It is not removed from the board: taking symbols
										off stays the job of the cascade, or of "Clear the board" in Reel behaviour.
									</InfoTip>
								</h2>
							</div>
							<label class="switch" class:on={weOn}>
								<input
									type="checkbox"
									checked={weOn}
									onchange={(e) => (doc = setWinExplodeEnabled(doc, e.currentTarget.checked))}
								/>
								<span class="track"><span class="knob"></span></span>
								<span class="switch-label">{weOn ? 'On' : 'Off'}</span>
							</label>
						</div>

						<div class="wl-config">
							<div class="wl-group">
								<div class="wl-fields">
									<label class="field">
										<span class="label">Longest win beat (ms)</span>
										<input
											type="number"
											min={WIN_BEAT_MAX_MS_MIN}
											max={WIN_BEAT_MAX_MS_MAX}
											step="50"
											placeholder="Unset"
											value={wbMaxMs ?? ''}
											onchange={(e) => setWinBeatMax(e.currentTarget.value)}
										/>
									</label>
								</div>
								<InfoTip label="Win beat cap">
									The longest ONE winning symbol may hold the round — its <strong>Win</strong>
									animation, and the <strong>Explosion</strong> the switch above adds after it.
									Leave the box empty and there is no limit: every beat runs for exactly as long as
									its art does, which is the pace the animation was authored at. Fill it in and
									anything longer is cut short there, in milliseconds ({WIN_BEAT_MAX_MS_MIN}–{WIN_BEAT_MAX_MS_MAX}).
									It only ever shortens — a symbol whose animation is already quicker is untouched.
									Worth reaching for on a cascading game, where a two-second win is paid once per
									tumble and a three-step cascade spends six seconds celebrating before the next
									spin is released. This is independent of the pop above and applies with it off.
								</InfoTip>
							</div>
						</div>

						{#if weOn}
							<div class="wl-config">
								<div class="wl-group">
									<InfoTip label="Explosion art">
										Bind the art in the <strong>Explosion</strong> column of the grid below — this switch
										plays whatever is there, and a symbol with nothing bound falls back the way it always
										does. The pop happens once, on the spin's own win presentation: the resting replay
										above re-lights the same symbols until the next spin and deliberately does not pop
										them again. A symbol hidden underneath a stacked picture is skipped too, since the
										tall picture is what is drawn there.
									</InfoTip>
								</div>
							</div>
						{/if}
					</section>
				{/if}

				<section class="winline symbolsounds" class:expanded={true}>
					<div class="wl-head">
						<div class="wl-text">
							<h2>Symbol sounds</h2>
							<p class="wl-sub">
								Moved. A cue one symbol makes entering a state is picked in
								<a href={resolve('/sound')}>Invisible Sound</a>, under
								<strong>Per-symbol cues</strong> — next to the game-wide moment it overrides and the library
								it is picked from.
							</p>
						</div>
					</div>
				</section>

				{#if !data.coinBoard || anticipationOverridden}
					<section class="winline anticipation" class:expanded={true}>
						<div class="wl-head">
							<div class="wl-text">
								<h2>
									Reel anticipation <InfoTip>
										The escalating tease the game plays while a big win is still reachable on the
										reels yet to stop. Pick the activation STING and the sustained LOOP sounds once
										for the whole mode; then, per configured big-win tier, style the intensity (the
										camera zoom, the overlay rig's scale / opacity / tint, and the loop + sting
										volumes), climbing as the reachable win crosses each tier. The mode itself is
										turned on and off from Flow; this only styles it. Leave a field at its default
										to keep the game's coded value.
									</InfoTip>
								</h2>
							</div>
							{#if anticipationOverridden}
								<div class="hl-actions">
									<span class="badge">overridden</span>
									<button type="button" class="ghost" onclick={resetAnticipation}>
										Reset to default
									</button>
								</div>
							{/if}
						</div>

						{#if !data.anticipationArmed}
							<p class="hl-off">
								Not used — no flow turns it on, so the game never teases and none of its art ships.
								Add the <code>enableAnticipationMode</code> action in Invisible Flow to use it.
							</p>
						{/if}

						<div class="wl-config">
							<div class="wl-group">
								<div class="ant-fields">
									<div class="field">
										<span class="label">Overlay rig</span>
										<select
											value={doc.anticipation?.spineKey ?? ''}
											onchange={(e) => setAnticipationRig(e.currentTarget.value)}
										>
											<option value="">Default (coded anticipation rig)</option>
											{#each anticipationRigBundles as b (b.key)}
												<option value={b.key}>{b.name}</option>
											{/each}
										</select>
										<InfoTip>
											The per-reel overlay skeleton. The default is the game's built-in
											<code>anticipation</code> rig; a swapped bundle must expose the
											<code>anticipation_intro / _loop / _out</code> animations (the game still owns the
											intro → loop → out chaining).
										</InfoTip>
									</div>

									<div class="field">
										<span class="label">Overlay animation</span>
										{#if anticipationAnimations.length}
											<select
												value={doc.anticipation?.animationSet ?? 'anticipation'}
												onchange={(e) =>
													setAnticipationAnimation(
														e.currentTarget.value === 'anticipation' ? '' : e.currentTarget.value,
													)}
											>
												{#each anticipationSets as base (base)}
													<option value={base}>
														{base}{base === 'anticipation' ? ' (unnumbered — default)' : ''}
													</option>
												{/each}
											</select>
										{:else}
											<input
												type="text"
												placeholder="anticipation"
												value={doc.anticipation?.animationSet ?? ''}
												oninput={(e) => setAnticipationAnimation(e.currentTarget.value)}
											/>
										{/if}
										<InfoTip>
											Which animation SET the overlay plays — a rig's differently-sized
											anticipations. The game appends <code>_intro / _loop / _out</code>, so this is
											the base name (e.g. <code>anticipation3</code> →
											<code>anticipation3_intro</code>). The unnumbered
											<code>anticipation</code> is the game's default.
										</InfoTip>
									</div>

									<div class="field">
										<span class="label">Overlay size (cells)</span>
										<div class="ant-size">
											<label>
												<span>Width</span>
												<input
													type="number"
													min="0.1"
													step="0.1"
													placeholder="0.56"
													value={doc.anticipation?.overlayWidthCells ?? ''}
													oninput={(e) =>
														setAnticipationOverlaySize('width', e.currentTarget.value)}
												/>
											</label>
											<label>
												<span>Height</span>
												<input
													type="number"
													min="0.1"
													step="0.1"
													placeholder="1.6"
													value={doc.anticipation?.overlayHeightCells ?? ''}
													oninput={(e) =>
														setAnticipationOverlaySize('height', e.currentTarget.value)}
												/>
											</label>
										</div>
										<InfoTip>
											The overlay box the animation is scaled to fit, in cells (1 = one symbol). The
											coded default is a narrow beam (<code>0.56 × 1.6</code>); for a full-column
											anticipation set the height to your reel's row count (e.g. <code>5</code>) and
											the width to about <code>1</code>. Leave blank to keep the coded beam.
										</InfoTip>
									</div>

									<div class="field">
										<span class="label">Sounds</span>
										<InfoTip>
											The tease's activation STING and sustained LOOP are picked in
											<a href={resolve('/sound')}>Invisible Sound</a>, with the rest of the game's
											audio. Their per-tier VOLUMES stay here — they are part of the intensity ramp
											below, not a choice of sound.
										</InfoTip>
									</div>
								</div>

								{#if bigTiers.length === 0}
									<p class="wl-note">
										This project has no big-win tiers yet, so there's nothing to style. Add big-win
										tiers in <strong>Invisible Game Config</strong> (<code>/config</code> → “Big win tiers”)
										first — one anticipation FX column then appears here per big tier.
									</p>
								{:else}
									<div class="ant-tiers">
										{#each bigTiers as tier, rank (tier.alias)}
											{@const count = bigTiers.length}
											<div class="ant-tier">
												<h3>{tier.name}</h3>
												<label class="field">
													<span class="label">
														Zoom ×{anticipationFieldValue(
															doc,
															tier.alias,
															rank,
															count,
															'zoom',
														).toFixed(2)}
													</span>
													<input
														type="range"
														min="1"
														max="1.6"
														step="0.01"
														value={anticipationFieldValue(doc, tier.alias, rank, count, 'zoom')}
														oninput={(e) =>
															patchAnticipationTier(tier.alias, {
																zoom: Number(e.currentTarget.value),
															})}
													/>
												</label>
												<label class="field">
													<span class="label">
														Overlay scale ×{anticipationFieldValue(
															doc,
															tier.alias,
															rank,
															count,
															'overlayScale',
														).toFixed(2)}
													</span>
													<input
														type="range"
														min="0.5"
														max="2"
														step="0.01"
														value={anticipationFieldValue(
															doc,
															tier.alias,
															rank,
															count,
															'overlayScale',
														)}
														oninput={(e) =>
															patchAnticipationTier(tier.alias, {
																overlayScale: Number(e.currentTarget.value),
															})}
													/>
												</label>
												<label class="field">
													<span class="label">
														Overlay opacity {anticipationFieldValue(
															doc,
															tier.alias,
															rank,
															count,
															'overlayAlpha',
														).toFixed(2)}
													</span>
													<input
														type="range"
														min="0"
														max="1"
														step="0.01"
														value={anticipationFieldValue(
															doc,
															tier.alias,
															rank,
															count,
															'overlayAlpha',
														)}
														oninput={(e) =>
															patchAnticipationTier(tier.alias, {
																overlayAlpha: Number(e.currentTarget.value),
															})}
													/>
												</label>
												<label class="field">
													<span class="label">Overlay tint</span>
													<ColorField
														value={anticipationFieldValue(
															doc,
															tier.alias,
															rank,
															count,
															'overlayTint',
														)}
														oninput={(hex) =>
															patchAnticipationTier(tier.alias, {
																overlayTint: hex,
															})}
													/>
												</label>
												<label class="field">
													<span class="label">
														Loop volume {anticipationFieldValue(
															doc,
															tier.alias,
															rank,
															count,
															'soundVolume',
														).toFixed(2)}
													</span>
													<input
														type="range"
														min="0"
														max="1"
														step="0.05"
														value={anticipationFieldValue(
															doc,
															tier.alias,
															rank,
															count,
															'soundVolume',
														)}
														oninput={(e) =>
															patchAnticipationTier(tier.alias, {
																soundVolume: Number(e.currentTarget.value),
															})}
													/>
												</label>
												<label class="field">
													<span class="label">
														Sting volume {anticipationFieldValue(
															doc,
															tier.alias,
															rank,
															count,
															'stingVolume',
														).toFixed(2)}
													</span>
													<input
														type="range"
														min="0"
														max="1"
														step="0.05"
														value={anticipationFieldValue(
															doc,
															tier.alias,
															rank,
															count,
															'stingVolume',
														)}
														oninput={(e) =>
															patchAnticipationTier(tier.alias, {
																stingVolume: Number(e.currentTarget.value),
															})}
													/>
												</label>
											</div>
										{/each}
									</div>
									<InfoTip label="Tint">
										A white tint (<code>#ffffff</code>) leaves the overlay's own colours; a hotter
										tint multiplies over them — the coded defaults ramp white → hot orange as the
										tiers climb. The reel-tease mode is armed from Flow (enable / disable
										anticipation); with it off, none of this renders.
									</InfoTip>
								{/if}
							</div>
						</div>
					</section>
				{/if}

				{#if symbolNames.length === 0}
					<p class="muted">No symbols defined for this game type.</p>
				{:else}
					{#if unplayedCount}
						<div class="unplayed-note">
							<span>
								<strong>
									{unplayedCount}
									{unplayedCount === 1 ? 'state carries' : 'states carry'} art the game never plays
								</strong>
								— each listed on its row. It still ships with the game until it is cleared.
							</span>
							<button type="button" class="ghost" onclick={() => clearUnplayed()}>Clear all</button>
						</div>
					{/if}
					<table class="grid" style="--cell: {previewSize}px">
						<colgroup>
							<col class="rowhead-col" />
							{#each gridColumnIds as id (id)}<col />{/each}
						</colgroup>
						{#snippet stateHeads(
							columns: readonly SymbolState[],
							rows: readonly string[],
							tokens = false,
						)}
							<tr>
								<th class="corner">Symbol</th>
								{#each columns as state (state)}
									<th title={stateHint(state, tokens)}>
										{STATE_LABELS[state]}
										{#if state === 'static' && columns.length > 1}
											<button
												type="button"
												class="copy-static head"
												title="Copy every symbol's Static art to all its other states (reskin)"
												onclick={() => copyStatic(rows)}>⇉ all</button
											>
										{/if}
									</th>
								{/each}
							</tr>
						{/snippet}
						{#snippet gridRow(symbol: string, columns: readonly SymbolState[])}
							{@const named = doc.names?.[symbol]}
							{@const tierOf = jackpotArtKeyParts(symbol)}
							<tr class:tier-row={!!tierOf}>
								<th class="rowhead">
									{#if tierOf}
										<span class="sym-id">{tierOf.coin}</span>
										<span
											class="roles"
											title="This tier's own art for {tierOf.coin}. A state left empty draws {tierOf.coin}'s art."
										>
											<span class="role">{tierOf.tier} jackpot</span>
										</span>
									{:else}
										<span class="sym-id">{symbol}</span>
									{/if}
									{#if data.holdAndWinRoles[symbol]}
										<span class="roles" title="Hold and Win role, from Invisible Game Config">
											{#each data.holdAndWinRoles[symbol] as role (role)}
												<span class="role">{role}</span>
											{/each}
										</span>
									{/if}
									{#if spinsOnly[symbol]}
										<span
											class="roles"
											title="Dealt only by spins bonus modes' reels (Invisible Game Config), never in the base game — its states here are what those modes show"
										>
											{#each spinsOnly[symbol] as label (label)}
												<span class="role">{label} only</span>
											{/each}
										</span>
									{/if}
									{#if caps.pots && data.tokenPots[symbol]}
										<span
											class="roles"
											title="Pots overlay token, from Invisible Game Config — drawn over a cell, never dealt by a reel"
										>
											{#each data.tokenPots[symbol] as pot (pot)}
												<span class="role">token → {pot}</span>
											{/each}
										</span>
									{/if}
									{#if unplayed[symbol]}
										<span
											class="unplayed"
											title="Set on states the game never plays for {symbol}: they ship but never show"
										>
											Never played: {unplayed[symbol].states
												.map((state) => STATE_LABELS[state])
												.join(' · ')}
											<button type="button" onclick={() => clearUnplayed(symbol)}>Clear</button>
										</span>
									{/if}
									{#if !tierOf}
										<!-- The DISPLAY NAME: what the game calls this symbol out loud. Invisible Win
										     Text prints it as {symbolName}, so a win says "4 Bananas" instead of the
										     unspeakable id — or "4 of a kind", which is what it had to say before a
										     symbol had a word. Both forms are typed because "{count} {symbolName}"
										     always reads with a number in front of it and guessed plurals are wrong
										     ("Cherrys"); plural left blank just reuses the singular. -->
										<input
											class="sym-name"
											value={named?.singular ?? ''}
											placeholder="Name"
											title="What the game calls {symbol} in win messages (singular)"
											oninput={(e) => setName(symbol, 'singular', e.currentTarget.value)}
										/>
										<input
											class="sym-name plural"
											value={named?.plural ?? ''}
											placeholder={named?.singular ? `${named.singular} (plural)` : 'Plural'}
											title="The plural form, used whenever the count isn't 1. Blank reuses the name."
											oninput={(e) => setName(symbol, 'plural', e.currentTarget.value)}
										/>
									{/if}
								</th>
								{#each columns as state (state)}
									{@const eff = effectiveCell(doc, data.defaults, symbol, state)}
									{@const fx = symbolFxOf(doc, symbol, state)}
									{#if !rowStates(symbol).includes(state)}
										<td>
											<div
												class="cell-off"
												title="{symbol} never plays {STATE_LABELS[state]}"
											></div>
										</td>
									{:else}
										<td>
											<button
												type="button"
												class="cell"
												class:overridden={eff.overridden}
												class:focused={isFocused(symbol, state)}
												class:empty={!eff.cell}
												class:inherited={!!eff.inheritedFrom}
												onclick={() => openCell(symbol, state)}
												title={cellTitle(eff, state)}
											>
												<div class="preview">
													{#if !eff.cell}
														<span class="chip">unset</span>
													{:else if eff.cell.type === 'sprite'}
														<SymbolSpritePreview
															frame={eff.cell.assetKey}
															index={spriteIndex}
															size={previewSize}
														/>
													{:else if eff.cell.type === 'flipbook'}
														<!-- A STILL first frame, not a player. Grid rig cells animate (via the
														     shared <SymbolRigStage> WebGL surface); a flipbook deliberately does
														     not: N cells each running their own ticker would cost far more than the
														     one rig stage, and the thing the grid has to answer is "which clip is
														     bound here", which a first frame + the clip's name answers. Scrub
														     playback lives in /flipbook, which owns the clip. -->
														{@const frame = clipFirstFrame(eff.cell.clipId)}
														<div class="flipbook-cell">
															{#if frame}
																<SymbolSpritePreview
																	{frame}
																	index={spriteIndex}
																	size={previewSize}
																/>
															{:else}
																<span class="chip" title={cellLabel(eff.cell)}>no frames</span>
															{/if}
															<span class="chip flip" title={cellLabel(eff.cell)}>
																{clipLabel(eff.cell.clipId)}
															</span>
														</div>
													{:else}
														<div
															class="rig-target"
															data-rig-key={eff.cell.previewKey ?? eff.cell.assetKey}
															data-rig-anim={eff.cell.animationName ?? ''}
														>
															<span class="chip rig" title={cellLabel(eff.cell)}>
																<span class="chip-key">{displayKey(eff.cell)}</span>
																{#if eff.cell.animationName}
																	<span class="chip-anim">{eff.cell.animationName}</span>
																{/if}
															</span>
														</div>
													{/if}
												</div>
												<div class="cell-foot">
													{#if eff.overridden}<span class="badge">edited</span>{/if}
													<!-- The grid cannot COMPOSITE a cell's layers over its base art (one shared
													     WebGL canvas for every rig cell), so it says how many there are
													     instead — the one thing about them a thumbnail could otherwise hide
													     completely. -->
													{#if eff.cell?.layers?.length}
														<span
															class="badge layers"
															title={eff.cell.layers.map(layerLabel).join('\n')}
														>
															+{eff.cell.layers.length}
															{eff.cell.layers.length === 1 ? 'layer' : 'layers'}
														</span>
													{/if}
													{#if fx?.length}
														<span class="badge fx" title={symbolFxTitle(fx)}>
															✦{fx.length > 1 ? ` ${fx.length}` : ''}
														</span>
													{/if}
													{#if eff.inheritedFrom}
														<span class="badge inherits">
															inherits {STATE_LABELS[eff.inheritedFrom] ?? eff.inheritedFrom}
														</span>
													{/if}
												</div>
											</button>
											{#if eff.overridden}
												<button
													type="button"
													class="reset"
													title="Reset to default"
													onclick={(e) => {
														e.stopPropagation();
														resetCell(symbol, state);
													}}>↺</button
												>
											{/if}
											{#if state === 'static' && eff.cell && rowStates(symbol).length > 1}
												<button
													type="button"
													class="copy-static"
													title="Copy this Static art to all of {symbol}'s other states"
													onclick={(e) => {
														e.stopPropagation();
														copyStatic([symbol]);
													}}>⇉</button
												>
											{/if}
										</td>
									{/if}
								{/each}
							</tr>
						{/snippet}
						{#if symbolRows.length}
							<thead>{@render stateHeads(symbolColumns, symbolRows)}</thead>
							<tbody>
								{#each symbolRows as symbol (symbol)}
									{@render gridRow(symbol, symbolColumns)}
								{/each}
							</tbody>
						{/if}
						{#if holdAndWinRows.length}
							<tbody>
								<tr class="group">
									<th colspan={gridColumns + 1}>
										Hold and Win <span class="group-note"
											>— the respin feature's coins and specials: each row offers the states the
											respin board plays for its role</span
										>
									</th>
								</tr>
								{@render stateHeads(holdAndWinColumns, holdAndWinRows)}
								{#each holdAndWinRows as symbol (symbol)}
									{@render gridRow(symbol, holdAndWinColumns)}
									{#each tierRowsOf(symbol) as tierRow (tierRow)}
										{@render gridRow(tierRow, holdAndWinColumns)}
									{/each}
								{/each}
							</tbody>
						{/if}
						{#if coinRows.length}
							<tbody>
								<tr class="group">
									<th colspan={gridColumns + 1}>
										Coins <span class="group-note"
											>— the pots overlay's tokens: each lands over a cell (Coin land), rests (Coin
											idle) and flies into its pot (Fly to meter)</span
										>
									</th>
								</tr>
								{@render stateHeads(coinColumns, coinRows, true)}
								{#each coinRows as symbol (symbol)}
									{@render gridRow(symbol, coinColumns)}
								{/each}
							</tbody>
						{/if}
					</table>
				{/if}
			</div>
			<SymbolRigStage container={gridScroll} {reloadToken} />
		</div>

		{#if (focus || stackedEdit) && draft}
			<aside class="panel">
				<div class="panel-head">
					<h2>
						{#if stackedEdit}
							{stackedEdit.symbol} · {stackedEdit.slot === 'winArt'
								? 'Winning tall picture'
								: 'Tall picture'}
						{:else if focus}
							{focus.symbol} · {STATE_LABELS[focus.state]}
						{/if}
					</h2>
					<button
						class="x"
						type="button"
						onclick={stackedEdit ? closeStackedArt : closeCell}
						title="Close">×</button
					>
				</div>

				<div class="field">
					<span class="label">Type</span>
					<div class="seg">
						{#each SYMBOL_CELL_TYPES as kind (kind)}
							{@const noClips = kind === 'flipbook' && clips.length === 0}
							<button
								type="button"
								class:active={draft.type === kind}
								disabled={noClips}
								title={noClips ? 'This project has no Flipbook clips yet' : ''}
								onclick={() => setDraftType(kind)}>{SYMBOL_CELL_TYPE_LABELS[kind]}</button
							>
						{/each}
					</div>
					{#if clips.length === 0}
						<p class="hint">
							No Flipbook clips in this project yet — author one in
							<a href={resolve('/flipbook')}>Invisible Flipbook</a>, then it appears here.
						</p>
					{/if}
				</div>

				{#if draft.type === 'sprite'}
					<div class="field">
						<span class="label">Frame</span>
						<!-- `scoped`: store `<manifest>::<region>` so a region name packed by several
						     atlases stays unambiguous. A bare name would collapse every symbol that reused
						     it (e.g. `frame_0000`) onto one shared texture in the game's flat cache. -->
						<RegionPicker
							scoped
							sheets={pickSheets}
							value={draft.assetKey}
							onSelect={(region) => {
								if (draft) draft.assetKey = region;
							}}
						/>
					</div>
					{#if draft.assetKey}
						<div class="field">
							<span class="label">Preview</span>
							<div class="panel-preview" bind:this={draftPreviewBox}>
								<SymbolSpritePreview frame={draft.assetKey} index={spriteIndex} size={120} />
							</div>
						</div>
					{/if}
				{:else if draft.type === 'flipbook'}
					<div class="field">
						<span class="label">Clip</span>
						<select
							value={draft.clipId ?? ''}
							onchange={(e) => setDraftClip(e.currentTarget.value)}
						>
							<option value="">Pick a clip…</option>
							{#each clips as c (c.id)}
								<option value={c.id}>{clipLabel(c.id)}</option>
							{/each}
						</select>
					</div>
					{#if draft.clipId}
						{@const frame = clipFirstFrame(draft.clipId)}
						{@const own = clipsById.get(draft.clipId)}
						{@render loopToggle()}
						{@render clipPlayback(own)}
						<div class="field">
							<span class="label">Preview</span>
							<div class="panel-preview" bind:this={draftPreviewBox}>
								<!-- First frame only — a still is fine and preferable here. The panel's RIG
								     preview is live because a rig cell's binding is (bundle, animation) and you
								     cannot tell those apart without playing them; a clip's identity is its name +
								     frame count, both shown above. /flipbook owns scrub playback. -->
								{#if frame}
									<SymbolSpritePreview {frame} index={spriteIndex} size={120} />
								{:else}
									<span class="chip">no frames</span>
								{/if}
							</div>
						</div>
						<p class="hint">
							Sheet: <code>{draft.assetKey || '—'}</code> — the clip's primary sheet, stored as this cell's
							asset key.
						</p>
					{/if}
				{:else}
					<div class="field">
						<span class="label">Rig bundle</span>
						<select
							value={draft.assetKey}
							onchange={(e) => {
								if (!draft) return;
								draft.assetKey = e.currentTarget.value;
								// Picking a real R2 bundle prefix supersedes the default's tool-only
								// previewKey, so the preview + the saved override use the chosen bundle.
								draft.previewKey = undefined;
								draft.animationName = '';
								draftAnimations = [];
							}}
						>
							<option value="">Pick a bundle…</option>
							{#each rigBundles as b (b.key)}
								<option value={b.key}>{b.name}</option>
							{/each}
						</select>
					</div>
					{#if draft.assetKey}
						<div class="field">
							<span class="label">Animation</span>
							{#if draftAnimations.length}
								<select
									value={draft.animationName ?? ''}
									onchange={(e) => {
										if (draft) draft.animationName = e.currentTarget.value;
									}}
								>
									<option value="">(first animation)</option>
									{#each draftAnimations as anim (anim)}
										<option value={anim}>{anim}</option>
									{/each}
								</select>
							{:else}
								<input
									type="text"
									placeholder="animation name"
									value={draft.animationName ?? ''}
									oninput={(e) => {
										if (draft) draft.animationName = e.currentTarget.value;
									}}
								/>
							{/if}
						</div>
						{@render loopToggle()}
						<div class="field">
							<span class="label">Preview</span>
							<div class="panel-preview" bind:this={draftPreviewBox}>
								<SymbolRigPreview
									bind:this={draftRigPreview}
									assetKey={draft.previewKey ?? draft.assetKey}
									animationName={draft.animationName}
									size={120}
									{reloadToken}
									onAnimations={(names) => (draftAnimations = names)}
								/>
							</div>
						</div>
					{/if}
				{/if}

				{#if !stackedEdit}
					<!-- LAYERS — extra art drawn WITH this state's own, each with its own blend mode.
					     A layer decorates the cell; it never replaces it, which is why this section sits
					     under the binding above rather than beside it. -->
					<div class="field layers">
						<span class="label">Layers</span>
						<InfoTip alignEnd>
							Extra art drawn with this state's own picture. Top of the list is drawn first —
							<strong>Behind</strong> puts a layer under the symbol, everything else goes over it.
						</InfoTip>
						{#if draft.layers?.length}
							<div class="layer-list">
								{#each draft.layers as layer, i (i)}
									{@const open = layerEditing === i}
									{@const bound = layerBindable(layer)}
									{@const blendable = canBlendLayerKind(layer.kind)}
									<div class="layer" class:open>
										<div class="layer-row">
											<button
												type="button"
												class="layer-head"
												class:unbound={!bound}
												onclick={() => {
													layerEditing = open ? null : i;
													layerAnimations = [];
												}}
											>
												<span class="layer-thumb">{@render layerThumb(layer, 30)}</span>
												<span class="layer-name">{layerLabel(layer)}</span>
												{#if layer.behind}<span class="chip">behind</span>{/if}
												{#if layer.dimWithSymbol === false}<span class="chip">no dim</span>{/if}
												{#if layer.blendMode && layer.blendMode !== 'normal'}
													<span class="chip">{BLEND_MODE_LABELS[layer.blendMode]}</span>
												{/if}
												{#if !bound}<span class="chip warn">unbound</span>{/if}
											</button>
											<div class="layer-ops">
												<button
													type="button"
													title="Move down (drawn later — closer to the front)"
													disabled={i === draft.layers.length - 1}
													onclick={() => moveLayer(i, 1)}>↓</button
												>
												<button
													type="button"
													title="Move up (drawn earlier — further back)"
													disabled={i === 0}
													onclick={() => moveLayer(i, -1)}>↑</button
												>
												<button
													type="button"
													title="Remove this layer"
													onclick={() => removeLayer(i)}>✕</button
												>
											</div>
										</div>
										{#if open}
											<div class="layer-edit">
												<div class="field">
													<span class="label">Type</span>
													<div class="seg">
														{#each BOOK_VFX_KINDS as kind (kind)}
															{@const noClips = kind === 'flipbook' && clips.length === 0}
															{@const noFx = kind === 'fx' && effects.length === 0}
															<button
																type="button"
																class:active={layer.kind === kind}
																disabled={noClips || noFx}
																onclick={() => setLayerKind(i, kind)}
																>{BOOK_VFX_KIND_LABELS[kind]}</button
															>
														{/each}
													</div>
												</div>

												{#if layer.kind === 'sprite'}
													<div class="field">
														<span class="label">Frame</span>
														<RegionPicker
															scoped
															sheets={pickSheets}
															value={layer.assetKey ?? ''}
															onSelect={(region) => (layer.assetKey = region || undefined)}
														/>
													</div>
												{:else if layer.kind === 'spine'}
													<div class="field">
														<span class="label">Rig bundle</span>
														<select
															value={layer.assetKey ?? ''}
															onchange={(e) => {
																layer.assetKey = e.currentTarget.value || undefined;
																layer.animationName = undefined;
																layerAnimations = [];
															}}
														>
															<option value="">Pick a bundle…</option>
															{#each rigBundles as b (b.key)}
																<option value={b.key}>{b.name}</option>
															{/each}
														</select>
													</div>
													{#if layer.assetKey}
														<div class="field">
															<span class="label">Animation</span>
															{#if layerAnimations.length}
																<select
																	value={layer.animationName ?? ''}
																	onchange={(e) =>
																		(layer.animationName = e.currentTarget.value || undefined)}
																>
																	<option value="">Pick an animation…</option>
																	{#each layerAnimations as anim (anim)}
																		<option value={anim}>{anim}</option>
																	{/each}
																</select>
															{:else}
																<input
																	type="text"
																	placeholder="animation name"
																	value={layer.animationName ?? ''}
																	oninput={(e) =>
																		(layer.animationName = e.currentTarget.value || undefined)}
																/>
															{/if}
														</div>
														<div class="field">
															<span class="label">Preview</span>
															<div class="panel-preview">
																<SymbolRigPreview
																	assetKey={layer.assetKey}
																	animationName={layer.animationName}
																	size={110}
																	{reloadToken}
																	onAnimations={(names) => (layerAnimations = names)}
																/>
															</div>
														</div>
													{/if}
												{:else if layer.kind === 'flipbook'}
													<div class="field">
														<span class="label">Clip</span>
														<select
															value={layer.clipId ?? ''}
															onchange={(e) => setLayerClip(i, e.currentTarget.value)}
														>
															<option value="">Pick a clip…</option>
															{#each clips as c (c.id)}
																<option value={c.id}>{clipLabel(c.id)}</option>
															{/each}
														</select>
													</div>
													{#if layer.clipId}
														{@const frame = clipFirstFrame(layer.clipId)}
														<div class="field">
															<span class="label">Preview</span>
															<div class="panel-preview">
																{#if frame}
																	<SymbolSpritePreview {frame} index={spriteIndex} size={110} />
																{:else}
																	<span class="chip">no frames</span>
																{/if}
															</div>
														</div>
													{/if}
												{:else}
													<div class="field">
														<span class="label">Effect</span>
														<select
															value={layer.effectId ?? ''}
															onchange={(e) =>
																(layer.effectId = e.currentTarget.value || undefined)}
														>
															<option value="">Pick an effect…</option>
															{#each effects as fx (fx.id)}
																<option value={fx.id}>{fx.name}</option>
															{/each}
														</select>
														<InfoTip alignEnd>
															For an FX layer <strong>Size</strong> is a scale multiplier on the effect's
															authored size (1 = as authored), not a cell fit.
														</InfoTip>
													</div>
													{#if layer.effectId}
														<div class="field">
															<span class="label">Preview</span>
															<div class="panel-preview">
																<SymbolFxPreview effectId={layer.effectId} size={140} />
															</div>
														</div>
													{/if}
												{/if}

												<div class="field">
													<span class="label">Draw</span>
													<label class="loop-toggle">
														<input
															type="checkbox"
															checked={layer.behind === true}
															onchange={(e) =>
																(layer.behind = e.currentTarget.checked ? true : undefined)}
														/>
														<span>Behind the symbol</span>
													</label>
												</div>

												<div class="field">
													<span class="label">Win dim</span>
													<label class="loop-toggle">
														<input
															type="checkbox"
															checked={layer.dimWithSymbol !== false}
															onchange={(e) =>
																(layer.dimWithSymbol = e.currentTarget.checked ? undefined : false)}
														/>
														<span>Dim with symbol</span>
													</label>
													<InfoTip alignEnd>
														With <strong>Darken the non-winning symbols</strong> on, a losing cell
														is drawn darkened. Untick to keep THIS layer at full brightness while
														the rest of the symbol darkens — for a glow that should stay lit.
														<strong>Not previewed here</strong> — the dim only happens during a win.
													</InfoTip>
												</div>

												<div class="field">
													<span class="label">Blend</span>
													{#if blendable}
														<select
															value={layer.blendMode ?? 'normal'}
															onchange={(e) => {
																const next = e.currentTarget.value as BlendMode;
																layer.blendMode = next === 'normal' ? undefined : next;
															}}
														>
															{#each BLEND_MODES as mode (mode)}
																<option value={mode}>{BLEND_MODE_LABELS[mode]}</option>
															{/each}
														</select>
														<InfoTip alignEnd>
															How this layer's pixels combine with what is drawn beneath it.
															<strong>Not previewed here</strong> — check it in the game.
														</InfoTip>
													{:else}
														<span class="hint">
															A <strong>Rig</strong> layer cannot blend. A Pixi blend never reaches skeleton
															geometry, so the mode would do nothing in the game — rig art blends per
															SLOT, authored in the Invisible Rigger. Use a Sprite, Flipbook or FX layer,
															or a rig whose own slots carry the blend.
														</span>
													{/if}
												</div>

												<div class="bv-fit">
													<div class="field">
														<span class="label">Size × cell (w × h)</span>
														<div class="bv-pair">
															<input
																type="number"
																step="0.05"
																min="0"
																placeholder="auto"
																value={layer.sizeRatios?.width ?? ''}
																oninput={(e) => setLayerSize(i, 'width', e.currentTarget.value)}
															/>
															<input
																type="number"
																step="0.05"
																min="0"
																placeholder="auto"
																value={layer.sizeRatios?.height ?? ''}
																oninput={(e) => setLayerSize(i, 'height', e.currentTarget.value)}
															/>
														</div>
													</div>
													<div class="field">
														<span class="label">Offset × cell (x, y)</span>
														<div class="bv-pair">
															<input
																type="number"
																step="0.05"
																placeholder="0"
																value={layer.offset?.x ?? ''}
																oninput={(e) => setLayerOffset(i, 'x', e.currentTarget.value)}
															/>
															<input
																type="number"
																step="0.05"
																placeholder="0"
																value={layer.offset?.y ?? ''}
																oninput={(e) => setLayerOffset(i, 'y', e.currentTarget.value)}
															/>
														</div>
													</div>
												</div>
											</div>
										{/if}
									</div>
								{/each}
							</div>
						{/if}
						<button
							type="button"
							class="ghost add-layer"
							disabled={(draft.layers?.length ?? 0) >= SYMBOL_LAYER_MAX}
							onclick={addLayer}
						>
							+ Add layer
						</button>
						{#if (draft.layers?.length ?? 0) >= SYMBOL_LAYER_MAX}
							<span class="hint">{SYMBOL_LAYER_MAX} layers is the limit for one state.</span>
						{/if}
						{#if draft.layers?.length}
							<!-- The honest statement of what this tool CAN'T show. The grid draws each cell's
							     base binding on one shared WebGL canvas (a context-count limit), so it cannot
							     composite layers over it, and the blend result is therefore not previewable
							     here at all. Saying so beats drawing a lie. -->
							<InfoTip label="Preview limits" alignEnd>
								The grid and the previews above show each binding <strong>on its own</strong>.
								Layers are not composited over the symbol and blend modes are not previewed — the
								composition is only real in the game.
							</InfoTip>
						{/if}
					</div>
				{/if}

				{#if !stackedEdit && focus && isJackpotArtKey(focus.symbol)}
					<p class="hint">
						A jackpot tier's row is art only: the Element FX and sounds the coin plays in this state
						play on its jackpot coins too — set them on the coin's own row.
					</p>
				{:else if !stackedEdit && focus}
					{@const at = focus}
					{@const fxEntries = symbolFxOf(doc, at.symbol, at.state)}
					{@const fxStates = symbolFxStates(at.symbol)}
					<!-- ELEMENT FX — effects that play ON the symbol in this state. Their own doc section
					     (`symbolFx`), edited on the doc directly like the symbol sounds: not part of the
					     cell, so nothing here waits for Apply. -->
					<div class="field symbol-fx">
						<!-- Keyed: its open rows are by entry id, and every state numbers from efx1. -->
						{#key `${at.symbol}\n${at.state}`}
							<EditorElementFx
								entries={fxEntries}
								onChange={(next) => (doc = setSymbolFx(doc, at.symbol, at.state, next))}
								preview={previewSymbolFx}
								keyable={false}
								triggers={SYMBOL_FX_TRIGGERS}
								triggerText={SYMBOL_FX_TRIGGER_TEXT}
								newTrigger="enter"
								stopCue={false}
								intro="Effects this symbol plays in this state: a shake when it lands, a glow while it wins, a melt as it explodes."
								missedText="Nothing to play it on: this state needs art in the panel's Preview above (a rig has to finish loading)."
							/>
						{/key}
						{#if (fxEntries?.length ?? 0) >= SYMBOL_FX_MAX}
							<span class="hint">{SYMBOL_FX_MAX} effects is the limit for one state.</span>
						{/if}
						<InfoTip label="Element FX" alignEnd>
							Not part of the cell: an effect is in the doc as soon as you add it (no Apply), and
							<strong>Reset to default</strong> leaves it. A state plays only its own effects, even where
							it borrows another state's art.
						</InfoTip>
						{#if fxStates.length}
							<div class="fx-states">
								<span class="hint">✦ on {at.symbol}:</span>
								{#each fxStates as state (state)}
									<button
										type="button"
										class="fx-state"
										class:current={state === at.state}
										disabled={state === at.state}
										title={state === at.state
											? 'This state'
											: `Open ${at.symbol} · ${STATE_LABELS[state]}`}
										onclick={() => openCell(at.symbol, state)}>{STATE_LABELS[state]} ✦</button
									>
								{/each}
							</div>
						{/if}
					</div>
				{/if}

				<div class="panel-actions">
					{#if unboundLayers > 0}
						<span class="hint unbound-note">
							{unboundLayers}
							{unboundLayers === 1 ? 'layer needs' : 'layers need'} art before this cell can be applied.
						</span>
					{/if}
					{#if !stackedEdit && focus && focusCell?.overridden}
						<button
							type="button"
							class="ghost"
							onclick={() => resetCell(focus!.symbol, focus!.state)}>Reset to default</button
						>
					{/if}
					<button
						type="button"
						class="apply"
						disabled={!draftBindable}
						onclick={stackedEdit ? applyStackedArt : applyDraft}
					>
						Apply
					</button>
				</div>
			</aside>
		{/if}
	</div>
</div>

<DocHistoryModal
	open={historyOpen}
	listUrl={historyUrl}
	docLabel="symbols"
	readOnly={lease.readOnly}
	{dirty}
	onRestore={restoreBackup}
	onclose={() => (historyOpen = false)}
/>

<style>
	.shell {
		display: flex;
		flex-direction: column;
		height: 100vh;
		background: #0b0b0f;
		color: #d8d8e0;
	}
	.save-area {
		display: flex;
		align-items: center;
		gap: 10px;
	}
	.save-err {
		color: #d98a8a;
		font-size: 12px;
		max-width: 320px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.saved {
		color: #6fae8e;
		font-size: 12px;
	}
	.save {
		padding: 6px 16px;
		border-radius: 6px;
		border: 1px solid #2c6a52;
		background: #163a2c;
		color: #8fe6c0;
		font-weight: 600;
		cursor: pointer;
	}
	.save:disabled {
		opacity: 0.45;
		cursor: default;
	}
	.reload {
		padding: 6px 14px;
		border-radius: 6px;
		border: 1px solid #2a2a33;
		background: #16161c;
		color: #b9b9c4;
		font-weight: 600;
		cursor: pointer;
	}
	.reload:hover:not(:disabled) {
		border-color: #3a3a48;
		color: #d8d8e0;
	}
	.reload:disabled {
		opacity: 0.55;
		cursor: default;
	}
	.body {
		flex: 1;
		display: grid;
		grid-template-columns: 1fr;
		min-height: 0;
	}
	.body.has-panel {
		grid-template-columns: 1fr 320px;
	}
	.grid-area {
		position: relative;
		min-width: 0;
		min-height: 0;
		overflow: hidden;
	}
	/* Warns that a symbol's rig binding has no animation ⇒ it renders blank in-game. */
	.anim-warn {
		margin: 0 0 12px;
		padding: 10px 14px;
		border: 1px solid #6b4b1a;
		background: #2a1e0d;
		color: #e0b877;
		border-radius: 6px;
		font-size: 13px;
		line-height: 1.4;
	}
	.anim-warn ul {
		margin: 6px 0 0;
		padding-left: 18px;
	}
	.anim-warn code {
		color: #f0d9a8;
	}
	.anim-warn .why {
		display: block;
		color: #bd9a66;
	}
	.grid-scroll {
		position: absolute;
		inset: 0;
		overflow: auto;
		padding: 18px;
	}
	.muted {
		color: #777;
	}
	.grid {
		width: 100%;
		table-layout: fixed;
		border-collapse: separate;
		border-spacing: 10px;
	}
	.grid th {
		font-size: 13px;
		font-weight: 600;
		color: #9a9aa6;
		text-align: center;
		padding: 4px 6px;
	}
	.grid th.corner,
	.grid th.rowhead {
		width: 148px;
	}
	.grid th.corner {
		text-align: left;
	}
	/* A jackpot tier's row sits under its coin, indented so it reads as part of it. */
	.grid tr.tier-row th.rowhead {
		padding-left: 18px;
		border-left: 2px solid #3a3a48;
	}
	.grid tr.group th {
		text-align: left;
		color: #c8c8d0;
		font-size: 15px;
		font-weight: 700;
		padding-top: 14px;
		border-top: 1px solid #23232c;
	}
	.group-note {
		font-size: 12px;
		font-weight: 400;
		color: #777;
	}
	.grid col.rowhead-col {
		width: 148px;
	}
	/* A state this symbol never plays: nothing to set. */
	.cell-off {
		height: calc(var(--cell, 56px) + 36px);
		border: 1px dashed #1a1a22;
		border-radius: 8px;
	}
	.unplayed-note {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		margin-bottom: 10px;
		padding: 8px 12px;
		border: 1px solid #4a3a1a;
		border-radius: 8px;
		background: #1e1810;
		color: #d8c39a;
		font-size: 12px;
	}
	.unplayed {
		display: block;
		margin-bottom: 4px;
		font-size: 10px;
		font-weight: 500;
		color: #d8a860;
	}
	.unplayed button {
		margin-left: 4px;
		padding: 0 4px;
		border: 1px solid #5a4520;
		border-radius: 3px;
		background: #2e2410;
		color: #ffd27a;
		font-size: 10px;
		cursor: pointer;
	}
	.grid th.rowhead {
		text-align: right;
		color: #c8c8d0;
		font-size: 15px;
		font-weight: 700;
		position: sticky;
		left: 0;
		background: #0b0b0f;
	}
	.sym-id {
		display: block;
		margin-bottom: 4px;
	}
	.roles {
		display: flex;
		flex-wrap: wrap;
		gap: 2px;
		margin-bottom: 4px;
	}
	.role {
		font-size: 9px;
		color: #ffd27a;
		background: #2e2410;
		border-radius: 3px;
		padding: 1px 4px;
	}
	.sym-name {
		display: block;
		width: 100%;
		margin-top: 3px;
		padding: 4px 6px;
		border-radius: 5px;
		border: 1px solid #24242e;
		background: #0e0e13;
		color: #e8e8ee;
		font-size: 11px;
		font-weight: 500;
		text-align: right;
	}
	.sym-name.plural {
		color: #b9b9c4;
	}
	.sym-name::placeholder {
		color: #4d4d5a;
		font-style: italic;
	}
	.sym-name:focus {
		outline: none;
		border-color: #7ee0c0;
	}
	.grid td {
		position: relative;
		padding: 0;
	}
	.cell {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 6px;
		width: 100%;
		padding: 8px 6px 6px;
		background: #14141a;
		border: 1px solid #24242e;
		border-radius: 8px;
		cursor: pointer;
		color: inherit;
	}
	.cell:hover {
		border-color: #3a3a48;
	}
	.cell.overridden {
		border-color: #4d6bd8;
	}
	.cell.focused {
		border-color: #7ee0c0;
		box-shadow: 0 0 0 1px #7ee0c0 inset;
	}
	.cell.empty {
		opacity: 0.7;
	}
	/* Nothing bound HERE — the art shown is borrowed from the state named in the foot badge. */
	.cell.inherited {
		border-style: dashed;
	}
	.preview {
		width: var(--cell, 56px);
		height: var(--cell, 56px);
		display: grid;
		place-items: center;
	}
	/* Rig cells render a chip placeholder here; the shared <SymbolRigStage> canvas
	   draws the live animation ON TOP, tracking this box's screen rect as the grid scrolls. */
	.rig-target {
		position: relative;
		width: var(--cell, 56px);
		height: var(--cell, 56px);
		display: grid;
		place-items: center;
	}
	.chip {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		width: var(--cell, 56px);
		height: var(--cell, 56px);
		border-radius: 6px;
		background: #1a1a22;
		border: 1px dashed #33333f;
		color: #8a8a96;
		font-size: clamp(9px, calc(var(--cell, 56px) * 0.13), 15px);
		padding: 4px;
		gap: 2px;
	}
	.chip.rig {
		border-style: solid;
		border-color: #2e2e6a;
		background: #15152a;
	}
	/* A flipbook cell = the clip's first frame with the clip name captioned over its foot, so
	   the grid reads "which clip is bound" at a glance without a per-cell player. */
	.flipbook-cell {
		position: relative;
		display: grid;
		place-items: center;
	}
	.chip.flip {
		position: absolute;
		inset: auto 0 0 0;
		width: auto;
		height: auto;
		flex-direction: row;
		border-style: solid;
		border-color: #2a5a46;
		background: #0f2018e6;
		color: #9fd8c0;
		padding: 1px 4px;
		border-radius: 0 0 6px 6px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: clamp(8px, calc(var(--cell, 56px) * 0.1), 12px);
	}
	.chip-key {
		font-weight: 600;
		color: #b9b9e0;
		max-width: calc(var(--cell, 56px) - 10px);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.chip-anim {
		max-width: calc(var(--cell, 56px) - 10px);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.cell-foot {
		height: 14px;
		display: flex;
		align-items: center;
		gap: 4px;
	}
	.badge {
		font-size: 9px;
		color: #9fb4ff;
		background: #1c2240;
		border-radius: 3px;
		padding: 1px 4px;
	}
	/* Borrowed art, not authored here — a different claim from "edited", so a different colour. */
	.badge.inherits {
		color: #8f9aa8;
		background: #1b2028;
	}
	.reset {
		position: absolute;
		top: 2px;
		right: 2px;
		width: 18px;
		height: 18px;
		border-radius: 4px;
		border: 1px solid #33333f;
		background: #14141a;
		color: #b9b9c4;
		font-size: 11px;
		line-height: 1;
		cursor: pointer;
		padding: 0;
	}
	.reset:hover {
		border-color: #5b8cff;
		color: #cfe0ff;
	}
	.copy-static {
		position: absolute;
		top: 2px;
		left: 2px;
		min-width: 18px;
		height: 18px;
		border-radius: 4px;
		border: 1px solid #33333f;
		background: #14141a;
		color: #b9b9c4;
		font-size: 11px;
		line-height: 1;
		cursor: pointer;
		padding: 0 3px;
	}
	.copy-static.head {
		position: static;
		margin-left: 6px;
		vertical-align: middle;
		font-weight: 400;
	}
	.copy-static:hover {
		border-color: #5b8cff;
		color: #cfe0ff;
	}

	.panel {
		border-left: 1px solid #1d1d26;
		background: #0e0e13;
		padding: 14px;
		overflow-y: auto;
		display: flex;
		flex-direction: column;
		gap: 14px;
	}
	.panel-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}
	.panel-head h2 {
		font-size: 14px;
		margin: 0;
		color: #e0e0e8;
	}
	.x {
		width: 24px;
		height: 24px;
		border: 1px solid #2a2a33;
		border-radius: 4px;
		background: transparent;
		color: #9a9aa6;
		cursor: pointer;
	}
	.field {
		display: flex;
		flex-direction: column;
		gap: 5px;
	}
	.label {
		font-size: 11px;
		color: #8a8a96;
		text-transform: uppercase;
		letter-spacing: 0.04em;
	}
	.seg {
		display: flex;
		gap: 4px;
	}
	.seg button {
		flex: 1;
		padding: 6px;
		border: 1px solid #2a2a33;
		border-radius: 5px;
		background: #16161c;
		color: #b9b9c4;
		font-size: 12px;
		cursor: pointer;
	}
	.seg button.active {
		border-color: #5b8cff;
		background: #1b2236;
		color: #cfe0ff;
	}
	.seg button:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}
	.mirror-row {
		display: flex;
		gap: 16px;
		align-items: center;
	}
	.loop-toggle {
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: 13px;
		color: #d8d8e2;
		cursor: pointer;
	}
	.loop-toggle input {
		width: 14px;
		height: 14px;
		accent-color: #7ee0c0;
		cursor: pointer;
	}
	.hint {
		margin: 6px 0 0;
		font-size: 11px;
		line-height: 1.4;
		color: #7a7a88;
	}
	.hint code {
		color: #b9b9c4;
	}
	.hint a {
		color: #8fb0ff;
	}
	select,
	input[type='text'] {
		width: 100%;
		padding: 6px 8px;
		background: #16161c;
		border: 1px solid #2a2a33;
		border-radius: 5px;
		color: #d8d8e0;
		font-size: 12px;
	}
	/* Positioned: an Element FX ▶ mounts its overlay in it, reaching past its edges. */
	.panel-preview {
		position: relative;
		display: grid;
		place-items: center;
		padding: 8px;
		background: #0b0b10;
		border: 1px solid #1d1d26;
		border-radius: 6px;
	}
	.panel-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin-top: auto;
		padding-top: 8px;
	}
	.apply {
		flex: 1;
		padding: 8px;
		border-radius: 6px;
		border: 1px solid #2c6a52;
		background: #163a2c;
		color: #8fe6c0;
		font-weight: 600;
		cursor: pointer;
	}
	.apply:disabled {
		opacity: 0.45;
		cursor: default;
	}
	.ghost {
		padding: 8px 12px;
		border-radius: 6px;
		border: 1px solid #2a2a33;
		background: transparent;
		color: #b9b9c4;
		cursor: pointer;
	}

	.highlight {
		margin-bottom: 16px;
		padding: 14px 16px;
		background: #101018;
		border: 1px solid #24242e;
		border-radius: 10px;
	}
	.highlight.editing {
		border-color: #4d6bd8;
	}
	.hl-head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 16px;
	}
	.hl-title h2 {
		margin: 0;
		font-size: 15px;
		color: #e0e0e8;
	}
	.hl-actions {
		display: flex;
		align-items: center;
		gap: 8px;
		flex: none;
	}
	.hl-change {
		padding: 6px 14px;
		border-radius: 6px;
		border: 1px solid #2e3e6a;
		background: #1b2236;
		color: #cfe0ff;
		font-weight: 600;
		cursor: pointer;
	}
	.hl-body {
		display: flex;
		gap: 24px;
		margin-top: 14px;
		flex-wrap: wrap;
	}
	.hl-current {
		display: flex;
		align-items: center;
		gap: 14px;
	}
	.hl-preview {
		width: 96px;
		height: 96px;
		display: grid;
		place-items: center;
		border-radius: 6px;
		background: #0b0b10;
		border: 1px solid #1d1d26;
		flex: none;
	}
	.hl-preview.default {
		border-style: dashed;
		border-color: #33333f;
	}
	.hl-default-mark {
		font-size: 13px;
		color: #8a8a96;
		font-style: italic;
	}
	.hl-meta {
		display: flex;
		flex-direction: column;
		gap: 4px;
		max-width: 260px;
	}
	.hl-label {
		font-size: 11px;
		color: #8a8a96;
		text-transform: uppercase;
		letter-spacing: 0.04em;
	}
	.hl-chip {
		font-weight: 600;
		color: #b9b9e0;
	}
	.hl-anim {
		font-size: 12px;
		color: #9a9aa6;
	}
	.hl-swatch {
		display: inline-block;
		width: 11px;
		height: 11px;
		border-radius: 3px;
		border: 1px solid #4a4a58;
		vertical-align: middle;
	}
	.hl-note {
		font-size: 11px;
		color: #777;
		line-height: 1.4;
	}
	.hl-off {
		margin: 8px 0 0;
		font-size: 12px;
		color: #9a9aa6;
	}
	.hl-editor {
		display: flex;
		flex-direction: column;
		gap: 10px;
		min-width: 220px;
		max-width: 280px;
	}
	.hl-editor .apply {
		margin-top: 2px;
	}
	.highlight .badge {
		font-size: 9px;
		color: #9fb4ff;
		background: #1c2240;
		border-radius: 3px;
		padding: 2px 6px;
		align-self: center;
	}

	.bookvfx {
		margin-bottom: 16px;
		padding: 14px 16px;
		background: #101018;
		border: 1px solid #24242e;
		border-radius: 10px;
	}
	.bookvfx .badge {
		font-size: 9px;
		color: #9fb4ff;
		background: #1c2240;
		border-radius: 3px;
		padding: 2px 6px;
		align-self: center;
	}
	.bv-slots {
		display: flex;
		gap: 16px;
		margin-top: 14px;
		flex-wrap: wrap;
	}
	.bv-slot {
		flex: 1 1 300px;
		min-width: 280px;
		padding: 12px 14px;
		background: #0d0d14;
		border: 1px solid #1d1d26;
		border-radius: 8px;
	}
	.bv-slot.editing {
		border-color: #4d6bd8;
	}
	.bv-slot-head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 12px;
	}
	.bv-slot-title h3 {
		margin: 0;
		font-size: 13px;
		color: #e0e0e8;
	}
	.bv-sub {
		margin: 2px 0 0;
		font-size: 11px;
		color: #8a8a96;
	}
	.bv-current {
		display: flex;
		align-items: center;
		gap: 10px;
		margin-top: 10px;
		flex-wrap: wrap;
	}
	/* At-a-glance thumbnail of the SET layer, shown without opening the editor. */
	.bv-thumb {
		display: grid;
		place-items: center;
		width: 72px;
		height: 72px;
		flex: none;
		padding: 4px;
		background: #0b0b10;
		border: 1px solid #1d1d26;
		border-radius: 6px;
		overflow: hidden;
	}
	.bv-meta {
		display: flex;
		align-items: center;
		gap: 10px;
		flex-wrap: wrap;
	}
	.bv-editor {
		display: flex;
		flex-direction: column;
		gap: 10px;
		margin-top: 12px;
		padding-top: 12px;
		border-top: 1px solid #1d1d26;
	}
	.bv-fit {
		display: flex;
		gap: 12px;
		flex-wrap: wrap;
	}
	.bv-pair {
		display: flex;
		gap: 6px;
	}
	.bv-pair input {
		width: 72px;
	}

	/* ── Hold and Win FLIGHTS ── */
	.fl-kinds {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}
	.fl-kind {
		display: flex;
		align-items: center;
		gap: 6px;
		flex-wrap: wrap;
		padding: 7px 10px;
		border: 1px solid #1d1d26;
		border-radius: 6px;
		background: #0d0d14;
		color: #c8c8d2;
		font-size: 12px;
		text-align: left;
		cursor: pointer;
	}
	.fl-kind.active {
		border-color: #4d6bd8;
		background: #141a2e;
	}
	.fl-orphan {
		font-size: 10px;
		color: #d8a05a;
	}
	.fl-grow {
		flex: 1 1 160px;
	}
	.fl-num {
		width: 84px;
	}

	/* ── Cell LAYERS ──────────────────────────────────────────────────────────────────────── */
	.layers .layer-list {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	.layer {
		border: 1px solid #1d1d26;
		border-radius: 6px;
		background: #0e0e13;
	}
	.layer.open {
		border-color: #2f3550;
	}
	.layer-row {
		display: flex;
		align-items: center;
		gap: 4px;
		padding: 4px;
	}
	.layer-head {
		flex: 1;
		display: flex;
		align-items: center;
		gap: 6px;
		min-width: 0;
		padding: 2px;
		border: 0;
		background: transparent;
		color: #d8d8e0;
		font: inherit;
		text-align: left;
		cursor: pointer;
	}
	.layer-head.unbound {
		color: #d9b48a;
	}
	.layer-thumb {
		display: grid;
		place-items: center;
		width: 30px;
		height: 30px;
		flex: none;
		border-radius: 4px;
		background: #0b0b10;
	}
	.layer-name {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: 11px;
	}
	.chip.warn {
		color: #d9b48a;
		background: #2a2118;
	}
	.layer-ops {
		display: flex;
		gap: 2px;
		flex: none;
	}
	.layer-ops button {
		width: 22px;
		height: 22px;
		border-radius: 4px;
		border: 1px solid #2a2a33;
		background: #14141a;
		color: #b9b9c4;
		font-size: 11px;
		line-height: 1;
		cursor: pointer;
	}
	.layer-ops button:disabled {
		opacity: 0.35;
		cursor: default;
	}
	.layer-edit {
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 8px;
		border-top: 1px solid #1d1d26;
	}
	.add-layer {
		align-self: flex-start;
		font-size: 11px;
		padding: 5px 10px;
	}
	.badge.layers {
		color: #c8a8ff;
		background: #241c38;
	}
	/* Element FX in this state (✦, as the Scene Editor's Animate rows mark them). */
	.badge.fx {
		color: #ffd75e;
		background: #2e2814;
	}
	.fx-states {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px;
		margin-top: 6px;
	}
	.fx-states .hint {
		margin: 0;
	}
	.fx-state {
		padding: 2px 6px;
		border: 1px solid #3a3420;
		border-radius: 4px;
		background: #1a1710;
		color: #ffd75e;
		font-size: 11px;
		cursor: pointer;
	}
	.fx-state.current {
		border-color: #7a6a30;
		cursor: default;
	}
	.unbound-note {
		flex-basis: 100%;
		color: #d9b48a;
	}

	.winline {
		display: flex;
		flex-direction: column;
		gap: 16px;
		margin-bottom: 16px;
		padding: 14px 16px;
		background: #101018;
		border: 1px solid #24242e;
		border-radius: 10px;
	}
	.winline.expanded {
		border-color: #4d6bd8;
	}
	.wl-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 24px;
	}
	.wl-config {
		display: flex;
		flex-direction: column;
		gap: 16px;
		border-top: 1px solid #24242e;
		padding-top: 16px;
	}
	.wl-group h3 {
		margin: 0 0 10px;
		font-size: 12px;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: #9a9aa6;
	}
	/* ── Stacked-pictures config block ── */
	.stacked-pick {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}
	.stacked-chip {
		padding: 6px 12px;
		font-size: 12px;
		font-weight: 600;
		color: #c7c7d2;
		background: #16161c;
		border: 1px solid #2a2a33;
		border-radius: 999px;
		cursor: pointer;
	}
	.stacked-chip:hover {
		border-color: #3a3a46;
	}
	.stacked-chip.on {
		color: #0b0b0f;
		background: #7fb2ff;
		border-color: #7fb2ff;
	}
	.stacked-row {
		display: flex;
		/* Two preview+controls PAIRS (resting picture, win picture) — side by side when the section is
		   wide enough, stacked when it isn't, so neither pair's controls get squeezed. */
		flex-wrap: wrap;
		gap: 16px;
		align-items: flex-start;
		padding: 12px;
		background: #121218;
		border: 1px solid #24242e;
		border-radius: 8px;
	}
	.stacked-art-preview {
		flex: 0 0 auto;
		width: 96px;
		height: 96px;
		display: flex;
		align-items: center;
		justify-content: center;
		background: #0b0b0f;
		border: 1px solid #24242e;
		border-radius: 6px;
		overflow: hidden;
	}
	.stacked-controls {
		display: flex;
		flex: 1 1 240px;
		flex-direction: column;
		gap: 8px;
		min-width: 0;
	}
	.stacked-controls h3 {
		margin: 0;
	}
	.stacked-controls .field {
		max-width: 180px;
	}
	.stacked-art-actions {
		display: flex;
		gap: 8px;
	}
	.stacked-art-actions .apply.editing {
		outline: 2px solid #7fb2ff;
	}
	.hint.mono {
		font-family: ui-monospace, monospace;
		word-break: break-all;
	}
	.wl-heading {
		display: flex;
		align-items: center;
		gap: 4px;
		margin: 6px 0 0;
		font-size: 11px;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: #9a9aa6;
	}
	.wl-trail {
		display: flex;
		flex-direction: column;
		gap: 6px;
		max-width: 320px;
	}
	.wl-trail-row {
		display: flex;
		align-items: center;
		gap: 6px;
	}
	.wl-trail-row select {
		flex: 1;
		min-width: 0;
	}
	.wl-fields {
		display: flex;
		flex-wrap: wrap;
		gap: 14px 20px;
		align-items: flex-end;
	}
	.wl-fields .field {
		min-width: 132px;
		max-width: 200px;
	}
	.wl-fields .field.disabled {
		opacity: 0.4;
	}
	.wl-fields .field.wl-span {
		flex: 1 1 100%;
		min-width: 0;
		max-width: none;
	}
	.wl-fields input[type='color'] {
		width: 100%;
		height: 30px;
		padding: 2px;
		background: #16161c;
		border: 1px solid #2a2a33;
		border-radius: 5px;
		cursor: pointer;
	}
	.wl-fields input[type='range'] {
		width: 100%;
		accent-color: #5b8cff;
	}
	/* Anticipation: the mode-wide fields sit side by side so the panel stays short. */
	.ant-fields {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
		gap: 14px 20px;
		align-items: start;
	}
	/* Overlay size: two compact labelled number inputs side by side. */
	.ant-size {
		display: flex;
		gap: 12px;
	}
	.ant-size label {
		display: flex;
		flex-direction: column;
		gap: 4px;
		font-size: 12px;
		color: var(--muted, #8a8f98);
	}
	.ant-size input {
		width: 90px;
	}

	/* Reel-anticipation tiers: one side-by-side column per configured big-win tier (auto-fit). */
	.ant-tiers {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
		gap: 16px;
		margin-top: 14px;
	}
	.ant-tier {
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 12px 14px;
		background: #16161c;
		border: 1px solid #2a2a33;
		border-radius: 8px;
	}
	.ant-tier h3 {
		margin: 0 0 2px;
		font-size: 12px;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: #9a9aa6;
	}
	.ant-tier input[type='color'] {
		width: 100%;
		height: 30px;
		padding: 2px;
		background: #1d1d24;
		border: 1px solid #2a2a33;
		border-radius: 5px;
		cursor: pointer;
	}
	.ant-tier input[type='range'] {
		width: 100%;
		accent-color: #5b8cff;
	}
	.switch.sm .track {
		width: 38px;
		height: 20px;
		border-radius: 10px;
	}
	.switch.sm .knob {
		width: 14px;
		height: 14px;
	}
	.switch.sm.on .knob {
		transform: translateX(18px);
	}
	.wl-note {
		margin: 8px 0 0;
		font-size: 11px;
		color: #777;
		line-height: 1.4;
		max-width: 640px;
	}
	.wl-reset {
		align-self: flex-start;
	}
	/* ── Explosion pattern ─────────────────────────────────────────────────── */
	.tp-pick {
		flex: 0 0 auto;
		min-width: 220px;
	}
	.tp-preview {
		display: flex;
		align-items: flex-start;
		gap: 18px;
		flex-wrap: wrap;
	}
	.tp-grid {
		display: grid;
		grid-template-columns: repeat(var(--tp-reels), 26px);
		gap: 4px;
		padding: 8px;
		background: #0b0b11;
		border: 1px solid #24242e;
		border-radius: 8px;
	}
	.tp-cell {
		display: flex;
		align-items: center;
		justify-content: center;
		height: 26px;
		border-radius: 5px;
		background: #1c1c26;
		color: #55555f;
		font-size: 10px;
		font-variant-numeric: tabular-nums;
		/* Only the un-lit direction is eased: a symbol POPS on its wave and then fades back as the
		   loop resets, which is the asymmetry the real explosion has. */
		transition:
			background 260ms ease,
			color 260ms ease;
	}
	.tp-cell.lit {
		background: #4d6bd8;
		color: #f2f4ff;
		transition: none;
	}
	.tp-legend {
		flex: 1 1 320px;
		min-width: 260px;
	}
	.wl-text h2 {
		margin: 0;
		font-size: 15px;
		color: #e0e0e8;
	}
	.wl-sub {
		margin: 2px 0 0;
		font-size: 12px;
		color: #8a8a96;
		max-width: 640px;
	}
	.switch {
		display: flex;
		align-items: center;
		gap: 10px;
		flex: none;
		cursor: pointer;
		user-select: none;
	}
	.switch input {
		position: absolute;
		opacity: 0;
		width: 0;
		height: 0;
	}
	.track {
		position: relative;
		width: 44px;
		height: 24px;
		border-radius: 12px;
		background: #24242e;
		border: 1px solid #33333f;
		transition:
			background 0.15s ease,
			border-color 0.15s ease;
	}
	.switch.on .track {
		background: #163a2c;
		border-color: #2c6a52;
	}
	.knob {
		position: absolute;
		top: 2px;
		left: 2px;
		width: 18px;
		height: 18px;
		border-radius: 50%;
		background: #b9b9c4;
		transition:
			transform 0.15s ease,
			background 0.15s ease;
	}
	.switch.on .knob {
		transform: translateX(20px);
		background: #8fe6c0;
	}
	.switch-label {
		font-size: 12px;
		font-weight: 600;
		color: #9a9aa6;
		min-width: 24px;
	}
	.switch.on .switch-label {
		color: #8fe6c0;
	}
</style>
