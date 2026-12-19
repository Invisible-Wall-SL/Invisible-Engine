/**
 * The round watchdog (stability audit R7): the narrow definition of a stuck round.
 *
 *   node --experimental-strip-types --import ./scripts/ts-loader.mjs packages/utils-shared/roundWatchdog.fixture.mts
 *
 * SIX claims:
 *
 *  1. A STEP THAT STOPS MOVING IS REPORTED ONCE, after the limit of presented time and not before,
 *     with the step it stopped on.
 *  2. A ROUND THAT KEEPS STEPPING IS NEVER REPORTED, however long it runs.
 *  3. TIME THE PLAYER OWNS IS NOT COUNTED: a wait on the player holds the count at zero, and it
 *     starts from zero when the wait ends.
 *  4. A HIDDEN TAB IS NOT COUNTED: wall time without frames moves nothing, and a long frame counts
 *     as one capped step.
 *  5. A ROUND NOBODY BEATS IS NEVER JUDGED, and a beat outside a round is a no-op.
 *  6. A WATCH THAT ENDED STAYS QUIET and asks for no more frames; a new round starts clean.
 *
 * And the two call sites are wired (read from source).
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { FRAME_STEP_CAP_MS } from './frameWait.ts';
import { ROUND_STEP_LIMIT_MS, roundBeat, watchRound, type StuckRound } from './roundWatchdog.ts';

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
const raf = (callback: (time: number) => void) => {
	requested += 1;
	frameQueue.push(callback);
	return requested;
};
globalThis.requestAnimationFrame = raf;
const settle = async () => {
	for (let i = 0; i < 10; i++) await Promise.resolve();
};
const frame = async (ms: number) => {
	frameTime += ms;
	const callbacks = frameQueue;
	frameQueue = [];
	for (const callback of callbacks) callback(frameTime);
	await settle();
};
/** Draw `ms` of presented time in capped frames. */
const present = async (ms: number) => {
	for (let drawn = 0; drawn < ms; drawn += FRAME_STEP_CAP_MS) await frame(FRAME_STEP_CAP_MS);
};

const LIMIT = 10_000;
const round = (waiting: () => boolean = () => false) => {
	frameQueue = [];
	const stuck: StuckRound[] = [];
	const end = watchRound({
		isWaitingOnPlayer: waiting,
		onStuck: (report) => stuck.push(report),
		limitMs: LIMIT,
	});
	return { stuck, end };
};

console.log('1. a step that stops moving is reported once');
{
	const { stuck, end } = round();
	await frame(16);
	roundBeat('reveal');
	await present(LIMIT - 200);
	check('not before the limit', () => assert.equal(stuck.length, 0));
	await present(400);
	check('after the limit', () => assert.equal(stuck.length, 1));
	check('with the step it stopped on', () => assert.equal(stuck[0].step, 'reveal'));
	check('and how long it had been open', () =>
		assert.ok(stuck[0].quietMs >= LIMIT && stuck[0].quietMs < LIMIT + 2 * FRAME_STEP_CAP_MS),
	);
	const asked = requested;
	await present(3 * LIMIT);
	check('once only', () => assert.equal(stuck.length, 1));
	check('and it stops asking for frames', () => assert.equal(requested, asked));
	end();
}

console.log('2. a round that keeps stepping is never reported');
{
	const { stuck, end } = round();
	await frame(16);
	for (let spin = 0; spin < 40; spin++) {
		roundBeat(spin % 2 ? 'reveal' : 'updateFreeSpin');
		await present(LIMIT - 500);
	}
	check('forty steps, each just under the limit', () => assert.equal(stuck.length, 0));
	await present(1000);
	check('the last one, left open, is the one reported', () => {
		assert.equal(stuck.length, 1);
		assert.equal(stuck[0].step, 'reveal');
	});
	end();
}

