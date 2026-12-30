import { getContext, setContext, untrack } from 'svelte';
import { Tween } from 'svelte/motion';
import {
	createRespinBoard,
	releasedCells,
	respinCellKey,
	respinSeedBoard,
	respinSpins,
	type HoldAndWinCell,
	type Position,
	type RawSymbol,
	type RespinBoard,
	type SymbolState,
} from 'engine-game';
import { TERMINAL_SYMBOL_STATES, type ReelGridTileArt } from 'engine-layout';
import { addedRowSeat, holdAndWinBlankSymbol } from 'game-config';
import { stateBet } from 'state-shared';

import { bakedRespinLandOnStop } from '../editor-scenes';
import { activeRespinMode } from './activeRespinMode.svelte';
import { coinBoardLockedCells, isCoinBoard } from './coinBoard.svelte';
import { respinBoardShape, sameRespinBoard } from './respinModes';
import { createReelLandings } from './dialRollStop';
import { eventEmitter } from './eventEmitter';
import { setFlightSeatRow } from './flights.svelte';
import { activeGrid, boardDimensions, getActiveGameConfig, getPaddingReels } from './gameConfig';
import { playReelStopSound, playSymbolLandSound } from './soundBindings';
import { cellSymbolLead, stateGameDerived } from './stateGame.svelte';
import { stateHoldAndWin } from './stateHoldAndWin.svelte';

/**
 * THE RESPIN BOARD, as this game wires it — the one-cell reels from `engine-game`
 * (`createRespinBoard`) on this game's seats, strips and sounds, plus the HELD layer and the respin
 * counter (design §4.2 of `docs/design/hold-and-win.md`). What a beat does to it lives in
 * `holdAndWinPresentation.ts`; `RespinBoard.svelte` only draws it.
 *
 * NOTHING EXISTS UNTIL A FEATURE DOES. The reels are built the first time the board is shown, so a
 * game that never receives a Hold and Win event never constructs one; until then this module is a
 * few empty fields. A COIN BOARD is the exception: the board is its base game, shown from boot and
 * never swapped out (`coinBoard.svelte.ts`).
 */
/** A count-up in flight on a held cell's label: which field it stands in for, and its tween — or a
 *  jackpot tier held at its old name until an upgrade's beam lands, or a readout printed in place
 *  of the value (an enhancement hit's "×3" before the coin counts). */
export type HeldDisplay =
	| { field: 'value' | 'factor'; tween: Tween<number> }
	| { field: 'jackpot'; jackpot: string }
	| { field: 'text'; text: string };

