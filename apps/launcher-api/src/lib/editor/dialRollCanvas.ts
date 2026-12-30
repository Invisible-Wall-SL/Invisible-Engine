import {
	DIAL_ROLL_WINDOW_EMS,
	dialRollSampleStop,
	resolveDialRollStyle,
	type DialRollParamKey,
	type DialRollStyle,
} from 'engine-layout';

/**
 * A Dial Roll placed `here` on the editor's 2D canvas: its window with a sample stop in its own
 * look, so the author lines it up with the art it rolls over. The game's `DialRollPart` reads the
 * same params through the same resolver. A Dial Roll that draws on the dials has no place of its
 * own and keeps its chip.
 */

/** The look of a `DialRollPart` node placed `here`, read as the game reads it; else `undefined`. */
export function placedDialRollStyle(
	params: Record<string, unknown> | undefined,
	props: Record<string, unknown> | undefined,
): DialRollStyle | undefined {
	const style = resolveDialRollStyle((key: DialRollParamKey) => params?.[key] ?? props?.[key]);
	return style.place === 'here' ? style : undefined;
}

/** The window's box, centred on the node. */
export const dialRollWindow = (style: DialRollStyle): { w: number; h: number } => ({
	w: style.width,
	h: style.fontSize * DIAL_ROLL_WINDOW_EMS,
});

const css = (color: number): string => `#${color.toString(16).padStart(6, '0')}`;
const DEGREES = Math.PI / 180;

/** Draw the window at the node's origin: slant, plate, a dashed guide and the sample stop. */
export function drawDialRollPreview(ctx: CanvasRenderingContext2D, style: DialRollStyle): void {
	const { w, h } = dialRollWindow(style);
	const kx = style.skewX * DEGREES;
	const ky = style.skewY * DEGREES;
	ctx.save();
	// Pixi's skew, as the game's container applies it.
	ctx.transform(Math.cos(ky), Math.sin(ky), Math.sin(kx), Math.cos(kx), 0, 0);
	ctx.translate(style.offsetX, style.offsetY);
	ctx.beginPath();
	ctx.roundRect(-w / 2, -h / 2, w, h, h * 0.28);
	if (style.plateAlpha > 0) {
		ctx.save();
		ctx.globalAlpha *= style.plateAlpha;
		ctx.fillStyle = css(style.plate);
		ctx.fill();
		ctx.restore();
	}
	// Editor only: the window's edge, which the game does not draw.
	ctx.setLineDash([4, 3]);
	ctx.lineWidth = 1;
	ctx.strokeStyle = 'rgba(232,232,238,0.55)';
	ctx.stroke();
	ctx.setLineDash([]);
	ctx.font = `bold ${style.fontSize}px "${style.fontFamily}"`;
	ctx.textAlign = 'center';
	ctx.textBaseline = 'middle';
	const sample = dialRollSampleStop(style);
	if (style.strokeWidth > 0) {
		ctx.lineJoin = 'round';
		ctx.lineWidth = style.strokeWidth;
		ctx.strokeStyle = css(style.stroke);
		ctx.strokeText(sample, 0, 0);
	}
	ctx.fillStyle = css(style.fill);
	ctx.fillText(sample, 0, 0);
	ctx.restore();
}
