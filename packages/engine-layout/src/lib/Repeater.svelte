<script lang="ts" module>
	import type { ComponentInstanceNode, RepeaterNode, Scene } from './types';

	export type Props = {
		node: RepeaterNode;
		space?: Scene['space'];
	};

	/** Count sources named but not registered: warned once per name, not per placement. */
	const warnedCountSources: Record<string, true> = {};
	/** The item each carousel was left on, by node: its screen comes back turned to it. */
	const carouselPlaces: Record<string, number> = {};
	/** Segment variants naming no registered def: warned once per repeater and variant. */
	const warnedMissingVariants: Record<string, true> = {};
</script>

<script lang="ts">
	import { onDestroy, untrack } from 'svelte';
	import type * as PIXI from 'pixi.js';
	import { Container, getContextApp, Rectangle } from 'pixi-svelte';
	import { getContextLayout } from 'utils-layout';
	import {
		REPEATER_SELECT_EVENT,
		REPEATER_SELECTED_ID,
		REPEATER_SELECTED_KEY,
		REPEATER_SELECTED_VALUE,
	} from 'constants-shared/repeater';

	import ComponentInstance from './ComponentInstance.svelte';
	import MeasuredBox from './MeasuredBox.svelte';
	import { getComponentParams } from './componentParamsContext';
	import { getComponentValueSource } from './registerComponentValues';
	import { carouselItemValues, CarouselMotion } from './repeaterCarousel';
	import {
		isCountRepeater,
		missingRepeaterVariants,
		repeaterCount,
		repeaterCountOffsets,
		repeaterSegmentComponent,
		repeaterSegmentSize,
		repeaterSegmentValues,
		type RepeaterItemSize,
	} from './repeaterCount';
	import { expandSourceTemplate } from './valueBindings';
	import { getFlowPress } from './registerFlowPress';
	import { getComponent } from './registerComponents';
	import { resolveTransform } from './resolveTransform';
	import { getRepeaterSource, type RepeaterItem } from './registerRepeaterSources';
	import {
		clampRepeaterScroll,
		clampRepeaterView,
		columnStackOffsets,
		repeaterScrollMax,
		repeaterScrollThumb,
		repeaterViewportSize,
	} from './repeaterScroll';
	import ViewFloorProbe from './ViewFloorProbe.svelte';
	import { getViewFloorContext } from './viewFloorContext';

	const { node, space }: Props = $props();
	const layoutContext = getContextLayout();

	// Resolve the live item array (§ feature cards). Init-stable, like `ComponentInstance`'s
	// value feed: the registry is populated once at boot. The subscription lives in an
	// `$effect` so it re-binds if the registered store changes and tears down on unmount. No
	// source registered ⇒ `items` stays empty ⇒ nothing renders (parity, safe no-op).
	const source = getRepeaterSource(node.source);
	let items = $state<RepeaterItem[]>([]);
	$effect(() => {
		if (!source) return;
		return source.subscribe((next) => {
			items = next;
		});
	});

	// The per-item design size drives the layout stride: the def's own Size, or the union of its
	// sized leaves (the same box the editor previews). Unsizable ⇒ stride from the gap alone
	// (items stack at the gap pitch).
	const def = getComponent(node.componentId);
	const box = $derived(
		def ? repeaterSegmentSize(def, layoutContext.stateLayoutDerived.layoutType()) : null,
	);
	const itemWidth = $derived(box?.width ?? 0);
	const itemHeight = $derived(box?.height ?? 0);
	const columns = $derived(Math.max(1, node.layout.columns ?? 1));

	// MEASURED column (`layout.measure`): each item stacks by the height it really draws (wrapping
	// text), reported by its `<MeasuredBox>`; until it has drawn, its design height stands in.
	const measured = $derived(node.layout.direction === 'column' && node.layout.measure === true);
	const heights: Record<string, number> = $state({});
	const itemKey = (item: RepeaterItem, index: number): string => item.key ?? String(index);
	const column = $derived(
		measured
			? columnStackOffsets(
					items.map((item, index) => heights[itemKey(item, index)]),
					itemHeight,
					node.layout.gap,
				)
			: undefined,
	);

	// CAROUSEL (`repeaterCarousel.ts`): one item in the middle; a drag anywhere over the list moves it,
	// on the press's own pointer, and a press that dragged selects nothing.
	const carousel = node.layout.direction === 'carousel' ? new CarouselMotion() : undefined;
	let carouselPosition = $state(0);
	const stride = $derived(itemWidth + node.layout.gap);
	/** A press must travel this far across the screen to be a drag, in pixels. */
	const DRAG_SLOP = 6;
	/** The items to each side of the middle one that a drag can start over. */
	const CAROUSEL_REACH = 2;
	/** The wheel's travel that turns the list by one item. */
	const CAROUSEL_WHEEL = 60;
	let carouselPress: { pointer: number; from: number; dragged: boolean } | undefined;
	let wheeled = 0;
	/** The item the source last asked for in the middle, -1 for none. */
	let carouselAsked = -1;
	/** The player turned the list: tell the item that is going to the middle. */
	const tellCentred = (): void => {
		const index = carousel?.centred ?? -1;
		if (index === carouselAsked) return;
		carouselAsked = index;
		items[index]?.onCentre?.();
	};
	if (carousel) {
		$effect(() => {
			const arrives = carousel.count === 0 && items.length > 0;
			carousel.resize(items.length);
			const asked = items.findIndex((item) => item.centred);
			if (arrives) carousel.jumpTo(asked >= 0 ? asked : (carouselPlaces[node.id] ?? 0));
			else if (asked >= 0 && asked !== carouselAsked) carousel.goTo(asked);
			carouselAsked = asked;
			carouselPosition = carousel.position;
		});
		onDestroy(() => {
			if (carousel.count > 0) carouselPlaces[node.id] = carousel.centred;
		});
		const ticker = getContextApp().stateApp.pixiApplication?.ticker;
		$effect(() => {
			const step = (): void => {
				if (!ticker || !carousel.moving) return;
				carousel.step(ticker.deltaMS / 1000);
				carouselPosition = carousel.position;
			};
			ticker?.add(step);
			return () => ticker?.remove(step);
		});
	}
	const carouselDown = (e: PIXI.FederatedPointerEvent): void => {
		carouselPress = { pointer: e.pointerId, from: e.global.x, dragged: false };
	};
	const carouselMove = (e: PIXI.FederatedPointerEvent): void => {
		if (!carousel || carouselPress?.pointer !== e.pointerId || !(stride > 0)) return;
		const travelled = e.global.x - carouselPress.from;
		if (!carouselPress.dragged) {
			if (Math.abs(travelled) < DRAG_SLOP) return;
			carouselPress.dragged = true;
			carousel.grab();
		}
		const across = Math.abs((e.currentTarget as PIXI.Container).worldTransform.a) || 1;
		carousel.drag(travelled / across / stride);
		carouselPosition = carousel.position;
	};
	/** The press stays known until the next one: its `dragged` is what mutes the select after it. */
	const carouselUp = (e: PIXI.FederatedPointerEvent): void => {
		if (carouselPress?.pointer !== e.pointerId) return;
		carousel?.release();
		tellCentred();
		carouselPress.pointer = NaN;
	};
	const carouselWheel = (e: PIXI.FederatedWheelEvent): void => {
		wheeled += Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
		if (Math.abs(wheeled) < CAROUSEL_WHEEL) return;
		carousel?.goTo(carousel.centred + Math.sign(wheeled));
		tellCentred();
		wheeled = 0;
	};

	const offsetOf = (index: number): { x: number; y: number } => {
		if (column) return { x: 0, y: column.offsets[index] ?? 0 };
		if (node.layout.direction === 'grid') {
			const col = index % columns;
			const row = Math.floor(index / columns);
			return {
				x: col * (itemWidth + node.layout.gap),
				y: row * (itemHeight + node.layout.gap),
			};
		}
		if (node.layout.direction === 'column') {
			return { x: 0, y: index * (itemHeight + node.layout.gap) };
		}
		return { x: (index - carouselPosition) * stride, y: 0 };
	};

	// COUNT MODE (segmented counters, `node.count`): N instances, N following a live engine number
	// (`count.source`, `{param}`-templated against the enclosing instance's params) or, with no
	// source, `count.preview`. A source named but not registered draws none. Each segment is keyed by
	// its index, N and component, so a change of N remounts them: a segment reads its `index` /
	// `count` once, at init, as every instance reads its params. The geometry is `repeaterCount.ts`,
	// shared with the editor canvas. Absent `count` ⇒ the source list below, unchanged (parity).
	const countNode = isCountRepeater(node) ? node : undefined;
	const enclosingParams = getComponentParams();
	const countTemplate = countNode?.count.source;
	const countSourceName = countTemplate
		? expandSourceTemplate(countTemplate, enclosingParams)
		: undefined;
	const countSource = countSourceName ? getComponentValueSource(countSourceName) : undefined;
	if (countTemplate && !countSource && !warnedCountSources[countSourceName ?? countTemplate]) {
		warnedCountSources[countSourceName ?? countTemplate] = true;
		console.warn(
			`[engine-layout] repeater '${node.id}': its count source '${countSourceName ?? countTemplate}' is not registered — it draws no segments.`,
		);
	}
	let countValue = $state<unknown>(countTemplate ? undefined : countNode?.count.preview);
	// Untracked: a source emits synchronously on subscribe, and its getter's reads must not become
	// this effect's dependencies (each change would resubscribe).
	$effect(() =>
		untrack(() =>
			countSource?.subscribe((value) => {
				countValue = value;
			}),
		),
	);
	// What each segment's number inputs follow, resolved here against the ENCLOSING instance's params
	// (the counter's), so a segment param of the same key cannot shadow it.
	const passedSources = countNode?.passInputs
		? Object.fromEntries(
				Object.entries(countNode.passInputs).flatMap(([input, template]) => {
					const name =
						typeof template === 'string' ? expandSourceTemplate(template, enclosingParams) : '';
					return name ? [[input, name]] : [];
				}),
			)
		: undefined;
	// A variant naming no registered def (a snapshot published before it was saved) draws the middle
	// segment in its place, as an unset variant does; the registry is filled at boot, so init-stable.
	const hasComponent = (componentId: string): boolean => !!getComponent(componentId);
	if (countNode) {
		// What a middle segment draws: the one a missing variant falls back to.
		const middle = repeaterSegmentComponent(countNode, 1, 3, hasComponent);
		for (const { slot, componentId } of missingRepeaterVariants(countNode, hasComponent)) {
			const key = `${node.id}/${slot}/${componentId}`;
			if (warnedMissingVariants[key]) continue;
			warnedMissingVariants[key] = true;
			const instead = hasComponent(middle) ? `'${middle}' draws there instead` : 'nothing draws';
			console.warn(
				`[engine-layout] repeater '${node.id}': its ${slot} segment '${componentId}' is not registered — ${instead}.`,
			);
		}
	}
	const segmentCount = $derived(countNode ? repeaterCount(countNode, countValue) : 0);
	const countLayout = $derived.by(() => {
		if (!countNode) return undefined;
		const layoutType = layoutContext.stateLayoutDerived.layoutType();
		const sizes: Record<string, RepeaterItemSize | null> = {};
		const sizeOf = (componentId: string): RepeaterItemSize | null => {
			if (!(componentId in sizes)) {
				const segmentDef = getComponent(componentId);
				sizes[componentId] = segmentDef ? repeaterSegmentSize(segmentDef, layoutType) : null;
			}
			return sizes[componentId];
		};
		return repeaterCountOffsets(countNode, segmentCount, sizeOf, hasComponent);
	});
	const segments = $derived.by(() => {
		if (!countNode || !countLayout) return [];
		return countLayout.offsets.map((offset, index) => {
			const componentId = repeaterSegmentComponent(countNode, index, segmentCount, hasComponent);
			const values = repeaterSegmentValues(index, segmentCount);
			const instance: ComponentInstanceNode = {
				kind: 'componentInstance',
				id: `${node.id}:${index}`,
				componentId,
				x: 0,
				y: 0,
				params: values,
			};
			return { key: `${index}/${segmentCount}/${componentId}`, instance, values, offset };
		});
	});

	// Anchor the WHOLE laid-out group against the node position (§ repeater centering). The node's
	// `anchor` is read against the TOTAL group footprint (item size × count + gaps, per direction),
	// so anchor `{0.5,0.5}` centres the cards on the node origin while an unset/`{0,0}` anchor keeps
	// the extend-right layout byte-identical to before (parity). The SAME rule the editor placeholder
	// applies (`repeaterBoxes`/`drawRepeater`), so preview and runtime agree pixel-for-pixel. Resolved
	// through `resolveTransform` so a per-layoutType `anchor` override is honoured like every other node.
	const anchor = $derived(
		resolveTransform(node, layoutContext.stateLayoutDerived.layoutType()).anchor ?? { x: 0, y: 0 },
	);
	const groupSize = $derived.by(() => {
		if (countLayout) return { width: countLayout.width, height: countLayout.height };
		const count = items.length;
		if (count === 0) return { width: 0, height: 0 };
		// The middle item is what the anchor places; the others reach out to its sides.
		if (carousel) return { width: itemWidth, height: itemHeight };
		const gap = node.layout.gap;
		if (node.layout.direction === 'grid') {
			const cols = Math.max(1, Math.min(columns, count));
			const rows = Math.max(1, Math.ceil(count / cols));
			return {
				width: cols * itemWidth + (cols - 1) * gap,
				height: rows * itemHeight + (rows - 1) * gap,
			};
		}
		if (column) return { width: itemWidth, height: column.total };
		if (node.layout.direction === 'column') {
			return { width: itemWidth, height: count * itemHeight + (count - 1) * gap };
		}
		return { width: count * itemWidth + (count - 1) * gap, height: itemHeight };
	});
	// SCROLL viewport (`node.scroll`, source lists only): the items are clipped to it, it is what the
	// anchor centres, and a wheel or drag over it scrolls the items when they overflow it.
	// Its size is the layout's (`repeaterViewportSize`: a per-layout override of the authored one).
	const viewport = $derived.by(() => {
		const size = repeaterViewportSize(node, layoutContext.stateLayoutDerived.layoutType());
		return size ? { width: size.width ?? groupSize.width, height: size.height } : undefined;
	});
	const placedSize = $derived(viewport ?? groupSize);
	const groupOffset = $derived({
		x: -(anchor.x * placedSize.width),
		y: -(anchor.y * placedSize.height),
	});
	// Under a floor (an info screen's page foot, `viewFloorContext.ts`) the viewport ends at the floor
	// when it would cross it: it keeps its place and top, and scrolls its items in what is left.
	const viewFloor = getViewFloorContext();
	let floorRoom = $state<number | undefined>(undefined);
	const viewHeight = $derived(viewport ? clampRepeaterView(viewport.height, floorRoom) : 0);
	let scroll = $state(0);
	const scrollMax = $derived(viewport ? repeaterScrollMax(groupSize.height, viewHeight) : 0);
	const scrollY = $derived(clampRepeaterScroll(scroll, scrollMax));
	const thumb = $derived(
		viewport ? repeaterScrollThumb(scrollY, groupSize.height, viewHeight) : null,
	);
	/** Screen pixels per node pixel, vertically — a wheel or drag in screen space moves the items by this. */
	const scaleOf = (target: unknown): number =>
		Math.abs((target as PIXI.Container | null)?.worldTransform?.d ?? 1) || 1;
	let drag: { pointer: number; from: number; scroll: number; moved: boolean } | null = null;
	const scrollDown = (e: PIXI.FederatedPointerEvent): void => {
		drag = { pointer: e.pointerId, from: e.global.y, scroll: scrollY, moved: false };
	};
	const scrollMove = (e: PIXI.FederatedPointerEvent): void => {
		if (drag?.pointer !== e.pointerId) return;
		if (Math.abs(e.global.y - drag.from) > DRAG_SLOP) drag.moved = true;
		scroll = clampRepeaterScroll(
			drag.scroll - (e.global.y - drag.from) / scaleOf(e.currentTarget),
			scrollMax,
		);
	};
	/** The press stays known until the next one: its `moved` is what mutes the select after it. */
	const scrollUp = (): void => {
		if (drag) drag.pointer = NaN;
	};
	const scrollWheel = (e: PIXI.FederatedWheelEvent): void => {
		scroll = clampRepeaterScroll(scrollY + e.deltaY / scaleOf(e.currentTarget), scrollMax);
	};

	// A synthetic instance node per item: the wrapping <Container> below applies the
	// per-item offset, so the instance renders at its own local origin (x/y 0) and its
	// values/press arrive via props, not via the doc.
	//
	// PER-ITEM component (distinct, authorable cards): an item may name its OWN `componentId`
	// (a bespoke card per buy-feature mode); absent ⇒ the node's shared `componentId`, so a
	// uniform repeater is byte-identical to today (parity). The stride below still measures the
	// NODE's `componentId` box — a heterogeneous set lays out on that shared pitch until the
	// config side (Phase B) also drives per-item sizing.
	const itemNode = (item: RepeaterItem, index: number): ComponentInstanceNode => ({
		kind: 'componentInstance',
		id: `${node.id}:${item.key ?? index}`,
		componentId: item.componentId ?? node.componentId,
		x: 0,
		y: 0,
	});

	// Flow press routing (Invisible Flow v2, §Part 2) — the repeater analogue of a button's fused
	// container-event pin. When the flow OWNS the repeater's `select` event (an authored exec edge from
	// this repeater NODE's fused `<node.id>.onSelect` pin), a card press routes to the flow ALONE,
	// seeding the pressed item as the trigger payload so the pin's data-outs resolve to what was
	// picked: its `key` under BOTH the legacy `betModeKey` and the generic `selectedKey`, plus its
	// `value` under `selectedValue` for the numeric actions (`setBetAmount`, `setAutoSpins`) that a
	// string key can't feed. When NOT owned (every coded game — no repeater select
	// ownership at all — and any doc that didn't author it), the coded `item.onSelect` runs EXACTLY as
	// today (parity). Consulted AT PRESS TIME so ownership reflects the LIVE v2 handle regardless of boot
	// timing (mirrors `<ComponentInstance>`'s `firePress`). `<node.id>` is the repeater's stable id — the
	// SAME `componentId` the Scene→decl projection uses (`repeaterSelectConfiguredEvent`).
	const selectHandler = (item: RepeaterItem) => () => {
		const routed = getFlowPress()?.(node.id, REPEATER_SELECT_EVENT, {
			[REPEATER_SELECTED_KEY]: item.key,
			[REPEATER_SELECTED_ID]: item.key,
			[REPEATER_SELECTED_VALUE]: item.value,
		});
		if (routed) routed();
		else item.onSelect?.();
	};
	// In a scroll viewport an item with no press of its own (an info page's cards) is left inert, so
	// the wheel and drag reach the scroll surface behind it rather than a whole-card press target.
	const pressHandler = (item: RepeaterItem, index: number): (() => void) | undefined => {
		if (viewport) {
			if (!item.onSelect) return undefined;
			return () => {
				if (!(scrollMax > 0 && drag?.moved)) selectHandler(item)();
			};
		}
		if (!carousel) return selectHandler(item);
		return () => {
			if (carouselPress?.dragged) return;
			if (carousel.centred === index) selectHandler(item)();
			else {
				carousel.goTo(index);
				tellCentred();
			}
		};
	};
	const valuesOf = (item: RepeaterItem, index: number): RepeaterItem['values'] =>
		carousel ? { ...item.values, ...carouselItemValues(index, carouselPosition) } : item.values;
