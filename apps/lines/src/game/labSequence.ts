// The Invisible Profiler lab sequence (P6, docs/design/invisible-profiler.md §6): what a lab run
// plays on a game opened with `?perf=1`, ending in the probe's reading. Written against a SUBSET of
// Playwright's `Page` — `evaluate(expression: string)` and `keyboard.press(key)` — so the same
// sequence runs on the local headless shell (`scripts/playtest/lab-run.mjs`'s CDP adapter) and, inside
// the game itself, on a phone opened with `?perfauto=1` (`perfAutoplay.ts`, P7: a BrowserStack Live
// phone plays its own lab run).
//
// The sequence, on the real frame clock (never `?ie_determinism`: its clock is virtual, so JS ms
// would read 0):
//   1. boot: wait for the probe (`__IE_PERF__`); a runtime that fell back to stale data stops here;
//   2. warm-up: press Space until a round starts (the first press passes a tap-to-start screen),
//      then wait for idle — the first round's shader compiles and uploads stay out of the reading;
//   3. Reset (`__IE_PERF__('reset')`, which sends nothing);
//   4. idle `idleSeconds`;
//   5. `spins` rounds: press Space, wait for idle, pressing Space again when a round has shown no
//      idle frame for `holdMs` (a big win waiting for Spin, a feature intro waiting for a tap), and
//      tapping the middle of the page every other time where the page can (`mouse.click`);
//   6. a forced feature, when the caller's `force()` says the mock took the beat;
//   7. `__IE_PERF__('take')`: the reading (the probe's Copy JSON).
// A game with no rounds (free play: arcade, match-3, card) plays steps 1, 3, 4 and 7 only. An ONLINE
// arcade game with a room is played by `playArcadeLabSequence` in `scripts/playtest/lab-sequence.mjs`
// instead (`salmons-lab.mjs`).
//
// A round fails when it STALLS — no reel moved and no idle frame for `stallMs`, Space and taps
// notwithstanding — not for being long: a Hold and Win or pots bonus on a shared runner's
// SwiftShader (~3 fps) can run for minutes, its respins counted as spinning frames. `roundMs` is
// only the ceiling past which a moving round is given up on too.
//
// Idle is read from the probe itself: `__IE_PERF__()` (no action) is the reading so far, whose
// phases count frames as the game is idle, spinning or presenting a round. Idle = two polls in a row
// where only idle frames grew. Each poll builds the whole report on the game's thread (~1 a second),
// a cost every run pays alike: it can lift JS ms a little, never the draw or GL-call counts.
/** Frames per phase so far: the slot's three, and every arcade phase summed. */
export interface LabPhases {
	idle: number;
	spinning: number;
	round: number;
	free: number;
}

/** The subset of Playwright's `Page` the sequence drives. */
export interface LabPage {
	evaluate(expression: string): Promise<unknown>;
	keyboard: { press(key: string): Promise<unknown> };
	mouse?: { click(x: number, y: number): Promise<unknown> };
}

export interface LabRun {
	holds: number;
	spins: number;
	feature: string;
	presses: number;
}

