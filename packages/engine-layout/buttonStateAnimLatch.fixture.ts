/**
 * Offline fixture for a button rig's "play to end" state clip — run with `node` (Node ≥ 22.18
 * strips the types):
 *   node packages/engine-layout/buttonStateAnimLatch.fixture.ts
 *
 * A press is held for ~100 ms and the spin starts on release, so a pressed clip used to be cut a
 * few frames in by the spinning state. A state ticked `playToEnd` now holds its clip, once, from
 * the top, until the rig reports it complete — then the button shows whatever state it is in.
 *   - a map with no `playToEnd` entry plays the plain cascade (parity);
 *   - press → release → spin: the pressed clip is held through hover and spinning, then spinning;
 *   - every press restarts it (a fresh token), and a stale completion releases nothing;
 *   - a held clip still in its state rests one-shot on its last frame;
 *   - stop pressed latches over a held pressed clip.
 */

import {
	releaseStateAnimLatch,
	resolveButtonStateAnimation,
	stepStateAnimLatch,
	type ButtonStateFlags,
	type StateAnimLatch,
} from './src/lib/buttonStateImage.ts';
import type { ButtonStateAnimations } from './src/lib/types.ts';

let failures = 0;
let checks = 0;
const equal = (actual: unknown, expected: unknown): void => {
	checks += 1;
	const a = JSON.stringify(actual);
	const e = JSON.stringify(expected);
	if (a === e) return;
	failures += 1;
	console.log(`FAIL  check ${checks}\n        expected ${e}\n        actual   ${a}`);
};

const rest: ButtonStateFlags = {
	hovered: false,
	pressed: false,
	disabled: false,
	active: false,
	spinning: false,
};
const hover = { ...rest, hovered: true };
const press = { ...hover, pressed: true };
const spin = { ...rest, spinning: true, disabled: true };
const spinHover = { ...spin, hovered: true };
const stopPress = { ...spinHover, pressed: true };

const runner = (anims: ButtonStateAnimations) => {
	const latch: StateAnimLatch = {};
	let fire = 0;
	return {
		latch,
		step: (flags: ButtonStateFlags) =>
			stepStateAnimLatch(latch, resolveButtonStateAnimation(anims, flags), () => ++fire),
	};
};

// Parity: nothing ticked ⇒ the cascade as authored, no token.
{
	const r = runner({
		pressed: { animation: 'Pressed' },
		spinning: { animation: 'Spinning', loop: true },
	});
	equal(r.step(press), { animation: 'Pressed', loop: undefined });
	equal(r.step(spin), { animation: 'Spinning', loop: true });
	equal(r.step(rest), undefined);
	equal(r.latch.held, undefined);
}

// Press → release → spin: held through hover and spinning, released at its end.
{
	const r = runner({
		pressed: { animation: 'Pressed', playToEnd: true },
		spinning: { animation: 'Spinning', loop: true },
	});
	equal(r.step(hover), undefined);
	const first = r.step(press);
	equal(first, { animation: 'Pressed', loop: false, replay: 1 });
	equal(r.step(hover), first);
	equal(r.step(spin), first);
	equal(releaseStateAnimLatch(r.latch, 1), true);
	equal(r.step(spin), { animation: 'Spinning', loop: true });
	equal(releaseStateAnimLatch(r.latch, 1), false);
}

// Every press restarts it; the replaced play's completion releases nothing.
{
	const r = runner({ pressed: { animation: 'Pressed', playToEnd: true } });
	equal(r.step(press)?.replay, 1);
	r.step(hover);
	equal(r.step(press)?.replay, 2);
	equal(releaseStateAnimLatch(r.latch, 1), false);
	equal(r.latch.held?.replay, 2);
	// Released while still held down: one-shot, so it rests on its last frame (no token).
	equal(releaseStateAnimLatch(r.latch, 2), true);
	equal(r.step(press), { animation: 'Pressed', loop: false });
	equal(r.step(rest), undefined);
}

// Stop pressed latches over a held pressed clip.
{
	const r = runner({
		pressed: { animation: 'Pressed', playToEnd: true },
		spinning: { animation: 'Spinning', loop: true },
		spinningPressed: { animation: 'Stop', playToEnd: true },
	});
	r.step(press);
	r.step(spin);
	equal(r.step(stopPress), { animation: 'Stop', loop: false, replay: 2 });
	equal(r.step(spinHover), { animation: 'Stop', loop: false, replay: 2 });
	equal(releaseStateAnimLatch(r.latch, 2), true);
	equal(r.step(spinHover), { animation: 'Spinning', loop: true });
}

if (failures > 0) throw new Error(`${failures} of ${checks} assertion(s) FAILED`);
console.log(`buttonStateAnimLatch: all ${checks} assertions passed`);
