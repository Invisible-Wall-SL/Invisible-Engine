import { linear } from 'svelte/easing';
import type { Tween } from 'svelte/motion';
import { roundSkip } from 'utils-shared/skipToken';

/**
 * A ROLL STRIP's motion: a vertical strip of labels that runs downward and stops on a dealt label
 * (`RollStrip.svelte` draws it). Shared by the collector roll's reels (`collectorRoll.svelte.ts`)
 * and the Enhancement Dials' roll (`dialRoll.svelte.ts`). The position counts labels: slot `n` is
 * centred when it reads `n`.
 */

/** A strip label's text style. */
export type RollStripStyle = {
	fontFamily: string;
	fontWeight: 'bold';
	fontSize: number;
	fill: number;
	stroke: { color: number; width: number };
};

/** How far ahead of where it is a strip stops, in labels: enough to read the slow-down. */
const STOP_TRAVEL = 3;
/** How far past its slot the stop swings before it settles: `backOut`'s curve, with a smaller swing. */
const STOP_OVERSHOOT = 0.9;
const stopEase = (t: number) => {
	const u = t - 1;
	return 1 + (STOP_OVERSHOOT + 1) * u * u * u + STOP_OVERSHOOT * u * u;
};
/** That curve's slope at 0: a stop that long keeps the strip's speed at the moment it starts easing. */
const STOP_EASE_SLOPE = STOP_OVERSHOOT + 3;
const STOP_MIN_MS = 520;
const STOP_MAX_MS = 1_300;
/** The horizon a spinning strip runs to; a stop always arrives long before it. */
const SPIN_HORIZON_MS = 120_000;

/** Run the strip at `speed` labels a second until it is stopped. */
export const spinRollStrip = (pos: Tween<number>, speed: number) => {
	void pos.set(pos.current + (speed * SPIN_HORIZON_MS) / 1000, {
		duration: SPIN_HORIZON_MS,
		easing: linear,
	});
};

/** The nearest a stop may be, in labels: closer, its slot is already in the window as it is written. */
const STOP_MIN_TRAVEL = 1.5;

/**
 * The slot a strip at `from` stops on. A stop that must take `ms` (0 ⇒ as long as the speed makes it)
 * goes as far as keeps the strip's `speed` as it starts easing.
 */
export const rollStripStopSlot = (from: number, speed = 0, ms = 0): number =>
	Math.ceil(
		from +
			(ms > 0 ? Math.max(STOP_MIN_TRAVEL, (speed * ms) / 1000 / STOP_EASE_SLOPE) : STOP_TRAVEL),
	);

/**
 * Ease the strip onto `slot`: a slow-down with a small overshoot that keeps the speed it had, or
 * that takes `ms` when it is above 0.
 * Resolves once it rests there; a slam lands it at once.
 */
export const stopRollStrip = async (pos: Tween<number>, slot: number, speed: number, ms = 0) => {
	const eased = ((slot - pos.current) / speed) * 1000 * STOP_EASE_SLOPE;
	const duration = roundSkip.isSkipped()
		? 0
		: ms > 0
			? ms
			: Math.min(STOP_MAX_MS, Math.max(STOP_MIN_MS, eased));
	await roundSkip.race(pos.set(slot, { duration, easing: stopEase }));
	if (pos.current !== slot) await pos.set(slot, { duration: 0 });
};

/** Freeze the strip where it is (it is being taken off the screen). */
export const haltRollStrip = (pos: Tween<number>) => {
	void pos.set(pos.current, { duration: 0 });
};
