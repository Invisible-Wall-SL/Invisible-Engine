import type { EffectParam } from 'engine-fx';
import type { RigBoneOffset } from 'pixi-svelte/rigBoneOffset';

import type {
	LayoutNode,
	Point2D,
	ResolvedTransform,
	ValueBinding,
	ValueBindingEase,
	ValueBindingTarget,
} from './types';

/**
 * Value bindings (Hold and Win Phase 12b, `docs/design/hold-and-win.md` §8) — the pure half: where a
 * binding's number comes from, how it maps, and how the mapped outputs fold onto a node. The
 * runtime (`<LayoutNodeView>` via `boundValues.svelte.ts`) and the editor preview both go through
 * these, so a scrubbed test value in the Component Editor and a live pot level in the game land on
 * the same pose. Svelte-free; covered by `scripts/test-value-bindings.mjs`.
 */

/** The targets that fold into the node's {@link ResolvedTransform}. */
const TRANSFORM_TARGETS: ReadonlySet<ValueBindingTarget> = new Set([
	'x',
	'y',
	'scale',
	'scaleX',
	'scaleY',
	'rotation',
	'alpha',
	'visible',
	'width',
]);

export function isTransformBindingTarget(target: ValueBindingTarget): boolean {
	return TRANSFORM_TARGETS.has(target);
}

/** Which node kinds a target applies to — what the editor offers, and what the runtime honours. */
export function bindingTargetsForKind(kind: LayoutNode['kind']): ValueBindingTarget[] {
	const transform: ValueBindingTarget[] = [
		'x',
		'y',
		'scale',
		'scaleX',
		'scaleY',
		'rotation',
		'alpha',
		'visible',
	];
	if (kind === 'rect') return [...transform, 'fill', 'width'];
	if (kind === 'sprite') return [...transform, 'fill'];
	if (kind === 'flipbook') return [...transform, 'fill', 'frame'];
	if (kind === 'spine') return [...transform, 'animTime', 'bone'];
	if (kind === 'effect') return [...transform, 'fxParam'];
	return transform;
}

/**
 * The output range a target maps to when the binding does not author one — the range an author
 * most often wants, and what the editor seeds a new binding with. `frame` has no fixed top (the
 * clip decides), so its `outMax` is `undefined` ⇒ the last frame ({@link bindingFrameIndex}). An
 * `fxParam` binding maps onto its parameter's own range (`fxParam`, the placed effect's declared
 * parameter; no range reads as 0..1).
 */
export function defaultBindingOutRange(
	binding: Pick<ValueBinding, 'target' | 'boneProperty'>,
	fxParam?: Pick<EffectParam, 'min' | 'max'>,
): [number, number | undefined] {
	switch (binding.target) {
		case 'fxParam':
			return [fxParam?.min ?? 0, fxParam?.max ?? 1];
		case 'x':
		case 'y':
		case 'width':
			return [0, 100];
		case 'rotation':
			return [0, 360];
		case 'scale':
		case 'scaleX':
		case 'scaleY':
			return [1, 2];
		case 'frame':
			return [0, undefined];
		case 'bone': {
			const prop = binding.boneProperty ?? 'scale';
			if (prop === 'x' || prop === 'y') return [0, 50];
			if (prop === 'rotation') return [0, 90];
			return [1, 2];
		}
		default:
			return [0, 1];
	}
}

/**
 * Expand `{key}` placeholders in a source name from the owning instance's params — the Pot def's
 * `meter.{meter}.level` reads `meter.red.level` on the red pot. A placeholder whose param is
 * missing, empty or not a string/number yields `undefined`: the binding is inert rather than
 * subscribing to a half-built name. A name without placeholders is returned as is.
 */
export function expandSourceTemplate(
	template: string,
	params: Record<string, unknown>,
): string | undefined {
	let unresolved = false;
	const out = template.replace(/\{([^{}]+)\}/g, (_, raw: string) => {
		const value = params[raw.trim()];
		if (
			(typeof value === 'string' && value) ||
			(typeof value === 'number' && Number.isFinite(value))
		)
			return String(value);
		unresolved = true;
		return '';
	});
	return unresolved || !out ? undefined : out;
}

/** One input of a binding: read a state machine input or a component param, or subscribe an engine
 *  source. */
export type BindingInputRef = { input: string } | { param: string } | { source: string };

/** Where a binding's value (and its `of` divisor) come from, after placeholder expansion. */
export type BindingInputs = { value: BindingInputRef; of?: BindingInputRef };

