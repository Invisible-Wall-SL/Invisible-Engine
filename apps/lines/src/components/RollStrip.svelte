<script lang="ts">
	import { untrack } from 'svelte';
	import {
		bitmapFigureSpan,
		Container,
		labelFit,
		Rectangle,
		resolveBitmapFont,
		withTimesSign,
		type Sizes,
	} from 'pixi-svelte';
	import { fontFamilyForRef, getFontCatalog, isBitmapFont } from 'engine-layout';
	import { CatalogText } from 'engine-layout/svelte';

	import type { RollStripStyle } from '../game/rollStrip';

	type Props = {
		/** The labels the strip cycles through, in strip order. */
		labels: string[];
		/** The strip's position, in labels: slot `n` is centred when it reads `n`. */
		pos: number;
		/** Its spinning speed, labels a second: what a label's streak is measured against. */
		speed: number;
		/** The slot it stops on and what that slot reads, once its stop is known. */
		landAt?: number;
		landLabel?: string;
		style: RollStripStyle;
		/** The stop's own style; absent ⇒ `style`. */
		landStyle?: RollStripStyle;
		/** The window: its size and corner radius. */
		width: number;
		height: number;
		radius?: number;
		/** Shrink a label larger than the window until it fits; off, the window cuts it. */
		fit?: boolean;
		/** Draw no label (its owner draws the landed one over the window). */
		hidden?: boolean;
	};

	const props: Props = $props();

	/**
	 * A ROLL STRIP: a one-label window with a vertical strip of labels running downward behind its
	 * mask. Each label stretches and thins with the strip's speed, so a fast strip reads as a streak
	 * and the slow-down brings the labels back into focus. The slot it stops on prints the dealt
	 * stop, whatever the strip cycled through. Drawn at its own origin, the window centred on it:
	 * the collector roll's reels and the Enhancement Dials' roll both place one.
	 */
	const SLOTS = 5;
	/** How far a label stretches, and how far it thins, at full speed. */
	const STREAK_STRETCH = 0.9;
	const STREAK_FADE = 0.5;
	/** A label's room on the strip, at least, in labels' heights. */
	const LABEL_GAP = 1.15;

	/** The strip's speed as a share of its spinning speed, read off the frames it moved in. */
	let streak = $state(0);
	let last = { pos: untrack(() => props.pos), at: performance.now() };
	$effect(() => {
		const now = performance.now();
		const moved = Math.abs(props.pos - last.pos);
		const seconds = (now - last.at) / 1000;
		last = { pos: props.pos, at: now };
		if (seconds <= 0) return;
		streak = Math.min(1, moved / seconds / props.speed);
	});

	/** The Font Maker font it is drawn in, if it is one: such a font often has no "×". */
	const bitmapFont = $derived(
		isBitmapFont(getFontCatalog(), props.style.fontFamily)
			? resolveBitmapFont(fontFamilyForRef(getFontCatalog(), props.style.fontFamily))
			: undefined,
	);
	/** What that font draws of its line: its labels are centred and fitted by it, not by the line. It
	 *  draws no outline of its own, and one in the style would only push its labels aside. */
	const figures = $derived(bitmapFigureSpan(bitmapFont));

	/** Each label's own size, before the streak and the fit. */
	const sizes = $state<Record<number, Sizes>>({});
	const labelSize = (k: number, style: RollStripStyle): Sizes => {
		const { width, height } = sizes[k] ?? { width: 0, height: 0 };
		return { width, height: figures ? figures.height * style.fontSize : height };
	};
	const fitOf = (k: number, style: RollStripStyle): number =>
		props.fit ? labelFit(labelSize(k, style), props) : 1;

	/** The room one label takes on the strip: the window, or more for a label that would crowd it. */
	const pitch = $derived(
		Math.max(props.height, LABEL_GAP * labelSize(0, props.style).height * fitOf(0, props.style)),
	);

	const labelAt = (slot: number): string =>
		slot === props.landAt
			? (props.landLabel ?? '')
			: (props.labels[((slot % props.labels.length) + props.labels.length) % props.labels.length] ??
				'');

	/** Five labels cover the window and a label either side; each keeps its text while it crosses. */
	const slots = $derived.by(() => {
		const centre = Math.round(props.pos);
		return Array.from({ length: SLOTS }, (_, k) => {
			const slot = centre - 2 + ((((k - (centre - 2)) % SLOTS) + SLOTS) % SLOTS);
			return {
				k,
				text: withTimesSign(labelAt(slot), bitmapFont),
				y: (props.pos - slot) * pitch,
				style: slot === props.landAt && props.landStyle ? props.landStyle : props.style,
			};
		});
	});
</script>

<Container>
	<Rectangle
		isMask
		anchor={0.5}
		width={props.width}
		height={props.height}
		borderRadius={props.radius ?? 0}
	/>
	{#each slots as slot (slot.k)}
		{@const fit = fitOf(slot.k, slot.style)}
		<Container
			y={slot.y}
			visible={!props.hidden}
			scale={{ x: fit, y: fit * (1 + streak * STREAK_STRETCH) }}
			alpha={1 - streak * STREAK_FADE}
		>
			<CatalogText
				anchor={0.5}
				y={figures ? -figures.offset * slot.style.fontSize : 0}
				text={slot.text}
				style={bitmapFont ? { ...slot.style, stroke: undefined } : slot.style}
				onresize={(size) => (sizes[slot.k] = size)}
			/>
		</Container>
	{/each}
</Container>