export const stateRespinBoard = $state({
	/** Is the respin board up in place of the reel board? */
	shown: false,
	/**
	 * What the held layer draws. A COPY of `stateHoldAndWin.cells`, taken at the beats that move a
	 * cell in or out ({@link syncHeldCells}) rather than read live, because the feature's END clears
	 * the picture while the board is still on screen showing what it paid.
	 */
	held: [] as HoldAndWinCell[],
	/**
	 * Cells drawn in the held layer that the feature's picture does not hold: a collector bonus's
	 * trigger-spin coins, kept on their seats over the bonus board until the entry collect gathers
	 * them and they clear (Phase 14b, {@link carryCells}). Empty for every other feature.
	 */
	carried: [] as HoldAndWinCell[],
	/**
	 * A held cell's presentation state, by `respinCellKey` — a beat's state while it plays
	 * (`coinStick` as it sticks, `coinBoost` as a special applies, `coinCollect` as a coin is
	 * collected, `jackpotReveal` as a jackpot lights, `mysteryReveal` as a mystery opens, `clearReel`
	 * as a streak clears), else {@link HELD_REST}.
	 */
	heldState: {} as Record<string, SymbolState>,
	/**
	 * What a held cell's LABEL reads while a count-up runs, by `respinCellKey` — the value (or a
	 * jackpot's factor) on its way from what the cell showed to what the server says it is now.
	 * Presentation only: the recorded picture already holds the final value the moment the event is
	 * played, and the label falls back to it when the count ends ({@link releaseHeldDisplay}).
	 */
	heldDisplay: {} as Record<string, HeldDisplay>,
	/** Held cells a coin board's tally pays nothing for, by `respinCellKey` — drawn dimmed. */
	dimmed: [] as string[],
	/** The "×N" a coin board's `perLine` tally marks a held cell with, by `respinCellKey`. */
	marks: {} as Record<string, string>,
	/**
	 * `note`: the beat the counter is announcing instead of the count (`respinCounterText`). `resets`
	 * and `adds` count the beats it pulses for — a reset, and an add-respins special's respins landing.
	 */
	counter: {
		show: false,
		left: 0,
		start: 0,
		resets: 0,
		adds: 0,
		note: null as 'award' | 'reset' | null,
	},
	/**
	 * The rows the board shows OPEN — every row of a board that never grows; an expanding board's
	 * open rows (design §7 11b), the rest drawn locked. A copy taken at the beats that open a row,
	 * like {@link stateRespinBoard.held}, so a row opens when its beat plays, not when it is recorded.
	 */
	rows: 0,
	/** The rows an unlock beat is opening (exclusive): the locked cells above it fade with
	 *  {@link respinUnlockFade}. 0 ⇒ none. */
	unlockingTo: 0,
	/**
	 * The most rows the open feature can ever have: rows past it are not drawn at all, not even
	 * locked. A collector bonus's (Phase 14b) — 3 rows, 4 under Expand, 5 under Force 5 on a board
	 * built for 5. 0 ⇒ every row of the board is drawn, open or locked, as for every other feature.
	 */
	drawnRows: 0,
	/**
	 * Cells that played their `land` as their own reel stopped on this respin, by `respinCellKey`
	 * (Invisible Symbols → "Play Land as each cell stops"), so the stick that follows does not play it
	 * again. Empty while the switch is off. Cleared when the stick beat has played, and at the next
	 * spin.
	 */
	landed: [] as string[],
});

/** The fade of the locked cells an unlock beat is opening. */
export const respinUnlockFade = new Tween(1);

/** The rows a respin spins: the open ones (every row while no feature set them). */
export const openRespinRows = (): number => stateRespinBoard.rows || (board?.rows ?? 0);

/**
 * The authored look of every respin cell — a tile under it and a gap between cells — handed over by
 * a mounted `respinCells` component (`RespinCellTiles`). No component mounted ⇒ the coded look: no
 * tile, no gap. Each mounted instance holds its own entry, by id; the most recently published one
 * is drawn, and unmounting one hands the board back to the one before it. `tile` names a component
 * each cell draws on instead of `art` (Phase 12c — a Cell Tile copy).
 */
export type RespinCellLook = { art?: ReelGridTileArt; tint?: string; gap: number; tile?: string };
let cellLooks = $state.raw<{ id: number; look: RespinCellLook }[]>([]);
let nextLookId = 1;

/** The look the respin board draws, or `null` for the coded one. */
export const respinCellLook = (): RespinCellLook | null => cellLooks.at(-1)?.look ?? null;

const INSIDE_CELL_TILE = Symbol('insideRespinCellTile');

/**
 * Marks a respin cell's own tile (`RespinCellTile`) for everything mounted in it. A Respin Cell
 * Tiles nested there (in the Cell Tile it draws, at any depth) must publish no look: its look would
 * replace the one that mounted it, unmounting the very tiles it sits in.
 */
export const markInsideRespinCellTile = () => setContext(INSIDE_CELL_TILE, true);
export const insideRespinCellTile = (): boolean => getContext(INSIDE_CELL_TILE) === true;

/**
 * The authored art of a LOCKED cell of an expanding board, handed over by a mounted `lockedRow`
 * component (`RespinLockedRows`). None ⇒ the coded locked overlay. Same claim model as the tiles.
 * `component` names a component each locked cell draws as instead of `art`.
 */
