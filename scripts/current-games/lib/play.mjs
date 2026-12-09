// The screen-script interpreter: plays one scenario of `screens/<gameType>.json` against a booted
// page through `window.__IE_DETERMINISM__` (apps/lines/src/game/determinism.ts). Every wait is on a
// state the game reports, never on wall time, so both runtimes reach each screen at the frame their
// own game logic puts it on.
//
// Ops (one object per step, `op` names it):
//   waitFor  { until, maxFrames, fallback }   the page's own waitFor (`until`: screen/inSet/idle/
//                                   loaded/playerIn/winLevel), stepped in-page with one draw
//   until    { until, maxFrames, batch = 10, fallback, tapHeld }   step in `batch`-frame slices
//                                   until a harness-side test holds — adds `winLevelIn: [..]`,
//                                   `winAbove: n`, `cue: name` (a Flow v2 cue the probe records
//                                   after this op starts; the cue's own frame becomes the anchor),
//                                   `anyOf: [..]`, `tapHeld: true` (a tap-held screen is up, below).
//                                   `fallback: true` carries on at `maxFrames` instead of failing
//                                   (a project whose win ladder has other aliases): still the same
//                                   frame on both sides, and for a `cue` that frame is the anchor
//   step     { frames, from, tapHeld }   N frames; `from: 'cue'` steps to the last `until` cue's
//                                   anchor + N, failing if that frame is already behind
//   space                           a two-frame Space tap (spin from idle, tap past a hold)
//   hold  { key, frames }           hold a key (`ArrowLeft`, `ArrowRight`) for N frames, then let
//                                   go (an arcade game steers while its key is down)
//   tapToStart                      a Space tap only while a tap-to-start screen covers the board
//   force    { beat }               hold a forced beat for this session's next round (`…/force`)
//   settle   { maxFrames, tapEvery }   step until idle, tapping every `tapEvery` frames
//   spinUntilWin { maxSpins }      spin until a spin shows a win (the seed decides which); stops
//                                   on the first frame the win is on show. Taps every tap-held
//                                   screen its spins show, as the player spinning for a win does
//   tap   { cell: [reel, row] }    a match-3 board: press and release the cell (select it, or swap
//                                   it with the selected neighbour), then wait for the board
//   swap  { from: [r, w], to: [r, w] | legal: true|false, maxFrames }   a match-3 board: drag from
//                                   one cell onto its neighbour, as a player swipes, then wait until
//                                   that move has played out (the board counts it and is no longer
//                                   busy). Rows are the board's visible rows, 0 at the top. `legal`
//                                   picks the pair from the board on screen instead: the first swap
//                                   that matches, or the first that does not (`engine-mechanics`'
//                                   own rules, so the script follows whatever the seed dealt).
//                                   Both take `orUntil` (an `until` test): a move whose flow holds
//                                   it (a round-over screen waiting on its tap) ends there instead
//   capture  { screen }             screenshot + the probe state at that frame
//
// A TAP-HELD screen is a container the game's own Flow shows with `showContainer{awaitComplete}`
// (a feature intro or outro that waits on "tap to continue"), on show while a round runs. Nothing
// but a tap releases it, so a wait that never taps stalls behind it. `tapHeld: true` on `until` or
// `step` taps each such screen once, at the first `TAP_BATCH`-frame slice it is up in, as a player
// does; the frames keep their count, and a game whose Flow holds nothing steps as before.

import { canSwap, createBoard, findMoves } from '../../../packages/engine-mechanics/src/board.js';

const DEFAULT_MAX_FRAMES = 3600;
/** Frames a scripted swap's drag takes, press to release. */
const DRAG_FRAMES = 6;
/** The slice a `tapHeld` wait looks for a tap-held screen in, as `until`'s default batch. */
const TAP_BATCH = 10;
/** Frames a Space tap takes (`space`). */
const TAP_FRAMES = 2;

class ScriptError extends Error {}

/**
 * The containers the game's Flow (`runtime.json`'s `flowV2`) shows with
 * `showContainer{awaitComplete}`: its top graph's and each mode's, as the runtime's
 * `awaitCompleteContainerIds` (packages/engine-flow-v2) reads them.
 */
export const tapHeldScreens = (flowV2) => [
	...new Set(
		[flowV2?.graph, ...Object.values(flowV2?.modes ?? {}).map((mode) => mode?.graph)]
			.flatMap((graph) => graph?.nodes ?? [])
			.filter((node) => node.kind === 'showContainer' && node.awaitComplete === true)
			.map((node) => node.ref),
	),
];

// Cues the probe recorded after `since` (the state an `until` op started from): later frames, and
// any at its frame past the ones it already listed (an I/O answer between frames records there).
export const cuesSince = (since, s) => {
	const seenAtFrame = (since.cues ?? []).filter((c) => c.frame === since.frame).length;
	let atFrame = 0;
	return (s.cues ?? []).filter(
		(c) => c.frame > since.frame || (c.frame === since.frame && ++atFrame > seenAtFrame),
	);
};

