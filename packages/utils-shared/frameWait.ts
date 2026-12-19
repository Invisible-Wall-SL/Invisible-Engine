/**
 * A wait measured in PRESENTED time: it counts the time frames were drawn for, not the wall clock.
 *
 * A `setTimeout` keeps running in a hidden tab while animation frames stop. A presentation that is
 * driven by frames (a rig clip, a Svelte `Tween`) stands still there, so a timer cap around it can
 * fire while the animation it guards has not moved, and cut it off unseen. This clock stops with
 * the frames: it adds each frame's length, and a frame longer than {@link FRAME_STEP_CAP_MS}
 * (the tab was hidden, the device stalled) counts as that much only. That is the same rule Pixi's
 * ticker applies to the time it hands a rig (`deltaMS` is capped at its `minFPS` frame, 100 ms),
 * so this clock never runs ahead of a rig's own, and it never runs ahead of the wall clock a
 * `Tween` measures its duration on.
 *
 * So a cap of "the animation's length plus a margin" on this clock is above the animation
 * wherever the animation can play at all, which no timer cap is.
 *
 * Under `?ie_determinism` `requestAnimationFrame` is the virtual clock's, like every other frame
 * callback. With no `requestAnimationFrame` (a Node gate) it falls back to a timer.
 */

/** The longest a single frame counts for. Pixi's default `minFPS` frame, which caps rig time. */
export const FRAME_STEP_CAP_MS = 100;

/**
 * The room a runaway guard leaves above a presentation's own length: a quarter of the length plus
 * a fixed two seconds of drawn frames.
 *
 * The fixed part covers what happens before the animation starts counting (a fade that has to
 * show the first frame, a component mounting, the frame the completion is reported on). The
 * proportional part covers drift on a long one. A guard is not a shaper: it must only ever end a
 * wait that can no longer finish, so raise these before shortening them.
 */
export const GUARD_MARGIN_RATIO = 0.25;
export const GUARD_MARGIN_MS = 2_000;

/** The cap a runaway guard puts on a presentation of `durationMs` (unknown or invalid counts as 0). */
export const presentationGuardMs = (durationMs: number | undefined): number => {
	const duration =
		typeof durationMs === 'number' && Number.isFinite(durationMs) ? Math.max(durationMs, 0) : 0;
	return duration * (1 + GUARD_MARGIN_RATIO) + GUARD_MARGIN_MS;
};

export type FrameWait = {
	/** Resolves once the presented time reaches the budget. Never settles after `cancel()`. */
	done: Promise<void>;
	/** Stop the wait: no more frames are requested and `done` stays pending. */
	cancel: () => void;
};

/**
 * Wait for `budget` ms of presented time. A function is asked again on every frame with the
 * presented time so far, for a wait whose length is only known once something has loaded.
 */
export const waitForFrameTime = (budget: number | ((elapsedMs: number) => number)): FrameWait => {
	const budgetAt = typeof budget === 'function' ? budget : () => budget;
	let cancelled = false;
	let cancel = () => {
		cancelled = true;
	};
	const done = new Promise<void>((resolve) => {
		// Read per call, not once: `?ie_determinism` replaces the page's frame callback at boot.
		const raf = (callback: (time: number) => void) => globalThis.requestAnimationFrame(callback);
		if (typeof globalThis.requestAnimationFrame !== 'function') {
			const timeout = setTimeout(resolve, Math.max(budgetAt(0), 0));
			cancel = () => clearTimeout(timeout);
			return;
		}
		let elapsed = 0;
		let last: number | undefined;
		const step = (time: number) => {
			if (cancelled) return;
			if (last !== undefined) {
				elapsed += Math.min(Math.max(time - last, 0), FRAME_STEP_CAP_MS);
			}
			last = time;
			if (elapsed >= budgetAt(elapsed)) resolve();
			else raf(step);
		};
		raf(step);
	});
	return { done, cancel: () => cancel() };
};

/**
 * Guard a round-blocking wait: `onRunaway` runs once if `budget` ms of presented time pass before
 * `settled()` is called. The caller ends its own wait inside `onRunaway`; the guard only tells it
 * when, and logs nothing itself.
 */
export const guardPresentationWait = (
	budget: number | ((elapsedMs: number) => number),
	onRunaway: () => void,
): { settled: () => void } => {
	const wait = waitForFrameTime(budget);
	let open = true;
	void wait.done.then(() => {
		if (!open) return;
		open = false;
		onRunaway();
	});
	return {
		settled: () => {
			open = false;
			wait.cancel();
		},
	};
};
