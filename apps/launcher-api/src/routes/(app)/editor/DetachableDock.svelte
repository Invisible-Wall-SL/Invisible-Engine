<script lang="ts">
	import { onMount, type Snippet } from 'svelte';

	import IconButton from '$lib/ui/IconButton.svelte';

	/**
	 * The SHARED bottom dock of the editor-family tools (Scene Editor, Component
	 * Editor): the panel under the stage that holds the Timeline and the State
	 * machine. Docked, it is resized by its top edge; detached, it floats over the
	 * page and is moved by its bar and resized by its edges and corners; either way
	 * it can be minimised to its bar. Mode, sizes and position persist to
	 * localStorage under `storageKey`.
	 *
	 * Mount it inside the `position: relative` stage area. The PARENT lifts the
	 * stage's bottom edge by the bound `dockHeight` (0 while floating or not
	 * `shown`). The children stay mounted in every mode — only `display` changes —
	 * so an unsaved timeline survives a detach, a minimise and a mode switch.
	 *
	 * A window too small for the stored sizes shrinks the panel on screen only: the
	 * stored sizes are never rewritten from a measurement.
	 */
	interface Props {
		storageKey: string;
		/** False hides the dock without unmounting it (Design mode). */
		shown: boolean;
		/** Which docked height applies — one is remembered per key (e.g. per tab). */
		sizeKey?: string;
		defaultHeight?: number;
		/** Space the dock takes from the stage, bar included. Written here. */
		dockHeight?: number;
		title: string;
		/** The bar's leading content in place of the title (e.g. tabs). */
		tabs?: Snippet;
		children: Snippet;
	}
	let {
		storageKey,
		shown,
		sizeKey = 'default',
		defaultHeight = 304,
		dockHeight = $bindable(0),
		title,
		tabs,
		children,
	}: Props = $props();

	const BAR = 29;
	const MIN_HEIGHT = 140;
	/** What the stage above a docked panel always keeps. */
	const STAGE_MIN = 120;
	const MIN_FLOAT_W = 420;
	const MIN_FLOAT_H = 180;
	const KEY_STEP = 16;

	interface Rect {
		x: number;
		y: number;
		w: number;
		h: number;
	}
	type Edge = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';
	const EDGES: Edge[] = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];

	let floating = $state(false);
	let minimised = $state(false);
	let heights = $state<Record<string, number>>({});
	let rect = $state<Rect | null>(null);
	let dragging = $state<'height' | 'move' | 'size' | null>(null);

	const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
	const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

	let loaded = false;
	if (typeof localStorage !== 'undefined') {
		try {
			const raw = localStorage.getItem(storageKey);
			if (raw) {
				const s = JSON.parse(raw) as {
					floating?: boolean;
					minimised?: boolean;
					heights?: Record<string, unknown>;
					rect?: Partial<Rect>;
				};
				floating = s.floating === true;
				minimised = s.minimised === true;
				if (s.heights && typeof s.heights === 'object') {
					const next: Record<string, number> = {};
					for (const [k, v] of Object.entries(s.heights)) if (isNum(v)) next[k] = v;
					heights = next;
				}
				const r = s.rect;
				if (r && isNum(r.x) && isNum(r.y) && isNum(r.w) && isNum(r.h)) {
					rect = { x: r.x, y: r.y, w: r.w, h: r.h };
				}
			}
		} catch {
			/* corrupt prefs — ignore */
		}
	}
	loaded = true;

	$effect(() => {
		const snapshot = JSON.stringify({ floating, minimised, heights, rect });
		if (!loaded || typeof localStorage === 'undefined') return;
		try {
			localStorage.setItem(storageKey, snapshot);
		} catch {
			/* quota / disabled — ignore */
		}
	});

	let root = $state<HTMLElement>();
	/** The stage area's height; 0 until measured (then nothing is shrunk). */
	let hostHeight = $state(0);
	let viewW = $state(0);
	let viewH = $state(0);
	onMount(() => {
		const host = root?.parentElement;
		if (!host) return;
		const ro = new ResizeObserver(() => (hostHeight = host.clientHeight));
		ro.observe(host);
		return () => ro.disconnect();
	});

	const maxHeight = $derived(
		hostHeight > 0 ? Math.max(MIN_HEIGHT, hostHeight - STAGE_MIN) : Infinity,
	);
	const height = $derived(clamp(heights[sizeKey] ?? defaultHeight, MIN_HEIGHT, maxHeight));

	/** The floating rect on screen: the stored one, kept inside the window. */
	const float = $derived.by((): Rect => {
		const r = rect ?? { x: 0, y: 0, w: 900, h: 360 };
		if (viewW <= 0 || viewH <= 0) return r;
		const w = clamp(r.w, Math.min(MIN_FLOAT_W, viewW), viewW);
		const h = clamp(r.h, Math.min(MIN_FLOAT_H, viewH), viewH);
		return { x: clamp(r.x, 0, viewW - w), y: clamp(r.y, 0, viewH - h), w, h };
	});

	$effect.pre(() => {
		dockHeight = !shown || floating ? 0 : minimised ? BAR : height;
	});

	function detach(): void {
		if (!rect && root) {
			// First detach: lift off from where the dock sits.
			const r = root.getBoundingClientRect();
			const w = Math.max(MIN_FLOAT_W, r.width - 48);
			rect = {
				x: r.left + (r.width - w) / 2,
				y: r.top - 32,
				w,
				h: Math.max(MIN_FLOAT_H, minimised ? defaultHeight : r.height),
			};
		}
		floating = true;
	}

	/** Runs `onMove(dx, dy)` for a drag the handle captures, so it tracks over the stage. */
	function drag(
		e: PointerEvent,
		kind: 'height' | 'move' | 'size',
		onMove: (dx: number, dy: number) => void,
	): void {
		if (e.button !== 0) return;
		e.preventDefault();
		const handle = e.currentTarget as HTMLElement;
		handle.setPointerCapture(e.pointerId);
		const startX = e.clientX;
		const startY = e.clientY;
		const move = (ev: PointerEvent): void => {
			dragging = kind;
			onMove(ev.clientX - startX, ev.clientY - startY);
		};
		const up = (): void => {
			dragging = null;
			handle.removeEventListener('pointermove', move);
			handle.removeEventListener('pointerup', up);
			handle.removeEventListener('pointercancel', up);
		};
		handle.addEventListener('pointermove', move);
		handle.addEventListener('pointerup', up);
		handle.addEventListener('pointercancel', up);
	}

	function setHeight(next: number): void {
		heights = { ...heights, [sizeKey]: clamp(Math.round(next), MIN_HEIGHT, maxHeight) };
	}

	function beginHeight(e: PointerEvent): void {
		const start = height;
		drag(e, 'height', (_dx, dy) => setHeight(start - dy));
	}

	function onHeightKey(e: KeyboardEvent): void {
		if (e.key === 'ArrowUp') setHeight(height + KEY_STEP);
		else if (e.key === 'ArrowDown') setHeight(height - KEY_STEP);
		else return;
		e.preventDefault();
	}

	function resetHeight(): void {
		const { [sizeKey]: _dropped, ...rest } = heights;
		heights = rest;
	}

	const isControl = (target: EventTarget | null): boolean =>
		target instanceof Element && !!target.closest('button, a, input, select, [role="tab"]');

	function beginMove(e: PointerEvent): void {
		if (!floating || isControl(e.target)) return;
		const start = float;
		drag(e, 'move', (dx, dy) => {
			rect = {
				...start,
				x: clamp(start.x + dx, 0, Math.max(0, viewW - start.w)),
				y: clamp(start.y + dy, 0, Math.max(0, viewH - start.h)),
			};
		});
	}

	function beginSize(e: PointerEvent, edge: Edge): void {
		const start = float;
		drag(e, 'size', (dx, dy) => {
			let { x, y, w, h } = start;
			if (edge.includes('e')) w = clamp(start.w + dx, MIN_FLOAT_W, viewW - start.x);
			if (edge.includes('s')) h = clamp(start.h + dy, MIN_FLOAT_H, viewH - start.y);
			if (edge.includes('w')) {
				w = clamp(start.w - dx, MIN_FLOAT_W, start.x + start.w);
				x = start.x + start.w - w;
			}
			if (edge.includes('n')) {
				h = clamp(start.h - dy, MIN_FLOAT_H, start.y + start.h);
				y = start.y + start.h - h;
			}
			rect = { x, y, w, h };
		});
	}

	function onBarDblClick(e: MouseEvent): void {
		if (!isControl(e.target)) minimised = !minimised;
	}