const matches = (until, s) =>
	(until.anyOf === undefined || until.anyOf.some((c) => matches(c, s))) &&
	(until.screen === undefined ||
		(until.inSet
			? s.screens.includes(until.screen)
			: s.screens[s.screens.length - 1] === until.screen)) &&
	(until.idle === undefined || s.idle === until.idle) &&
	(until.loaded === undefined || s.loaded === until.loaded) &&
	(until.playerIn === undefined || s.playerIn === until.playerIn) &&
	(until.winLevel === undefined || (s.winLevel ?? null) === until.winLevel) &&
	(until.winLevelIn === undefined || until.winLevelIn.includes(s.winLevel)) &&
	(until.winAbove === undefined || s.win > until.winAbove) &&
	(until.cue === undefined || s.fresh.some((c) => c.cue === until.cue)) &&
	(until.tapHeld === undefined || (s.tapHeld !== undefined) === until.tapHeld) &&
	(until.boardBusy === undefined || (s.board?.busy ?? false) === until.boardBusy) &&
	(until.boardMoves === undefined || (s.board?.moves ?? 0) >= until.boardMoves);

/** The first swap on `cells` (column-major gem names) that matches, or with `legal: false` the
 *  first neighbouring pair that does not; `undefined` when there is none. */
export const pickSwap = (cells, legal, minRun) => {
	const board = createBoard({
		cols: cells.length,
		rows: cells[0]?.length ?? 0,
		cells: cells.map((column) => column.map((name) => ({ name }))),
		...(minRun ? { minRun } : {}),
	});
	if (legal) {
		const move = findMoves(board, { limit: 1 })[0];
		return move && { from: [move.from.reel, move.from.row], to: [move.to.reel, move.to.row] };
	}
	for (let reel = 0; reel < board.cols; reel++)
		for (let row = 0; row < board.rows; row++)
			for (const [r, w] of [
				[reel + 1, row],
				[reel, row + 1],
			])
				if (r < board.cols && w < board.rows && !canSwap(board, { reel, row }, { reel: r, row: w }))
					return { from: [reel, row], to: [r, w] };
	return undefined;
};

/**
 * `page` is `openPage()`'s handle, `draw` the scenario's draw mode (`last` or the canary's
 * `every`), `force(beat)` posts to the game's mock, `capture(screen, state)` stores a screenshot,
 * `note(text)` reports how a `cue` anchor was set (the cue's frame, or the fallback's), `held` the
 * containers the game's Flow holds for a tap (`tapHeldScreens`).
 */
