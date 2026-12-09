// The Invisible Profiler lab sequences (P6, docs/design/invisible-profiler.md §6). The slot sequence
// (`playLabSequence`) lives in the runtime, `apps/lines/src/game/labSequence.ts`, so a phone can play
// it on itself (`?perfauto=1`, P7); this file re-exports it beside the arcade lab, which only the
// scripts play.

import {
	LAB_DEFAULTS,
	LabRunError,
	playLabSequence,
} from '../../apps/lines/src/game/labSequence.ts';

export { LAB_DEFAULTS, LabRunError, playLabSequence };

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ---- The arcade lab (Salmons performance plan T2) ----------------------------------------------
//
// A free-play game with a room of its own never enters a round, so the slot sequence above only
// idles it at boot. This sequence plays the room: it waits for the room to run with the own player
// in it, lets the level mount, presses Reset, plays a scripted input loop on the real frame clock
// and takes the reading. The page needs `LAB_WS_HOOK` installed before it loads
// (`Page.addScriptToEvaluateOnNewDocument`, or Playwright's `addInitScript`) for the socket bytes.

/** Counts the page's WebSocket traffic by direction and Colyseus protocol code (the first byte of a
 *  binary frame: 8 state patch, 13 room data, 14 state, …); `window.__IE_LAB_WS__`. */
export const LAB_WS_HOOK = `(() => {
	const Native = window.WebSocket;
	let counts = { in: {}, out: {} };
	const add = (dir, data) => {
		const size = typeof data === 'string' ? data.length : (data.byteLength ?? data.size ?? 0);
		const code = data instanceof ArrayBuffer && size ? new Uint8Array(data)[0] : ArrayBuffer.isView(data) ? data[0] : -1;
		const c = (counts[dir][code] ??= { messages: 0, bytes: 0 });
		c.messages++;
		c.bytes += size;
	};
	window.WebSocket = class extends Native {
		constructor(...args) {
			super(...args);
			this.addEventListener('message', (e) => add('in', e.data));
		}
		send(data) {
			add('out', data);
			return super.send(data);
		}
	};
	window.__IE_LAB_WS__ = {
		reset: () => { counts = { in: {}, out: {} }; },
		take: () => JSON.parse(JSON.stringify(counts)),
	};
})();`;

/** The arcade lab's defaults (Salmons: `salmons-lab.mjs`). */
export const ARCADE_LAB_DEFAULTS = {
	/** Play (the room `running`, the own player in it) this long between Reset and the reading. */
	playSeconds: 60,
	/**
	 * The level has mounted once the probe counts `play` frames (`perf: 10`: the frames after the
	 * level's first tick and its loading tail), or once one frame created this many objects (the
	 * mount frame of a runtime before it). Reset waits for it to have passed.
	 */
	mountCreated: 5000,
	/** Quiet polls after the mount before Reset. */
	mountQuiet: 2,
	/** A level that has not mounted after this long is played from anyway, and the run says so. */
	mountMs: 120_000,
	bootMs: 240_000,
	/** The room never ran after this long (a lobby that waits, a join that failed). */
	runningMs: 120_000,
	pollMs: 1000,
};

/**
 * The scripted input loop of an arcade lab: `[holdMs, keys]` steps played in order and repeated.
 * Keys are the screen's, held for the step then released: Salmons' river runs up the screen's
 * upper left, so up-river is Up + Left. `['Space']` alone is a tap, not a hold: a jump, a climb, a
 * swipe. The loop is a function of time alone, so two runs press the same keys at the same
 * moments; the room's bots and currents decide what they do to the player.
 */
export const SALMONS_INPUT_LOOP = Object.freeze([
	[1500, ['ArrowUp', 'ArrowLeft']],
	[300, ['Space']],
	[1500, ['ArrowUp', 'ArrowLeft']],
	[300, ['Space']],
	[1000, ['ArrowUp', 'ArrowRight']],
	[300, ['Space']],
	[1500, ['ArrowUp', 'ArrowLeft']],
	[1000, ['ArrowLeft']],
	[300, ['Space']],
	[1000, ['ArrowDown', 'ArrowLeft']],
]);

