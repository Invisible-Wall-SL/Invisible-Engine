/**
 * RENDER QUALITY: how many pixels a frame draws and which effects it draws, lowered only on a
 * device that measurably cannot hold its frame rate, and only as far as that helps (the model is
 * Babylon's SceneOptimizer and drei's PerformanceMonitor). Every device starts at the full level
 * (`renderTier.ts`).
 *
 * THE LADDER ({@link qualityLadder}): the pixel ratio up to 2, then 1.75, then 1.5, then 1.5
 * without MSAA, then 1.25 and 1 (still without MSAA); never below 1. Its last level is 1 with the
 * effects lowered: the stage's post FX left out (`setStagePostFxSuppressed`) and the particle
 * budget capped at {@link LOW_EFFECTS_PARTICLES} (`capParticleBudget`), both given back when the
 * level rises. Both are handed in by whoever installs it ({@link RenderQualityEffects}), so this
 * module stays free of Pixi values. A level the device's pixel ratio makes equal to the one above
 * is left out, so a pixel ratio of 1.5 has five levels where the MSAA can switch and four where it
 * cannot. The MSAA step exists only where the back buffer carries the MSAA, which can change
 * between frames ({@link backBufferMsaa}).
 *
 * WHAT IS MEASURED ({@link createRenderQualityController}): the interval of each frame while a
 * round plays and the page is visible, except the 30 frames after the page is shown or the level
 * changes.
 * Idle frames never count, and an interval over 250 ms (a resumed tab, a load hitch) is not a
 * frame. 120 counted frames make a window. A frame is slow past 21 ms, later than 1.25× a 60 Hz
 * frame: the target is 60 fps on every display, so a 120 Hz phone running at 60 is fine. A window
 * is slow when more than 10% of its frames are. A window whose intervals sit at a 30 fps rhythm
 * (10th percentile ≥ 30 ms, median ≤ 36 ms, as `perfStats.ts` `capped30` reads it) is a browser's
 * cap (iOS Low Power Mode) and is ignored, unless the browser drew any frame, idle ones included,
 * faster than 25 ms in the last 30 s: Low Power Mode caps every frame, so a device that idles at 60
 * and plays its rounds at 30 is judged. A device slower than 30 fps is always judged.
 *
 * HOW IT MOVES: two slow windows in a row step down one level, at the next moment the game has been
 * quiet for 20 frames, so a switch never lands while the reels move. Quiet is the game's to say:
 * idle in manual play; in autoplay, the moments of a round when no reel is rolling. That starts a
 * trial: after two windows at the new level it is kept only if the slow share fell to half or less,
 * or the mean frame interval fell by 20% or more (14 → 30 fps still has every frame slow).
 * Dipping under the 10% that started it is not enough: a device just over the line (the Nothing
 * Phone (1), 13% at 17.8 ms, 2026-11-10) dips under it by chance and kept 1.75 at 18.4 ms.
 * Otherwise the old level comes back at the next quiet moment. A kept level that is still slow may
 * step down again. A game that is never quiet in play (a play field) may let a step down land at
 * once (`downAnytime`); a step up still waits for quiet, and a slow window drops one held for it.
 *
 * THE SECOND CHANCE: one step down that did not help is not the end. Four slow windows in a row
 * after the revert (twice the evidence a first step needs) take it: past the level that did not
 * help, two levels down, never past the last level, the effects one (so from a level already at
 * resolution 1 it lands there, with no rule of its own). It is a walk judged against those four
 * windows: a level that helps is kept, one that does not steps one more level down (`steppedOn`
 * in its verdict), and at the last level that does not help the walk goes back to where it
 * started. So a device slow at every resolution (a Mali-G57 phone, BUG-20) still reaches the
 * effects level, while one just over the line stops at the first level that helps and keeps its
 * effects. Fifteen windows in a row under 1% slow while it waits give it back unused: a device
 * that recovered starts a later slow spell from a first step again. One second chance a session;
 * after it, a step down that did not help leaves only the effects level to try (`effectsNext`):
 * the next four slow windows go straight there (`effects`). Only the effects level not helping
 * stops stepping down for the session. The game's controller has it
 * ({@link installRenderQuality}); `engine-3d`, which walks its own ladder with this controller,
 * does not ({@link RenderQualityOptions}): there the first step down that does not help stops
 * stepping down.
 *
 * Thirty good windows in a row (under 1% slow) below the top level try one level up; if that goes
 * slow within two windows it steps back. With the second chance that level is tried again after
 * twice as many good windows each time it failed (60, then 120), at most twice
 * ({@link QUALITY_RULES}`.upRetries`), so a warm spell does not pin a device at the effects level
 * for the session, and one always too slow up there flaps at most twice more, after 2 and 4
 * minutes of good play (a window is 2 s of round frames at 60 fps). A level's failure count never
 * goes down, even after a retry is kept: a later climb to it waits the doubled time again. Without
 * the second chance (`engine-3d`) that level is never tried again.
 *
 * THE SWITCH BUDGET: steps down and up spend one refilling budget: 12 switches to start with and at
 * most, and one back after each 150 measured windows with no switch (about 5 minutes of play;
 * windows read as a browser's 30 fps cap count too), so over a long session at most about 12 +
 * play-minutes / 5 switches. Every step keeps its verdict: a step that starts a trial is taken only
 * while its revert fits, and when no judged step fits the device waits for the budget to refill.
 * With the second chance the effects level stays reachable, an invariant rather than a rule per
 * case: until the second chance is taken its step to the effects level and that step's revert keep
 * 2 switches no ordinary step or step up may spend, and every ordinary step that could leave the
 * device above the effects level keeps 2 more for a judged trip there (its step and its revert).
 * With no room for an ordinary step, a slow spell takes that trip: the unused second chance, or
 * after it straight to the effects level. The worst case is a wait: after an unusually busy session
 * a step that does not fit waits for refills, about 5 minutes of play each, while the trip to the
 * effects level is what the held switches are for. Without the second chance (`engine-3d`) the
 * budget never refills: 6 switches a session, as a lifetime cap. Every trial's verdict, with what
 * started it and what the level measured, is kept for the readout.
 *
 * Configured by the game ({@link configureRenderQuality}); the tools never configure it, so `/fx`,
 * the editors and previews never adapt. A deterministic render and a `?render=` pin never install
 * it. The pure controller is pinned by `fixtures/renderQuality.fixture.ts`; `?perf=1` reads
 * {@link renderQualitySnapshot}.
 */

