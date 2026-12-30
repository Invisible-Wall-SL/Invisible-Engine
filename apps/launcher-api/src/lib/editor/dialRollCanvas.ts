import {
	dialRollSampleStop,
	resolveDialRollStyle,
	type DialRollParamKey,
	type DialRollStyle,
} from 'engine-layout';

/**
 * A Dial Roll placed `here` on the editor's 2D canvas: its window with a sample stop in its own
 * look, so the author lines it up with the art it rolls over. The game's `DialRollPart` reads the
 * same params through the same resolver. The text layer draws the stop itself, in the project's own
 * fonts and fitted to the window; this canvas prints it only until that layer has it. A Dial Roll that draws on the dials has no place of its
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
	h: style.height,
});

const css = (color: number): string => `#${color.toString(16).padStart(6, '0')}`;
const DEGREES = Math.PI / 180;

/** The window's own frame in the node's: Pixi's skew, as the game's container applies it, then the
 *  offset (`[a, b, c, d, tx, ty]`). */
export function dialRollFrame(
	style: DialRollStyle,
): [a: number, b: number, c: number, d: number, tx: number, ty: number] {
	const kx = style.skewX * DEGREES;
	const ky = style.skewY * DEGREES;
	const [a, b, c, d] = [Math.cos(ky), Math.sin(ky), Math.sin(kx), Math.cos(kx)];
	const { offsetX: x, offsetY: y } = style;
	return [a, b, c, d, a * x + c * y, b * x + d * y];
}

/** Draw the window at the node's origin: slant, plate, a dashed guide and, with `withText`, the
 *  sample stop. */
export function drawDialRollPreview(
	ctx: CanvasRenderingContext2D,
	style: DialRollStyle,
	withText: boolean,
): void {
	const { w, h } = dialRollWindow(style);
	ctx.save();
	ctx.transform(...dialRollFrame(style));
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
	if (!withText) {
		ctx.restore();
		return;
	}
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
