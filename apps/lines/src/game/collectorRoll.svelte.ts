import { untrack } from 'svelte';
import { backOut, cubicOut } from 'svelte/easing';
import { Tween } from 'svelte/motion';
import { respinCellKey, type HoldAndWinCollectorRoll, type Position } from 'engine-game';
import { BOOK_AMOUNT_MULTIPLIER } from 'constants-shared/bet';
import type { CollectorRollOutcome } from 'game-config';
import { bookEventAmountToCurrencyString } from 'utils-shared/amount';
import { roundSkip } from 'utils-shared/skipToken';

import { activeRespinRules } from './activeRespinMode.svelte';
import { boostHitText, multiplyHitText } from './holdAndWinEnhancements.svelte';
import { haltRollStrip, rollStripStopSlot, spinRollStrip, stopRollStrip } from './rollStrip';

/**
 * THE COLLECTOR ROLL (`docs/design/hold-and-win-enhancements.md` §6): a text reel over each held
 * collector of a collector bonus. It spins with the respin's board (`collectorRollSpin`) and stops,
 * after the board landed, on what the server dealt that collector (`collectorRoll`): nothing, an
 * add or a multiplier.
 *
 * THE OUTCOME IS THE SERVER'S. The reel cycles through the labels the Game Config's
 * `holdAndWin.collectorRoll` table lists, which is decoration; the slot it stops on is written with
 * the dealt stop, whatever the table says. A respin whose server sent no roll starts none.
 *
 * DRAWN ONLY FROM THE LAYOUT. This module moves the reels (the strip's motion is `rollStrip.ts`,
 * shared with the Enhancement Dials' roll); `CollectorRollStrip` draws one per
 * collector in the look a placed Collector Roll component hands over ({@link collectorRollLook}).
 * With none placed nothing draws, and every beat keeps its timing.
 */

/** Where a Collector Roll's reel sits and how it reads — its component's params. */
export type CollectorRollLook = {
	fontFamily: string;
	fontSize: number;
	/** A label mid-reel, an add once it lands, a multiplier once it lands. */
	fill: number;
	addFill: number;
	multiplyFill: number;
	stroke: number;
	strokeWidth: number;
	/** The reel's centre from the collector's, as shares of a cell (negative `offsetY` is above). */
	offsetX: number;
	offsetY: number;
	/** Labels a second while it spins. */
	speed: number;
	/** The window's plate behind the labels; `plateAlpha` 0 draws none. */
	plate: number;
	plateAlpha: number;
};

let looks = $state.raw<{ id: number; look: CollectorRollLook }[]>([]);
let nextLookId = 1;

/** The look every roll draws in, or `null` while no Collector Roll is placed (reactive). */
export const collectorRollLook = (): CollectorRollLook | null => looks.at(-1)?.look ?? null;

/** Start publishing a look; returns its setter and its release (the Locked Row's claim model). */
export const claimCollectorRollLook = () => {
	const id = nextLookId++;
	return {
		set: (look: CollectorRollLook) => {
			const others = untrack(() => looks.filter((entry) => entry.id !== id));
			looks = [...others, { id, look }];
		},
		release: () => {
			looks = untrack(() => looks.filter((entry) => entry.id !== id));
		},
	};
};

/** Labels a second with no look placed: the beat's own pace. */
export const COLLECTOR_ROLL_SPEED = 12;

/** `spin` — cycling; `stop` — easing onto its slot; then what it landed on; `out` — fading away. */
export type CollectorRollPhase = 'spin' | 'stop' | 'none' | 'add' | 'multiply' | 'out';

export type CollectorRollView = Position & {
	key: string;
	/** The labels the reel cycles through, in strip order. */
	labels: string[];
	/** The strip's position, in labels: slot `n` is centred when it reads `n`. */
	pos: Tween<number>;
	/** The landed label's scale, and the whole reel's alpha. */
	pop: Tween<number>;
	alpha: Tween<number>;
	phase: CollectorRollPhase;
	/** The slot it lands on and what that slot reads, from the stop on. */
	landAt?: number;
	landLabel?: string;
	/** The speed it was started at, labels a second. */
	speed: number;
};

let rolls = $state.raw<CollectorRollView[]>([]);

/** Every roll on the board, one per collector (reactive). */
export const collectorRolls = (): CollectorRollView[] => rolls;

/** Is a roll on its way or on show: what a `collectorRoll.active` source reads. */
export const collectorRollActive = (): boolean => rolls.length > 0;

const patch = (key: string, fields: Partial<CollectorRollView>) => {
	rolls = rolls.map((roll) => (roll.key === key ? { ...roll, ...fields } : roll));
};

const moneyOf = (value: number) => bookEventAmountToCurrencyString(value * BOOK_AMOUNT_MULTIPLIER);