</script>

{#snippet itemView(item: RepeaterItem, index: number)}
	{@const off = offsetOf(index)}
	{#if measured}
		<MeasuredBox
			x={off.x}
			y={off.y}
			onmeasure={(height) => (heights[itemKey(item, index)] = height)}
		>
			<ComponentInstance
				node={itemNode(item, index)}
				{space}
				engineValues={valuesOf(item, index)}
				onSelect={pressHandler(item, index)}
			/>
		</MeasuredBox>
	{:else}
		<Container
			x={off.x}
			y={off.y}
			zIndex={carousel ? -Math.abs(index - carouselPosition) : undefined}
		>
			<ComponentInstance
				node={itemNode(item, index)}
				{space}
				engineValues={valuesOf(item, index)}
				onSelect={pressHandler(item, index)}
			/>
		</Container>
	{/if}
{/snippet}

<Container x={groupOffset.x} y={groupOffset.y}>
	{#if countNode}
		{#each segments as segment (segment.key)}
			<Container x={segment.offset.x} y={segment.offset.y} rotation={segment.offset.rotation}>
				<ComponentInstance
					node={segment.instance}
					{space}
					inputSources={passedSources}
					inputValues={segment.values}
				/>
			</Container>
		{/each}
	{:else if viewport}
		<!-- It hears a wheel or a drag over an item too, so a list of pressable items scrolls. -->
		<Container
			eventMode={scrollMax > 0 ? 'static' : 'passive'}
			onwheel={scrollWheel}
			onpointerdown={scrollDown}
			onglobalpointermove={scrollMove}
			onpointerup={scrollUp}
			onpointerupoutside={scrollUp}
		>
			{#if viewFloor}
				<ViewFloorProbe floor={viewFloor} onroom={(room) => (floorRoom = room)} />
			{/if}
			<Rectangle isMask width={viewport.width} height={viewHeight} />
			<!-- The scroll surface, behind the items: live only while they overflow, so a list that fits
				     is click-through like an unscrolled one. -->
			<Rectangle
				eventMode={scrollMax > 0 ? 'static' : 'none'}
				width={viewport.width}
				height={viewHeight}
				backgroundAlpha={0}
			/>
			<Container y={-scrollY}>
				{#each items as item, index (item.key ?? index)}
					{@render itemView(item, index)}
				{/each}
			</Container>
		</Container>
		{#if thumb}
			<Rectangle
				eventMode="none"
				x={viewport.width + 12}
				y={thumb.y}
				width={6}
				height={thumb.height}
				borderRadius={3}
				backgroundColor={node.scroll?.barColor ?? 0xffffff}
				backgroundAlpha={0.8}
			/>
		{/if}
	{:else if carousel}
		<Container
			sortableChildren
			eventMode="static"
			onpointerdown={carouselDown}
			onglobalpointermove={carouselMove}
			onpointerup={carouselUp}
			onpointerupoutside={carouselUp}
			onwheel={carouselWheel}
		>
			<!-- So a drag can start between two items, or beside the last one. -->
			<Rectangle
				x={-CAROUSEL_REACH * stride}
				width={itemWidth + 2 * CAROUSEL_REACH * stride}
				height={itemHeight}
				backgroundAlpha={0}
				zIndex={-items.length - 1}
			/>
			{#each items as item, index (item.key ?? index)}
				{@render itemView(item, index)}
			{/each}
		</Container>
	{:else}
		{#each items as item, index (item.key ?? index)}
			{@render itemView(item, index)}
		{/each}
	{/if}
</Container>