export interface LabOptions {
	idleSeconds: number;
	spins: number;
	bootMs: number;
	stallMs: number;
	roundMs: number;
	holdMs: number;
	pollMs: number;
	/** False for a game with no rounds (free play): boot, Reset, idle, take. */
	rounds: boolean;
	/** Resolves true when a feature was forced into the next round, else why not. */
	force?: () => Promise<true | string>;
	log: (line: string) => void;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// An arcade game's reading has its own phases in place of the slot's — `loading`, `lobby`, `play`
// and `spectate` (`perf: 10`), `menu` and `play` before it (`perf: 8`); it plays no rounds, so its
// frames only need counting at boot, in whichever phase they fall.
const ARCADE_PHASES = ['loading', 'lobby', 'menu', 'play', 'spectate'];
/** {@link LabPhases} from a reading (the parsed `__IE_PERF__()` text). */
export function labPhases(r: Record<string, { frames?: number } | undefined>): LabPhases {
	return {
		idle: r.idle?.frames ?? 0,
		spinning: r.spinning?.frames ?? 0,
		round: r.round?.frames ?? 0,
		free: ARCADE_PHASES.reduce((n, p) => n + (r[p]?.frames ?? 0), 0),
	};
}

/** {@link labPhases} as an expression evaluated on a page driven from outside. */
const PHASES = `(() => {
	if (typeof window.__IE_PERF__ !== 'function') return null;
	const r = JSON.parse(window.__IE_PERF__());
	return {
		idle: r.idle?.frames ?? 0,
		spinning: r.spinning?.frames ?? 0,
		round: r.round?.frames ?? 0,
		free: ${JSON.stringify(ARCADE_PHASES)}.reduce((n, p) => n + (r[p]?.frames ?? 0), 0),
	};
})()`;

/** The expressions the sequence evaluates on the page: an in-page driver answers them directly. */
export const LAB_EXPR = {
	phases: PHASES,
	stale: 'window.__IE_RUNTIME_STALE__ ?? null',
	reset: "window.__IE_PERF__('reset')",
	take: "window.__IE_PERF__('take')",
} as const;

export const LAB_DEFAULTS = {
	idleSeconds: 20,
	spins: 10,
	bootMs: 240_000,
	/** A round (or the warm-up) where no reel moved and no idle frame came for this long fails. */
	stallMs: 150_000,
	/** A round still moving but not idle again after this long fails the run too. */
	roundMs: 900_000,
	/** Press Space again after this long without idle: a hold waiting for Spin. */
	holdMs: 25_000,
	pollMs: 1000,
};

export class LabRunError extends Error {}

/**
 * Plays the lab sequence on `page` (booting or booted with `?perf=1`) and returns the reading.
 * `rounds: false` for a game with no rounds; `force()` resolves true when a feature was forced for
 * the next round; `log(line)` is told each step.
 */
export async function playLabSequence(
	page: LabPage,
	options: Partial<LabOptions> = {},
): Promise<{ text: string; run: LabRun }> {
	const o: LabOptions = { ...LAB_DEFAULTS, rounds: true, log: () => {}, ...options };
	const phases = () => page.evaluate(PHASES) as Promise<LabPhases>;
	const press = () => page.keyboard.press('Space');
	/**
	 * A tap in the middle of the page (the local shell's 1280×720; an in-page driver taps its own
	 * middle), for a screen that waits for a tap and ignores Space.
	 */
	const { mouse } = page;
	const tap = mouse ? () => mouse.click(640, 360) : null;
	const run: LabRun = { holds: 0, spins: 0, feature: 'not tried', presses: 0 };

	const booted = Date.now();
	for (;;) {
		const stale = await page.evaluate(LAB_EXPR.stale).catch(() => null);
		if (stale) {
			throw new LabRunError(`the runtime fell back to stale data: ${JSON.stringify(stale)}`);
		}
		const p = await phases().catch(() => null);
		if (p && p.idle + p.spinning + p.round + p.free > 0) break;
		if (Date.now() - booted > o.bootMs) throw new LabRunError('the probe never reported a frame');
		await sleep(o.pollMs);
	}
	o.log(`booted in ${Math.round((Date.now() - booted) / 1000)} s`);

	/** Space until a round starts (spinning or round frames grow); false after `tries` presses. */
	const startRound = async (tries: number) => {
		for (let i = 0; i < tries; i++) {
			const before = await phases();
			await press();
			run.presses++;
			const until = Date.now() + 8000;
			while (Date.now() < until) {
				await sleep(o.pollMs / 2);
				const now = await phases();
				if (now.spinning > before.spinning || now.round > before.round) return true;
			}
		}
		return false;
	};
	/**
	 * Until only idle frames grow, twice in a row; past a hold every `holdMs`, Space and a tap in
	 * turn. Fails when the round stalls (`stallMs` with no reel moving and no idle frame) or
	 * outlasts `roundMs`, saying what the probe saw.
	 */
	const waitIdle = async () => {
		const started = Date.now();
		let pressed = Date.now();
		let moved = Date.now();
		let quiet = 0;
		let holds = 0;
		const first = await phases();
		let last = first;
		const seen = (now: LabPhases) =>
			`${Math.round((Date.now() - started) / 1000)} s in, frames since its start: ` +
			`spinning +${now.spinning - first.spinning}, round +${now.round - first.round}, ` +
			`idle +${now.idle - first.idle}; ${holds} hold press(es)`;
		while (quiet < 2) {
			await sleep(o.pollMs);
			const now = await phases();
			const busy = now.spinning > last.spinning || now.round > last.round;
			// A hold: the round goes on with no reel moving and no idle frame (a round just ending
			// shows both).
			const held =
				now.round > last.round && now.idle === last.idle && now.spinning === last.spinning;
			quiet = !busy && now.idle > last.idle ? quiet + 1 : 0;
			if (now.spinning > last.spinning || now.idle > last.idle) moved = Date.now();
			last = now;
			if (Date.now() - moved > o.stallMs) {
				throw new LabRunError(`a round stalled: no reel moved and no idle frame (${seen(now)})`);
			}
			if (Date.now() - started > o.roundMs) {
				throw new LabRunError(`a round never ended (${seen(now)})`);
			}
			if (held && Date.now() - pressed > o.holdMs) {
				if (tap && holds % 2 === 1) await tap();
				else await press();
				holds++;
				run.holds++;
				pressed = Date.now();
			}
		}
	};

	if (o.rounds) {
		if (!(await startRound(6))) throw new LabRunError('Space never started a round');
		await waitIdle();
		o.log('warm-up round done');
	} else {
		await press();
		await sleep(5000);
	}

	await page.evaluate(LAB_EXPR.reset);
	await sleep(o.idleSeconds * 1000);
	o.log(`idle ${o.idleSeconds} s`);

	if (o.rounds) {
		for (let i = 0; i < o.spins; i++) {
			if (!(await startRound(3))) throw new LabRunError(`spin ${i + 1} never started`);
			await waitIdle();
			run.spins++;
			o.log(`spin ${run.spins} of ${o.spins}`);
		}
		o.log(`${run.spins} spins (${run.holds} hold presses)`);
		if (o.force) {
			const forced = await o.force();
			run.feature = forced === true ? 'forced' : forced || 'not supported';
			if (forced === true) {
				if (!(await startRound(3))) throw new LabRunError('the forced round never started');
				await waitIdle();
				o.log('forced feature round done');
			}
		}
	}

	const text = (await page.evaluate(LAB_EXPR.take)) as string;
	return { text, run };
}