export type RespinLockedLook = { art?: ReelGridTileArt; tint?: string; component?: string };

const INSIDE_LOCKED_CELL = Symbol('insideRespinLockedCell');

/** Marks a locked cell's own component for everything mounted in it: a Locked Row nested there must
 *  publish no look, or it would replace the one that mounted it. */
export const markInsideRespinLockedCell = () => setContext(INSIDE_LOCKED_CELL, true);
export const insideRespinLockedCell = (): boolean => getContext(INSIDE_LOCKED_CELL) === true;

let lockedLooks = $state.raw<{ id: number; look: RespinLockedLook }[]>([]);

export const respinLockedLook = (): RespinLockedLook | null => lockedLooks.at(-1)?.look ?? null;

export const claimRespinLockedLook = () => {
	const id = nextLookId++;
	return {
		set: (look: RespinLockedLook) => {
			const others = untrack(() => lockedLooks.filter((entry) => entry.id !== id));
			lockedLooks = [...others, { id, look }];
		},
		release: () => {
			lockedLooks = untrack(() => lockedLooks.filter((entry) => entry.id !== id));
		},
	};
};

/** Start publishing a look; returns its setter and its release. */
export const claimRespinCellLook = () => {
	const id = nextLookId++;
	return {
		// `untrack`: a component calls these from its effects, which must not come to depend on the
		// list they write.
		set: (look: RespinCellLook) => {
			const others = untrack(() => cellLooks.filter((entry) => entry.id !== id));
			cellLooks = [...others, { id, look }];
		},
		release: () => {
			cellLooks = untrack(() => cellLooks.filter((entry) => entry.id !== id));
		},
	};
};

let board = $state.raw<RespinBoard | null>(null);
/** The respin mode {@link board} was built for. */
let boardMode: string | undefined;

/** The respin board's reels, or `null` before the first feature built them. */
export const currentRespinBoard = (): RespinBoard | null => board;

/** The active respin mode's empty cell, as the server picks it (`respinModeRules`). */
export const respinBlank = (): string =>
	activeRespinMode()?.blank ?? holdAndWinBlankSymbol(getActiveGameConfig());

/**
 * The strip a cell of column `reel` rolls through — the active respin mode's AUTHORED strips
 * (`paddingReels[<its game type>]`, `respin` for the default mode; every Hold and Win preset authors
 * them: coins, specials and blanks), else the base game's, so a config
 * without them still visibly spins. Read from the config even when the RGS is authoritative: the
 * generated in-play strip (`getPaddingReels`) is every symbol once, so the cells rolled the base
 * game's pictures — art a respin can never land, sliced at every cell edge by the one-row window.
 */
const respinStrip = (reel: number): RawSymbol[] => {
	const respin = getActiveGameConfig().paddingReels[activeRespinMode()?.gameType ?? 'respin'] ?? [];
	const strips = respin.length > 0 ? respin : getPaddingReels('basegame');
	return (strips[reel] ?? strips[0] ?? []) as RawSymbol[];
};

/** Columns that have already sounded their stop on the current respin — one stop cue per column. */
let soundedColumns: number[] = [];

const onCellStopping = (reel: number) => {
	if (soundedColumns.includes(reel)) return;
	soundedColumns = [...soundedColumns, reel];
	playReelStopSound(reel, stateBet.isTurbo);
};

/** The reels of the respin that is spinning, for what waits on one of them landing. */
const landings = createReelLandings();

/** Resolves as every cell of the respin's reel `stopReel` (1 = the leftmost) has landed
 *  (`landingReel` where that one has nothing to spin). */
export const respinReelLanded = landings.landed;

/**
 * One cell came to rest: under "Play Land as each cell stops" a coin lands HERE — its `land` art is
 * the cell's to draw (`respinCellStopState`), and its landing cue plays now rather than when the
 * coins stick. An empty cell has nothing to land.
 */