</script>

<svelte:window bind:innerWidth={viewW} bind:innerHeight={viewH} />

<section
	bind:this={root}
	class="dock"
	class:floating
	class:minimised
	class:hidden={!shown}
	class:dragging={dragging !== null}
	aria-label={title}
	style={floating
		? `left: ${float.x}px; top: ${float.y}px; width: ${float.w}px;` +
			(minimised ? '' : ` height: ${float.h}px;`)
		: `height: ${minimised ? BAR : height}px;`}
>
	{#if floating && !minimised}
		{#each EDGES as edge (edge)}
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div class="size size-{edge}" onpointerdown={(e) => beginSize(e, edge)}></div>
		{/each}
	{:else if !floating && !minimised}
		<!-- A focusable separator is a widget (WAI-ARIA window splitter). -->
		<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
		<div
			class="grip"
			class:active={dragging === 'height'}
			role="separator"
			aria-orientation="horizontal"
			aria-label="Resize the {title} panel"
			aria-valuenow={height}
			aria-valuemin={MIN_HEIGHT}
			aria-valuemax={Number.isFinite(maxHeight) ? maxHeight : undefined}
			tabindex="0"
			title="Drag to resize · double-click for the default height"
			onpointerdown={beginHeight}
			ondblclick={resetHeight}
			onkeydown={onHeightKey}
		></div>
	{/if}
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div class="bar" onpointerdown={beginMove} ondblclick={onBarDblClick}>
		{#if tabs}
			{@render tabs()}
		{:else}
			<span class="title">{title}</span>
		{/if}
		<span class="fill"></span>
		<IconButton
			icon="chevron"
			expanded={!minimised}
			label={minimised ? `Show the ${title} panel` : `Minimise the ${title} panel to its bar`}
			onclick={() => (minimised = !minimised)}
		/>
		{#if floating}
			<IconButton
				icon="dock"
				label="Dock the panel back under the stage"
				onclick={() => (floating = false)}
			/>
		{:else}
			<IconButton
				icon="popout"
				label="Detach the panel: float it over the editor, move and resize it freely"
				onclick={detach}
			/>
		{/if}
	</div>
	<div class="body">
		{@render children()}
	</div>
</section>

<style>
	.dock {
		position: absolute;
		left: 0;
		right: 0;
		bottom: 0;
		box-sizing: border-box;
		display: flex;
		flex-direction: column;
		min-height: 0;
		background: #23262d;
	}
	.dock.hidden {
		display: none;
	}
	.dock.floating {
		position: fixed;
		right: auto;
		bottom: auto;
		z-index: 100;
		border: 1px solid #454b58;
		border-radius: 8px;
		box-shadow:
			0 18px 48px rgba(0, 0, 0, 0.6),
			0 2px 8px rgba(0, 0, 0, 0.45);
		overflow: hidden;
	}
	.dock.dragging {
		user-select: none;
	}
	.bar {
		flex: none;
		display: flex;
		align-items: center;
		gap: 2px;
		height: 28px;
		padding: 0 6px 0 10px;
		background: #1b1d22;
		border-top: 1px solid #363b45;
	}
	.dock.floating .bar {
		padding-right: 12px;
		border-top: none;
		cursor: grab;
		touch-action: none;
	}
	.dock.floating.dragging .bar {
		cursor: grabbing;
	}
	.title {
		font-size: 12px;
		color: #7ee0c0;
	}
	.fill {
		flex: 1;
		align-self: stretch;
	}
	.body {
		flex: 1;
		min-height: 0;
	}
	.dock.minimised .body {
		display: none;
	}
	.grip {
		position: absolute;
		left: 0;
		right: 0;
		top: -4px;
		height: 8px;
		/* Under the side panels' handles (20), so their fold tabs stay clickable. */
		z-index: 19;
		cursor: row-resize;
		touch-action: none;
		outline: none;
	}
	.grip::before {
		content: '';
		position: absolute;
		inset: 3px 0;
		background: transparent;
		transition: background 0.12s ease;
	}
	.grip:hover::before,
	.grip.active::before,
	.grip:focus-visible::before {
		inset: 2px 0;
		background: rgba(123, 140, 255, 0.55);
	}
	.size {
		position: absolute;
		z-index: 30;
		touch-action: none;
	}
	.size-n,
	.size-s {
		left: 10px;
		right: 10px;
		height: 6px;
		cursor: ns-resize;
	}
	.size-e,
	.size-w {
		top: 10px;
		bottom: 10px;
		width: 6px;
		cursor: ew-resize;
	}
	.size-n {
		top: 0;
	}
	.size-s {
		bottom: 0;
	}
	.size-e {
		right: 0;
	}
	.size-w {
		left: 0;
	}
	.size-ne,
	.size-nw,
	.size-se,
	.size-sw {
		width: 14px;
		height: 14px;
	}
	.size-ne {
		top: 0;
		right: 0;
		cursor: nesw-resize;
	}
	.size-nw {
		top: 0;
		left: 0;
		cursor: nwse-resize;
	}
	.size-se {
		bottom: 0;
		right: 0;
		cursor: nwse-resize;
	}
	.size-sw {
		bottom: 0;
		left: 0;
		cursor: nesw-resize;
	}
</style>
