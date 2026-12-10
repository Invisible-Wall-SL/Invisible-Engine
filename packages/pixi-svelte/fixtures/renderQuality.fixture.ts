/**
 * Offline fixture for the render-quality controller (`renderQuality.ts`) — run with:
 *   node --experimental-strip-types packages/pixi-svelte/fixtures/renderQuality.fixture.ts
 *
 * Pins, on simulated frame feeds: the ladder each pixel ratio gets (never below 1, duplicates
 * dropped, the MSAA step only where it can switch, the effects step last and only there); steady
 * 60 Hz and 120 Hz mixed 8.3/16.7 ms frames stay at the top; idle, hidden and settling frames never
 * count, nor intervals over 250 ms; the 21 ms and 10% boundaries; two slow windows step down, only
 * after 20 quiet frames in a row (which may be measured frames too: autoplay's stopped reels), or,
 * where the frame allows it (a play field, `downAnytime`), a step down at once while a step up and
 * the revert of a step down still wait for quiet, and without it nothing lands mid-play; a
 * trial that helps (half the slow share, or a mean frame interval 20% shorter) keeps its level, one
 * that does not (dipping under 10% is not enough) reverts, each verdict kept for the readout; the
 * second chance after it (four slow windows, then a walk from past the level that did not help,
 * one level at a time, kept at the first level that helps, back to its start and stopped when none
 * does, each stepped-on level so marked): a device just over the line keeps its effects, one slow
 * at every resolution reaches the effects level even after earlier spells spent the switches (two
 * are held for it), and 15 windows under 1% slow give a waiting second chance back; a browser's
 * 30 fps rhythm never adapts (Low Power Mode caps idle frames too) while rounds at 30 on a device
 * that idles at 60, a device slower than 30 (an iPhone 13 Pro at 14 fps) or a jittery 25–45 ms one
 * do; the floor holds; a step up after 30 good windows is a trial that backs off, retried after
 * twice the wait at most twice (never without the second chance); after the second chance a step
 * that does not help goes straight to the effects level; the switch budget (12, one back after 150
 * windows with no switch) spent by a busy spell, the step up waiting and climbing on the refill;
 * every step judged, on a spent budget too (the review's mild and mali2 sessions); and, over
 * seeded random sessions (50, or `--fuzz=<n>` after the file name), a device slow at every level
 * but the effects one always ends there, and never sits above it with no way down. And the
 * effects wiring of
 * `installRenderQuality` on a stand-in app: the effects are lowered and given back only on a
 * change (down to the last level, up from it, down again), and its teardown gives them back. The
 * back buffer's MSAA switch never destroys a texture the present still samples: the one it retires
 * goes once the next present samples the new one, at once when the present never sampled it, and
 * every one on release.
 */

import {
	LOW_EFFECTS_PARTICLES,
	QUALITY_RULES as RULES,
	configureRenderQuality,
	createRenderQualityController,
	backBufferMsaaOf,
	installRenderQuality,
	qualityLadder,
	renderQualitySnapshot,
	type QualityFrame,
	type QualityLevel,
	type RenderQualityController,
} from '../src/lib/renderQuality.ts';

let failures = 0;
const check = (label: string, ok: boolean, detail = ''): void => {
	if (ok) console.log(`  ok  ${label}`);
	else {
		failures += 1;
		console.log(`  FAIL ${label}${detail ? `\n       ${detail}` : ''}`);
	}
};

/** Seeded random sessions per property, 50 by default: `--fuzz=300` for the full count. */
const FUZZ = Number(
	(globalThis as { process?: { argv: string[] } }).process?.argv
		.find((arg) => arg.startsWith('--fuzz='))
		?.slice('--fuzz='.length) ?? 50,
);
const PLAYING: QualityFrame = { measuring: true, quiet: false, visible: true };
const IDLE: QualityFrame = { measuring: false, quiet: true, visible: true };
const LOADING: QualityFrame = { measuring: false, quiet: false, visible: true };
const HIDDEN: QualityFrame = { measuring: true, quiet: false, visible: false };
/** A play field's level being played: measured, never quiet, a step down may land at once. */
const FIELD: QualityFrame = { measuring: true, quiet: false, visible: true, downAnytime: true };
const FRAME_60 = 16.7;
const SLOW_MS = 33.3;
const SPIN_FRAMES = 150;
const BETWEEN_SPINS = 40;

const show = (ladder: readonly QualityLevel[]) =>
	ladder.map((l) => `${l.resolution}${l.msaa ? 'm' : ''}${l.postFx ? '' : '-fx'}`).join(' ');
const PHONE = qualityLadder(3, { msaa: true, msaaSwitchable: true });

/**
 * Switches after which a controller with the second chance sat above the effects level, not
 * stopped, with fewer than 2 switches left for a judged trip there (every sim below records them).
 */
const lapses: string[] = [];
const noteLapse = (controller: RenderQualityController, last: number) => {
	const snap = controller.snapshot();
	if (snap.level.index < last && !snap.downStopped && (snap.budget?.left ?? 0) < 2)
		lapses.push(snap.history.map((s) => `${s.from}->${s.to} ${s.reason}`).join(', '));
};

/**
 * A device under the controller. `slowAt(level)` is how many of every 120 measured frames run late
 * at that level, spread evenly, so any 120 frames in a row hold exactly that many.
 */
function device(ladder: readonly QualityLevel[] = PHONE, secondChance = true) {
	const controller = createRenderQualityController(ladder, { secondChance });
	let measured = 0;
	// The level as `frame()` hands it back, so a feed reads no snapshot per frame.
	let current = 0;
	const sim = {
		controller,
		frames: 0,
		switchedAt: [] as number[],
		level: () => current,
		history: () => controller.snapshot().history,
		feed(intervalMs: number, state: QualityFrame) {
			sim.frames++;
			const next = controller.frame(intervalMs, state);
			if (next) {
				sim.switchedAt.push(sim.frames);
				current = ladder.indexOf(next);
				if (current !== controller.snapshot().level.index)
					throw new Error('returned level is not the current one');
				if (secondChance) noteLapse(controller, ladder.length - 1);
			}
		},
		play(
			frames: number,
			slowAt: (level: number) => number,
			slowMs = SLOW_MS,
			state: QualityFrame = PLAYING,
		) {
			for (let i = 0; i < frames; i++) {
				const n = slowAt(sim.level());
				const late =
					Math.floor(((measured + 1) * n) / RULES.windowFrames) >
					Math.floor((measured * n) / RULES.windowFrames);
				measured++;
				sim.feed(late ? slowMs : FRAME_60, state);
			}
		},
		/** `frames` measured frames whose intervals `intervalAt(level, k)` gives. */
		run(frames: number, intervalAt: (level: number, k: number) => number) {
			for (let i = 0; i < frames; i++) sim.feed(intervalAt(sim.level(), measured++), PLAYING);
		},
		idle(frames: number, intervalMs = FRAME_60) {
			for (let i = 0; i < frames; i++) sim.feed(intervalMs, IDLE);
		},
		spins(
			count: number,
			intervalAt: (level: number, k: number) => number,
			idleMs: number = FRAME_60,
		) {
			for (let i = 0; i < count; i++) {
				sim.run(SPIN_FRAMES, intervalAt);
				sim.idle(BETWEEN_SPINS, idleMs);
			}
		},
		rounds(count: number, slowAt: (level: number) => number, slowMs = SLOW_MS) {
			for (let i = 0; i < count; i++) {
				sim.play(SPIN_FRAMES, slowAt, slowMs);
				sim.idle(BETWEEN_SPINS);
			}
		},
	};
	return sim;
}

