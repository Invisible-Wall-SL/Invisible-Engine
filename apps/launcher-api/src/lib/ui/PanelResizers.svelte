<script lang="ts">
	import { onMount } from 'svelte';

	/**
	 * The SHARED side-panel handles for every tool with a stage between two panels
	 * (Scene Editor, Component Editor, Poser): two vertical separators that resize AND collapse the
	 * left/right panels of a three-column grid, persisting widths and collapsed
	 * state to localStorage under `storageKey`. One implementation — handle look,
	 * drag behaviour, collapse and persistence — inherited by every tool that
	 * mounts it, so a change here propagates to all of them.
	 *
	 * The PARENT owns the bound state and applies it: `columns` is the grid's
	 * `grid-template-columns` value, `leftCollapsed` / `rightCollapsed` mark a
	 * hidden panel (`inert` it), and `resizing` sets the col-resize cursor and
	 * disables canvas pointer events. This component owns the drag, the clamping,
	 * the fit to a narrow window and the persistence. Mount it INSIDE the
	 * `position: relative` grid container, AFTER the panels (the handles overlay
	 * the panel edges).
	 *
	 * A window too narrow for both stored widths shrinks the panels on screen
	 * only: the stored widths are never rewritten from a measurement.
	 */
	interface Props {
		/** localStorage key for the persisted widths (per tool, e.g. per-project). */
		storageKey: string;
		leftWidth: number;
		rightWidth: number;
		leftCollapsed?: boolean;
		rightCollapsed?: boolean;
		resizing: 'left' | 'right' | null;
		/** The grid's `grid-template-columns`, written here. */
		columns?: string;
		leftLabel?: string;
		rightLabel?: string;
		leftMin?: number;
		leftMax?: number;
		rightMin?: number;
		rightMax?: number;
	}
	let {
		storageKey,
		leftWidth = $bindable(),
		rightWidth = $bindable(),
		leftCollapsed = $bindable(false),
		rightCollapsed = $bindable(false),
		resizing = $bindable(),
		columns = $bindable(''),
		leftLabel = 'left panel',
		rightLabel = 'right panel',
		leftMin = 200,
		leftMax = 560,
		rightMin = 220,
		rightMax = 640,
	}: Props = $props();

	/** What the stage between the panels always keeps. */
	const CENTER_MIN = 240;
	/** Dragged this far under a panel's minimum, it folds away. */
	const SNAP = 70;
	const KEY_STEP = 16;
	const SIDES = ['left', 'right'] as const;

	const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

	// Restore persisted state once at init (synchronous, so the first paint uses
	// it — no visible jump). Corrupt/absent prefs keep the parent's defaults.
	let loaded = false;
	if (typeof localStorage !== 'undefined') {
		try {
			const raw = localStorage.getItem(storageKey);
			if (raw) {
				const s = JSON.parse(raw) as {
					leftWidth?: number;
					rightWidth?: number;
					leftCollapsed?: boolean;
					rightCollapsed?: boolean;
				};
				if (typeof s.leftWidth === 'number') leftWidth = clamp(s.leftWidth, leftMin, leftMax);
				if (typeof s.rightWidth === 'number') rightWidth = clamp(s.rightWidth, rightMin, rightMax);
				if (typeof s.leftCollapsed === 'boolean') leftCollapsed = s.leftCollapsed;
				if (typeof s.rightCollapsed === 'boolean') rightCollapsed = s.rightCollapsed;
			}
		} catch {
			/* corrupt prefs — ignore */
		}
	}
	loaded = true;

	$effect(() => {
		const snapshot = JSON.stringify({ leftWidth, rightWidth, leftCollapsed, rightCollapsed });
		if (!loaded || typeof localStorage === 'undefined') return;
		try {
			localStorage.setItem(storageKey, snapshot);
		} catch {
			/* quota / disabled — ignore */
		}
	});

	let anchor = $state<HTMLElement>();
	/** The grid container's width; 0 until measured (then nothing is shrunk). */
	let containerWidth = $state(0);
	onMount(() => {
		const host = anchor?.parentElement;
		if (!host) return;
		const ro = new ResizeObserver(() => (containerWidth = host.clientWidth));
		ro.observe(host);
		return () => ro.disconnect();
	});

	/** The widths on screen: 0 when collapsed, and both scaled down together when
	 * the window cannot hold them beside the stage. */
	const shown = $derived.by(() => {
		const left = leftCollapsed ? 0 : leftWidth;
		const right = rightCollapsed ? 0 : rightWidth;
		const room = containerWidth - CENTER_MIN;
		if (containerWidth <= 0 || left + right <= room) return { left, right };
		const k = Math.max(0, room) / (left + right);
		return { left: Math.floor(left * k), right: Math.floor(right * k) };
	});
	const columnsFor = (left: number, right: number): string => `${left}px minmax(0, 1fr) ${right}px`;
	columns = columnsFor(leftCollapsed ? 0 : leftWidth, rightCollapsed ? 0 : rightWidth);
	$effect.pre(() => {
		columns = columnsFor(shown.left, shown.right);
	});

	/** The widest a panel may be dragged in this window. */
	function roomFor(side: 'left' | 'right'): number {
		if (containerWidth <= 0) return Infinity;
		return containerWidth - CENTER_MIN - (side === 'left' ? shown.right : shown.left);
	}

	/** `kept` is the width a panel folded by this drag opens at again. */
	function setWidth(side: 'left' | 'right', raw: number, kept?: number): void {
		const min = side === 'left' ? leftMin : rightMin;
		const max = Math.max(min, Math.min(side === 'left' ? leftMax : rightMax, roomFor(side)));
		const fold = raw < min - SNAP;
		const width = fold ? kept : clamp(raw, min, max);
		if (side === 'left') {
			leftCollapsed = fold;
			if (width !== undefined) leftWidth = width;
		} else {
			rightCollapsed = fold;
			if (width !== undefined) rightWidth = width;
		}
	}

	function toggle(side: 'left' | 'right'): void {
		if (side === 'left') leftCollapsed = !leftCollapsed;
		else rightCollapsed = !rightCollapsed;
	}

	/** Drag a panel edge. The handle captures the pointer, so the drag tracks over
	 * the canvas; the parent's `resizing` class also stops the canvas reacting. A
	 * collapsed panel drags back out from the window edge. */
	function beginResize(e: PointerEvent, side: 'left' | 'right'): void {
		if (e.button !== 0) return;
		e.preventDefault();
		const handle = e.currentTarget as HTMLElement;
		handle.setPointerCapture(e.pointerId);
		const startX = e.clientX;
		const start = side === 'left' ? shown.left : shown.right;
		const kept = side === 'left' ? leftWidth : rightWidth;
		let moved = false;
		const onMove = (ev: PointerEvent): void => {
			const dx = ev.clientX - startX;
			if (!moved && Math.abs(dx) < 3) return;
			moved = true;
			resizing = side;
			setWidth(side, side === 'left' ? start + dx : start - dx, kept);
		};
		const onUp = (): void => {
			resizing = null;
			handle.removeEventListener('pointermove', onMove);
			handle.removeEventListener('pointerup', onUp);
			handle.removeEventListener('pointercancel', onUp);
		};
		handle.addEventListener('pointermove', onMove);
		handle.addEventListener('pointerup', onUp);
		handle.addEventListener('pointercancel', onUp);
	}

	function onKey(e: KeyboardEvent, side: 'left' | 'right'): void {
		const grow = side === 'left' ? 'ArrowRight' : 'ArrowLeft';
		const shrink = side === 'left' ? 'ArrowLeft' : 'ArrowRight';
		const collapsed = side === 'left' ? leftCollapsed : rightCollapsed;
		if (e.key === 'Enter' || e.key === ' ') toggle(side);
		else if (e.key === grow && collapsed) toggle(side);
		else if (e.key === grow || e.key === shrink) {
			if (collapsed) return;
			const now = side === 'left' ? shown.left : shown.right;
			setWidth(side, now + (e.key === grow ? KEY_STEP : -KEY_STEP));
		} else return;
		e.preventDefault();
	}
