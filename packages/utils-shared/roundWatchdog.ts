/**
 * The round watchdog: tells the game when a round's presentation is STUCK, by a narrow definition.
 *
 * A round is stuck when ONE STEP of its presentation (one book event, with the holds around it)
 * has stayed open for {@link ROUND_STEP_LIMIT_MS} of presented time during which the game was
 * never waiting for the player.
 *
 *  - PRESENTED time (`frameWait`): it counts drawn frames, so it stands still in a hidden tab,
 *    where the animation a step waits on stands still too.
 *  - ONE STEP, not the round: a free-spin feature is one round and may run for many minutes. Every
 *    book event that starts is a {@link roundBeat}, and the count starts again from it.
 *  - NEVER WAITING FOR THE PLAYER: a tap to continue, a between-spins hold, an open modal or menu
 *    can stay up for as long as the player likes. While `isWaitingOnPlayer()` is true the count is
 *    held at zero, so it only ever measures time in which nothing but the game could move.
 *  - A round nobody beats is never judged: a game whose book player does not report its steps
 *    cannot be told from one whose step is long.
 *
 * The watchdog ends nothing. It calls `onStuck` once per round; what the player is shown is the
 * caller's. An uncaught error or rejection is NOT this signal: the runtime fires promises it never
 * awaits (cosmetic effects, sound fades, the win cycle), and a rejection there leaves the round
 * running.
 */

import { waitForFrameTime } from './frameWait';

/**
 * How long one step may stay open, in presented time, with nobody asked to press.
 *
 * Far above any step that can still finish: the longest count-up on the reference win ladder is
 * 32 s and its own guard ends it at 42 s, and a step chains a handful of such waits at most. A
 * value this size is a statement that the step is not coming back, not a pacing rule, so raise it
 * before shortening it.
 */
export const ROUND_STEP_LIMIT_MS = 3 * 60_000;

export type StuckRound = {
	/** The step that never finished: the book event's type. */
	step: string;
	/** The presented time it had been open for, with nobody asked to press. */
	quietMs: number;
};

type Watch = { beat: (step: string) => void; cancel: () => void };

// One round plays at a time (the bet machine takes a `BET` only in `idle`).
let current: Watch | undefined;

/**
 * Watch one round's presentation. Returns the function that ends the watch, to be called when the
 * presentation settles, however it settles.
 */
export const watchRound = ({
	isWaitingOnPlayer,
	onStuck,
	limitMs = ROUND_STEP_LIMIT_MS,
}: {
	isWaitingOnPlayer: () => boolean;
	onStuck: (stuck: StuckRound) => void;
	limitMs?: number;
}): (() => void) => {
	current?.cancel();
	current = undefined;
	// No frames to count (a Node gate): a wall-clock timer would be the wrong clock, so no watch.
	if (typeof globalThis.requestAnimationFrame !== 'function') return () => undefined;

	let step: string | undefined;
	let now = 0;
	let openSince = 0;
	let open = true;
	const wait = waitForFrameTime((elapsed) => {
		now = elapsed;
		if (step === undefined || isWaitingOnPlayer()) openSince = elapsed;
		return openSince + limitMs;
	});
	const watch: Watch = {
		beat: (next) => {
			step = next;
			openSince = now;
		},
		cancel: () => {
			open = false;
			wait.cancel();
		},
	};
	current = watch;
	void wait.done.then(() => {
		if (!open || step === undefined) return;
		open = false;
		if (current === watch) current = undefined;
		onStuck({ step, quietMs: now - openSince });
	});
	return () => {
		watch.cancel();
		if (current === watch) current = undefined;
	};
};

/** A step of the watched round has started. A no-op when no round is watched. */
export const roundBeat = (step: string): void => current?.beat(step);