const at =
	(...perLevel: number[]) =>
	(level: number) =>
		perLevel[Math.min(level, perLevel.length - 1)];
const trail = (sim: ReturnType<typeof device>) =>
	sim
		.history()
		.map((s) => `${s.from}->${s.to} ${s.reason} ${s.slowShare}`)
		.join(', ');

console.log('ladder');
check(
	'DPR 3: 2, 1.75, 1.5, 1.5 without MSAA, 1.25, 1, 1 with the effects lowered',
	show(PHONE) === '2m 1.75m 1.5m 1.5 1.25 1 1-fx',
	show(PHONE),
);
const ladderOf = (dpr: number, msaa = true, msaaSwitchable = true) =>
	show(qualityLadder(dpr, { msaa, msaaSwitchable }));
check('DPR 2: the same seven', ladderOf(2) === '2m 1.75m 1.5m 1.5 1.25 1 1-fx', ladderOf(2));
check('DPR 1.75: six', ladderOf(1.75) === '1.75m 1.5m 1.5 1.25 1 1-fx', ladderOf(1.75));
check('DPR 1.5: five', ladderOf(1.5) === '1.5m 1.5 1.25 1 1-fx', ladderOf(1.5));
check('DPR 1.25: four', ladderOf(1.25) === '1.25m 1.25 1 1-fx', ladderOf(1.25));
check('DPR 1: MSAA, then the effects', ladderOf(1) === '1m 1 1-fx', ladderOf(1));
check('DPR 0.75 never goes below 1', ladderOf(0.75) === '1m 1 1-fx', ladderOf(0.75));
check('an unreadable DPR counts as 1', ladderOf(Number.NaN) === '1m 1 1-fx', ladderOf(Number.NaN));
check(
	'no back-buffer MSAA switch: resolution and effects steps only',
	ladderOf(3, true, false) === '2m 1.75m 1.5m 1.25m 1m 1m-fx',
	ladderOf(3, true, false),
);
check(
	'MSAA off from the start (?aa=0)',
	ladderOf(3, false) === '2 1.75 1.5 1.25 1 1-fx',
	ladderOf(3, false),
);
check(
	'DPR 1 with nothing to switch: the effects step only',
	ladderOf(1, true, false) === '1m 1m-fx',
	ladderOf(1, true, false),
);
check(
	'only the last level lowers the effects, to a particle cap of 0.5',
	[0.75, 1, 1.5, 2, 3].every((dpr) =>
		[true, false].every((msaaSwitchable) => {
			const ladder = qualityLadder(dpr, { msaa: true, msaaSwitchable });
			return ladder.every((l, i) =>
				i === ladder.length - 1
					? !l.postFx && l.particleCap === LOW_EFFECTS_PARTICLES && l.resolution === 1
					: l.postFx && l.particleCap === 1,
			);
		}),
	),
);
check('the effects level caps particles at 0.5', LOW_EFFECTS_PARTICLES === 0.5);
check(
	'no level below resolution 1, ever',
	[0.5, 1, 1.25, 1.5, 2, 2.625, 3, 4].every((dpr) =>
		qualityLadder(dpr, { msaa: true, msaaSwitchable: true }).every((l) => l.resolution >= 1),
	),
);

console.log('\nkeeping up');
{
	const sim = device();
	for (let i = 0; i < 60; i++) {
		for (let f = 0; f < SPIN_FRAMES; f++) sim.feed(f % 2 ? 16.2 : 17.2, PLAYING);
		sim.idle(BETWEEN_SPINS);
	}
	check('steady 60 Hz stays at the top', sim.history().length === 0, trail(sim));
}
{
	const sim = device();
	const pattern = [8.3, 16.7, 8.3, 8.3, 16.7, 16.7, 8.4];
	for (let i = 0; i < 60; i++) {
		for (let f = 0; f < SPIN_FRAMES; f++) sim.feed(pattern[f % pattern.length], PLAYING);
		sim.idle(BETWEEN_SPINS);
	}
	check('120 Hz mixed 8.3/16.7 ms stays at the top', sim.history().length === 0, trail(sim));
}
{
	const sim = device();
	sim.rounds(60, at(12));
	check('12 late frames in 120 (10%) is not slow', sim.history().length === 0, trail(sim));
	const over = device();
	over.rounds(2, at(13));
	check('13 in 120 is slow', over.history()[0]?.reason === 'slow', trail(over));
}
{
	const sim = device();
	for (let i = 0; i < 60; i++) {
		for (let f = 0; f < SPIN_FRAMES; f++) sim.feed(21, PLAYING);
		sim.idle(BETWEEN_SPINS);
	}
	check('a 21 ms frame is not slow', sim.history().length === 0, trail(sim));
	const over = device();
	for (let i = 0; i < 2; i++) {
		for (let f = 0; f < SPIN_FRAMES; f++) over.feed(21.5, PLAYING);
		over.idle(BETWEEN_SPINS);
	}
	check('a 21.5 ms frame is', over.history()[0]?.reason === 'slow', trail(over));
}

console.log('\nwhat never counts');
{
	const sim = device();
	sim.idle(5000, 40);
	for (let i = 0; i < 2000; i++) sim.feed(40, LOADING);
	sim.rounds(10, at(0));
	sim.idle(200);
	check('slow idle and loading frames never count', sim.history().length === 0, trail(sim));
}
{
	const sim = device();
	for (let i = 0; i < 2000; i++) sim.feed(40, HIDDEN);
	sim.idle(200);
	check('a hidden page never counts', sim.history().length === 0, trail(sim));
}
{
	const sim = device();
	for (let i = 0; i < 60; i++) {
		for (let f = 0; f < SPIN_FRAMES; f++) sim.feed(f % 4 === 0 ? 400 : FRAME_60, PLAYING);
		sim.idle(BETWEEN_SPINS);
	}
	check('intervals over 250 ms are not frames', sim.history().length === 0, trail(sim));
}

console.log('\n30 fps cap or a slow device');
const cycle = (values: number[]) => (_level: number, k: number) => values[k % values.length];
/** An iPhone 13 Pro spinning at 14 fps (2026-11-09): ~71 ms frames with jitter. */
const IPHONE_14FPS = [60, 85, 66, 75, 71, 92, 58, 64];
{
	const sim = device();
	// Low Power Mode caps every frame, idle ones too.
	sim.idle(BETWEEN_SPINS, 33.3);
	sim.spins(80, cycle([33.3, 33.4, 33.2, 33.3, 33.3, 33.4, 33.3, 33.2, 33.3, 66.7]), 33.3);
	check(
		'a steady 33.3 ms Low Power Mode rhythm is ignored',
		sim.history().length === 0,
		trail(sim),
	);
}
{
	const sim = device();
	sim.idle(BETWEEN_SPINS);
	sim.spins(2, cycle([33.3, 33.4, 33.2, 33.3, 33.3, 33.4, 33.3, 33.2, 33.3, 66.7]));
	check(
		'rounds at a steady 30 fps on a device that idles at 60 are judged and step down',
		sim.history()[0]?.reason === 'slow' && sim.level() === 1,
		trail(sim),
	);
}
{
	const sim = device();
	sim.idle(BETWEEN_SPINS);
	sim.idle(Math.ceil(RULES.uncappedMemoryMs / 33.3) + 1, 33.3);
	sim.spins(4, cycle([33.3, 33.4, 33.2, 33.3, 33.3, 33.4, 33.3, 33.2, 33.3, 66.7]), 33.3);
	check(
		'a cap that starts mid-session is ignored once no fast frame came for 30 s',
		sim.history().length === 0,
		trail(sim),
	);
}
{
	const sim = device();
	sim.spins(2, cycle(IPHONE_14FPS));
	check(
		'14 fps with jitter (no frame under 28 ms) is judged and steps down',
		sim.history()[0]?.reason === 'slow' && sim.level() === 1,
		trail(sim),
	);
}
{
	const sim = device();
	sim.spins(2, cycle([25, 30, 35, 40, 45, 27, 33, 38, 43, 29]));
	check(
		'a jittery 25–45 ms window is judged and steps down',
		sim.history()[0]?.reason === 'slow',
		trail(sim),
	);
}
{
	const sim = device();
	sim.controller.visibilityChanged();
	sim.play(2 * RULES.windowFrames + RULES.settleFrames - 1, at(36));
	sim.idle(BETWEEN_SPINS);
	const before = sim.history().length;
	sim.play(1, at(36));
	sim.idle(BETWEEN_SPINS);
	check(
		'the 30 frames after the page is shown are not counted',
		before === 0 && sim.history().length === 1,
		`${before} then ${sim.history().length}`,
	);
}

