/**
 * Offline fixture for the render quality gate (`qualityGate.ts`) — run with:
 *   pnpm check:all --only qualityGate
 *
 * Pins: a slot game (any game that is not a play field) gets its own gate back, the same functions,
 * so it measures on `isPlaying` and switches on its quiet exactly as before, and never reads the
 * arcade clock; an arcade game measures while its play field ticks, not in the settling time after
 * a level mounts nor once the field stopped ticking; it is quiet (a step up may land) exactly when
 * it does not measure, while a step down may land at once, mid-level too (`downAnytime`), which a
 * slot gate never says. And, on the real ladder under the arcade gate: a slow verdict mid-level
 * steps down without waiting for quiet, while a step up waits for the level to stop.
 */

import {
	ARCADE_SETTLE_MS,
	FIELD_STALE_MS,
	lastFieldTick,
	noteFieldTick,
	qualityGate,
	type FieldClock,
} from './qualityGate.ts';
import {
	QUALITY_RULES,
	createRenderQualityController,
	qualityLadder,
} from '../../../../packages/pixi-svelte/src/lib/renderQuality.ts';

let failures = 0;
const check = (label: string, ok: boolean, detail = ''): void => {
	if (ok) console.log(`  ok  ${label}`);
	else {
		failures += 1;
		console.log(`  FAIL ${label}${detail ? `\n       ${detail}` : ''}`);
	}
};

// A slot machine as Game.svelte reads it: playing or idle.
let playing = false;
const slot = { measuring: () => playing, quiet: () => !playing };
let clockReads = 0;
let clock: FieldClock = { now: 0 };
const readClock = () => {
	clockReads += 1;
	return clock;
};

console.log('a slot game keeps its gate');
const slotGate = qualityGate(false, slot, readClock);
check('the same measuring', slotGate.measuring === slot.measuring);
check('the same quiet', slotGate.quiet === slot.quiet);
check('no step down mid-round: every switch waits for quiet', slotGate.downAnytime === undefined);
check('idle: not measured, quiet', !slotGate.measuring() && slotGate.quiet());
playing = true;
check('a round plays: measured, not quiet', slotGate.measuring() && !slotGate.quiet());
clock = { now: 10_000, tickedAt: 9_990 };
check('a ticking field elsewhere changes nothing', slotGate.measuring());
check('the arcade clock is never read', clockReads === 0);

console.log('an arcade game measures its play');
playing = false;
const arcadeGate = qualityGate(true, slot, readClock);
const at = (c: FieldClock) => {
	clock = c;
	return { measuring: arcadeGate.measuring(), quiet: arcadeGate.quiet() };
};
const both = (g: { measuring: boolean; quiet: boolean }, measuring: boolean) =>
	g.measuring === measuring && g.quiet === !measuring;
check(
	'the machine idle does not matter',
	clockReads === 0 && arcadeGate.measuring !== slot.measuring,
);
check('no field tick yet: quiet', both(at({ now: 5_000 }), false));
check('the field ticks: measured', both(at({ now: 5_000, tickedAt: 4_984 }), true));
check(
	'the field ticked long ago: quiet',
	both(at({ now: 5_000, tickedAt: 5_000 - FIELD_STALE_MS }), false),
);
check(
	'a level just mounted: settling, quiet',
	both(at({ now: 5_000, tickedAt: 4_990, mountedAt: 5_000 - ARCADE_SETTLE_MS + 1 }), false),
);
check(
	'past the settling time: measured',
	both(at({ now: 5_000, tickedAt: 4_990, mountedAt: 5_000 - ARCADE_SETTLE_MS }), true),
);
check(
	'a long session (mount long ago): measured',
	both(at({ now: 600_000, tickedAt: 599_984, mountedAt: 1_000 }), true),
);
check('the clock was read', clockReads > 0);
check(
	'quiet (a step up may land) exactly when not measured; a step down may land at once',
	arcadeGate.downAnytime === true,
);

console.log('the field tick note');
check('nothing noted at start', lastFieldTick() === undefined);
noteFieldTick(1234);
check('the last tick is kept', lastFieldTick() === 1234);
const live = qualityGate(true, slot, () => ({ now: 1250, tickedAt: lastFieldTick() }));
check('a noted tick is play', live.measuring() && !live.quiet());

console.log('the ladder under the arcade gate');
{
	// A level being played for minutes: measured, never quiet; 36 of every 120 frames late at the
	// top level, none below it, so the ladder steps down and later wants to step back up.
	const gate = qualityGate(true, slot, () => ({ now: 600_000, tickedAt: 599_990, mountedAt: 0 }));
	const controller = createRenderQualityController(
		qualityLadder(3, { msaa: true, msaaSwitchable: true }),
		{ secondChance: true },
	);
	let level = 0;
	let frames = 0;
	const switchedAt: number[] = [];
	const feed = (count: number, state: () => { measuring: boolean; quiet: boolean }) => {
		for (let i = 0; i < count; i++) {
			frames += 1;
			const late = level === 0 && frames % 10 < 3;
			const next = controller.frame(late ? 33.3 : 16.7, {
				...state(),
				visible: true,
				downAnytime: gate.downAnytime,
			});
			if (next) {
				level = controller.snapshot().level.index;
				switchedAt.push(frames);
			}
		}
	};
	const playing = () => ({ measuring: gate.measuring(), quiet: gate.quiet() });
	feed(2 * QUALITY_RULES.windowFrames, playing);
	check(
		'two slow windows mid-level step down on the frame that decides, not held for quiet',
		level === 1 && switchedAt[0] === 2 * QUALITY_RULES.windowFrames,
		JSON.stringify(controller.snapshot().history),
	);
	feed(45 * QUALITY_RULES.windowFrames, playing);
	check(
		'a step up (headroom) is held while the level plays',
		level === 1 && controller.snapshot().history.length === 1,
		JSON.stringify(controller.snapshot().history),
	);
	const stopped = () => ({ measuring: false, quiet: true });
	feed(QUALITY_RULES.quietFrames, stopped);
	const up = controller.snapshot().history[1];
	check(
		'and lands once the level stops',
		level === 0 && up?.reason === 'headroom',
		JSON.stringify(controller.snapshot().history),
	);
}

if (failures) throw new Error(`qualityGate.fixture: ${failures} check(s) failed`);
console.log('\nqualityGate.fixture: all ok');
