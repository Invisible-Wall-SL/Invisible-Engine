import type { TextStyle } from './types';

/** The two texts a HUD readout draws; each is styled by the params carrying its prefix. */
export type ReadoutTextPart = 'caption' | 'value';

/** The style fields a readout text can set — its weight is one of the two the editor offers. */
export type ReadoutTextStyle = Pick<
	TextStyle,
	'fontFamily' | 'fontSize' | 'fill' | 'stroke' | 'align' | 'verticalAlign'
> & { fontWeight?: 'normal' | 'bold' };

/** The readout text a coded HUD part draws, by its `bind.component`; `undefined` for any other. */
export function readoutPartOf(component: string | undefined): ReadoutTextPart | undefined {
	if (component === 'HudCaption') return 'caption';
	if (component === 'HudValue') return 'value';
	return undefined;
}

const READOUT_TEXT_SUFFIXES = [
	'Fill',
	'FontSize',
	'FontFamily',
	'FontWeight',
	'StrokeColor',
	'StrokeWidth',
	'Align',
	'VerticalAlign',
	'BoxWidth',
	'BoxHeight',
	'Padding',
	'AutoFit',
] as const;

/** The instance params that style one readout text — every key {@link readoutTextLayout} reads
 *  under that part's prefix. */
export function readoutTextParamKeys(part: ReadoutTextPart): string[] {
	return READOUT_TEXT_SUFFIXES.map((suffix) => part + suffix);
}

export interface ReadoutTextLayout {
	style: ReadoutTextStyle;
	/** Unboxed: the text's own anchor. Boxed: the anchor that places the BOX. */
	anchor: { x: number; y: number };
	/** Unboxed only — the shift that pushes a left/right aligned text to the `alignWidth` edge. */
	offsetX: number;
	/** Set when the text lays out inside a box (the `<TextBox>` model); absent ⇒ the plain text. */
	box?: {
		width: number;
		height: number | undefined;
		padding: number | undefined;
		autoFit: boolean;
	};
}

const HUD_FONT_FAMILY = 'proxima-nova';
const HUD_FONT_SIZE = 45;
const HUD_FILL = 0xffffff;

const positive = (value: unknown): number | undefined =>
	typeof value === 'number' && value > 0 ? value : undefined;

/**
 * How one text of a HUD readout is styled and placed, from the instance's resolved params — the
 * ONE reading of the `caption*` / `value*` keys, shared by the coded parts (`HudCaption`,
 * `HudValue`) and the editor's text layer so the game and its preview cannot disagree.
 *
 * A per-text key wins over the shared key, which wins over the coded base. The text is BOXED once
 * it has a box width or height, or auto-fit is on; the width then falls back to `alignWidth` (the
 * background's width), so ticking auto-fit alone keeps the text inside the background. With none
 * of those set the result is the plain anchored text the readout has always drawn.
 */
export function readoutTextLayout(
	part: ReadoutTextPart,
	params: Record<string, unknown>,
	nodeAnchor: { x: number; y: number } | undefined,
): ReadoutTextLayout {
	const own = (suffix: string): unknown => params[part + suffix];
	const text = (value: unknown): string | undefined =>
		typeof value === 'string' && value !== '' ? value : undefined;
	const number = (value: unknown): number | undefined =>
		typeof value === 'number' ? value : undefined;

	const style: ReadoutTextStyle = {
		fontFamily: text(own('FontFamily')) ?? text(params.fontFamily) ?? HUD_FONT_FAMILY,
		fontSize: number(own('FontSize')) ?? number(params.fontSize) ?? HUD_FONT_SIZE,
		fill: number(own('Fill')) ?? number(params.fill) ?? HUD_FILL,
	};
	const weight = own('FontWeight');
	if (weight === 'normal' || weight === 'bold') style.fontWeight = weight;
	const strokeWidth = positive(own('StrokeWidth'));
	if (strokeWidth !== undefined) {
		style.stroke = { color: number(own('StrokeColor')) ?? 0x000000, width: strokeWidth };
	}

	const align = text(own('Align'));
	const set = align === 'left' || align === 'center' || align === 'right' ? align : undefined;
	const alignWidth = positive(params.alignWidth);
	const anchorX = nodeAnchor?.x ?? 0.5;
	const anchorY = nodeAnchor?.y ?? 0;

	const ownWidth = positive(own('BoxWidth'));
	const height = positive(own('BoxHeight'));
	const autoFit = own('AutoFit') === true;
	const width = ownWidth ?? alignWidth;
	if (width !== undefined && (ownWidth !== undefined || height !== undefined || autoFit)) {
		// An unset align keeps the side the node's own anchor already pins the text to.
		style.align = set ?? (anchorX < 0.5 ? 'left' : anchorX > 0.5 ? 'right' : 'center');
		const vertical = text(own('VerticalAlign'));
		if (vertical === 'top' || vertical === 'middle' || vertical === 'bottom') {
			style.verticalAlign = vertical;
		}
		return {
			style,
			// An aligned text's box is centred on the readout, exactly like `alignWidth`.
			anchor: { x: set ? 0.5 : anchorX, y: anchorY },
			offsetX: 0,
			box: { width, height, padding: positive(own('Padding')), autoFit },
		};
	}

	const half = (alignWidth ?? 0) / 2;
	return {
		style,
		anchor: {
			x: set === 'left' ? 0 : set === 'right' ? 1 : set === 'center' ? 0.5 : anchorX,
			y: anchorY,
		},
		offsetX: set === 'left' ? -half : set === 'right' ? half : 0,
	};
}