import type { Application, Renderer, Texture, Ticker } from 'pixi.js';

import type { RenderTier } from './renderTier';

export const QUALITY_RULES = {
	/** Counted frames in a window. */
	windowFrames: 120,
	/** A frame interval over this is slow. */
	slowFrameMs: 21,
	/** A window with more than this share of slow frames is slow. */
	slowWindowShare: 0.1,
	/** A window is a browser's 30 fps cap when its 10th-percentile interval is at least this… */
	capP10Ms: 30,
	/** …and its median at most this (`perfStats.ts` `capped30`). */
	capP50Ms: 36,
	/** A frame faster than this shows the browser is not capping at 30 fps… */
	uncappedFrameMs: 25,
	/** …for this long after it (in ms of visible frames). */
	uncappedMemoryMs: 30_000,
	/** An interval over this is a resumed tab or a load hitch, not a frame. */
	outlierMs: 250,
	/** Frames not counted after the page is shown or the level changes. */
	settleFrames: 30,
	/** Quiet frames in a row a switch waits for. */
	quietFrames: 20,
	/** Slow windows in a row that step down. */
	slowWindows: 2,
	/** Slow windows in a row, after a step down that did not help, that take the second chance. */
	retrySlowWindows: 4,
	/** Windows in a row under `goodWindowShare` slow that give a waiting second chance back unused
	 *  (the device recovered). */
	retryGoodWindows: 15,
	/** Windows a trial runs before its verdict. */
	trialWindows: 2,
	/** A step down is also kept when the mean frame interval fell by at least this share. */
	trialIntervalGain: 0.2,
	/** A window with less than this share of slow frames is good. */
	goodWindowShare: 0.01,
	/** Good windows in a row that try one level up; doubled for each failed try of that level. */
	goodWindows: 30,
	/** Tries of a level up after its first one went slow; after these it is never tried again. A
	 *  level's failure count never goes down. */
	upRetries: 2,
	/** The switch budget to start with and at most, down and up alike, with the second chance (the
	 *  game's ladder): two held for it until it is taken, one for a drop to the effects level. */
	switchBurst: 12,
	/** Measured windows with no switch that give one switch back, up to the burst. */
	refillWindows: 150,
	/** The budget without the second chance (`engine-3d`'s ladder walks this controller too); it
	 *  never refills. */
	switchBurstSingleTry: 6,
} as const;

