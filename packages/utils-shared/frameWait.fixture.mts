/**
 * The runaway guard on the three presentation waits that had none (stability audit R6): the win
 * count-up (`WinGate`), the free-spin outro count-up (`FreeSpinOutroDriver`) and the transition
 * wipe (`engine-game` `Transition`).
 *
 *   node --experimental-strip-types --import ./scripts/ts-loader.mjs packages/utils-shared/frameWait.fixture.mts
 *
 * FIVE claims:
 *
 *  1. THE CLOCK IS PRESENTED TIME. It moves only on frames; a frame longer than 100 ms (a hidden
 *     tab coming back, a stall) counts as 100 ms; with no frames it does not move at all, however
 *     much wall time passes.
 *  2. A GUARD IS ABOVE THE WAIT IT GUARDS. For every `presentDuration` on the win ladder and for
 *     the reference transition clip, a presentation that takes its full length, at any frame rate
 *     down to a frame a second, finishes before its guard.
 *  3. A WAIT THAT ENDS IN TIME IS NEVER TOUCHED: the guard does not fire, and it stops asking for
 *     frames.
 *  4. A WAIT THAT CANNOT END IS ENDED ONCE, after its guard, and not before.
 *  5. A LENGTH KNOWN ONLY LATER (the transition skeleton arriving mid-wait) starts its guard from
 *     the moment it is known.
 *
 * And the three components route their wait through it (read from source: a Svelte component does
 * not run in this gate).
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
	FRAME_STEP_CAP_MS,
	guardPresentationWait,
	presentationGuardMs,
	waitForFrameTime,
} from './frameWait.ts';

let failures = 0;
let checks = 0;
const check = (label: string, run: () => void): void => {
	checks += 1;
	try {
		run();
		console.log(`  ok  ${label}`);
	} catch (error) {
		failures += 1;
		console.log(`  FAIL ${label}\n       ${(error as Error).message}`);
	}
};

// ── A page whose frames this fixture steps by hand. ───────────────────────────────────────────
let frameQueue: ((time: number) => void)[] = [];
let frameTime = 0;
let requested = 0;
globalThis.requestAnimationFrame = (callback: (time: number) => void) => {
	requested += 1;
	frameQueue.push(callback);
	return requested;
};
const settle = async () => {
	for (let i = 0; i < 10; i++) await Promise.resolve();
};
/** Draw one frame `ms` after the last one. */
const frame = async (ms: number) => {
	frameTime += ms;
	const callbacks = frameQueue;
	frameQueue = [];
	for (const callback of callbacks) callback(frameTime);
	await settle();
};
const frames = async (count: number, ms: number) => {
	for (let i = 0; i < count; i++) await frame(ms);
};
const reset = () => {
	frameQueue = [];
	requested = 0;
};
const track = (wait: Promise<void>) => {
	const state = { done: false };
	void wait.then(() => (state.done = true));
	return state;
};

console.log('1. the clock is presented time');
{
	reset();
	const wait = track(waitForFrameTime(1000).done);
	await frame(16); // the first frame starts the clock
	await frames(59, 16); // 944 ms drawn
	check('944 ms of frames have not reached a 1000 ms wait', () => assert.equal(wait.done, false));
	await frames(4, 16);
	check('1008 ms of frames have', () => assert.equal(wait.done, true));
}
{
	reset();
	const wait = track(waitForFrameTime(1000).done);
	await frame(16);
	await frame(10 * 60_000); // ten minutes in a hidden tab, then one frame
	check('a ten-minute frame counts as one capped step, not as ten minutes', () =>
		assert.equal(wait.done, false),
	);
	await frames(8, FRAME_STEP_CAP_MS);
	check('nine capped frames (900 ms) have not reached it', () => assert.equal(wait.done, false));
	await frame(FRAME_STEP_CAP_MS);
	check('the tenth has', () => assert.equal(wait.done, true));
}
{
	reset();
	const wait = track(waitForFrameTime(50).done);
	await frame(16);
	await new Promise((resolve) => setTimeout(resolve, 120)); // wall time, no frames
	await settle();
	check('with no frames drawn the wait does not move, whatever the wall clock says', () =>
		assert.equal(wait.done, false),
	);
}

