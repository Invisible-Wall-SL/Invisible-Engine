<script lang="ts">
	import { Container, Rectangle, Text } from 'pixi-svelte';

	import { getComponentParams } from './componentParamsContext';
	import { paylineGridGeometry } from './paylineGrid';

	// The `paylineGrid` component's coded part: one payline drawn as a mini board — a cell per reel
	// and row, the line's cell in each reel lit in its colour, its number beside it. The twin of the
	// coded info page's `InfoPaylineGrid`, fitted inside the component's box (`width` × `height`)
	// whatever the board's reels and rows. Every look is a param, so an author restyles it on the
	// Components side; the line itself (`pattern`, `rows`, `color`, `index`) is fed per item. A
	// `bind.props` value of the same key wins over the param (a fixed look for one placement).
	const props: Record<string, unknown> = $props();
	const params = getComponentParams();
	const read = (key: string): unknown => props[key] ?? params[key];
	const num = (key: string, fallback: number): number => {
		const value = Number(read(key));
		return Number.isFinite(value) ? value : fallback;
	};
	const str = (key: string, fallback: string): string => {
		const value = read(key);
		return typeof value === 'string' && value ? value : fallback;
	};

	const geometry = $derived(
		paylineGridGeometry(str('pattern', ''), num('rows', 3), num('width', 0), num('height', 0)),
	);
	const color = $derived(num('color', 0xffd24a));
	const offColor = $derived(num('offColor', 0x3a3a3a));
	const font = $derived(str('fontFamily', 'proxima-nova'));
</script>

<Container eventMode="none">
	<Text
		x={geometry.labelWidth * 0.8}
		y={geometry.top + (geometry.rows * geometry.cell) / 2}
		anchor={{ x: 1, y: 0.5 }}
		text={str('index', '')}
		style={{ fontFamily: font, fontSize: geometry.cell * 0.7, fontWeight: '700', fill: color }}
	/>
	{#each geometry.line as row, reel (reel)}
		{#each Array.from({ length: geometry.rows }, (_, r) => r) as r (r)}
			<Rectangle
				x={geometry.left + reel * geometry.cell}
				y={geometry.top + r * geometry.cell}
				width={geometry.cell * 0.88}
				height={geometry.cell * 0.88}
				borderRadius={geometry.cell * 0.14}
				backgroundColor={r === row ? color : offColor}
				backgroundAlpha={r === row ? 1 : 0.55}
			/>
		{/each}
	{/each}
</Container>