/** The particle budget's cap at the last level (`particleBudget.ts`, floor 0.25). */
export const LOW_EFFECTS_PARTICLES = 0.5;

export interface QualityLevel {
	resolution: number;
	msaa: boolean;
	/** The stage's post FX are drawn (false: left out of the stage's filters). Absent: drawn. */
	postFx?: boolean;
	/** The particle budget's cap at this level: 1 leaves it to the tier and the budget. Absent: 1. */
	particleCap?: number;
}

export type RenderQualityMode = 'adaptive' | RenderTier;

/** `slow` steps down, `second chance` is a step of the walk after a step down that did not help,
 *  `effects` goes straight to the effects level after a later step down did not help, `no gain`
 *  reverts a step down, `headroom` steps up, `slow again` reverts the step up. */
export type QualitySwitchReason =
	'slow' | 'second chance' | 'effects' | 'no gain' | 'headroom' | 'slow again';

/** Where the session's one second chance is: not needed (again), waiting for its slow windows, or
 *  taken. */
export type QualitySecondChance = 'unused' | 'waiting' | 'taken';

/** A window's slow share (to 0.01) and mean frame interval (ms to 0.1), as the readout shows them. */
export interface QualityMeasure {
	slowShare: number;
	frameMs: number;
}

/** A switch, with the measure it was decided on. */
export interface QualitySwitch extends QualityMeasure {
	/** Seconds since measuring started. */
	at: number;
	from: number;
	to: number;
	reason: QualitySwitchReason;
}

/** A trial's verdict on the level it tried: what started it, what the level measured, kept or not. */
export interface QualityTrial {
	/** Seconds since measuring started. */
	at: number;
	level: number;
	up: boolean;
	before: QualityMeasure;
	after: QualityMeasure;
	kept: boolean;
	/** A second-chance level that did not help and stepped on down the walk (not reverted). */
	steppedOn: boolean;
}

/**
 * A step up whose tries went slow: the level, the failed tries, the good windows in a row so far,
 * and either the run it waits for or `never` (tries used up, or `engine-3d`'s single try).
 */
export type QualityStepUp = { level: number; failures: number; good: number } & (
	{ never: false; goodWindows: number } | { never: true }
);

export interface RenderQualitySnapshot {
	mode: RenderQualityMode;
	level: { index: number } & QualityLevel;
	levels: number;
	/**
	 * No more steps down this session: the effects level was tried and did not help, or, where the
	 * controller has no second chance (`engine-3d`'s single try), one step down did not help.
	 */
	downStopped: boolean;
	/** Absent where the controller has none (a fixed level, `engine-3d`). */
	secondChance?: QualitySecondChance;
	/**
	 * The next slow spell goes straight to the effects level: the second chance was taken and a
	 * later step down did not help. Absent where the controller has no second chance.
	 */
	effectsNext?: boolean;
	/** The step up from here once a try of that level went slow. Absent while it has not failed. */
	stepUp?: QualityStepUp;
	/**
	 * The switches left, the most there can be, and the measured windows until one comes back
	 * (absent when full or, `engine-3d`, never). Absent for a fixed level.
	 */
	budget?: { left: number; burst: number; refillIn?: number };
	history: QualitySwitch[];
	trials: QualityTrial[];
}

/** One frame as the game sees it. */
export interface QualityFrame {
	/** A round is playing: only these frames are measured. */
	measuring: boolean;
	/** A switch may land now: idle, or an autoplay round with no reel rolling. */
	quiet: boolean;
	visible: boolean;
	/**
	 * A step down (to a lower level: `slow`, `second chance`, `effects`, `slow again`) may land
	 * without waiting for quiet; a step up (`headroom`, `no gain`) still waits. Absent: every
	 * switch waits for quiet. A play field sets it: its level never stops long enough to be quiet.
	 */
	downAnytime?: boolean;
}

