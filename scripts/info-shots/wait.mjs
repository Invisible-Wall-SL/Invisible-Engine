// The wait an info shot takes before it captures: step until the game says the thing the rule is
// about is on screen, instead of a frame count that a slower machine would overshoot or miss.
// `waitState` is this folder's own op (the harness' `until` cannot read these fields): its
// `until` is matched here against the probe's `infoShot` reading (apps/lines `infoShotProbe`).

/**
 * `until` keys, all optional, all must hold:
 * - `respinHeld`: the respin board is up with at least this many locked coins;
 * - `respinSettled`: no locked coin's beat is still playing;
 * - `potLevelAbove`: some pot's level is above this (0 = a token has landed);
 * - `potFull`: some pot is at its maximum;
 * - `reelsFull`: this many reels hold one symbol top to bottom (an expansion happened), and
 *   `reelSymbol` (a regular expression, case-insensitive) limits it to symbols of that name;
 * - `idle`: the game state machine is (not) idle;
 * - `changed`: the visible symbols differ from what they were when the wait began (a spin landed);
 * - `still`: the reels have stood still, symbols unchanged, for this many frames;
 * - `winAbove`: the round's win so far is above this (book units).
 * `memo` is the wait's own memory, `{ start, last, since }`, kept by the caller between reads.
 */
export function stateMatches(until, state, memo = {}) {
	const shot = state.infoShot ?? {};
	if (until.winAbove !== undefined && !(state.win > until.winAbove)) return false;
	if (until.changed !== undefined) {
		const moved = JSON.stringify(shot.cells ?? null) !== memo.start;
		if (moved !== until.changed) return false;
	}
	if (until.still !== undefined) {
		if (shot.rolling || memo.since === undefined || state.frame - memo.since < until.still)
			return false;
	}
	if (until.idle !== undefined && state.idle !== until.idle) return false;
	if (until.respinHeld !== undefined) {
		if (!shot.respin?.shown || shot.respin.held < until.respinHeld) return false;
	}
	if (until.respinSettled !== undefined && (shot.respin?.busy ?? false) === until.respinSettled)
		return false;
	if (until.potLevelAbove !== undefined) {
		if (!(shot.meters ?? []).some((m) => m.level > until.potLevelAbove)) return false;
	}
	if (until.potFull !== undefined) {
		const full = (shot.meters ?? []).some((m) => m.max > 0 && m.level >= m.max);
		if (full !== until.potFull) return false;
	}
	if (until.reelsFull !== undefined) {
		const pattern = until.reelSymbol ? new RegExp(until.reelSymbol, 'i') : undefined;
		const full = (shot.cells ?? []).filter(
			(column) =>
				column.length > 0 &&
				column[0] !== '' &&
				column.every((name) => name === column[0]) &&
				(!pattern || pattern.test(column[0])),
		).length;
		if (full < until.reelsFull) return false;
	}
	return true;
}

/**
 * Split a scenario's steps at its `waitState` ops: `[{ steps }, { wait }, { steps }, …]`. The
 * harness plays each `steps` run; the wait between them is this folder's.
 */
export function splitAtWaits(steps) {
	const parts = [];
	let run = [];
	for (const step of steps) {
		if (step.op !== 'waitState') {
			run.push(step);
			continue;
		}
		if (run.length) parts.push({ steps: run });
		run = [];
		parts.push({ wait: step });
	}
	if (run.length) parts.push({ steps: run });
	return parts;
}

/** Fold one reading into the wait's memory: when the symbols last changed or the reels last moved. */
export function remember(memo, state) {
	const cells = JSON.stringify(state.infoShot?.cells ?? null);
	if (memo.start === undefined) memo.start = cells;
	if (cells !== memo.last || state.infoShot?.rolling || memo.since === undefined) {
		memo.last = cells;
		memo.since = state.frame;
	}
	return memo;
}