console.log('\nstepping down');
{
	const sim = device();
	sim.play(2 * RULES.windowFrames, at(36));
	sim.play(600, at(36));
	const mid = sim.history().length;
	for (let i = 0; i < 300; i++) sim.feed(FRAME_60, LOADING);
	sim.idle(19);
	sim.feed(FRAME_60, LOADING);
	const interrupted = sim.history().length;
	const before = sim.frames;
	sim.idle(30);
	check('two slow windows decide, but nothing switches mid-round', mid === 0);
	check('nor in a quiet run cut short', interrupted === 0);
	check(
		'the switch lands on the 20th quiet frame in a row',
		sim.switchedAt[0] === before + RULES.quietFrames,
		`at ${sim.switchedAt[0] - before}`,
	);
	const first = sim.history()[0];
	check(
		'one level down, for being slow, on the windows it saw',
		sim.level() === 1 && first?.reason === 'slow' && first.slowShare === 0.3,
		trail(sim),
	);
}
{
	const sim = device();
	sim.play(2 * RULES.windowFrames - 1, at(36));
	sim.idle(200);
	check('one window short of two decides nothing', sim.history().length === 0);
}
{
	const sim = device();
	sim.rounds(40, at(36, 6));
	const trials = sim.controller.snapshot().trials;
	check(
		'a trial that helps keeps its level',
		sim.level() === 1 && sim.history().length === 1,
		trail(sim),
	);
	check(
		'and its verdict is in the readout as kept',
		trials.length === 1 && trials[0].kept && trials[0].after.slowShare === 0.05,
		JSON.stringify(trials),
	);
}
{
	const sim = device();
	// The Nothing Phone (1), 2026-11-10: 13% slow at 17.8 ms; at 1.75 a trial can dip under 10%
	// by chance while the frames are no shorter.
	sim.rounds(40, at(18, 11));
	const trials = sim.controller.snapshot().trials;
	check(
		'a trial that only dips under 10% (15% → 9%, frames 5% shorter) reverts',
		sim.level() === 0 && sim.history()[1]?.reason === 'no gain',
		trail(sim),
	);
	check(
		'and its verdict is in the readout with both measures',
		// The first step's trial, then one per level of the walk: L2 to L6, the last one reverted.
		trials.length === 6 &&
			trials.slice(1, -1).every((t) => !t.kept && t.steppedOn) &&
			!trials[5].steppedOn &&
			!trials[0].steppedOn &&
			!trials[0].kept &&
			!trials[0].up &&
			trials[0].level === 1 &&
			trials[0].before.slowShare === 0.15 &&
			trials[0].after.slowShare === 0.09,
		JSON.stringify(trials),
	);
}
{
	const sim = device();
	sim.rounds(80, at(36));
	const steps = sim.history();
	check(
		'a trial that does not help reverts',
		steps[1]?.reason === 'no gain' && steps[1].to === 0,
		trail(sim),
	);
	check(
		'then the second chance walks down the ladder, and when no level helps, back to the top, ' +
			'and stepping down stops for the session',
		trail(sim) ===
			'0->1 slow 0.3, 1->0 no gain 0.3, 0->2 second chance 0.3, 2->3 second chance 0.3, ' +
				'3->4 second chance 0.3, 4->5 second chance 0.3, 5->6 second chance 0.3, ' +
				'6->0 no gain 0.3' &&
			sim.level() === 0 &&
			sim.controller.snapshot().downStopped &&
			sim.controller.snapshot().secondChance === 'taken',
		trail(sim),
	);
}