export interface RenderQualityController {
	/** One frame's interval in ms; returns the level to draw from this frame on, when it changes. */
	frame(intervalMs: number, state: QualityFrame): QualityLevel | undefined;
	/** The page was hidden or shown. */
	visibilityChanged(): void;
	snapshot(): RenderQualitySnapshot;
}

/** The levels a device can step through, top first. `dpr` is the pixel ratio it started at. */
export function qualityLadder(
	dpr: number,
	{ msaa, msaaSwitchable }: { msaa: boolean; msaaSwitchable: boolean },
): QualityLevel[] {
	const ratio = Math.max(Number.isFinite(dpr) ? dpr : 1, 1);
	const lowMsaa = msaa && !msaaSwitchable;
	const full = { postFx: true, particleCap: 1 };
	const steps: QualityLevel[] = [
		{ resolution: Math.min(ratio, 2), msaa, ...full },
		{ resolution: Math.min(ratio, 1.75), msaa, ...full },
		{ resolution: Math.min(ratio, 1.5), msaa, ...full },
		{ resolution: Math.min(ratio, 1.5), msaa: lowMsaa, ...full },
		{ resolution: Math.min(ratio, 1.25), msaa: lowMsaa, ...full },
		{ resolution: 1, msaa: lowMsaa, ...full },
		{ resolution: 1, msaa: lowMsaa, postFx: false, particleCap: LOW_EFFECTS_PARTICLES },
	];
	return steps.filter(
		(level, i) =>
			i === 0 ||
			level.resolution !== steps[i - 1].resolution ||
			level.msaa !== steps[i - 1].msaa ||
			level.postFx !== steps[i - 1].postFx ||
			level.particleCap !== steps[i - 1].particleCap,
	);
}

/** A window's share of slow frames and its mean frame interval. */
type WindowStats = { share: number; meanMs: number };
/** `walk`: a second-chance step on from a level that did not help, with the walk's start and
 *  baseline. */
type Pending = {
	to: number;
	reason: QualitySwitchReason;
	stats: WindowStats;
	walk?: { from: number; baseline: WindowStats };
};
type Trial = {
	up: boolean;
	/** A second-chance walk: a level that does not help steps on instead of reverting. */
	walk: boolean;
	from: number;
	baseline: WindowStats;
	windows: WindowStats[];
};

const mean = (values: readonly number[]): number =>
	values.reduce((sum, value) => sum + value, 0) / values.length;
const meanStats = (windows: readonly WindowStats[]): WindowStats => ({
	share: mean(windows.map((w) => w.share)),
	meanMs: mean(windows.map((w) => w.meanMs)),
});
const quantile = (sorted: readonly number[], q: number): number =>
	sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];

export interface RenderQualityOptions {
	/**
	 * A step down that did not help leaves one more try, a walk down the ladder (THE SECOND
	 * CHANCE), and the switch budget refills ({@link QUALITY_RULES}`.switchBurst`, `refillWindows`).
	 * Without it the first step down that does not help stops stepping down, and the budget
	 * (`switchBurstSingleTry`) is a lifetime cap.
	 */
	secondChance?: boolean;
}