/** The probe's reading so far, boiled down to what the sequence waits on. */
const PROBE = `(() => {
	if (typeof window.__IE_PERF__ !== 'function') return null;
	const r = JSON.parse(window.__IE_PERF__());
	const work = Object.values(r.work ?? {});
	return {
		frames: work.reduce((n, w) => n + (w?.frames ?? 0), 0),
		createdSprites: Math.max(0, ...work.map((w) => w?.perFrame?.createdSprites?.max ?? 0)),
		play: r.play?.frames ?? 0,
	};
})()`;

/** The page's visible text, for a failure line: what screen a player would see. */
const PAGE_TEXT = `(document.body?.innerText ?? '').replace(/\\s+/g, ' ').trim().slice(0, 240)`;

/** Frames per phase of a probe reading (JSON text), for a log line. */
const phaseFrames = (text) => {
	const r = JSON.parse(text);
	return (
		Object.entries(r)
			.filter(([, v]) => v && typeof v === 'object' && typeof v.frames === 'number' && v.frames > 0)
			.map(([phase, v]) => `${phase} ${v.frames}`)
			.join(', ') || 'none'
	);
};

/** What the room says of itself: its phase and the own player's status (Flow variables). */
const ROOM = `(() => {
	const read = (id) => window.__IE_FLOW_V2__?.state?.read?.(id) ?? null;
	return { phase: read('phase'), status: read('status') };
})()`;

/**
 * Plays an ARCADE online lab on `page` (booting or booted with `?perf=1` and a room to join):
 *   1. boot: the probe reports frames; a runtime that fell back to stale data stops the run;
 *   2. wait for the room `running` with the own player in it;
 *   3. press Space (the start screen's tap) until the level mounts (`play` frames counted, or a
 *      frame creating `mountCreated` objects) and `mountQuiet` quiet polls have passed; take the MOUNT reading
 *      (boot to the mount, no Reset before it), then Reset (probe and socket counts);
 *   4. play `input` for `playSeconds` on the real frame clock, sampling the room each second;
 *   5. take the PLAY reading and the socket counts.
 * Returns `{ mount, text, ws, run }`: both readings as JSON text, the socket counts of the play and
 * what the run saw (`run.mounted` false when the level never mounted before the play began).
 */