console.log('2. a guard is above the wait it guards');
{
	// `presentDuration` of every tier in `engine-game` `winLevelMap.ts`, and the reference
	// `transition` rig's `animation` clip (1.6667 s).
	const lengths = [0, 600, 1000, 1500, 2000, 6000, 18_000, 20_000, 26_000, 32_000, 1667];
	// A wall-clock tween of `length` ms that started `lead` ms after the cue ends on the first
	// frame at or after `lead + length`; a rig clip ends when its capped frame time reaches it,
	// which is never later in presented time. So the presented time at the finish is at most
	// `lead + length + one frame`.
	for (const frameMs of [1000 / 120, 1000 / 60, 1000 / 30, 100, 1000]) {
		const step = Math.min(frameMs, FRAME_STEP_CAP_MS);
		const lead = 10 * step; // ten frames to fade in and mount
		const worst = Math.max(
			...lengths.map((length) => lead + length + step - presentationGuardMs(length)),
		);
		check(`every length finishes inside its guard at ${Math.round(frameMs)} ms frames`, () =>
			assert.ok(worst < 0, `over by ${worst} ms`),
		);
	}
	check('an unknown or invalid length is guarded as zero length', () => {
		assert.equal(presentationGuardMs(undefined), presentationGuardMs(0));
		assert.equal(presentationGuardMs(Number.NaN), presentationGuardMs(0));
		assert.equal(presentationGuardMs(-5), presentationGuardMs(0));
	});
}

console.log('3. a wait that ends in time is never touched');
{
	reset();
	let runaway = 0;
	const guard = guardPresentationWait(presentationGuardMs(1000), () => (runaway += 1));
	await frames(60, 16);
	guard.settled();
	const before = requested;
	await frames(600, 16);
	check('the guard did not fire', () => assert.equal(runaway, 0));
	check('it asked for no frame after the wait ended', () => assert.equal(requested, before + 0));
}

console.log('4. a wait that cannot end is ended once, after its guard');
{
	reset();
	let runaway = 0;
	const cap = presentationGuardMs(1000); // 3250
	const guard = guardPresentationWait(cap, () => (runaway += 1));
	await frame(10);
	await frames(324, 10); // 3240 ms drawn
	check('not before the guard', () => assert.equal(runaway, 0));
	await frames(2, 10);
	check('once it has passed', () => assert.equal(runaway, 1));
	await frames(600, 10);
	guard.settled();
	check('and only once', () => assert.equal(runaway, 1));
}

console.log('5. a length known only later starts its guard from then');
{
	reset();
	let runaway = 0;
	let clipMs: number | undefined;
	let measuredAt: number | undefined;
	// The budget `Transition.svelte` passes: 2000 ms while nothing can play, then the clip's own.
	guardPresentationWait(
		(elapsed) => {
			if (clipMs === undefined) return measuredAt === undefined ? 2000 : 0;
			measuredAt ??= elapsed;
			return measuredAt + presentationGuardMs(clipMs);
		},
		() => (runaway += 1),
	);
	await frame(10);
	await frames(150, 10); // 1500 ms with no skeleton
	clipMs = 4000; // it arrives: the clip may now play for 4 s
	await frames(100 + 400, 10); // 5000 ms more, past the clip's end
	check('a clip that started late is not cut off', () => assert.equal(runaway, 0));
	await frames(250, 10); // past 1500 + 4000 * 1.25 + 2000
	check('and is still guarded', () => assert.equal(runaway, 1));
}
{
	reset();
	let runaway = 0;
	guardPresentationWait(
		() => 2000,
		() => (runaway += 1),
	);
	await frame(10);
	await frames(199, 10);
	check('a skeleton that never arrives holds the round for 2000 ms of frames', () =>
		assert.equal(runaway, 0),
	);
	await frames(2, 10);
	check('and no longer', () => assert.equal(runaway, 1));
}

console.log('the three waits go through the guard');
{
	const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
	const source = (path: string) => readFileSync(join(root, path), 'utf8');
	const guarded: [string, string, RegExp][] = [
		[
			'the win count-up',
			'apps/lines/src/components/WinGate.svelte',
			/winUpdate: async[\s\S]*?guardPresentationWait\(presentationGuardMs\(presentDuration\)[\s\S]*?await concludedWait;/,
		],
		[
			'the free-spin outro count-up',
			'apps/lines/src/components/FreeSpinOutroDriver.svelte',
			/freeSpinOutroCountUp: async[\s\S]*?guardPresentationWait\(presentationGuardMs\(presentDuration\)[\s\S]*?await released;/,
		],
		[
			'the transition wipe',
			'packages/engine-game/src/components/Transition.svelte',
			/transition: async[\s\S]*?guardPresentationWait\([\s\S]*?presentationGuardMs\(ms\)[\s\S]*?await played;/,
		],
	];
	for (const [label, path, shape] of guarded) {
		check(`${label} is guarded (${path})`, () => assert.match(source(path), shape));
	}
	for (const path of [
		'apps/lines/src/components/WinGate.svelte',
		'apps/lines/src/components/FreeSpinOutroDriver.svelte',
	]) {
		check(`${path} ends its guard when the count lands`, () =>
			assert.match(
				source(path),
				/await startCountUp\(\);[\s\S]{0,200}?countUpGuard\?\.settled\(\);/,
			),
		);
	}
}

console.log(`\n${checks - failures}/${checks} checks passed`);
if (failures) process.exit(1);