export function createRenderQualityController(
	ladder: readonly QualityLevel[],
	{ secondChance: retries = false }: RenderQualityOptions = {},
): RenderQualityController {
	const rules = QUALITY_RULES;
	const burst = retries ? rules.switchBurst : rules.switchBurstSingleTry;
	let budget: number = burst;
	/** Measured windows since the last switch or refill. */
	let sinceSwitch = 0;
	let level = 0;
	let elapsedMs = 0;
	let settle = 0;
	let quietRun = 0;
	/** The last frame's `downAnytime`: a held step up then gives way to a slow window. */
	let downNow = false;
	let intervals: number[] = [];
	let slowRun: WindowStats[] = [];
	let goodRun = 0;
	let downStopped = false;
	let secondChance: QualitySecondChance = 'unused';
	let effectsNext = false;
	const last = ladder.length - 1;
	let lastUncappedMs = -Infinity;
	/** Failed tries of a step up, by the level tried. */
	const upFailures = new Map<number, number>();
	/** Good windows in a row a step up to `to` waits for; undefined: never again. */
	const upWindows = (to: number): number | undefined => {
		const failures = upFailures.get(to) ?? 0;
		if (failures === 0) return rules.goodWindows;
		return retries && failures <= rules.upRetries ? rules.goodWindows * 2 ** failures : undefined;
	};
	let trial: Trial | undefined;
	let pending: Pending | undefined;
	const history: QualitySwitch[] = [];
	const trials: QualityTrial[] = [];
	const seconds = () => Math.round(elapsedMs / 100) / 10;
	const measure = (stats: WindowStats): QualityMeasure => ({
		slowShare: Math.round(stats.share * 100) / 100,
		frameMs: Math.round(stats.meanMs * 10) / 10,
	});

	const room = (switches: number) => switches <= budget;
	/** Switches held back for the second chance's step to the effects level and its revert, until
	 *  it is taken: ordinary steps down and up never spend them. */
	const reserve = () => (retries && secondChance !== 'taken' ? 2 : 0);
	/**
	 * Room for an ordinary step down or up from `level` to `to`: the step, its revert and the
	 * second chance's reserve and, with the second chance, two switches left for a later judged
	 * trip to the effects level (its step and its revert) wherever the step or its revert leaves
	 * the device above it. A step down to the effects level needs no trip (a failed one stops
	 * stepping down); a step up from it needs the trip only if kept (its revert lands there), so
	 * one switch more than the step and its revert. All of it counts against the budget left: when
	 * it does not fit, the device waits for a refill.
	 */
	const stepRoom = (to: number) => {
		const trip = !retries || to === last ? 0 : level === last ? 1 : 2;
		return room(2 + trip + reserve());
	};
	/**
	 * Where the second chance steps from `at`, `skip` levels down, never past the effects level:
	 * that level at once when only that step and its revert still fit in the budget. Undefined when
	 * nothing fits (the waiting second chance then waits for a refill).
	 * Resolution 1 needs no rule of its own: every level at 1 is the one above the effects level,
	 * except a DPR-1 screen's top level, whose second chance starts two down, at the effects level.
	 */
	const chanceStep = (at: number, skip: number): number | undefined => {
		if (!room(2)) return undefined;
		return room(3) ? Math.min(at + skip, last) : last;
	};

	const verdict = (current: Trial, after: WindowStats, kept: boolean, steppedOn = false) => {
		trials.push({
			at: seconds(),
			level,
			up: current.up,
			before: measure(current.baseline),
			after: measure(after),
			kept,
			steppedOn,
		});
		trial = undefined;
	};

	const judgeTrial = (current: Trial, stats: WindowStats, slow: boolean) => {
		current.windows.push(stats);
		if (current.up) {
			if (slow) {
				upFailures.set(level, (upFailures.get(level) ?? 0) + 1);
				if (room(1)) pending = { to: current.from, reason: 'slow again', stats };
				verdict(current, stats, false);
			} else if (current.windows.length >= rules.trialWindows)
				verdict(current, meanStats(current.windows), true);
			return;
		}
		if (current.windows.length < rules.trialWindows) return;
		const after = meanStats(current.windows);
		const helped =
			after.share <= current.baseline.share / 2 ||
			after.meanMs <= current.baseline.meanMs * (1 - rules.trialIntervalGain);
		const onward = !helped && current.walk && level < last ? chanceStep(level, 1) : undefined;
		if (onward !== undefined) {
			pending = {
				to: onward,
				reason: 'second chance',
				stats: after,
				walk: { from: current.from, baseline: current.baseline },
			};
		} else if (!helped) {
			// Only the effects level not helping stops stepping down (or any step, single-try).
			if (!retries || level === last) downStopped = true;
			else if (secondChance === 'unused') secondChance = 'waiting';
			else effectsNext = true;
			if (room(1)) pending = { to: current.from, reason: 'no gain', stats: after };
		}
		verdict(current, after, helped, onward !== undefined);
	};

	const judge = (stats: WindowStats) => {
		const slow = stats.share > rules.slowWindowShare;
		// A step up held for quiet while a play field plays would block every step down until the
		// level ends: a slow window drops it, and the windows are judged as if it was never decided.
		if (pending && downNow && slow && pending.reason === 'headroom') pending = undefined;
		if (pending) return;
		if (trial) return judgeTrial(trial, stats, slow);
		if (slow) {
			goodRun = 0;
			const waiting = secondChance === 'waiting';
			const ordinary = stepRoom(level + 1);
			// Anything but an ordinary step waits for twice the evidence. With no room for one, the
			// unused second chance is what its reserve is for, and after it the effects level.
			const early = retries && secondChance === 'unused' && !ordinary;
			const careful = retries && (waiting || effectsNext || !ordinary);
			const needed = careful ? rules.retrySlowWindows : rules.slowWindows;
			slowRun = [...slowRun, stats].slice(-needed);
			if (slowRun.length < needed || downStopped || level >= last) return;
			const run = meanStats(slowRun);
			// Waiting follows a step to `level + 1` that did not help: the walk starts below it.
			const chance = waiting || early ? chanceStep(level, waiting ? 2 : 1) : undefined;
			if (chance !== undefined) {
				pending = { to: chance, reason: 'second chance', stats: run };
				secondChance = 'taken';
			} else if ((effectsNext || (retries && !ordinary)) && room(2))
				pending = { to: last, reason: 'effects', stats: run };
			else if (!careful && ordinary) pending = { to: level + 1, reason: 'slow', stats: run };
			// Otherwise no judged step fits: wait for the budget to refill.
			return;
		}
		slowRun = [];
		goodRun = stats.share < rules.goodWindowShare ? goodRun + 1 : 0;
		if (goodRun >= rules.retryGoodWindows) {
			if (secondChance === 'waiting') secondChance = 'unused';
			effectsNext = false;
		}
		const wait = level > 0 ? upWindows(level - 1) : undefined;
		if (wait !== undefined && goodRun >= wait && stepRoom(level - 1))
			pending = { to: level - 1, reason: 'headroom', stats };
	};

	const count = (intervalMs: number) => {
		intervals.push(intervalMs);
		if (intervals.length < rules.windowFrames) return;
		const sorted = intervals.sort((a, b) => a - b);
		intervals = [];
		if (retries && budget < burst && ++sinceSwitch >= rules.refillWindows) {
			budget++;
			sinceSwitch = 0;
		}
		const capped =
			elapsedMs - lastUncappedMs > rules.uncappedMemoryMs &&
			quantile(sorted, 0.1) >= rules.capP10Ms &&
			quantile(sorted, 0.5) <= rules.capP50Ms;
		if (capped) return;
		judge({
			share: sorted.filter((ms) => ms > rules.slowFrameMs).length / sorted.length,
			meanMs: mean(sorted),
		});
	};

	const apply = ({ to, reason, stats, walk }: Pending): QualityLevel => {
		pending = undefined;
		budget--;
		sinceSwitch = 0;
		history.push({
			at: seconds(),
			from: level,
			to,
			reason,
			...measure(stats),
		});
		if (to === last) effectsNext = false;
		trial =
			reason === 'slow' ||
			reason === 'second chance' ||
			reason === 'effects' ||
			reason === 'headroom'
				? {
						up: reason === 'headroom',
						walk: reason === 'second chance',
						from: walk?.from ?? level,
						baseline: walk?.baseline ?? stats,
						windows: [],
					}
				: undefined;
		level = to;
		intervals = [];
		settle = rules.settleFrames;
		slowRun = [];
		goodRun = 0;
		return ladder[level];
	};

	const stepUp = (): QualityStepUp | undefined => {
		const failures = level > 0 ? (upFailures.get(level - 1) ?? 0) : 0;
		if (failures === 0) return undefined;
		const goodWindows = upWindows(level - 1);
		const at = { level: level - 1, failures, good: goodRun };
		return goodWindows === undefined
			? { ...at, never: true }
			: { ...at, never: false, goodWindows };
	};

	return {
		frame(intervalMs, { measuring, quiet, visible, downAnytime = false }) {
			if (!(intervalMs > 0)) return undefined;
			elapsedMs += intervalMs;
			if (!visible) return undefined;
			if (intervalMs < rules.uncappedFrameMs) lastUncappedMs = elapsedMs;
			quietRun = quiet ? quietRun + 1 : 0;
			downNow = downAnytime;
			if (settle > 0) settle--;
			else if (measuring && intervalMs <= rules.outlierMs) count(intervalMs);
			if (!pending) return undefined;
			const lands = quietRun >= rules.quietFrames || (downAnytime && pending.to > level);
			return lands ? apply(pending) : undefined;
		},
		visibilityChanged() {
			settle = rules.settleFrames;
		},
		snapshot: () => {
			const up = stepUp();
			const refilling = retries && budget < burst;
			return {
				mode: 'adaptive',
				level: { index: level, ...ladder[level] },
				levels: ladder.length,
				downStopped,
				...(retries ? { secondChance, effectsNext } : {}),
				...(up ? { stepUp: up } : {}),
				budget: {
					left: budget,
					burst,
					...(refilling ? { refillIn: rules.refillWindows - sinceSwitch } : {}),
				},
				history: history.map((entry) => ({ ...entry })),
				trials: trials.map((entry) => ({
					...entry,
					before: { ...entry.before },
					after: { ...entry.after },
				})),
			};
		},
	};
}