</script>

<span bind:this={anchor} hidden></span>
{#each SIDES as side (side)}
	{@const collapsed = side === 'left' ? leftCollapsed : rightCollapsed}
	{@const label = side === 'left' ? leftLabel : rightLabel}
	{@const width = side === 'left' ? shown.left : shown.right}
	<!-- A focusable separator is a widget (WAI-ARIA window splitter). -->
	<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
	<div
		class="resizer resizer-{side}"
		class:active={resizing === side}
		class:collapsed
		style="{side}: {width}px"
		role="separator"
		aria-orientation="vertical"
		aria-label="Resize {label}"
		aria-valuenow={width}
		aria-valuemin={0}
		aria-valuemax={side === 'left' ? leftMax : rightMax}
		tabindex="0"
		title={collapsed
			? `Drag or double-click to show the ${label}`
			: `Drag to resize the ${label} · double-click to hide it`}
		onpointerdown={(e) => beginResize(e, side)}
		ondblclick={() => toggle(side)}
		onkeydown={(e) => onKey(e, side)}
	>
		<button
			type="button"
			class="fold"
			title={collapsed ? `Show the ${label}` : `Hide the ${label}`}
			aria-label={collapsed ? `Show the ${label}` : `Hide the ${label}`}
			aria-expanded={!collapsed}
			onpointerdown={(e) => e.stopPropagation()}
			ondblclick={(e) => e.stopPropagation()}
			onkeydown={(e) => e.stopPropagation()}
			onclick={() => toggle(side)}
		>
			<svg viewBox="0 0 8 16" aria-hidden="true"><path d="M5.5 4.5L2.5 8l3 3.5" /></svg>
		</button>
	</div>
{/each}

<style>
	.resizer {
		position: absolute;
		top: 0;
		bottom: 0;
		width: 8px;
		z-index: 20;
		cursor: col-resize;
		touch-action: none;
		outline: none;
	}
	.resizer-left {
		transform: translateX(-50%);
	}
	.resizer-right {
		transform: translateX(50%);
	}
	/* A hidden panel's handle sits wholly inside the window, on its edge. */
	.resizer.collapsed {
		transform: none;
	}
	.resizer::before {
		content: '';
		position: absolute;
		inset: 0 3px;
		background: transparent;
		transition: background 0.12s ease;
	}
	.resizer:hover::before,
	.resizer.active::before,
	.resizer:focus-visible::before {
		inset: 0 2px;
		background: rgba(123, 140, 255, 0.55);
	}
	/* The fold tab hangs on the STAGE side of the edge, clear of the panel's own
	   scrollbar. */
	.fold {
		position: absolute;
		top: 50%;
		width: 13px;
		height: 44px;
		margin-top: -22px;
		padding: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		background: #14141b;
		border: 1px solid #2a2a36;
		color: #777786;
		cursor: pointer;
		opacity: 0.75;
		transition:
			opacity 0.12s ease,
			background 0.12s ease,
			color 0.12s ease;
	}
	.resizer-left .fold {
		left: 4px;
		border-left: none;
		border-radius: 0 6px 6px 0;
	}
	.resizer-right .fold {
		right: 4px;
		border-right: none;
		border-radius: 6px 0 0 6px;
	}
	.resizer.collapsed.resizer-left .fold {
		left: 0;
	}
	.resizer.collapsed.resizer-right .fold {
		right: 0;
	}
	.resizer:hover .fold,
	.fold:hover,
	.fold:focus-visible,
	.resizer.collapsed .fold {
		opacity: 1;
		color: #d8d8e2;
	}
	.fold:hover {
		background: #23232e;
		color: #7ee0c0;
	}
	.fold:focus-visible {
		outline: 1px solid #7ee0c0;
		outline-offset: 1px;
	}
	.fold svg {
		width: 8px;
		height: 16px;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.5;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	/* The chevron points the way the panel will go. */
	.resizer-right .fold svg,
	.resizer-left.collapsed .fold svg {
		transform: scaleX(-1);
	}
	.resizer-right.collapsed .fold svg {
		transform: none;
	}
</style>