export async function playArcadeLabSequence(page, options = {}) {
	const o = { ...ARCADE_LAB_DEFAULTS, input: SALMONS_INPUT_LOOP, log: () => {}, ...options };
	const run = { phases: {}, statuses: {}, taps: 0, mounted: false, room: [] };
	const t0 = Date.now();
	let lastRoom = '';
	/** Each change of the room's phase or the own player's status, with its second since boot. */
	const note = (r) => {
		const now = `${r?.phase}/${r?.status}`;
		if (now === lastRoom) return;
		lastRoom = now;
		run.room.push(`${Math.round((Date.now() - t0) / 1000)} s ${now}`);
	};
	/** Space, and every other time a tap in the middle of the page where the page can: a start
	 *  screen may wait for a tap and ignore the key. */
	let nudges = 0;
	const nudge = async () => {
		if (page.mouse?.click && nudges++ % 2 === 1) await page.mouse.click(640, 360);
		else await page.keyboard.press('Space');
	};

	const booted = Date.now();
	for (;;) {
		const stale = await page.evaluate('window.__IE_RUNTIME_STALE__ ?? null').catch(() => null);
		if (stale) {
			throw new LabRunError(`the runtime fell back to stale data: ${JSON.stringify(stale)}`);
		}
		const p = await page.evaluate(PROBE).catch(() => null);
		if (p && p.frames > 0) break;
		if (Date.now() - booted > o.bootMs) throw new LabRunError('the probe never reported a frame');
		await sleep(o.pollMs);
	}
	o.log(`booted in ${Math.round((Date.now() - booted) / 1000)} s`);

	const waited = Date.now();
	for (;;) {
		const r = await page.evaluate(ROOM).catch(() => null);
		note(r);
		if (r?.phase === 'running' && r.status !== 'out') break;
		if (Date.now() - waited > o.runningMs)
			throw new LabRunError(`the room never ran (phase ${r?.phase}, status ${r?.status})`);
		await nudge();
		await sleep(o.pollMs);
	}
	o.log(`room running after ${Math.round((Date.now() - waited) / 1000)} s`);
	const mountStart = Date.now();
	let quiet = -1;
	while (Date.now() - mountStart < o.mountMs) {
		await sleep(o.pollMs);
		const p = await page.evaluate(PROBE).catch(() => null);
		if (p && (p.play > 0 || p.createdSprites >= o.mountCreated) && quiet < 0) quiet = 0;
		else if (quiet >= 0) quiet++;
		// The level draws once a tap has passed the start screen (the first tap), as for a player.
		else await nudge();
		note(await page.evaluate(ROOM).catch(() => null));
		if (quiet >= o.mountQuiet) {
			run.mounted = true;
			break;
		}
	}
	o.log(
		run.mounted
			? `level mounted ${Math.round((Date.now() - mountStart) / 1000)} s after`
			: 'the level never showed a mount frame: playing from anyway',
	);

	const mount = await page.evaluate("window.__IE_PERF__('take')");
	if (!run.mounted) {
		const text = await page.evaluate(PAGE_TEXT).catch(() => '');
		o.log(`  frames by phase: ${phaseFrames(mount)}; room: ${run.room.join(' → ')}`);
		o.log(`  page text: ${text || '(none)'}`);
	}
	await page.evaluate("window.__IE_PERF__('reset')");
	await page.evaluate('window.__IE_LAB_WS__?.reset()');

	const held = new Set();
	const hold = async (keys) => {
		for (const key of [...held])
			if (!keys.includes(key)) {
				await page.keyboard.up(key);
				held.delete(key);
			}
		for (const key of keys)
			if (!held.has(key)) {
				await page.keyboard.down(key);
				held.add(key);
			}
	};
	const started = Date.now();
	const end = started + o.playSeconds * 1000;
	let playing = true;
	const sampler = (async () => {
		while (playing) {
			const r = await page.evaluate(ROOM).catch(() => null);
			note(r);
			if (r) {
				run.phases[r.phase] = (run.phases[r.phase] ?? 0) + 1;
				run.statuses[r.status] = (run.statuses[r.status] ?? 0) + 1;
			}
			await sleep(1000);
		}
	})();
	try {
		for (let i = 0; Date.now() < end; i++) {
			const [holdMs, keys] = o.input[i % o.input.length];
			if (keys.length === 1 && keys[0] === 'Space') {
				await hold([]);
				await page.keyboard.down('Space');
				await sleep(60);
				await page.keyboard.up('Space');
				run.taps++;
				await sleep(Math.max(0, holdMs - 60));
			} else {
				await hold(keys);
				await sleep(Math.max(0, Math.min(holdMs, end - Date.now())));
			}
		}
	} finally {
		playing = false;
		await hold([]);
		await sampler;
	}
	o.log(`played ${Math.round((Date.now() - started) / 1000)} s`);
	const text = await page.evaluate("window.__IE_PERF__('take')");
	const ws = await page.evaluate('window.__IE_LAB_WS__?.take() ?? null');
	// A play with the room never running, or with no frame the probe counted as play, measured a
	// lobby or an end screen: no reading.
	if (!run.phases.running || !(JSON.parse(text).play?.frames > 0)) {
		throw new LabRunError(
			`the play measured no play (frames by phase: ${phaseFrames(text)}; ` +
				`room: ${run.room.join(' → ')})`,
		);
	}
	return { mount, text, ws, run };
}