export type BackBufferInternals = {
	useBackBuffer?: boolean;
	_antialias?: boolean;
	_backBufferTexture?: Texture | null;
	_getBackBufferTexture?: unknown;
	/** The present's shader: it samples the back buffer's texture as `uTexture` from one present
	 *  to the next (`_presentBackBuffer`). */
	_bigTriangleShader?: { resources?: { uTexture?: unknown } };
};

/** The back buffer's MSAA switch ({@link backBufferMsaa}). */
export type BackBufferMsaa = {
	on: () => boolean;
	set: (on: boolean) => void;
	/** Destroy the textures a switch retired that the present no longer samples; every one with
	 *  `all`. The ladder calls it at the start of each frame, after the frame before presented. */
	flush: (all?: boolean) => void;
};

/**
 * The back buffer's MSAA as a switch. Pixi reads `_antialias` only when it makes the back buffer's
 * texture, which the next frame does when there is none
 * (`GlBackBufferSystem._getBackBufferTexture`, pixi 8.23). So a switch destroys that texture with
 * its source, whose `destroy` deletes its GL texture and the MSAA renderbuffer that texture owns
 * and, through `RenderTargetSystem`, its framebuffers. Undefined without a back buffer or without those internals
 * (WebGPU, another Pixi); `scripts/pixi-back-buffer.fixture.mjs` pins the installed Pixi's side.
 */