/**
 * Resolve a binding's inputs against the owning instance's params. `input` wins over `param`, `param` over `source`; `of`
 * reads a param when the instance has one by that key, else it is a source. `undefined` when the
 * binding names no input or a placeholder does not resolve — the binding then does nothing.
 */
export function resolveBindingInputs(
	binding: ValueBinding,
	params: Record<string, unknown>,
): BindingInputs | undefined {
	let value: BindingInputRef | undefined;
	if (binding.input) value = { input: binding.input };
	else if (binding.param) value = { param: binding.param };
	else if (binding.source) {
		const source = expandSourceTemplate(binding.source, params);
		if (source) value = { source };
	}
	if (!value) return undefined;
	if (!binding.of) return { value };
	if (binding.of in params) return { value, of: { param: binding.of } };
	const of = expandSourceTemplate(binding.of, params);
	return of ? { value, of: { source: of } } : undefined;
}

/** Read a source or param value as a number: finite numbers, booleans (1/0), numeric strings. */
export function bindingNumber(value: unknown): number | undefined {
	if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
	if (typeof value === 'boolean') return value ? 1 : 0;
	if (typeof value === 'string' && value.trim()) {
		const n = Number(value);
		return Number.isFinite(n) ? n : undefined;
	}
	return undefined;
}

/**
 * The binding's input number: the value, divided by `of` when the binding normalises. A missing
 * value ⇒ `undefined` (inert). A zero or missing divisor reads 0 — an empty pot with no maximum yet
 * is empty, never infinitely full.
 */
export function bindingInput(value: unknown, of?: unknown, normalises = false): number | undefined {
	const v = bindingNumber(value);
	if (v === undefined) return undefined;
	if (!normalises) return v;
	const d = bindingNumber(of);
	return d ? v / d : 0;
}

/** The mapping curve, over `t` in 0..1 (a value past either end is passed through linearly). */
export function easeValue(ease: ValueBindingEase | undefined, t: number): number {
	if (t <= 0 || t >= 1) return t;
	switch (ease) {
		case 'easeIn':
			return t * t * t;
		case 'easeOut':
			return 1 - (1 - t) ** 3;
		case 'easeInOut':
			return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
		case 'backOut': {
			const c1 = 1.70158;
			const c3 = c1 + 1;
			return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
		}
		case 'steps':
			// Five even steps, for a level that should read as a stage rather than a slide.
			return Math.floor(t * 5) / 5;
		default:
			return t;
	}
}

/** The input range's progress for `input`, clamped unless the binding opts out. */
function progress(binding: ValueBinding, input: number): number {
	const inMin = binding.inMin ?? 0;
	const inMax = binding.inMax ?? 1;
	const t = inMax === inMin ? (input >= inMax ? 1 : 0) : (input - inMin) / (inMax - inMin);
	return binding.clamp === false ? t : Math.min(1, Math.max(0, t));
}

/** Does the binding switch something on and off (1 / 0 by `threshold` / `below`) rather than map? */
export const isSwitchBinding = (
	binding: Pick<ValueBinding, 'target'>,
	fxParam?: Pick<EffectParam, 'kind'>,
): boolean =>
	binding.target === 'visible' || (binding.target === 'fxParam' && fxParam?.kind === 'bool');

/**
 * A binding's output for an input number. Numeric targets map `inMin..inMax → outMin..outMax` along
 * the ease. `visible` returns 1 (shown) or 0 against its threshold — no mapping, no ease — and so
 * does an `fxParam` binding on a bool parameter. `frameCount` supplies a `frame` binding's default
 * top (the last frame); `fxParam` is the parameter an `fxParam` binding drives (its kind and range).
 */
export function evaluateBinding(
	binding: ValueBinding,
	input: number,
	frameCount?: number,
	fxParam?: Pick<EffectParam, 'kind' | 'min' | 'max'>,
): number {
	if (isSwitchBinding(binding, fxParam)) {
		const above = input >= (binding.threshold ?? 1);
		return (binding.below ? !above : above) ? 1 : 0;
	}
	const [defMin, defMax] = defaultBindingOutRange(binding, fxParam);
	const outMin = binding.outMin ?? defMin;
	const outMax =
		binding.outMax ?? defMax ?? (frameCount && frameCount > 0 ? frameCount - 1 : outMin);
	return outMin + (outMax - outMin) * easeValue(binding.ease, progress(binding, input));
}

/**
 * Where a smoothed output is after `elapsed` of a `duration`-second glide from `from` to `to` — an
 * ease-out, so a pot level arrives quickly and settles. `duration` ≤ 0 ⇒ already there.
 */