export async function playScenario(
	scenario,
	{ page, draw, force, capture, trace, note, held = [] },
) {
	const api = (call) => page.evaluate(`window.__IE_DETERMINISM__.${call}`);
	const state = () => api('state()');
	const step = (frames) => api(`step(${Number(frames)}, { draw: '${draw}' })`);
	const space = async () => {
		await page.key('keyDown');
		await step(TAP_FRAMES);
		await page.key('keyUp');
	};
	const waitFor = async (until, maxFrames = DEFAULT_MAX_FRAMES) => {
		const r = await api(`waitFor(${JSON.stringify({ ...until, maxFrames, draw })})`);
		return r.ok ? r.state : null;
	};
	const heldIds = new Set(held);
	const tapped = new Set();
	/** The tap-held screen `s` shows during a round and not yet tapped since it showed, if any. */
	const untapped = (s) => {
		for (const id of tapped) if (!s.screens.includes(id)) tapped.delete(id);
		return s.idle ? undefined : s.screens.find((id) => heldIds.has(id) && !tapped.has(id));
	};
	const tapHeld = async (id) => {
		tapped.add(id);
		await space();
	};
	const until = async (
		test,
		maxFrames = DEFAULT_MAX_FRAMES,
		batch = TAP_BATCH,
		tapping = false,
	) => {
		const since = await state();
		for (let ran = 0; ; ran += batch) {
			const s = ran ? await state() : since;
			s.fresh = cuesSince(since, s);
			s.tapHeld = untapped(s);
			if (matches(test, s)) return s;
			if (ran >= maxFrames) return null;
			if (tapping && s.tapHeld) await tapHeld(s.tapHeld);
			await step(batch);
		}
	};
	/** Exactly `frames` frames, tapping each tap-held screen once in the slice it shows in. */
	const stepTapping = async (frames) => {
		if (!heldIds.size) return step(frames);
		let s = await state();
		const end = s.frame + frames;
		while (s.frame < end) {
			const id = untapped(s);
			if (id && end - s.frame >= TAP_FRAMES) await tapHeld(id);
			else await step(Math.min(TAP_BATCH, end - s.frame));
			s = await state();
		}
	};
	/** A board cell's centre on the page (the probe's `cellPoint`), or a script error. */
	const cellPoint = async (i, op, [reel, row]) => {
		const point = await api(`cellPoint(${Number(reel)}, ${Number(row)})`);
		if (!point) throw new ScriptError(`step ${i + 1} (${op.op}): no board cell ${reel},${row}`);
		return point;
	};
	/** Press at `from`, move to `to` over {@link DRAG_FRAMES} frames, release there. */
	const drag = async (from, to) => {
		await page.mouse('mouseMoved', from.x, from.y);
		await page.mouse('mousePressed', from.x, from.y);
		await step(1);
		for (let f = 1; f <= DRAG_FRAMES; f++) {
			const t = f / DRAG_FRAMES;
			await page.mouse('mouseMoved', from.x + (to.x - from.x) * t, from.y + (to.y - from.y) * t);
			await step(1);
		}
		await page.mouse('mouseReleased', to.x, to.y);
		await step(1);
	};
	/** Step until the board has counted at least `moves` swaps and is idle (or `orUntil` holds). */
	const boardSettled = (moves, op) =>
		until(
			{
				anyOf: [
					{ boardMoves: moves, boardBusy: false },
					...(op.orUntil ? [{ ...op.orUntil, boardMoves: moves }] : []),
				],
			},
			op.maxFrames ?? DEFAULT_MAX_FRAMES,
		);
	let anchor;
	const fail = (i, op, s) =>
		new ScriptError(
			`step ${i + 1} (${op.op}${op.screen ? ` ${op.screen}` : ''}): not reached — ` +
				JSON.stringify(s ?? {}),
		);

	for (const [i, op] of scenario.steps.entries()) {
		switch (op.op) {
			case 'waitFor': {
				if (!(await waitFor(op.until, op.maxFrames)) && !op.fallback)
					throw fail(i, op, await state());
				break;
			}
			case 'until': {
				const s = await until(op.until, op.maxFrames, op.batch, op.tapHeld === true);
				if (!s && !op.fallback) throw fail(i, op, await state());
				if (op.until.cue === undefined) break;
				const cue = s?.fresh.find((c) => c.cue === op.until.cue);
				anchor = cue ? cue.frame : (await state()).frame;
				note?.(
					cue
						? `cue \`${op.until.cue}\` at frame ${anchor}`
						: `cue \`${op.until.cue}\` not fired: fallback at frame ${anchor}`,
				);
				break;
			}
			case 'step': {
				if (op.from === undefined) {
					await (op.tapHeld ? stepTapping(op.frames) : step(op.frames));
					break;
				}
				if (op.from !== 'cue' || anchor === undefined)
					throw new ScriptError(
						`step ${i + 1}: \`from: '${op.from}'\` needs a \`cue\` until before it`,
					);
				const left = anchor + op.frames - (await state()).frame;
				if (left < 0)
					throw new ScriptError(
						`step ${i + 1}: cue frame ${anchor} + ${op.frames} is ${-left} frame(s) behind`,
					);
				if (left) await step(left);
				break;
			}
			case 'space':
				await space();
				break;
			case 'hold':
				await page.key('keyDown', op.key);
				await step(op.frames);
				await page.key('keyUp', op.key);
				break;
			case 'tapToStart':
				if (!(await state()).playerIn) await space();
				break;
			case 'force':
				await force(op.beat);
				break;
			case 'settle': {
				const max = op.maxFrames ?? 7200;
				const every = op.tapEvery ?? 600;
				let settled = false;
				for (let ran = 0; ran < max && !settled; ran += every) {
					settled = Boolean(await waitFor({ idle: true }, every));
					if (!settled) await space();
				}
				if (!settled) throw fail(i, op, await state());
				break;
			}
			case 'spinUntilWin': {
				let won = false;
				for (let n = 0; n < (op.maxSpins ?? 12) && !won; n++) {
					await space();
					if (!(await waitFor({ idle: false }, 600))) throw fail(i, op, await state());
					const s = await until(
						{ anyOf: [{ idle: true }, { winAbove: 0 }] },
						3600,
						TAP_BATCH,
						true,
					);
					if (!s) throw fail(i, op, await state());
					won = s.win > 0;
				}
				if (!won) throw fail(i, op, await state());
				break;
			}
			case 'tap': {
				const before = (await state()).board?.moves ?? 0;
				const at = await cellPoint(i, op, op.cell);
				await drag(at, at);
				// A swap a tap starts is already busy by the frame after the release.
				if (!(await boardSettled(before, op))) throw fail(i, op, await state());
				break;
			}
			case 'swap': {
				const now = await state();
				const before = now.board?.moves ?? 0;
				const pair =
					op.legal === undefined
						? op
						: now.board && pickSwap(now.board.cells, op.legal, now.board.minRun);
				if (!pair) throw fail(i, op, now);
				await drag(await cellPoint(i, op, pair.from), await cellPoint(i, op, pair.to));
				if (!(await boardSettled(before + 1, op))) throw fail(i, op, await state());
				break;
			}
			case 'capture':
				await capture(op.screen, await state());
				break;
			default:
				throw new ScriptError(`step ${i + 1}: unknown op "${op.op}"`);
		}
		if (trace) trace(i, op, await state());
	}
}