function backBufferMsaa(renderer: Renderer): BackBufferMsaa | undefined {
	return backBufferMsaaOf((renderer as unknown as { backBuffer?: BackBufferInternals }).backBuffer);
}

/**
 * {@link backBufferMsaa} over the back buffer's internals. The texture a switch retires is destroyed
 * only once the present no longer samples it: until the next frame presents the new one, it is
 * still the present shader's `uTexture`, and destroying a source still bound makes Pixi warn
 * ("[BindGroup] a 'textureSource' was destroyed while still bound to a shader"). One the present
 * never sampled goes at once, as it always did.
 */
export function backBufferMsaaOf(
	backBuffer: BackBufferInternals | undefined,
): BackBufferMsaa | undefined {
	if (
		!backBuffer?.useBackBuffer ||
		typeof backBuffer._antialias !== 'boolean' ||
		typeof backBuffer._getBackBufferTexture !== 'function'
	)
		return undefined;
	const retired: Texture[] = [];
	const sampled = (texture: Texture) =>
		backBuffer._bigTriangleShader?.resources?.uTexture === texture.source;
	const flush = (all = false) => {
		for (let i = retired.length - 1; i >= 0; i--) {
			if (all || !sampled(retired[i])) retired.splice(i, 1)[0].destroy(true);
		}
	};
	return {
		on: () => backBuffer._antialias === true,
		set(on) {
			const texture = backBuffer._backBufferTexture;
			backBuffer._antialias = on;
			backBuffer._backBufferTexture = null;
			if (!texture) return;
			retired.push(texture);
			flush();
		},
		flush,
	};
}

type QualityConfig = {
	adaptive: boolean;
	measuring: () => boolean;
	quiet: () => boolean;
	/** A step down lands without waiting for quiet ({@link QualityFrame}`.downAnytime`). Absent:
	 *  false, every switch waits for quiet. */
	downAnytime?: boolean;
};