console.log('\nthe second chance');
{
	// `engine-3d` walks its own ladder with this controller, without the second chance.
	const sim = device(PHONE, false);
	sim.rounds(80, at(36));
	check(
		'without the option a step down that does not help stops, as before',
		trail(sim) === '0->1 slow 0.3, 1->0 no gain 0.3' &&
			sim.controller.snapshot().downStopped &&
			sim.controller.snapshot().secondChance === undefined,
		trail(sim),
	);
	const hot = at(36, 0);
	const capped = device(PHONE, false);
	for (let i = 0; i < 2 * RULES.switchBurst; i++)
		capped.rounds(i % 2 ? 40 : 6, i % 2 ? at(0) : hot);
	check(
		`and switches at most ${RULES.switchBurstSingleTry} times`,
		capped.history().length === RULES.switchBurstSingleTry - 1,
		trail(capped),
	);
}
{
	// Idle stretches longer than the settle, so every played frame counts and windows line up.
	const hot = at(36);
	const pause = RULES.quietFrames + RULES.settleFrames;
	const sim = device();
	sim.play(RULES.slowWindows * RULES.windowFrames, hot);
	sim.idle(pause);
	sim.play(RULES.trialWindows * RULES.windowFrames, hot);
	sim.idle(pause);
	const reverted = trail(sim);
	const waiting = sim.controller.snapshot();
	sim.play((RULES.retrySlowWindows - 1) * RULES.windowFrames, hot);
	sim.idle(pause);
	const short = sim.history().length;
	sim.play(RULES.windowFrames, hot);
	sim.idle(pause);
	check(
		'a step down that did not help leaves the second chance waiting, not a stop',
		reverted === '0->1 slow 0.3, 1->0 no gain 0.3' &&
			waiting.secondChance === 'waiting' &&
			!waiting.downStopped,
		`${reverted} ${waiting.secondChance}`,
	);
	check(
		'three slow windows after the revert are not enough (twice what a first step needs)',
		short === 2,
		trail(sim),
	);
	check(
		'the fourth steps past the level that did not help, keeping the effects (2 is not 1)',
		sim.history()[2]?.reason === 'second chance' &&
			sim.history()[2].from === 0 &&
			sim.history()[2].to === 2 &&
			sim.controller.snapshot().level.postFx === true,
		trail(sim),
	);
}
{
	// The Nothing Phone (1) as BUG-20's review read it: 13% slow at the top, the first step no
	// help, each lower resolution a little lighter and the effects level lightest of all.
	const sim = device();
	sim.rounds(80, at(16, 15, 14, 9, 6, 3, 0));
	const snap = sim.controller.snapshot();
	check(
		'a device just over the line stops at the first level that helps and keeps its effects',
		trail(sim) ===
			'0->1 slow 0.13, 1->0 no gain 0.13, 0->2 second chance 0.13, 2->3 second chance 0.12, ' +
				'3->4 second chance 0.08' &&
			sim.level() === 4 &&
			snap.level.resolution === 1.25 &&
			snap.level.postFx === true &&
			snap.level.particleCap === 1 &&
			snap.trials.at(-1)?.kept === true,
		trail(sim),
	);
}
{
	// Pixels are not what costs (every resolution as slow as the top); the effects are (BUG-20's
	// Mali-G57 phone).
	const sim = device();
	sim.rounds(60, at(36, 36, 36, 36, 36, 36, 0));
	const trials = sim.controller.snapshot().trials;
	check(
		'a device slow at every resolution walks to the effects level and keeps it',
		trail(sim).startsWith(
			'0->1 slow 0.3, 1->0 no gain 0.3, 0->2 second chance 0.3, 2->3 second chance 0.3, ' +
				'3->4 second chance 0.3, 4->5 second chance 0.3, 5->6 second chance 0.3',
		) &&
			trials[5]?.kept === true &&
			trials[5].level === 6 &&
			trials[5].before.slowShare === 0.3 &&
			sim.controller.snapshot().level.postFx === false,
		trail(sim),
	);
	sim.rounds(100, at(36, 36, 36, 36, 36, 36, 0));
	check(
		'from there a step up that goes slow backs off, and is tried again only after twice the wait',
		trail(sim).endsWith(
			'5->6 second chance 0.3, 6->5 headroom 0, 5->6 slow again 0.3, 6->5 headroom 0, ' +
				'5->6 slow again 0.3',
		) &&
			sim.history().length === 11 &&
			sim.level() === 6,
		trail(sim),
	);
}
{
	// The review's fuzz: a warm spell's climb from the effects level fails, then the device cools
	// off for good. The failed level is tried again, so the session ends with its effects back.
	const sim = device();
	sim.rounds(60, at(36, 36, 36, 36, 36, 36, 0));
	const warm = trail(sim);
	const waiting = sim.controller.snapshot().stepUp;
	sim.rounds(300, at(0));
	const snap = sim.controller.snapshot();
	check(
		'a failed climb from the effects level is tried again once the device cools off',
		warm.endsWith('6->5 headroom 0, 5->6 slow again 0.3') &&
			waiting?.level === 5 &&
			waiting.failures === 1 &&
			!waiting.never &&
			waiting.goodWindows === 2 * RULES.goodWindows &&
			snap.level.index < PHONE.length - 1 &&
			snap.level.postFx === true &&
			snap.level.particleCap === 1 &&
			sim.history().length <= RULES.switchBurst,
		`${trail(sim)} ${JSON.stringify(waiting)}`,
	);
}
{
	// Always too slow one level up, fine at the effects level ('1m 1m-fx': one switch down, so
	// only the budget and the backoff bound the tries): each wait twice the last.
	const sim = device(qualityLadder(1, { msaa: true, msaaSwitchable: false }));
	sim.rounds(1000, at(36, 0));
	const steps = sim.history();
	const tries = steps.filter((s) => s.reason === 'headroom').map((s) => s.at);
	const gaps = tries.slice(1).map((t, i) => t - tries[i]);
	check(
		'a device always too slow one level up retries it at most once per doubling, then never',
		steps.length <= RULES.switchBurst &&
			tries.length === 1 + RULES.upRetries &&
			sim.controller.snapshot().stepUp?.never === true &&
			gaps.every((gap, i) => i === 0 || gap >= 1.8 * gaps[i - 1]) &&
			steps.every((s) => ['slow', 'headroom', 'slow again'].includes(s.reason)) &&
			sim.level() === 1,
		`${trail(sim)} gaps ${gaps.map((g) => g.toFixed(0)).join(', ')} s`,
	);
}
{
	// A DPR-1 screen: a step to 1 without MSAA that did not help leaves only the effects to try.
	const sim = device(qualityLadder(1, { msaa: true, msaaSwitchable: true }));
	sim.rounds(40, at(36, 36, 0));
	check(
		'from resolution 1 the second chance steps straight to the effects level',
		trail(sim).startsWith('0->1 slow 0.3, 1->0 no gain 0.3, 0->2 second chance 0.3') &&
			sim.level() === 2,
		trail(sim),
	);
}
{
	// A device that recovers after the revert (the particle budget caught up) never gets there.
	const pause = RULES.quietFrames + RULES.settleFrames;
	const hot = at(36);
	const sim = device();
	sim.play(RULES.slowWindows * RULES.windowFrames, hot);
	sim.idle(pause);
	sim.play(RULES.trialWindows * RULES.windowFrames, hot);
	sim.idle(pause);
	const waiting = sim.controller.snapshot().secondChance;
	sim.play((RULES.retryGoodWindows - 1) * RULES.windowFrames, at(0));
	sim.idle(pause);
	const short = sim.controller.snapshot().secondChance;
	sim.play(RULES.windowFrames, at(0));
	sim.idle(pause);
	const back = sim.controller.snapshot().secondChance;
	check(
		'a device that recovers after a revert takes no second chance',
		waiting === 'waiting' && short === 'waiting' && back === 'unused' && sim.level() === 0,
		`${waiting} ${short} ${back} ${trail(sim)}`,
	);
	// A heavy bonus long after: a first step, as on a device that never needed the second chance.
	sim.rounds(6, at(36, 0));
	check(
		'15 windows under 1% slow give it back unused: a later slow spell starts from a first step',
		trail(sim) === '0->1 slow 0.3, 1->0 no gain 0.3, 0->1 slow 0.3' && sim.level() === 1,
		trail(sim),
	);
}
{
	// One second chance a session: once it is taken, a later step down that does not help leaves
	// only the effects level to try, and when that does not help either, stepping down stops.
	const sim = device();
	sim.rounds(20, at(36, 36, 0));
	const kept = sim.level();
	// The device cools off and climbs back to the top, one kept step up at a time.
	sim.rounds(100, at(0));
	const climbed = sim.level();
	sim.rounds(80, at(36));
	check(
		'one second chance a session: after it a step that does not help goes straight to effects',
		kept === 2 &&
			climbed === 0 &&
			trail(sim) ===
				'0->1 slow 0.3, 1->0 no gain 0.3, 0->2 second chance 0.3, 2->1 headroom 0, ' +
					'1->0 headroom 0, 0->1 slow 0.3, 1->0 no gain 0.3, 0->6 effects 0.3, ' +
					'6->0 no gain 0.3' &&
			sim.level() === 0 &&
			sim.controller.snapshot().downStopped &&
			sim.controller.snapshot().secondChance === 'taken' &&
			sim.history().length <= RULES.switchBurst,
		trail(sim),
	);
}
{
	const sim = device();
	// Late frames of 45 ms: 90% of them at 33.3 ms would be a 30 fps rhythm, read as a cap. The
	// share halves down to 1.5 without MSAA, then 1.25 and 1 do not help and the walk goes on.
	sim.rounds(160, at(108, 54, 27, 13, 13, 13, 0), 45);
	check(
		'a 90%-late 45 ms device is judged at every level on its way to the floor',
		trail(sim).startsWith(
			'0->1 slow 0.9, 1->2 slow 0.45, 2->3 slow 0.23, 3->4 slow 0.11, 4->3 no gain 0.11, ' +
				'3->5 second chance 0.11, 5->6 second chance 0.11',
		) && sim.level() === PHONE.length - 1,
		trail(sim),
	);
}
{
	const sim = device();
	// Every frame slow at every level, each level's frames 22% shorter than the one above.
	sim.spins(120, (level) => 100 * 0.78 ** level);
	check(
		'a kept level that is still slow steps down again, to the floor and no further',
		sim.level() === PHONE.length - 1 &&
			sim.history().length === PHONE.length - 1 &&
			sim.history().every((s) => s.reason === 'slow'),
		trail(sim),
	);
	const flat = device(qualityLadder(1, { msaa: true, msaaSwitchable: true }));
	flat.rounds(80, at(60, 24));
	check(
		'a DPR-1 desktop only drops MSAA, at resolution 1',
		flat.level() === 1 && flat.controller.snapshot().level.resolution === 1,
		trail(flat),
	);
	const single = device(qualityLadder(1, { msaa: true, msaaSwitchable: false }));
	single.rounds(80, at(60));
	check(
		'the effects step alone, when it does not help, reverts with no second chance',
		trail(single) === '0->1 slow 0.5, 1->0 no gain 0.5' && single.controller.snapshot().downStopped,
		trail(single),
	);
}