console.log('3. time the player owns is not counted');
{
	let waiting = false;
	const { stuck, end } = round(() => waiting);
	await frame(16);
	roundBeat('freeSpinEnd');
	await present(LIMIT - 1000);
	waiting = true;
	await present(5 * LIMIT);
	check('a tap the player has not given is not a stuck round', () => assert.equal(stuck.length, 0));
	waiting = false;
	await present(LIMIT - 1000);
	check('the count starts from zero after it, not from where it was', () =>
		assert.equal(stuck.length, 0),
	);
	await present(1500);
	check('and a step that then stops moving is still reported', () => assert.equal(stuck.length, 1));
	end();
}

console.log('4. a hidden tab is not counted');
{
	const { stuck, end } = round();
	await frame(16);
	roundBeat('reveal');
	await new Promise((resolve) => setTimeout(resolve, 60)); // wall time, no frames
	await settle();
	await frame(60 * 60_000); // an hour hidden, then one frame
	check('an hour without frames counts as one capped step', () => assert.equal(stuck.length, 0));
	await present(LIMIT - 1000);
	check('and the limit is still measured in drawn frames', () => assert.equal(stuck.length, 0));
	end();
}

console.log('5. a round nobody beats is never judged');
{
	const { stuck, end } = round();
	await present(4 * LIMIT);
	check('no step reported, no stuck round', () => assert.equal(stuck.length, 0));
	end();
	roundBeat('reveal');
	await present(2 * LIMIT);
	check('a beat outside a round is a no-op', () => assert.equal(stuck.length, 0));
}
{
	delete (globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame;
	const stuck: StuckRound[] = [];
	const end = watchRound({
		isWaitingOnPlayer: () => false,
		onStuck: (r) => stuck.push(r),
		limitMs: 5,
	});
	roundBeat('reveal');
	await new Promise((resolve) => setTimeout(resolve, 40));
	check('with no frames to count there is no watch (never a wall-clock timer)', () =>
		assert.equal(stuck.length, 0),
	);
	end();
	globalThis.requestAnimationFrame = raf;
}

console.log('6. a watch that ended stays quiet');
{
	const { stuck, end } = round();
	await frame(16);
	roundBeat('reveal');
	await present(LIMIT / 2);
	end();
	const asked = requested;
	await present(3 * LIMIT);
	check('no report after the round ended', () => assert.equal(stuck.length, 0));
	check('and no more frames asked for', () => assert.equal(requested, asked));

	const next = round();
	await frame(16);
	roundBeat('reveal');
	await present(LIMIT - 500);
	check('the next round starts from zero', () => assert.equal(next.stuck.length, 0));
	const stale = round(); // a watch replaced without being ended: the older one must not fire
	await frame(16);
	await present(2 * LIMIT);
	check('a replaced watch does not fire', () => assert.equal(next.stuck.length, 0));
	stale.end();
	next.end();
}

console.log('the limit and the call sites');
{
	check('the limit is far above the longest guarded count-up (32 s, guard 42 s)', () =>
		assert.ok(ROUND_STEP_LIMIT_MS >= 4 * 42_000),
	);
	const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
	const source = (path: string) => readFileSync(join(root, path), 'utf8');
	check('every book event the shared player steps to is a beat', () =>
		assert.match(
			source('packages/engine-game/src/game/playBook.ts'),
			/await sequence\(bookEvents, async \(bookEvent\) => \{\s*(\/\/[^\n]*\n\s*)*roundBeat\(bookEvent\.type\);/,
		),
	);
	const machines = source('packages/utils-xstate/src/createPrimaryMachines.ts');
	check('the round machine watches the presentation and ends the watch in a finally', () =>
		assert.match(
			machines,
			/const endWatch = watchRound\([\s\S]{0,200}?try \{\s*await guarded\(\(\) => onPlayGame\(bet\)\);\s*\} finally \{\s*endWatch\(\);/,
		),
	);
	check('the wait for an interactive round is outside the watch', () =>
		assert.ok(
			machines.indexOf('endWatch();') < machines.indexOf('guarded(() => onInteractiveRound(bet))'),
		),
	);
}

console.log(`\n${checks - failures}/${checks} checks passed`);
if (failures) process.exit(1);