/** A stop as the reel prints it: "+$1.00" (Win Text `boostHit`), "×3" (`multiplyHit`), or blank. */
const outcomeLabel = (outcome: CollectorRollOutcome): string =>
	outcome.kind === 'add'
		? boostHitText(moneyOf(outcome.value))
		: outcome.kind === 'multiply'
			? multiplyHitText(outcome.factor)
			: '';

/** What a dealt stop reads. */
export const collectorRollLabel = (roll: HoldAndWinCollectorRoll): string =>
	roll.kind === 'add'
		? boostHitText(moneyOf(roll.value))
		: roll.kind === 'multiply'
			? multiplyHitText(roll.factor)
			: '';

/**
 * The labels a reel cycles through: the Game Config table's stops in its order, one each. A game
 * whose config lists none (a server dealing a roll the config never authored) cycles blanks, and
 * still lands on the dealt stop.
 */
const stripLabels = (): string[] => {
	const outcomes = activeRespinRules()?.collectorRoll?.outcomes ?? [];
	const labels = outcomes.filter((o) => o.weight > 0).map(outcomeLabel);
	return labels.length ? labels : [''];
};

const FADE_IN_MS = 140;
const FADE_OUT_MS = 260;
const POP_SCALE = 1.5;
const POP_MS = 420;

const newRoll = ({ reel, row }: Position, index: number): CollectorRollView => {
	const labels = stripLabels();
	// Each reel starts on its own label, so two collectors never spin in step.
	const start = (index * 2 + 1) % labels.length;
	return {
		key: respinCellKey(reel, row),
		reel,
		row,
		labels,
		pos: new Tween(start),
		pop: new Tween(1),
		alpha: new Tween(0),
		phase: 'spin',
		speed: collectorRollLook()?.speed ?? COLLECTOR_ROLL_SPEED,
	};
};

/** Start a reel over each of `cells` (a cell already rolling keeps its reel). */
export const startCollectorRolls = (cells: readonly Position[]) => {
	const fresh = cells
		.filter((cell) => !rolls.some((roll) => roll.key === respinCellKey(cell.reel, cell.row)))
		.map((cell, i) => newRoll(cell, rolls.length + i));
	if (fresh.length === 0) return;
	rolls = [...rolls, ...fresh];
	for (const roll of fresh) {
		spinRollStrip(roll.pos, roll.speed);
		void roll.alpha.set(1, { duration: roundSkip.isSkipped() ? 0 : FADE_IN_MS });
	}
};

/**
 * Ease the reel over `cell` onto `label` — a slow-down with a small overshoot that keeps the speed
 * it had — and resolve once it rests there. A slam lands it at once, on the same label. A cell with
 * no reel yet (a resume, a flow that skipped the spin) gets one first.
 */
export const stopCollectorRoll = async (
	cell: Position,
	label: string,
	phase: 'none' | 'add' | 'multiply',
) => {
	const key = respinCellKey(cell.reel, cell.row);
	if (!rolls.some((roll) => roll.key === key)) startCollectorRolls([cell]);
	const roll = rolls.find((entry) => entry.key === key);
	if (!roll) return;
	const landAt = rollStripStopSlot(roll.pos.current);
	patch(key, { phase: 'stop', landAt, landLabel: label });
	await stopRollStrip(roll.pos, landAt, roll.speed);
	patch(key, { phase });
};

/** The landed label jumps and settles (a hit's pop). */
export const popCollectorRoll = async (cell: Position) => {
	const roll = rolls.find((entry) => entry.key === respinCellKey(cell.reel, cell.row));
	if (!roll || roundSkip.isSkipped()) return;
	await roll.pop.set(POP_SCALE, { duration: 0 });
	await roundSkip.race(roll.pop.set(1, { duration: POP_MS, easing: backOut }));
};

/** Fade the reel over `cell` out and take it off the board. */
export const dismissCollectorRoll = async (cell: Position) => {
	const key = respinCellKey(cell.reel, cell.row);
	const roll = rolls.find((entry) => entry.key === key);
	if (!roll || roll.phase === 'out') return;
	patch(key, { phase: 'out' });
	await roundSkip.race(
		roll.alpha.set(0, { duration: roundSkip.isSkipped() ? 0 : FADE_OUT_MS, easing: cubicOut }),
	);
	rolls = rolls.filter((entry) => entry.key !== key);
};

/** Fade out every reel still up (a respin ended with a multiplier that gathered nothing). */
export const dismissCollectorRolls = async () => {
	if (rolls.length === 0) return;
	await Promise.all(rolls.map((roll) => dismissCollectorRoll(roll)));
};

/** Take every reel off the board at once (the board went away, a resume). */
export const clearCollectorRolls = () => {
	if (rolls.length === 0) return;
	for (const roll of rolls) haltRollStrip(roll.pos);
	rolls = [];
};
