// The screen-script interpreter's cue anchor (`lib/play.mjs`): an `until { cue }` counts only cues
// recorded after it starts, anchors on the cue's own frame (not the batch it noticed it in), falls
// back to a fixed frame when no cue comes, and `step { from: 'cue' }` lands on anchor + N or fails
// loudly when that frame has passed. A `hold` keeps its key down for exactly its frames. Each
// family plays its own script (an arcade game is never driven with the slot one). Played against a
// fake page that answers the probe's calls.
//
//   node scripts/current-games/play.fixture.mjs

import assert from 'node:assert/strict';

import { loadScript, scriptFor } from './lib/plan.mjs';
import { cuesSince, playScenario, tapHeldScreens } from './lib/play.mjs';

/** A page whose game fires `fires` ({ cue, frame }) as the frames pass, plus the cues in `boot`. */
const fakePage = ({ fires = [], boot = [] } = {}) => {
	let frame = boot.reduce((f, c) => Math.max(f, c.frame), 0);
	const cues = [...boot];
	const calls = [];
	return {
		calls,
		get frame() {
			return frame;
		},
		evaluate: async (expr) => {
			const call = expr.replace('window.__IE_DETERMINISM__.', '');
			calls.push(call);
			if (call === 'state()')
				return { frame, cues: cues.map((c) => ({ ...c })), screens: [], idle: true, win: 0 };
			const step = /^step\((\d+),/.exec(call);
			if (!step) throw new Error(`unexpected call ${call}`);
			const target = frame + Number(step[1]);
			while (frame < target) {
				frame++;
				cues.push(...fires.filter((c) => c.frame === frame));
			}
			return frame;
		},
		key: async (type, name = 'Space') => calls.push(`${type} ${name} @${frame}`),
	};
};

const play = async (steps, page) => {
	const notes = [];
	const shots = [];
	await playScenario(
		{ steps },
		{
			page,
			draw: 'last',
			note: (n) => notes.push(n),
			capture: async (screen, s) => shots.push([screen, s.frame]),
		},
	);
	return { notes, shots, steps: page.calls.filter((c) => c.startsWith('step')).length };
};

const untilCue = (cue, maxFrames = 900) => ({
	op: 'until',
	until: { cue },
	maxFrames,
	batch: 10,
	fallback: true,
});

// Anchored on the cue's own frame: noticed at 390 (batch 10), captured at 383 + 60.
{
	const page = fakePage({ fires: [{ cue: 'transition', frame: 383 }] });
	const r = await play(
		[
			untilCue('transition'),
			{ op: 'step', frames: 60, from: 'cue' },
			{ op: 'capture', screen: 'fs-transition' },
		],
		page,
	);
	assert.deepEqual(r.shots, [['fs-transition', 443]]);
	assert.deepEqual(r.notes, ['cue `transition` at frame 383']);
	assert.equal(r.steps, 40, '39 batches of 10, one step to the anchor');
}

// Several offsets from one anchor.
{
	const page = fakePage({ fires: [{ cue: 'winShow', frame: 205 }] });
	const r = await play(
		[
			untilCue('winShow'),
			{ op: 'step', frames: 12, from: 'cue' },
			{ op: 'capture', screen: 'bigwin-intro-12' },
			{ op: 'step', frames: 48, from: 'cue' },
			{ op: 'capture', screen: 'bigwin-intro-48' },
		],
		page,
	);
	assert.deepEqual(r.shots, [
		['bigwin-intro-12', 217],
		['bigwin-intro-48', 253],
	]);
}

// A cue recorded before the op starts (at boot or tap-to-start) is not the anchor.
{
	const page = fakePage({
		boot: [{ cue: 'transition', frame: 40 }],
		fires: [{ cue: 'transition', frame: 300 }],
	});
	const r = await play(
		[
			untilCue('transition'),
			{ op: 'step', frames: 60, from: 'cue' },
			{ op: 'capture', screen: 's' },
		],
		page,
	);
	assert.deepEqual(r.shots, [['s', 360]]);
}
assert.deepEqual(
	cuesSince(
		{ frame: 10, cues: [{ cue: 'a', frame: 10 }] },
		{
			cues: [
				{ cue: 'a', frame: 9 },
				{ cue: 'a', frame: 10 },
				{ cue: 'b', frame: 10 },
				{ cue: 'c', frame: 11 },
			],
		},
	).map((c) => c.cue),
	['b', 'c'],
	'a cue at the start frame counts only past the ones already listed there',
);

// No cue: the fallback at maxFrames is the anchor, 90 batches of 10, and the note says so.
{
	const page = fakePage({ boot: [{ cue: 'transition', frame: 40 }] });
	const r = await play(
		[
			untilCue('transition'),
			{ op: 'step', frames: 60, from: 'cue' },
			{ op: 'capture', screen: 's' },
		],
		page,
	);
	assert.deepEqual(r.shots, [['s', 40 + 900 + 60]]);
	assert.deepEqual(r.notes, ['cue `transition` not fired: fallback at frame 940']);
	assert.equal(r.steps, 91);
}

// An offset smaller than the overshoot fails loudly instead of capturing a later frame.
await assert.rejects(
	play(
		[untilCue('winShow'), { op: 'step', frames: 2, from: 'cue' }],
		fakePage({ fires: [{ cue: 'winShow', frame: 101 }] }),
	),
	/cue frame 101 \+ 2 is 7 frame\(s\) behind/,
);
await assert.rejects(
	play([{ op: 'step', frames: 2, from: 'cue' }], fakePage()),
	/needs a `cue` until before it/,
);

// A held key goes down, stays down for its frames, and comes up.
{
	const page = fakePage();
	await play(
		[
			{ op: 'step', frames: 5 },
			{ op: 'hold', key: 'ArrowLeft', frames: 30 },
		],
		page,
	);
	assert.deepEqual(
		page.calls.filter((c) => / @/.test(c)),
		['keyDown ArrowLeft @5', 'keyUp ArrowLeft @35'],
	);
}

/**
 * A slot whose spin shows `intro` at frame `showAt` and holds there until a Space tap, as a Flow's
 * `showContainer{awaitComplete}` does; the round's win lands `winAfter` frames after the tap.
 */
const heldPage = ({ showAt, winAfter = 30, intro = 'featureIntro' }) => {
	let frame = 0;
	let idle = true;
	let shown = false;
	let tappedAt;
	const calls = [];
	const tick = () => {
		frame++;
		if (!idle && tappedAt === undefined && frame >= showAt) shown = true;
	};
	const state = () => ({
		frame,
		cues: [],
		screens: ['basegame', ...(shown ? [intro] : [])],
		idle,
		win: tappedAt !== undefined && frame >= tappedAt + winAfter ? 100 : 0,
	});
	return {
		calls,
		evaluate: async (expr) => {
			const call = expr.replace('window.__IE_DETERMINISM__.', '');
			calls.push(call);
			if (call === 'state()') return state();
			const wait = /^waitFor\((.*)\)$/.exec(call);
			if (wait) {
				const { idle: want, maxFrames } = JSON.parse(wait[1]);
				for (let f = 0; idle !== want && f < maxFrames; f++) tick();
				return { ok: idle === want, state: state() };
			}
			const step = /^step\((\d+),/.exec(call);
			if (!step) throw new Error(`unexpected call ${call}`);
			for (let f = Number(step[1]); f > 0; f--) tick();
			return frame;
		},
		key: async (type, name = 'Space') => {
			calls.push(`${type} ${name} @${frame}`);
			if (type !== 'keyDown') return;
			if (idle) idle = false;
			else if (shown) {
				shown = false;
				tappedAt = frame;
			}
		},
	};
};
const taps = (page) => page.calls.filter((c) => c.startsWith('keyDown'));

// The feature intro a spin shows waits on a tap: spinUntilWin taps it once, in the slice it shows
// in, and reaches the win behind it.
{
	const page = heldPage({ showAt: 155 });
	const shots = [];
	await playScenario(
		{
			steps: [
				{ op: 'spinUntilWin', maxSpins: 1 },
				{ op: 'capture', screen: 'line-win' },
			],
		},
		{
			page,
			draw: 'last',
			held: ['featureIntro'],
			capture: async (screen, s) => shots.push([screen, s.frame, s.win]),
		},
	);
	assert.deepEqual(taps(page), ['keyDown Space @0', 'keyDown Space @162']);
	assert.deepEqual(shots, [['line-win', 194, 100]]);
}
// Without the Flow's hold known it stalls there, as getting-hot did on 2026-12-09.
await assert.rejects(
	playScenario(
		{ steps: [{ op: 'spinUntilWin', maxSpins: 1 }] },
		{ page: heldPage({ showAt: 155 }), draw: 'last' },
	),
	/spinUntilWin\): not reached .*"featureIntro"/,
);
// A screen the Flow does not hold is never tapped.
await assert.rejects(
	playScenario(
		{ steps: [{ op: 'spinUntilWin', maxSpins: 1 }] },
		{ page: heldPage({ showAt: 155 }), draw: 'last', held: ['featureOutro'] },
	),
	/not reached/,
);

// `step { tapHeld }` keeps its frame count: the tap's two frames are inside it.
{
	const page = heldPage({ showAt: 43 });
	const shots = [];
	await playScenario(
		{
			steps: [
				{ op: 'space' },
				{ op: 'step', frames: 100, tapHeld: true },
				{ op: 'capture', screen: 'hw-respins' },
			],
		},
		{
			page,
			draw: 'last',
			held: ['featureIntro'],
			capture: async (screen, s) => shots.push([screen, s.frame, s.screens.at(-1)]),
		},
	);
	assert.deepEqual(taps(page), ['keyDown Space @0', 'keyDown Space @52']);
	assert.deepEqual(shots, [['hw-respins', 102, 'basegame']]);
}
// A game whose Flow holds nothing steps in one call, exactly as a plain `step`.
{
	const page = fakePage();
	await play([{ op: 'step', frames: 480, tapHeld: true }], page);
	assert.deepEqual(page.calls, ["step(480, { draw: 'last' })"]);
}

assert.deepEqual(
	tapHeldScreens({
		graph: {
			nodes: [
				{ kind: 'showContainer', ref: 'loading', awaitComplete: true },
				{ kind: 'showContainer', ref: 'basegame' },
			],
		},
		modes: {
			holdAndWin: {
				graph: {
					nodes: [
						{ kind: 'showContainer', ref: 'featureIntro', awaitComplete: true },
						{ kind: 'hideContainer', ref: 'featureIntro' },
						{ kind: 'showContainer', ref: 'featureOutro', awaitComplete: true },
					],
				},
			},
			freeSpins: {
				graph: { nodes: [{ kind: 'showContainer', ref: 'loading', awaitComplete: true }] },
			},
			empty: {},
		},
	}),
	['loading', 'featureIntro', 'featureOutro'],
	"every graph's held containers, top graph and modes, once each",
);
assert.deepEqual(tapHeldScreens(undefined), [], 'a snapshot without a Flow holds nothing');

for (const [gameType, script] of [
	['arcade', 'arcade'],
	['match3', 'match3'],
	['pack', 'pack'],
	['lines', 'lines'],
]) {
	assert.equal(scriptFor(gameType), script, `${gameType} plays the ${script} script`);
	assert.equal(loadScript(script).gameType, script);
}

console.log('current-games play fixture: ok');