const onCellLand = (reel: number, row: number, symbol: RawSymbol) => {
	landings.cellLanded(reel);
	if (!bakedRespinLandOnStop() || symbol.name === respinBlank()) return;
	stateRespinBoard.landed.push(respinCellKey(reel, row));
	playSymbolLandSound(symbol.name, 1);
};

/** Cells still playing the `land` their own stop started, by key — resolved by the cell's
 *  completion (`RespinCell`). Never read reactively. */
const cellLandings: Record<string, () => void> = {};

/**
 * The symbol cell `(reel, row)` is still playing the `land` it started as its reel stopped, or
 * `undefined` once that has finished — or when it never landed on its stop (the switch off, the
 * blank).
 */
export const landingSymbol = (reel: number, row: number): RawSymbol | undefined => {
	if (!stateRespinBoard.landed.includes(respinCellKey(reel, row))) return undefined;
	const window = board
		?.cellAt(reel, row)
		?.cellReel.reelState.symbols.find((symbol) => symbol.symbolIndex === 1);
	return window?.symbolState === 'land' ? window.rawSymbol : undefined;
};

/** Arm a cell's landing: its next completion resolves `resolve`. */
export const armCellLanding = (key: string, resolve: () => void) => {
	cellLandings[key] = resolve;
};

/** A cell's `land` reported complete. */
export const completeCellLanding = (key: string) => {
	const resolve = cellLandings[key];
	delete cellLandings[key];
	resolve?.();
};

/**
 * The rows the feature opens with — the recorded picture's on an expanding board, else the grid's
 * (`HoldAndWinSnapshot.rows`: absent ⇒ the board never grows). A feature with no `rows` on a board
 * built taller for another mode — the partner's collector bonus without Expand — keeps the grid's.
 */
const enteringRows = (respinBoard: RespinBoard): number =>
	Math.min(respinBoard.rows, stateHoldAndWin.rows ?? boardDimensions().y);

/**
 * Where a respin row DRAWS, on the board's row lattice. A row past the base grid — an expanding
 * board's unlocked row, Expand's, the super bonus's — draws one pitch further down for each, or, under
 * Game Config `addRowsAt: 'above'`, one pitch further up (row `base` at `-1`, the next at `-2`), or,
 * under `split`, alternately below and above (`addedRowSeat`). The row's INDEX never changes (a held
 * cell keeps its row); only where it is drawn does.
 */
export const respinSeatRow = (row: number): number => {
	const base = boardDimensions().y;
	return row >= base ? addedRowSeat(row, base, activeRespinMode()?.block.addRowsAt) : row;
};

// A flight to or from a respin cell leaves from where the cell draws.
setFlightSeatRow((row) => (stateRespinBoard.shown ? respinSeatRow(row) : row));

/** The top row the board draws, on its lattice: 0, or above it while rows are added on top. Where
 *  the coded counter and dials stand above the board. */
export const respinTopSeatRow = (): number => {
	const addRowsAt = activeRespinMode()?.block.addRowsAt;
	if (addRowsAt !== 'above' && addRowsAt !== 'split') return 0;
	const drawn = stateRespinBoard.drawnRows || openRespinRows();
	if (addRowsAt === 'above') return Math.min(0, respinSeatRow(Math.max(0, drawn - 1)));
	// `split`: the last row is not always the highest — the highest is the last one added above.
	let top = 0;
	for (let row = 0; row < drawn; row += 1) top = Math.min(top, respinSeatRow(row));
	return top;
};

/**
 * The reels, built on first use and rebuilt for another respin mode or a board whose size changed —
 * each mode plays on its own rules and strips. An expanding board builds every cell of its `maxRows`
 * up front — the rows past the base grid sit on the same lattice, one pitch each further out, where
 * `addRowsAt` seats them ({@link respinSeatRow}) — and draws the ones not yet open as locked.
 */