{
	const sim = device();
	sim.spins(40, (level, k) => (level === 0 ? IPHONE_14FPS[k % 8] : k % 2 ? 25 : 41.7));
	check(
		'14 → 30 fps keeps the step though every frame is still slow',
		trail(sim) ===
			'0->1 slow 1, 1->2 slow 1, 2->1 no gain 1, 1->3 second chance 1, 3->4 second chance 1, ' +
				'4->5 second chance 1, 5->6 second chance 1, 6->1 no gain 1' && sim.level() === 1,
		trail(sim),
	);
	const flat = device();
	flat.spins(40, (level, k) => (level === 0 ? IPHONE_14FPS[k % 8] : [60, 70, 66, 72, 65][k % 5]));
	check(
		'14 → 15 fps reverts',
		trail(flat) ===
			'0->1 slow 1, 1->0 no gain 1, 0->2 second chance 1, 2->3 second chance 1, ' +
				'3->4 second chance 1, 4->5 second chance 1, 5->6 second chance 1, 6->0 no gain 1' &&
			flat.level() === 0,
		trail(flat),
	);
}
{
	const sim = device();
	let switchedQuiet: boolean | undefined;
	for (let f = 0; f < 3000 && switchedQuiet === undefined; f++) {
		const stopped = f % SPIN_FRAMES >= 100;
		const next = sim.controller.frame(f % 3 ? FRAME_60 : SLOW_MS, {
			measuring: true,
			quiet: stopped,
			visible: true,
		});
		if (next) switchedQuiet = stopped;
	}
	check(
		'frames both measured and quiet (autoplay with the reels stopped) switch there',
		switchedQuiet === true,
		String(switchedQuiet),
	);
}

console.log('\na play field: a step down lands at once, a step up waits for quiet');
{
	const plain = device();
	plain.play(6 * RULES.windowFrames, at(36));
	check(
		'without downAnytime a slow verdict waits for quiet, however long the play',
		plain.history().length === 0 && plain.level() === 0,
		trail(plain),
	);
	const sim = device();
	sim.play(2 * RULES.windowFrames, at(36), SLOW_MS, FIELD);
	check(
		'with it, two slow windows step down on the frame that decides, mid-play',
		sim.switchedAt[0] === 2 * RULES.windowFrames &&
			sim.level() === 1 &&
			sim.history()[0]?.reason === 'slow',
		`at ${sim.switchedAt[0]}; ${trail(sim)}`,
	);
	// The trial at level 1 does not help: its revert is a step up and waits.
	sim.play(10 * RULES.windowFrames, at(36), SLOW_MS, FIELD);
	check('a revert of a step down (up) does not land mid-play', sim.level() === 1, trail(sim));
	const before = sim.frames;
	sim.idle(RULES.quietFrames);
	check(
		'it lands on the 20th quiet frame',
		sim.level() === 0 &&
			sim.history()[1]?.reason === 'no gain' &&
			sim.switchedAt[1] === before + RULES.quietFrames,
		trail(sim),
	);
}
{
	const hot = at(36, 0);
	const sim = device();
	sim.play(2 * RULES.windowFrames, hot, SLOW_MS, FIELD);
	sim.play(40 * RULES.windowFrames, hot, SLOW_MS, FIELD);
	const decided = sim.controller.snapshot();
	check(
		'a step up (headroom) never lands mid-play',
		sim.level() === 1 && decided.history.length === 1 && decided.trials.length === 1,
		trail(sim),
	);
	sim.idle(RULES.quietFrames);
	check('it lands at the next quiet', sim.history()[1]?.reason === 'headroom', trail(sim));
	sim.idle(RULES.settleFrames);
	const playFrom = sim.frames;
	sim.play(2 * RULES.windowFrames, hot, SLOW_MS, FIELD);
	const back = sim.history()[2];
	check(
		'the step up that goes slow steps back down at once, mid-play',
		back?.reason === 'slow again' &&
			back.to === 1 &&
			sim.level() === 1 &&
			sim.switchedAt[2] === playFrom + RULES.windowFrames,
		`at ${sim.switchedAt[2] - playFrom}; ${trail(sim)}`,
	);
	const plain = device();
	plain.play(2 * RULES.windowFrames, hot);
	plain.idle(RULES.quietFrames);
	plain.play(40 * RULES.windowFrames, hot);
	plain.idle(RULES.quietFrames);
	check(
		'the same verdicts without downAnytime, each landing at a quiet',
		trail(plain) === trail(sim).split(', ').slice(0, 2).join(', '),
		`${trail(plain)} vs ${trail(sim)}`,
	);
}
{
	// A step up held for quiet does not block a step down when the level then turns slow.
	const hot = at(36, 0);
	const held = (state: QualityFrame) => {
		const sim = device();
		sim.play(2 * RULES.windowFrames, hot, SLOW_MS, FIELD);
		sim.play(40 * RULES.windowFrames, hot, SLOW_MS, FIELD);
		sim.play(6 * RULES.windowFrames, at(36), SLOW_MS, state);
		return sim;
	};
	const field = held(FIELD);
	check(
		'a slow level drops the held step up and steps down mid-play',
		field.level() === 2 &&
			field.history().length === 2 &&
			field.history()[1]?.reason === 'slow' &&
			field.history()[1]?.from === 1,
		trail(field),
	);
	field.idle(RULES.quietFrames);
	check(
		'the dropped step up does not land at the next quiet',
		!field.history().some((s) => s.reason === 'headroom'),
		trail(field),
	);
	const plain = held(PLAYING);
	plain.idle(RULES.quietFrames);
	check(
		'without downAnytime the held step up is kept and lands at the quiet',
		plain.history()[1]?.reason === 'headroom',
		trail(plain),
	);
}