export function smoothedValue(from: number, to: number, elapsed: number, duration: number): number {
	if (!(duration > 0) || elapsed >= duration) return to;
	const t = Math.max(0, elapsed) / duration;
	return from + (to - from) * (1 - (1 - t) ** 3);
}

/**
 * Fold the transform-target outputs onto a resolved transform. `outputs[i]` belongs to
 * `bindings[i]`; `undefined` (no value yet) leaves that binding out, so a node waiting for its
 * source renders as authored. Several bindings on one target compose (offsets add, multipliers
 * multiply, every `visible` must pass). A driven channel always has a value, also at rest: a drawn node
 * keeps the last value it was given for one that has none, so an alpha arriving at 1 would stay short
 * of it. Returns `t` itself when nothing applies, so an unbound node
 * keeps its identity downstream.
 */
export function foldBoundTransform(
	t: ResolvedTransform,
	bindings: readonly ValueBinding[] | undefined,
	outputs: readonly (number | undefined)[],
): ResolvedTransform {
	if (!bindings?.length) return t;
	let dx = 0;
	let dy = 0;
	let sx: number | undefined;
	let sy: number | undefined;
	let rot: number | undefined;
	let alpha: number | undefined;
	let visible = true;
	let width: number | undefined;
	let touched = false;
	bindings.forEach((binding, i) => {
		const out = outputs[i];
		if (out === undefined || !isTransformBindingTarget(binding.target)) return;
		touched = true;
		switch (binding.target) {
			case 'x':
				dx += out;
				break;
			case 'y':
				dy += out;
				break;
			case 'scale':
				sx = (sx ?? 1) * out;
				sy = (sy ?? 1) * out;
				break;
			case 'scaleX':
				sx = (sx ?? 1) * out;
				break;
			case 'scaleY':
				sy = (sy ?? 1) * out;
				break;
			case 'rotation':
				rot = (rot ?? 0) + (out * Math.PI) / 180;
				break;
			case 'alpha':
				alpha = (alpha ?? 1) * out;
				break;
			case 'visible':
				if (out < 0.5) visible = false;
				break;
			case 'width':
				width = Math.max(0, out);
				break;
		}
	});
	if (!touched) return t;
	const scale: Point2D | undefined =
		sx === undefined && sy === undefined
			? t.scale
			: { x: (t.scale?.x ?? 1) * (sx ?? 1), y: (t.scale?.y ?? 1) * (sy ?? 1) };
	return {
		...t,
		x: t.x + dx,
		y: t.y + dy,
		scale,
		rotation: rot === undefined ? t.rotation : (t.rotation ?? 0) + rot,
		alpha: alpha === undefined ? t.alpha : (t.alpha ?? 1) * alpha,
		visible: t.visible && visible,
		...(width === undefined ? {} : { width }),
	};
}

/**
 * The share a `fill` binding reveals (0..1), from its output — the last `fill` binding with a value
 * wins. `undefined` when the node carries no live fill (it then renders whole, unmasked).
 */
export function boundFillShare(
	bindings: readonly ValueBinding[] | undefined,
	outputs: readonly (number | undefined)[],
): { share: number; direction: NonNullable<ValueBinding['direction']> } | undefined {
	let found: { share: number; direction: NonNullable<ValueBinding['direction']> } | undefined;
	bindings?.forEach((binding, i) => {
		const out = outputs[i];
		if (binding.target !== 'fill' || out === undefined) return;
		found = { share: Math.min(1, Math.max(0, out)), direction: binding.direction ?? 'right' };
	});
	return found;
}

/**
 * The visible rect of a `fill` reveal, in the node's local (pre-rotation) space where the drawn art
 * spans `-anchor·size .. (1-anchor)·size`. `right` grows from the left edge, `left` from the right,
 * `up` from the bottom, `down` from the top.
 */
export function fillMaskRect(
	width: number,
	height: number,
	anchor: Point2D | undefined,
	share: number,
	direction: NonNullable<ValueBinding['direction']>,
): { x: number; y: number; width: number; height: number } {
	const left = -(anchor?.x ?? 0) * width;
	const top = -(anchor?.y ?? 0) * height;
	const s = Math.min(1, Math.max(0, share));
	switch (direction) {
		case 'left':
			return { x: left + width * (1 - s), y: top, width: width * s, height };
		case 'up':
			return { x: left, y: top + height * (1 - s), width, height: height * s };
		case 'down':
			return { x: left, y: top, width, height: height * s };
		default:
			return { x: left, y: top, width: width * s, height };
	}
}

