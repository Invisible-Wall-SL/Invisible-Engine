/**
 * How a sized sprite's art fills its own `width × height` box, per axis (`SpriteNode.boxFit`).
 * Absent ⇒ both axes stretch to the box (the original behaviour, parity). `'width'` / `'height'`
 * fill that one axis and scale the other with the art's ratio; `'none'` ignores the box and draws
 * the art at its natural size. `scale` applies on top in every mode, as it does on an unsized
 * sprite. Shared by the game (`LayoutNodeView`) and the editor canvas so both draw the same box.
 */
export type SpriteBoxFit = 'none' | 'width' | 'height';

export const SPRITE_BOX_FITS: readonly SpriteBoxFit[] = ['none', 'width', 'height'];

export const isSpriteBoxFit = (value: unknown): value is SpriteBoxFit =>
	SPRITE_BOX_FITS.includes(value as SpriteBoxFit);

/** The `boxFit` for a pair of per-axis "fill" switches: both on ⇒ absent (stretch). */
export const spriteBoxFitOf = (fillX: boolean, fillY: boolean): SpriteBoxFit | undefined =>
	fillX && fillY ? undefined : fillX ? 'width' : fillY ? 'height' : 'none';

/** Whether a `boxFit` fills the X / Y axis from the box. */
export const spriteBoxFitAxes = (boxFit: SpriteBoxFit | undefined): { x: boolean; y: boolean } => ({
	x: boxFit === undefined || boxFit === 'width',
	y: boxFit === undefined || boxFit === 'height',
});

/**
 * The DISPLAYED size (scale folded in, signed by it) a sprite draws at under `boxFit`. `box` is the
 * authored pre-scale `width`/`height`; `natural` the art's size. Undefined when `boxFit` is absent
 * or the art is not sized yet — the caller then draws the box as before. A fill axis the box leaves
 * unsized falls back to the art's natural size.
 */
export function spriteBoxFitSize(
	boxFit: SpriteBoxFit | undefined,
	box: { width?: number; height?: number },
	scale: { x: number; y: number },
	natural: { w: number; h: number } | null | undefined,
): { width: number; height: number } | undefined {
	if (!boxFit || !natural || !(natural.w > 0) || !(natural.h > 0)) return undefined;
	if (boxFit === 'width' && box.width !== undefined) {
		const width = box.width * scale.x;
		return { width, height: ((natural.h * Math.abs(width)) / natural.w) * Math.sign(scale.y) };
	}
	if (boxFit === 'height' && box.height !== undefined) {
		const height = box.height * scale.y;
		return { width: ((natural.w * Math.abs(height)) / natural.h) * Math.sign(scale.x), height };
	}
	return { width: natural.w * scale.x, height: natural.h * scale.y };
}