console.log('\nstepping up');
{
	// Idle stretches longer than the settle, so every played frame counts and windows line up.
	const hot = at(36, 0);
	const pause = RULES.quietFrames + RULES.settleFrames;
	const sim = device();
	sim.play(2 * RULES.windowFrames, hot);
	sim.idle(pause);
	sim.play(RULES.trialWindows * RULES.windowFrames, hot);
	sim.idle(pause);
	sim.play((RULES.goodWindows - 1) * RULES.windowFrames, hot);
	sim.idle(pause);
	const before = sim.history().length;
	sim.play(RULES.windowFrames, hot);
	sim.idle(pause);
	const steps = sim.history();
	check('29 good windows after a kept step down are not enough', before === 1, trail(sim));
	check(
		'the 30th tries one level up',
		steps[1]?.reason === 'headroom' && steps[1].from === 1 && steps[1].to === 0,
		trail(sim),
	);
	sim.play(RULES.windowFrames, hot);
	sim.idle(pause);
	const back = sim.history()[2];
	check(
		'which, slow in its first window, backs off',
		back?.reason === 'slow again' && back.to === 1 && sim.level() === 1,
		trail(sim),
	);
	sim.play((2 * RULES.goodWindows - 1) * RULES.windowFrames, hot);
	sim.idle(pause);
	const waited = sim.history().length;
	sim.play(RULES.windowFrames, hot);
	sim.idle(pause);
	check(
		'and is tried again after twice the good windows, not one sooner',
		waited === 3 && sim.history()[3]?.reason === 'headroom' && sim.history()[3].to === 0,
		trail(sim),
	);
	const single = device(PHONE, false);
	single.rounds(400, hot);
	check(
		'without the second chance (engine-3d) a level that went slow is never tried again',
		trail(single) === '0->1 slow 0.3, 1->0 headroom 0, 0->1 slow again 0.3' &&
			single.level() === 1 &&
			single.controller.snapshot().stepUp?.never === true &&
			single.controller.snapshot().budget?.left === RULES.switchBurstSingleTry - 3 &&
			single.controller.snapshot().budget?.refillIn === undefined,
		trail(single),
	);
}
{
	const sim = device();
	sim.rounds(6, at(36, 0));
	sim.rounds(40, at(0));
	const steps = sim.history();
	check(
		'a step up that stays good is kept',
		steps.length === 2 && steps[1].reason === 'headroom' && sim.level() === 0,
		trail(sim),
	);
}
{
	const sim = device();
	sim.rounds(6, at(36, 2));
	sim.rounds(60, at(36, 2));
	check(
		'2 late frames in 120 is not a good window: no step up',
		sim.history().length === 1 && sim.level() === 1,
		trail(sim),
	);
	const one = device();
	one.rounds(6, at(36, 1));
	one.rounds(40, at(0, 1));
	check('1 in 120 is', one.history().length === 2 && one.level() === 0, trail(one));
}

console.log('\nswitch budget');
{
	// A device that heats up (slow at the top, fine one level down) and cools off, by turns, until
	// the budget left no longer fits a step up with its revert, the reserve and the trip to the
	// effects level: it waits, then a refill after 150 windows with no switch lets it climb.
	const hot = at(36, 0);
	const cool = at(0);
	const sim = device();
	for (let i = 0; i < 4; i++) {
		sim.rounds(6, hot);
		sim.rounds(40, cool);
	}
	const spent = sim.controller.snapshot().budget;
	sim.rounds(60, cool);
	const waited = sim.level();
	sim.rounds(60, cool);
	const after = sim.controller.snapshot();
	check(
		'a busy spell spends the budget, the step up waits, and a refill lets it climb',
		trail(sim) ===
			'0->1 slow 0.3, 1->0 headroom 0, 0->1 slow 0.24, 1->0 headroom 0, 0->1 slow 0.24, ' +
				'1->0 headroom 0, 0->1 slow 0.24, 1->0 headroom 0' &&
			spent?.left === 5 &&
			spent.refillIn !== undefined &&
			waited === 1 &&
			after.level.index === 0 &&
			after.budget?.burst === RULES.switchBurst,
		`${trail(sim)} ${JSON.stringify(spent)} ${waited}`,
	);
	const worse = device();
	// Heat and cool by turns, then slow at every level, the effects level too: the trip there is
	// judged even on a spent budget, and the effects level that does not help is given back.
	for (let i = 0; i < 5; i++) {
		worse.rounds(6, hot);
		worse.rounds(40, cool);
	}
	worse.rounds(200, at(36, 36));
	const steps = worse.history();
	check(
		'every step keeps its verdict: on a spent budget an effects level that does not help reverts',
		steps.at(-1)?.reason === 'no gain' &&
			steps.at(-1)?.from === PHONE.length - 1 &&
			worse.controller.snapshot().downStopped &&
			worse.controller.snapshot().level.postFx === true,
		trail(worse),
	);
}
{
	// The review's mild.ts: five heat and cool spells, then 13% slow at every level, the effects
	// level too. The effects level is tried and given back: the device keeps its effects.
	const sim = device();
	for (let i = 0; i < 5; i++) {
		sim.rounds(6, at(36, 0));
		sim.rounds(40, at(0));
	}
	sim.rounds(300, at(13));
	const snap = sim.controller.snapshot();
	check(
		'a slightly slow device on a spent budget keeps its effects',
		snap.level.postFx === true &&
			snap.level.particleCap === 1 &&
			sim.level() < PHONE.length - 1 &&
			sim.history().every((s) => s.reason !== 'effects' || s.to === PHONE.length - 1),
		trail(sim),
	);
}
for (const cycles of [3, 5]) {
	// Slow spells that one step down did not help, each followed by a recovery that gives the
	// second chance back: they spend the switches, then BUG-20's phone (slow at every resolution).
	const sim = device();
	for (let i = 0; i < cycles; i++) {
		sim.rounds(6, at(36));
		sim.rounds(20, at(0));
	}
	const spent = sim.history().length;
	sim.rounds(100, at(36, 36, 36, 36, 36, 36, 0));
	check(
		`after ${cycles} spells that spent ${spent} switches, a device slow at every resolution ` +
			'still reaches the effects level',
		sim.level() === PHONE.length - 1 &&
			sim.controller.snapshot().level.postFx === false &&
			!sim.controller.snapshot().downStopped,
		trail(sim),
	);
}
for (const [label, hotAgain, postFx] of [
	['slow at every resolution keeps', at(36, 36, 36, 36, 36, 36, 0), false],
	['13% slow everywhere gives back', at(13), true],
] as const) {
	// After the walk to the effects level the device cools off and climbs until the budget left
	// no longer fits an ordinary step: slow again, it takes a judged trip to the effects level
	// before any refill could come, rather than waiting or dropping there unjudged.
	const sim = device();
	sim.rounds(40, at(36, 36, 36, 36, 36, 36, 0));
	sim.rounds(100, at(0));
	const climbed = sim.controller.snapshot();
	const hotFrom = sim.frames;
	sim.rounds(100, hotAgain);
	const snap = sim.controller.snapshot();
	const trip = snap.history.slice(climbed.history.length);
	// Measured frames before the trip: four slow windows, not two (idle frames are 40 a round).
	const tripFrames = sim.switchedAt[climbed.history.length] - hotFrom;
	const measuredBefore =
		tripFrames - Math.floor(tripFrames / (SPIN_FRAMES + BETWEEN_SPINS)) * BETWEEN_SPINS;
	check(
		`on a budget too low for an ordinary step, a judged trip: ${label} the effects level`,
		climbed.level.index < PHONE.length - 2 &&
			(climbed.budget?.left ?? 0) < 4 &&
			trip[0]?.reason === 'effects' &&
			trip[0].to === PHONE.length - 1 &&
			measuredBefore >= RULES.retrySlowWindows * RULES.windowFrames &&
			snap.trials[climbed.trials.length]?.level === PHONE.length - 1 &&
			snap.trials[climbed.trials.length].kept === !postFx &&
			snap.level.postFx === postFx,
		`${trail(sim)} ${JSON.stringify(climbed.budget)}`,
	);
}
{
	// The review's mali2: the walk to the effects level, a warm spell's failed climb, a cool spell
	// that climbs back, then BUG-20's phone again: the effects level is still reachable.
	const mali = at(36, 36, 36, 36, 36, 36, 0);
	const sim = device();
	sim.rounds(90, mali);
	sim.rounds(1, at(0, 0, 0, 0, 0, 36, 0));
	sim.rounds(150, at(0));
	const climbed = sim.level();
	sim.rounds(200, mali);
	check(
		'after a failed climb and a cool spell that climbs back, slow again reaches the effects level',
		climbed < PHONE.length - 1 &&
			sim.level() === PHONE.length - 1 &&
			sim.controller.snapshot().level.postFx === false,
		trail(sim),
	);
}
{
	// Seeded random sessions: spells of slow (some lighter lower down, the effects level always
	// light), each a random length, then a long cool spell, then slow at every level but the last.
	let seed = 1;
	const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
	const sessions = FUZZ;
	const lapsesBefore = lapses.length;
	let reached = 0;
	let cooled = 0;
	const missed: string[] = [];
	for (let n = 0; n < sessions; n++) {
		const sim = device();
		const spells = 2 + Math.floor(random() * 6);
		for (let i = 0; i < spells; i++) {
			const base = [0, 13, 20, 36][Math.floor(random() * 4)];
			const lighter = random() < 0.5;
			const perLevel = Array.from({ length: PHONE.length }, (_, l) =>
				l === PHONE.length - 1
					? 0
					: lighter
						? Math.max(0, base - l * Math.floor(random() * 6))
						: base,
			);
			sim.rounds(5 + Math.floor(random() * 40), at(...perLevel));
		}
		sim.rounds(400, at(0));
		if (sim.level() < PHONE.length - 1) cooled++;
		sim.rounds(150, at(36, 36, 36, 36, 36, 36, 0));
		if (sim.level() === PHONE.length - 1) reached++;
		else if (missed.length < 3) missed.push(trail(sim));
	}
	check(
		`${sessions} seeded sessions: slow at every level above the effects level always ends there`,
		reached === sessions,
		`${reached}/${sessions} reached; ${missed.join(' | ')}`,
	);
	console.log(`       (${cooled}/${sessions} were above the effects level after the cool spell)`);
	check(
		`${sessions} seeded sessions: after every switch above the effects level, 2 switches are left`,
		lapses.length === lapsesBefore,
		`${lapses.length - lapsesBefore} lapses; ` +
			lapses.slice(lapsesBefore, lapsesBefore + 2).join(' | '),
	);
}
{
	// The review's adv.ts: random ladders, frames sometimes quiet mid-round or hidden, any slow
	// share at any level and frame length. Above the effects level a device is never left with no
	// way down: slow at every level but the last, it ends there unless that level was tried and did
	// not help, within the refills of a long spell.
	let seed = 3;
	const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
	const pick = <T>(values: readonly T[]): T => values[Math.floor(random() * values.length)];
	let stuck = 0;
	const missed: string[] = [];
	const lapsesBefore = lapses.length;
	for (let n = 0; n < FUZZ; n++) {
		const ladder = qualityLadder(pick([1, 1.25, 1.5, 1.75, 2, 3]), {
			msaa: random() < 0.8,
			msaaSwitchable: random() < 0.7,
		});
		const last = ladder.length - 1;
		const controller = createRenderQualityController(ladder, { secondChance: true });
		let level = 0;
		let measured = 0;
		const feed = (ms: number, state: QualityFrame) => {
			const next = controller.frame(ms, state);
			if (!next) return;
			level = ladder.indexOf(next);
			noteLapse(controller, last);
		};
		const rounds = (count: number, slowAt: (l: number) => number, slowMs: number) => {
			for (let r = 0; r < count; r++) {
				for (let f = 0; f < SPIN_FRAMES; f++) {
					const k = slowAt(level);
					const late =
						Math.floor(((measured + 1) * k) / RULES.windowFrames) >
						Math.floor((measured * k) / RULES.windowFrames);
					measured++;
					feed(late ? slowMs : FRAME_60, {
						measuring: true,
						quiet: random() < 0.05,
						visible: random() > 0.002,
					});
				}
				for (let f = 0; f < BETWEEN_SPINS; f++) feed(FRAME_60, IDLE);
			}
		};
		const phases = 2 + Math.floor(random() * 12);
		for (let p = 0; p < phases; p++) {
			const shares = ladder.map(() => pick([0, 0, 1, 5, 13, 20, 36, 60, 120]));
			const slowMs = pick([22, 33.3, 45, 70]);
			rounds(1 + Math.floor(random() * (random() < 0.5 ? 8 : 60)), (l) => shares[l], slowMs);
		}
		rounds(400, (l) => (l === last ? 0 : 36), SLOW_MS);
		const snap = controller.snapshot();
		if (snap.level.index !== last && !snap.downStopped) {
			stuck++;
			if (missed.length < 2)
				missed.push(snap.history.map((s) => `${s.from}->${s.to} ${s.reason}`).join(', '));
		}
	}
	check(
		`${FUZZ} adversarial sessions: above the effects level a slow device always has a way down`,
		stuck === 0,
		`${stuck} stuck; ${missed.join(' | ')}`,
	);
	check(
		`${FUZZ} adversarial sessions: after every switch above the effects level, 2 switches are left`,
		lapses.length === lapsesBefore,
		`${lapses.length - lapsesBefore} lapses; ` +
			lapses.slice(lapsesBefore, lapsesBefore + 2).join(' | '),
	);
}