const ensureBoard = (): RespinBoard => {
	const { x: reels, y: gridRows } = boardDimensions();
	// Only an expanding board grows past the grid; any other keeps the grid's rows, which the server's
	// declared window may have reconciled away from the config's.
	const { mode, rows } = respinBoardShape(activeRespinMode(), gridRows);
	if (board && sameRespinBoard({ ...board, mode: boardMode }, { mode, reels, rows })) return board;
	boardMode = mode;
	board = createRespinBoard({
		reels,
		rows,
		symbolHeight: () => stateGameDerived.boardGeometry().rowPitchLocal,
		symbolLead: (reel, row) => cellSymbolLead(reel, respinSeatRow(row)),
		initial: respinSeedBoard({ reels, rows, blank: respinBlank() }),
		blank: respinBlank,
		onCellStopping: (reel) => onCellStopping(reel),
		onCellLand,
		spinProfile: stateGameDerived.respinSpinProfile,
	});
	return board;
};

/**
 * Bring the held layer in line with the client's picture of the feature. A cell that left it (a
 * streak's collect, a column sweep, a server snapshot correcting us) has its reel settled back to
 * the blank — its reel still shows whatever it last landed on, and that is what would reappear.
 */
export const syncHeldCells = () => {
	const picture = $state.snapshot(stateHoldAndWin.cells);
	const carried = $state
		.snapshot(stateRespinBoard.carried)
		.filter((cell) => !picture.some((held) => held.reel === cell.reel && held.row === cell.row));
	const next = carried.length ? [...picture, ...carried] : picture;
	for (const { reel, row } of releasedCells(stateRespinBoard.held, next)) {
		board?.settleCell(reel, row, { name: respinBlank() });
		delete stateRespinBoard.heldState[respinCellKey(reel, row)];
		delete stateRespinBoard.heldDisplay[respinCellKey(reel, row)];
	}
	stateRespinBoard.held = next;
};

/**
 * Swap the reel board out and the respin board in, held cells and all: the coins stay exactly where
 * they landed and every other cell is blank, so the swap shows in the same frame as the counter.
 * Idempotent: on a board that is already up it only re-syncs the held layer.
 */
export const showRespinBoard = () => {
	if (stateRespinBoard.shown) {
		syncHeldCells();
		return;
	}
	const respinBoard = ensureBoard();
	stateRespinBoard.rows = enteringRows(respinBoard);
	stateRespinBoard.held = $state.snapshot(stateHoldAndWin.cells);
	stateRespinBoard.carried = [];
	stateRespinBoard.drawnRows = 0;
	stateRespinBoard.heldState = {};
	stateRespinBoard.heldDisplay = {};
	stateRespinBoard.dimmed = [];
	stateRespinBoard.marks = {};
	if (stateRespinBoard.landed.length > 0) stateRespinBoard.landed = [];
	respinBoard.settle(
		respinSeedBoard({ reels: respinBoard.reels, rows: respinBoard.rows, blank: respinBlank() }),
	);
	stateRespinBoard.shown = true;
};

/**
 * Put the reel board, still hidden under the respin board, at rest on the feature's FINAL board: each
 * held coin on its seat, every other cell blank. Without it the reels come back on the trigger spin's
 * board (or the boot board after a resume), so the big win that follows plays over a board the
 * feature had long replaced. The reels' strips are padded — one row above and below the window.
 */
export const settleReelsOnHeldCells = () => {
	const grid = activeGrid();
	const held = Object.fromEntries(
		$state
			.snapshot(stateRespinBoard.held)
			.map((cell) => [respinCellKey(cell.reel, cell.row), cell.symbol]),
	);
	const blank = (): RawSymbol => ({ name: respinBlank() });
	const board = Array.from({ length: grid.reels }, (_r, reel) => [
		blank(),
		...Array.from(
			{ length: grid.rowsForReel(reel) },
			(_c, row) => held[respinCellKey(reel, row)] ?? blank(),
		),
		blank(),
	]);
	eventEmitter.broadcast({ type: 'boardSettle', board });
};

