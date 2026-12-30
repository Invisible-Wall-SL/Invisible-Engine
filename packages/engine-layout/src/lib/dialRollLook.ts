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

/** The window's height, in labels' heights, while its `height` param is 0. */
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
	/** The window's size, px. */
	width: number;
	height: number;
	/** Shrink a label that is larger than the window until it fits. */
	autoFit: boolean;
	/** Labels a second while it rolls. */
	speed: number;
	/** The reel (1 = the leftmost) whose landing stops it; 0 ⇒ it stops as its hit or miss plays. */
	stopReel: number;
	/** How long it rolls on after that moment before it stops, ms. */
	stopDelay: number;
	/** How long its slow-down takes, ms; 0 ⇒ as long as its speed makes it. */
	stopTime: number;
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
	const fontSize = number('fontSize', 6, 400);
	const autoFit = read('autoFit');
	return {
		place: text('place') === 'here' ? 'here' : 'onDial',
		dials: isDialRollKind(dials) ? dials : 'both',
		fontFamily: text('fontFamily') || DIAL_ROLL_DEFAULTS.fontFamily,
		fontSize,
		fill: color('fill'),
		missFill: color('missFill'),
		missText: text('missText'),
		stroke: color('stroke'),
		strokeWidth: number('strokeWidth', 0, 16),
		offsetX: number('offsetX', -400, 400),
		offsetY: number('offsetY', -400, 400),
		width: number('width', 8, 800),
		height: number('height', 0, 800) || fontSize * DIAL_ROLL_WINDOW_EMS,
		autoFit: typeof autoFit === 'boolean' ? autoFit : DIAL_ROLL_DEFAULTS.autoFit,
		speed: number('speed', 2, 40),
		stopReel: Math.round(number('stopReel', 0, 20)),
		stopDelay: number('stopDelay', 0, 10_000),
		stopTime: number('stopTime', 0, 10_000),
		plate: color('plate'),
		plateAlpha: number('plateAlpha', 0, 1),
		skewX: number('skewX', -75, 75),
		skewY: number('skewY', -75, 75),
	};
};

/**
 * The kind a placed (`here`) Dial Roll draws: the one it names, or with `both` the kind of the
 * Enhancement Dial it sits inside — the dial part around it (`enclosingDial`), or the dial
 * component whose art it is part of, read off that instance's signal scope (`enhancement:boost`).
 * Neither ⇒ none: it draws nothing.
 */
export const placedDialRollKind = (
	style: Pick<DialRollStyle, 'dials'>,
	enclosingDial: unknown,
	signalScope?: string,
): DialRollKind | undefined => {
	if (style.dials !== 'both') return style.dials;
	if (isDialRollKind(enclosingDial)) return enclosingDial;
	return DIAL_ROLL_KINDS.find((kind) => signalScope === `enhancement:${kind}`);
};

/** A stop as the Scene Editor previews a placed roll: a hit of the kind it names (Multiply for both). */
export const dialRollSampleStop = (style: Pick<DialRollStyle, 'dials'>): string =>
	style.dials === 'boost' ? '+3.00' : '×3';