console.log('\nreadout');
{
	const sim = device();
	sim.rounds(6, at(36, 0));
	const snap = sim.controller.snapshot();
	const step = snap.history[0];
	check(
		'the snapshot names the mode, the level and each switch',
		snap.mode === 'adaptive' &&
			snap.levels === 7 &&
			snap.level.postFx === true &&
			snap.level.particleCap === 1 &&
			snap.secondChance === 'unused' &&
			snap.budget?.left === RULES.switchBurst - 1 &&
			snap.budget.burst === RULES.switchBurst &&
			snap.budget.refillIn !== undefined &&
			snap.level.index === 1 &&
			snap.level.resolution === 1.75 &&
			snap.level.msaa &&
			step.at > 0 &&
			step.from === 0 &&
			step.to === 1 &&
			step.frameMs > FRAME_60,
		JSON.stringify(snap),
	);
	snap.history.length = 0;
	check('a snapshot is a copy', sim.controller.snapshot().history.length === 1);
}
{
	// A fixed level (a deterministic render, a `?render=` pin) has no controller: its readout
	// carries no second chance, as before the ladder had one.
	const undo = configureRenderQuality({
		adaptive: false,
		measuring: () => false,
		quiet: () => true,
	});
	const app = { renderer: { resolution: 2 } } as unknown as Parameters<
		typeof installRenderQuality
	>[0];
	const release = installRenderQuality(app, { tier: 'full', msaa: true });
	const snap = renderQualitySnapshot();
	check(
		'a fixed level reads one level and no second chance',
		snap !== undefined &&
			snap.mode === 'full' &&
			snap.levels === 1 &&
			!snap.downStopped &&
			!('secondChance' in snap) &&
			!('budget' in snap),
		JSON.stringify(snap),
	);
	release();
	undo();
}