/** The frame a `frame` binding holds: its output rounded and kept inside the clip. */
export function bindingFrameIndex(output: number, frameCount: number): number {
	if (!(frameCount > 0)) return 0;
	return Math.min(frameCount - 1, Math.max(0, Math.round(output)));
}

/** The last `frame` binding's output, or `undefined` when none has a value (the clip plays). */
export function boundFrameOutput(
	bindings: readonly ValueBinding[] | undefined,
	outputs: readonly (number | undefined)[],
): number | undefined {
	let found: number | undefined;
	bindings?.forEach((binding, i) => {
		if (binding.target === 'frame' && outputs[i] !== undefined) found = outputs[i];
	});
	return found;
}

/** A live `animTime` scrub: which animation, held at what share of its length. */
export type BoundScrub = { animation: string; time: number };

/** Every `animTime` binding with an animation and a value, one per animation (a later binding on
 * the same animation wins), in binding order — the order `<RigPose>` applies them in. */
export function boundScrubs(
	bindings: readonly ValueBinding[] | undefined,
	outputs: readonly (number | undefined)[],
): BoundScrub[] {
	const byAnimation = new Map<string, BoundScrub>();
	bindings?.forEach((binding, i) => {
		const time = outputs[i];
		if (binding.target !== 'animTime' || !binding.animation || time === undefined) return;
		byAnimation.set(binding.animation, {
			animation: binding.animation,
			time: Math.min(1, Math.max(0, time)),
		});
	});
	return [...byAnimation.values()];
}

/**
 * The rig's scrubs with a timeline's `animation` strip appended: the strip's
 * clip-local SECONDS, after the node's own scrubs so a playing timeline wins the pose. No strip ⇒
 * the node's own scrubs, the SAME array (a node no timeline drives, or one whose timeline has not
 * started or holds no clip, poses exactly as before).
 */
export function withTimelineScrub(
	own: BoundScrub[],
	strip: { animation: string; time: number } | undefined,
	trackless = false,
): (BoundScrub & { unit?: 'seconds'; fromSetup?: boolean })[] {
	// `trackless`: on a rig with NO track of its own, the strip owns the rig — it poses from the
	// setup pose each frame, as a track does (without it, a bone the intro keyed and the idle does not
	// would keep its intro-end pose). Over a running
	// track the strip layers on top, as before and as the editor preview does.
	if (!strip) return own;
	return [...own, { ...strip, unit: 'seconds', ...(trackless ? { fromSetup: true } : {}) }];
}

/** One bone's combined offset — what `<RigPose bones>` and the editor preview pose. */
export type BoundBoneOffset = { bone: string; offset: RigBoneOffset };

/**
 * Every `bone` binding's output, combined per bone into one {@link RigBoneOffset} — so two
 * bindings on one bone (its scale from the level, its rotation from the stage) pose it together.
 */
export function boundBoneOffsets(
	bindings: readonly ValueBinding[] | undefined,
	outputs: readonly (number | undefined)[],
): BoundBoneOffset[] {
	const map = new Map<string, RigBoneOffset>();
	bindings?.forEach((binding, i) => {
		const out = outputs[i];
		if (binding.target !== 'bone' || !binding.bone || out === undefined) return;
		const offset = map.get(binding.bone) ?? {};
		switch (binding.boneProperty ?? 'scale') {
			case 'x':
				offset.x = (offset.x ?? 0) + out;
				break;
			case 'y':
				offset.y = (offset.y ?? 0) + out;
				break;
			case 'rotation':
				offset.rotation = (offset.rotation ?? 0) + out;
				break;
			case 'scale':
				offset.scaleX = (offset.scaleX ?? 1) * out;
				offset.scaleY = (offset.scaleY ?? 1) * out;
				break;
			case 'scaleX':
				offset.scaleX = (offset.scaleX ?? 1) * out;
				break;
			case 'scaleY':
				offset.scaleY = (offset.scaleY ?? 1) * out;
				break;
		}
		map.set(binding.bone, offset);
	});
	return [...map].map(([bone, offset]) => ({ bone, offset }));
}

/** Does a binding have everything it needs to act — an input, and the animation / bone / effect
 * parameter its target names? The runtime skips one that does not (it never resolves); the editor
 * flags it. */
export function isLiveBinding(binding: ValueBinding): boolean {
	if (!binding.input && !binding.param && !binding.source) return false;
	if (binding.target === 'animTime' && !binding.animation) return false;
	if (binding.target === 'bone' && !binding.bone) return false;
	if (binding.target === 'fxParam' && !binding.fxParam) return false;
	return true;
}
