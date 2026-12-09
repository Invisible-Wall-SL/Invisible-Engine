import { LAB_EXPR, labPhases, playLabSequence, type LabPage } from './labSequence';

/**
 * `?perf=1&perfauto=1` (Invisible Profiler P7, "Cloud phones" on BrowserStack Live): the game plays
 * the lab sequence on itself — warm-up round, Reset, 20 s idle, 10 spins — so a phone nobody can
 * script (a Live session, a tester's own phone) leaves the same reading a lab run does. The page is
 * driven from inside: Space is a key event on the page (the game's `EnableHotkey` listens on
 * `window`), a tap is a pointer press in the middle of the screen, and the sequence's expressions are
 * answered by calling the probe directly. The reading stays in the readout for its Send (the caller
 * sends it), never reset by the sequence's end.
 */

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const perf = (action?: 'reset' | 'take') => {
	const fn = window.__IE_PERF__;
	if (typeof fn !== 'function') return undefined;
	return fn(action);
};

async function key(code: 'Space') {
	const init = { key: ' ', code, bubbles: true, cancelable: true };
	document.body.dispatchEvent(new KeyboardEvent('keydown', init));
	await sleep(60);
	document.body.dispatchEvent(new KeyboardEvent('keyup', init));
}

async function tap(x: number, y: number) {
	const target = document.elementFromPoint(x, y) ?? document.body;
	const init = {
		clientX: x,
		clientY: y,
		bubbles: true,
		cancelable: true,
		pointerId: 1,
		pointerType: 'touch',
		isPrimary: true,
	};
	target.dispatchEvent(new PointerEvent('pointerdown', init));
	await sleep(60);
	target.dispatchEvent(new PointerEvent('pointerup', init));
	target.dispatchEvent(new MouseEvent('click', init));
}

export const inPageLabPage: LabPage = {
	evaluate: async (expression) => {
		switch (expression) {
			case LAB_EXPR.phases: {
				const text = perf();
				return text === undefined ? null : labPhases(JSON.parse(text));
			}
			case LAB_EXPR.stale:
				return (window as { __IE_RUNTIME_STALE__?: unknown }).__IE_RUNTIME_STALE__ ?? null;
			case LAB_EXPR.reset:
				return perf('reset');
			case LAB_EXPR.take:
				// Read without the reset: the readout keeps the reading for its Send.
				return perf();
			default:
				throw new Error(`autoplay: no answer for ${expression}`);
		}
	},
	keyboard: { press: (code) => key(code as 'Space') },
	mouse: {
		click: () => tap(Math.round(window.innerWidth / 2), Math.round(window.innerHeight / 2)),
	},
};

export type AutoplayOutcome =
	{ ok: true; spins: number; holds: number } | { ok: false; error: string };

/** Plays the lab sequence on this page; `status` is told each step for the readout. */
export async function runAutoplay(
	rounds: boolean,
	status: (line: string) => void,
): Promise<AutoplayOutcome> {
	try {
		status('autoplay: waiting for the game');
		const { run } = await playLabSequence(inPageLabPage, {
			rounds,
			log: (line) => status(`autoplay: ${line}`),
		});
		return { ok: true, spins: run.spins, holds: run.holds };
	} catch (e) {
		return { ok: false, error: e instanceof Error ? e.message : String(e) };
	}
}