let config: QualityConfig | undefined;
let readout: (() => RenderQualitySnapshot) | undefined;

/**
 * Turn render quality on for a game, before `<App>` creates its renderer. `adaptive: false` keeps
 * the level the renderer starts at (a deterministic render must not depend on how fast its machine
 * draws; a `?render=` pin is the tester's choice). Returns the undo, for the game's teardown.
 */
export function configureRenderQuality(next: QualityConfig): () => void {
	config = next;
	return () => {
		if (config === next) config = undefined;
	};
}

/** The level now and how it got there, for `?perf=1`; undefined where no game configured it. */
export const renderQualitySnapshot = (): RenderQualitySnapshot | undefined => readout?.();

/**
 * The effects the last level lowers, handed in by whoever installs the ladder, so this module never
 * imports a Pixi value (`engine-3d` pins it in Node). `<InitialiseApplication>` passes the stage's
 * `setStagePostFxSuppressed` and `capParticleBudget`.
 */
export interface RenderQualityEffects {
	/** Leave the stage's post FX out (`true`) or put them back (`false`). */
	suppressPostFx: (suppressed: boolean) => void;
	/** Cap the particle budget at `cap`, or lift the cap with 1. */
	capParticles: (cap: number) => void;
}

/**
 * Start measuring `app` as the game configured it. `<InitialiseApplication>` calls it once the
 * renderer exists, with the tier and MSAA it created the renderer with and the effects the last
 * level lowers (without them that level draws as the one above). Returns the teardown.
 */
export function installRenderQuality(
	app: Application,
	{
		tier,
		msaa,
		effects: lower,
	}: { tier: RenderTier; msaa: boolean; effects?: RenderQualityEffects },
): () => void {
	const settings = config;
	if (!settings) return () => {};
	const renderer = app.renderer;
	const msaaSwitch = backBufferMsaa(renderer);
	const start: QualityLevel = {
		resolution: renderer.resolution,
		msaa: msaaSwitch ? msaaSwitch.on() : msaa,
		postFx: true,
		particleCap: 1,
	};
	let snapshot: () => RenderQualitySnapshot;
	let release = () => {};
	if (settings.adaptive) {
		const controller = createRenderQualityController(
			qualityLadder(start.resolution, { msaa: start.msaa, msaaSwitchable: !!msaaSwitch }),
			{ secondChance: true },
		);
		const { measuring, quiet, downAnytime = false } = settings;
		// The effects as the levels so far left them: full until a level lowers them.
		let effects = { postFx: true, particleCap: 1 };
		const setEffects = (next: QualityLevel) => {
			const postFx = next.postFx !== false;
			const particleCap = next.particleCap ?? 1;
			if (postFx !== effects.postFx) lower?.suppressPostFx(!postFx);
			if (particleCap !== effects.particleCap) lower?.capParticles(particleCap);
			effects = { postFx, particleCap };
		};
		const onTick = (ticker: Ticker) => {
			msaaSwitch?.flush();
			const next = controller.frame(ticker.elapsedMS, {
				measuring: measuring(),
				quiet: quiet(),
				visible: document.visibilityState === 'visible',
				downAnytime,
			});
			if (!next) return;
			if (renderer.resolution !== next.resolution) renderer.resolution = next.resolution;
			if (msaaSwitch && msaaSwitch.on() !== next.msaa) msaaSwitch.set(next.msaa);
			setEffects(next);
		};
		const onVisibility = () => controller.visibilityChanged();
		app.ticker.add(onTick);
		document.addEventListener('visibilitychange', onVisibility);
		snapshot = controller.snapshot;
		release = () => {
			app.ticker?.remove(onTick);
			msaaSwitch?.flush(true);
			document.removeEventListener('visibilitychange', onVisibility);
			setEffects({ ...start, postFx: true, particleCap: 1 });
		};
	} else {
		const fixed: RenderQualitySnapshot = {
			mode: tier,
			level: { index: 0, ...start },
			levels: 1,
			downStopped: false,
			history: [],
			trials: [],
		};
		snapshot = () => ({ ...fixed, level: { ...fixed.level } });
	}
	readout = snapshot;
	return () => {
		release();
		if (readout === snapshot) readout = undefined;
	};
}
