<script lang="ts">
	import { anchorToPivot, Graphics, Rectangle, type RectangleProps } from 'pixi-svelte';

	import { trianglePoints, wedgeGeometry } from './rectShape';
	import type { RectShape } from './types';

	/**
	 * A rect node's fill: the `<Rectangle>` it has always drawn, or, with a `shape`, a wedge or a
	 * triangle in the same box with the same fill and border (`rectShape.ts`). No shape ⇒ exactly the
	 * `<Rectangle>` it was (parity).
	 */
	const { shape, slices, ...props }: RectangleProps & { shape?: RectShape; slices?: number } =
		$props();
</script>

{#if shape}
	{@const {
		anchor,
		width,
		height,
		borderRadius: _radius,
		backgroundColor,
		backgroundAlpha,
		borderColor,
		borderWidth,
		borderAlpha,
		...graphicsProps
	} = props}
	<Graphics
		{...graphicsProps}
		pivot={anchorToPivot({ anchor, sizes: { width, height } })}
		draw={(graphics) => {
			if (shape === 'wedge') {
				const wedge = wedgeGeometry(width, height, slices);
				graphics
					.moveTo(wedge.cx, wedge.cy)
					.arc(wedge.cx, wedge.cy, wedge.radius, wedge.start, wedge.end)
					.lineTo(wedge.cx, wedge.cy);
			} else {
				const [first, ...rest] = trianglePoints(width, height);
				graphics.moveTo(...first);
				for (const point of rest) graphics.lineTo(...point);
				graphics.closePath();
			}
			graphics.fill({ color: backgroundColor ?? 0x000000, alpha: backgroundAlpha ?? 1 });
			graphics.stroke({
				color: borderColor ?? 0x000000,
				width: borderWidth ?? 0,
				alpha: borderAlpha ?? 1,
			});
		}}
	/>
{:else}
	<Rectangle {...props} />
{/if}
