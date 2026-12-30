import { DIAL_ROLL_DEFAULTS } from './builtinComponents';

/**
 * A Dial Roll's params, read once for the game's part (`apps/lines` `DialRollPart`) and the editor's
 * preview, so both draw the same window from the same values
 * (`docs/design/hold-and-win-enhancements.md` §7).
 */

/** The enhancements a Dial Roll rolls: the two that hit or miss every respin. */
export const DIAL_ROLL_KINDS = ['boost', 'multiply'] as const;
export type DialRollKind = (typeof DIAL_ROLL_KINDS)[number];

export const isDialRollKind = (kind: unknown): kind is DialRollKind =>
	(DIAL_ROLL_KINDS as readonly unknown[]).includes(kind);

/** The window's height, in labels' heights. */
export const DIAL_ROLL_WINDOW_EMS = 1.5;

export type DialRollParamKey = keyof typeof DIAL_ROLL_DEFAULTS;

export type DialRollStyle = {
	/**
	 * Where the strip draws: `onDial`, each dial of `dials` draws it on its own face; `here`, this
	 * Dial Roll draws it in its own box, for ONE kind.
	 */
	place: 'onDial' | 'here';
	/** The kind it names, or `both`. */
	dials: DialRollKind | 'both';
	fontFamily: string;
	fontSize: number;
	/** A value on the strip, and the miss stop as it lands. */
	fill: number;
	missFill: number;
	/** What the miss stop reads; empty ⇒ the strip has no miss stop and a miss lands on a blank. */
	missText: string;
	stroke: number;
	strokeWidth: number;
	/** The strip's centre from the dial's (`onDial`) or from where it is placed (`here`), px. */
	offsetX: number;
	offsetY: number;
	/** The window's width, px. */
	width: number;
	/** Labels a second while it rolls. */
	speed: number;
	/** The window's plate behind the labels; `plateAlpha` 0 draws none. */
	plate: number;
	plateAlpha: number;
	/** A placed roll's slant, degrees: what fits its window to a face drawn in perspective. */
	skewX: number;
	skewY: number;
};

const HEX = /^#[0-9a-f]{6}$/i;

/** Read a Dial Roll's params through `read`, each clamped, falling back to how it ships. */
export const resolveDialRollStyle = (read: (key: DialRollParamKey) => unknown): DialRollStyle => {
	const color = (key: DialRollParamKey): number => {
		const value = read(key);
		return parseInt(
			(typeof value === 'string' && HEX.test(value)
				? value
				: String(DIAL_ROLL_DEFAULTS[key])
			).slice(1),
			16,
		);
	};
	const number = (key: DialRollParamKey, min: number, max: number): number => {
		const value = read(key);
		const n =
			typeof value === 'number' && Number.isFinite(value) ? value : Number(DIAL_ROLL_DEFAULTS[key]);
		return Math.min(max, Math.max(min, n));
	};
	const text = (key: DialRollParamKey): string => {
		const value = read(key);
		return typeof value === 'string' ? value : String(DIAL_ROLL_DEFAULTS[key]);
	};
	const dials = text('dials');
	return {
		place: text('place') === 'here' ? 'here' : 'onDial',
		dials: isDialRollKind(dials) ? dials : 'both',
		fontFamily: text('fontFamily') || DIAL_ROLL_DEFAULTS.fontFamily,
		fontSize: number('fontSize', 6, 120),
		fill: color('fill'),
		missFill: color('missFill'),
		missText: text('missText'),
		stroke: color('stroke'),
		strokeWidth: number('strokeWidth', 0, 16),
		offsetX: number('offsetX', -400, 400),
		offsetY: number('offsetY', -400, 400),
		width: number('width', 8, 800),
		speed: number('speed', 2, 40),
		plate: color('plate'),
		plateAlpha: number('plateAlpha', 0, 1),
		skewX: number('skewX', -75, 75),
		skewY: number('skewY', -75, 75),
	};
};

/**
 * The kind a placed (`here`) Dial Roll draws: the one it names, or with `both` the kind of the
 * Enhancement Dial it sits inside. Neither ⇒ none: it draws nothing.
 */
export const placedDialRollKind = (
	style: Pick<DialRollStyle, 'dials'>,
	enclosingDial: unknown,
): DialRollKind | undefined =>
	style.dials !== 'both' ? style.dials : isDialRollKind(enclosingDial) ? enclosingDial : undefined;

/** A stop as the Scene Editor previews a placed roll: a hit of the kind it names (Multiply for both). */
export const dialRollSampleStop = (style: Pick<DialRollStyle, 'dials'>): string =>
	style.dials === 'boost' ? '+3.00' : '×3';