/**
 * Swap back to the reel board. The held layer empties with it. Announced here rather than by the
 * end beat, so the safety net in `presentReveal` (a feature whose end never arrived) is heard too.
 * A coin board has no reel board to go back to: it stays up, cleared to the blank for the next base
 * spin.
 */
export const hideRespinBoard = () => {
	if (!stateRespinBoard.shown) return;
	if (isCoinBoard()) {
		board?.settle(respinSeedBoard({ reels: board.reels, rows: board.rows, blank: respinBlank() }));
	} else {
		stateRespinBoard.shown = false;
		stateRespinBoard.rows = 0;
		stateRespinBoard.drawnRows = 0;
	}
	stateRespinBoard.held = [];
	stateRespinBoard.carried = [];
	stateRespinBoard.heldState = {};
	stateRespinBoard.heldDisplay = {};
	stateRespinBoard.dimmed = [];
	stateRespinBoard.marks = {};
	if (stateRespinBoard.landed.length > 0) stateRespinBoard.landed = [];
	stateRespinBoard.counter.show = false;
	stateRespinBoard.counter.note = null;
	eventEmitter.broadcast({ type: 'respinBoardHide' });
};

/**
 * Draw `cells` in the held layer though the feature does not hold them — a collector bonus's
 * trigger-spin coins, which its entry collect gathers before they clear. They stay through every
 * sync until {@link dropCarried} lets them go.
 */
export const carryCells = (cells: readonly HoldAndWinCell[]) => {
	if (cells.length === 0) return;
	stateRespinBoard.carried = [
		...stateRespinBoard.carried,
		...cells.map(({ reel, row, symbol }) => ({ reel, row, symbol })),
	];
	syncHeldCells();
};

/** Stop carrying the cells at these positions; the next sync takes them off the board. */
export const dropCarried = (cells: readonly Position[]) => {
	if (stateRespinBoard.carried.length === 0) return;
	stateRespinBoard.carried = stateRespinBoard.carried.filter(
		(cell) => !cells.some((gone) => gone.reel === cell.reel && gone.row === cell.row),
	);
};

/** Spin every free cell onto what `cells` names for it; resolves when the last one has landed. A
 *  coin board's locked cells are not free. */
export const spinRespinCells = async (cells: HoldAndWinCell[]) => {
	if (!board || !stateRespinBoard.shown) return;
	soundedColumns = [];
	if (stateRespinBoard.landed.length > 0) stateRespinBoard.landed = [];
	const spins = respinSpins({
		reels: board.reels,
		rows: openRespinRows(),
		held: stateRespinBoard.held,
		reveal: cells,
		blank: respinBlank(),
		locked: coinBoardLockedCells(),
	});
	landings.start(spins.map((spin) => spin.reel));
	await board.spin({ spins, padding: respinStrip });
};

/** Open the board to `rows` rows — an unlock beat, or a resume correcting the board. */
export const openRespinRowsTo = (rows: number) => {
	if (board) stateRespinBoard.rows = Math.min(board.rows, Math.max(1, rows));
};

/** What a held cell plays between beats. Unauthored it inherits `static`. */
export const HELD_REST: SymbolState = 'coinIdle';

/** Pending beats of held cells, resolved by the cell's `oncomplete`. Never read reactively. */
const heldBeats: Record<string, () => void> = {};

/**
 * Put the held cells at these positions on `state` and return their keys, for the caller to arm and
 * await. A position the held layer does not draw is skipped — nothing there could ever report.
 */
export const startHeldBeat = (cells: Position[], state: SymbolState): string[] => {
	const held = stateRespinBoard.held.map((cell) => respinCellKey(cell.reel, cell.row));
	return cells
		.map((cell) => respinCellKey(cell.reel, cell.row))
		.filter((key, i, keys) => held.includes(key) && keys.indexOf(key) === i)
		.map((key) => {
			stateRespinBoard.heldState[key] = state;
			return key;
		});
};