{
	// The MSAA switch over a stand-in back buffer: a texture records whether the present still
	// sampled it when it was destroyed (Pixi's "[BindGroup] … destroyed while still bound").
	type Stand = { source: object; destroyed: boolean; boundAtDestroy?: boolean; destroy(): void };
	const shader = { resources: { uTexture: undefined as unknown } };
	const texture = (): Stand => {
		const t: Stand = {
			source: {},
			destroyed: false,
			destroy() {
				t.destroyed = true;
				t.boundAtDestroy = shader.resources.uTexture === t.source;
			},
		};
		return t;
	};
	const present = (t: Stand) => {
		backBuffer._backBufferTexture = t as never;
		shader.resources.uTexture = t.source;
	};
	const backBuffer = {
		useBackBuffer: true,
		_antialias: true,
		_backBufferTexture: null as unknown,
		_getBackBufferTexture: () => undefined,
		_bigTriangleShader: shader,
	};
	const msaa = backBufferMsaaOf(backBuffer as never)!;
	const first = texture();
	present(first);
	msaa.set(false);
	check(
		'an MSAA switch drops the texture and turns the MSAA off for the next one',
		backBuffer._backBufferTexture === null && !msaa.on(),
	);
	check('…but does not destroy the texture the present still samples', !first.destroyed);
	msaa.flush();
	check('…nor on a frame before the next present', !first.destroyed);
	const second = texture();
	present(second);
	msaa.flush();
	check(
		'once the next present samples the new texture, the old one is destroyed, unbound',
		first.destroyed && first.boundAtDestroy === false,
	);
	const unseen = texture();
	backBuffer._backBufferTexture = unseen;
	msaa.set(true);
	check(
		'a texture the present never sampled is destroyed at the switch, as before',
		unseen.destroyed && unseen.boundAtDestroy === false,
	);
	msaa.set(false);
	check('a switch with no texture retires nothing', !second.destroyed);
	present(second);
	backBuffer._backBufferTexture = second;
	msaa.set(true);
	msaa.flush(true);
	check('a release destroys every texture still retired', second.destroyed);
	check(
		'no back buffer, or one without its internals, has no switch',
		backBufferMsaaOf(undefined) === undefined &&
			backBufferMsaaOf({ useBackBuffer: false } as never) === undefined,
	);
}

console.log('\nthe effects wiring');
{
	// A stand-in app (no back buffer, so no MSAA switch) and page; the effects are spies.
	type Tick = (ticker: { elapsedMS: number }) => void;
	const ticks = new Set<Tick>();
	const listeners = new Set<unknown>();
	Object.defineProperty(globalThis, 'document', {
		value: {
			visibilityState: 'visible',
			addEventListener: (_: string, fn: unknown) => listeners.add(fn),
			removeEventListener: (_: string, fn: unknown) => listeners.delete(fn),
		},
		configurable: true,
	});
	const app = {
		renderer: { resolution: 2 },
		ticker: { add: (fn: Tick) => ticks.add(fn), remove: (fn: Tick) => ticks.delete(fn) },
	};
	const calls: string[] = [];
	const effects = {
		suppressPostFx: (suppressed: boolean) => calls.push(`postFx ${suppressed ? 'off' : 'on'}`),
		capParticles: (cap: number) => calls.push(`particles ${cap}`),
	};
	let playing = false;
	const undo = configureRenderQuality({
		adaptive: true,
		measuring: () => playing,
		quiet: () => !playing,
	});
	const install = () =>
		installRenderQuality(app as unknown as Parameters<typeof installRenderQuality>[0], {
			tier: 'full',
			msaa: true,
			effects,
		});
	const release = install();
	const level = () => renderQualitySnapshot()?.level.index ?? -1;
	const levels = renderQualitySnapshot()?.levels ?? 0;
	/** Rounds slow at every level but the last (BUG-20's phone), noting the calls at each switch. */
	const atSwitch: string[] = [];
	let frame = 0;
	for (let round = 0; round < 80 && level() < levels - 1; round++) {
		for (let f = 0; f < SPIN_FRAMES + BETWEEN_SPINS; f++) {
			playing = f < SPIN_FRAMES;
			const slow = playing && level() < levels - 1 && frame++ % 10 < 3;
			const before = level();
			for (const tick of ticks) tick({ elapsedMS: slow ? SLOW_MS : FRAME_60 });
			if (level() !== before) atSwitch.push(`L${level()}: ${calls.splice(0).join(', ')}`);
		}
	}
	const last = `L${levels - 1}: postFx off, particles ${LOW_EFFECTS_PARTICLES}`;
	check(
		'the effects are lowered once, at the switch to the last level, and at no other',
		atSwitch.at(-1) === last &&
			atSwitch.slice(0, -1).every((s) => s.endsWith(': ')) &&
			atSwitch.length > 2 &&
			app.renderer.resolution === 1,
		atSwitch.join(' | '),
	);
	/** Up to `rounds` rounds, `slowOf()` saying if each played frame is late, until `done()`. */
	const drive = (rounds: number, slowOf: () => boolean, done: () => boolean) => {
		for (let round = 0; round < rounds && !done(); round++) {
			for (let f = 0; f < SPIN_FRAMES + BETWEEN_SPINS && !done(); f++) {
				playing = f < SPIN_FRAMES;
				const before = level();
				for (const tick of ticks) tick({ elapsedMS: playing && slowOf() ? SLOW_MS : FRAME_60 });
				if (level() !== before) atSwitch.push(`L${level()}: ${calls.splice(0).join(', ')}`);
			}
		}
	};
	atSwitch.length = 0;
	drive(
		200,
		() => false,
		() => level() < levels - 1,
	);
	check(
		'a step up from the last level gives them back once',
		atSwitch.join(' | ') === `L${levels - 2}: postFx on, particles 1`,
		atSwitch.join(' | '),
	);
	atSwitch.length = 0;
	drive(
		20,
		() => frame++ % 10 < 3,
		() => level() === levels - 1,
	);
	check(
		'and the step back down lowers them once again',
		atSwitch.join(' | ') === last,
		atSwitch.join(' | '),
	);
	release();
	check(
		'teardown gives the post FX back and lifts the particle cap, and unhooks the ticker',
		calls.join(', ') === 'postFx on, particles 1' && ticks.size === 0 && listeners.size === 0,
		calls.join(', '),
	);
	calls.length = 0;
	const untouched = install();
	untouched();
	check('teardown at full effects calls neither', calls.length === 0, calls.join(', '));
	undo();
	Reflect.deleteProperty(globalThis, 'document');
}

{
	// The game's gate reaches the controller: a play field's `downAnytime` steps down mid-play, a
	// game that does not set it waits for quiet as before.
	type Tick = (ticker: { elapsedMS: number }) => void;
	Object.defineProperty(globalThis, 'document', {
		value: { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} },
		configurable: true,
	});
	const levelAfterPlay = (downAnytime: boolean | undefined) => {
		const ticks = new Set<Tick>();
		const app = {
			renderer: { resolution: 2 },
			ticker: { add: (fn: Tick) => ticks.add(fn), remove: (fn: Tick) => ticks.delete(fn) },
		};
		const undo = configureRenderQuality({
			adaptive: true,
			measuring: () => true,
			quiet: () => false,
			...(downAnytime === undefined ? {} : { downAnytime }),
		});
		const release = installRenderQuality(
			app as unknown as Parameters<typeof installRenderQuality>[0],
			{ tier: 'full', msaa: true },
		);
		for (let f = 0; f < 4 * RULES.windowFrames; f++)
			for (const tick of ticks) tick({ elapsedMS: f % 10 < 3 ? SLOW_MS : FRAME_60 });
		const index = renderQualitySnapshot()?.level.index;
		release();
		undo();
		return index;
	};
	check('configured with downAnytime, a step down lands mid-play', levelAfterPlay(true) === 1);
	check(
		'configured without it (or false), nothing lands mid-play',
		levelAfterPlay(undefined) === 0 && levelAfterPlay(false) === 0,
	);
	Reflect.deleteProperty(globalThis, 'document');
}

check(
	'in every session of this fixture, after every switch above the effects level, 2 are left',
	lapses.length === 0,
	`${lapses.length} lapses; ${lapses.slice(0, 2).join(' | ')}`,
);

if (failures) throw new Error(`renderQuality fixture: ${failures} check(s) FAILED`);
console.log('\nrenderQuality fixture: ok');