/** Arm a held cell's beat: the next completion it reports resolves `resolve`. */
export const armHeldBeat = (key: string, resolve: () => void) => {
	heldBeats[key] = resolve;
};

/**
 * The states a held cell plays on its way OUT — a mystery opening before it becomes something else,
 * a streak's coin leaving. They are not settled back to {@link HELD_REST} (that would show the old
 * symbol again for a frame); the sync that follows replaces or removes the cell.
 */
const TERMINAL_STATES: ReadonlySet<string> = new Set(TERMINAL_SYMBOL_STATES);

const settles = (state: SymbolState | undefined, terminal: boolean) =>
	state !== undefined && state !== HELD_REST && (terminal || !TERMINAL_STATES.has(state));

/** A held cell reported its animation complete: its beat state settles to {@link HELD_REST} (a
 *  terminal one holds), its beat resolves. */
export const completeHeldBeat = (key: string) => {
	if (settles(stateRespinBoard.heldState[key], false)) stateRespinBoard.heldState[key] = HELD_REST;
	const resolve = heldBeats[key];
	delete heldBeats[key];
	resolve?.();
};

/**
 * Settle these held cells back to {@link HELD_REST} — a beat whose cap or a slam won must not leave a
 * cell mid-state. A terminal state holds unless `terminal` (a cell that played its way out and was not,
 * after all, replaced or removed).
 */
export const settleHeldBeats = (keys: string[], { terminal = false } = {}) => {
	for (const key of keys) {
		if (settles(stateRespinBoard.heldState[key], terminal)) {
			stateRespinBoard.heldState[key] = HELD_REST;
		}
		delete heldBeats[key];
	}
};

/**
 * Start a count-up on a held cell's label at `from` and return its tween; the caller moves it
 * (`tween.set`) and ends it with {@link releaseHeldDisplay}. A count already running on that cell is
 * replaced — the newest beat owns the label.
 */
export const holdHeldDisplay = (key: string, field: 'value' | 'factor', from: number) => {
	const tween = new Tween(from);
	stateRespinBoard.heldDisplay[key] = { field, tween };
	return tween;
};

/**
 * Print `text` on a held cell's label in place of a count-up held by {@link holdHeldDisplay}, then
 * hand the label back to that count: the returned undo restores it — a no-op if a later beat already
 * owns the label.
 */
export const showHeldText = (key: string, text: string) => {
	const display = stateRespinBoard.heldDisplay[key];
	stateRespinBoard.heldDisplay[key] = { field: 'text', text };
	// Read back: the store keeps its own proxy of the object, and the undo compares against that.
	const readout = stateRespinBoard.heldDisplay[key];
	return () => {
		if (stateRespinBoard.heldDisplay[key] !== readout) return;
		if (display) stateRespinBoard.heldDisplay[key] = display;
		else delete stateRespinBoard.heldDisplay[key];
	};
};

/** End a count-up: the label reads the cell's recorded value again. A no-op if a later count (or a
 *  board that came down) already replaced this one. */
export const releaseHeldDisplay = (key: string, tween: Tween<number>) => {
	const display = stateRespinBoard.heldDisplay[key];
	if (display && 'tween' in display && display.tween === tween) {
		delete stateRespinBoard.heldDisplay[key];
	}
};

/** Pin a held jackpot coin's label at tier `jackpot` until {@link releaseHeldJackpot}. */
export const holdHeldJackpot = (key: string, jackpot: string) => {
	stateRespinBoard.heldDisplay[key] = { field: 'jackpot', jackpot };
};

/** The label reads the coin's recorded tier again — unless a later count already owns it. */
export const releaseHeldJackpot = (key: string) => {
	if (stateRespinBoard.heldDisplay[key]?.field === 'jackpot')
		delete stateRespinBoard.heldDisplay[key];
};
