/**
 * The held force every mock answers for the in-game debug window (`DebugForcePanel` in apps/lines):
 *
 *   GET  …/forces?sid=<sid>               → { ok, allowed, menu: ForceEntry[], held: string | null }
 *   POST …/force?sid=<sid>&beat=<spec>    → held for that session's next round (`beat=` clears it)
 *
 * A `ForceEntry` is `{ spec, label, group }`: `spec` is what `…/force` takes, so the window holds an
 * entry without knowing any mock's grammar. Forcing is an authoring tool: a mock built without
 * `allowForce` answers both routes with `allowed: false` / 403, never a forced round.
 *
 * `parseBaseForce` is the grammar of the mocks that had none (lines / ways / cluster / scatter, book):
 *   feature     the round enters the free-spin feature
 *   retrigger   the feature's first free spin lands the trigger again (with `feature`, or on its own
 *               for a round that enters the feature by itself)
 *   wilds       every feature wild lands (expanding / growing wilds)
 *   bigwin      the book mock's captured top-tier board
 *   win:<x>     the base spin pays at least x × the stake
 *   symbol:<S>:<n>  the base spin pays symbol S for n of a kind (a line or a way n reels long, a
 *               cluster of n, n anywhere), the board built by `boardWithSymbolWin`
 */

/** The win steps the window offers: a small win and the big-win ladder the harness forces. */
export const WIN_STEPS = [1, 5, 10, 20, 40, 70, 120];

/** @typedef {{ spec: string, label: string, group: string }} ForceEntry */

/** The menu entries for the forced-win steps. */
export const winEntries = () =>
	WIN_STEPS.map((x) => ({ spec: `win:${x}`, label: `Win ≥ ${x}× stake`, group: 'Wins' }));

/**
 * The menu entries for every symbol win the paytable prices: each symbol's paying counts, from
 * `minCount` (the smallest cluster or pay-anywhere count that pays at all; a row below it is reached
 * at `minCount`, the row being a threshold there) up to `maxCount` (the reels of a line or ways game,
 * the cells of a cluster or pay-anywhere one).
 *
 * @param {[string, Record<string, number> | undefined][]} rows each symbol with its price row
 * @param {number} maxCount
 * @param {number} [minCount]
 */
export const symbolWinEntries = (rows, maxCount, minCount = 1) =>
	rows.flatMap(([symbol, row]) =>
		[
			...new Set(
				Object.entries(row ?? {})
					.filter(([count, mult]) => Number.isInteger(Number(count)) && mult > 0)
					.map(([count]) => Math.max(Number(count), minCount)),
			),
		]
			.filter((count) => count <= maxCount)
			.sort((a, b) => a - b)
			.map((count) => ({
				spec: `symbol:${symbol}:${count}`,
				label: `${symbol} × ${count}`,
				group: 'Symbol wins',
				symbol,
			})),
	);

/**
 * The cells a forced symbol win is drawn on, in order: along `payline` (a row per reel) for a lines
 * game, one cell per reel for ways, and a snake across the rows (each cell next to the one before)
 * for cluster and pay-anywhere, so the first `count` of them make the win.
 *
 * @param {string[][]} board
 * @param {{ winModel: string, payline?: number[] }} o
 */
export const symbolWinPath = (board, { winModel, payline }) => {
	if (winModel === 'lines' && payline)
		return payline.map((row, reel) => [reel, Math.min(row, board[reel].length - 1)]);
	if (winModel === 'lines' || winModel === 'ways') return board.map((_column, reel) => [reel, 0]);
	const rows = Math.max(...board.map((column) => column.length));
	const cells = [];
	for (let row = 0; row < rows; row++) {
		const reels = board.map((_column, reel) => reel);
		for (const reel of row % 2 ? reels.reverse() : reels)
			if (row < board[reel].length) cells.push([reel, row]);
	}
	return cells;
};

/**
 * A board that pays `symbol` for exactly `count` of a kind: every other `symbol` and every wild is
 * replaced (cycling through the `others`, so the replacements do not line up into a win of their
 * own), the trigger `scatter` with them, then the first `count` cells of `path` take `symbol`.
 *
 * @param {string[][]} dealt
 * @param {{ symbol: string, count: number, path: [number, number][], others: string[],
 *   clear: string[] }} o `clear`: the wilds and the trigger symbol
 */
export const boardWithSymbolWin = (dealt, { symbol, count, path, others, clear }) => {
	const swap = others.filter((s) => s !== symbol);
	let next = 0;
	const board = dealt.map((column) =>
		column.map((cell) =>
			cell === symbol || clear.includes(cell) ? swap[next++ % swap.length] : cell,
		),
	);
	for (const [reel, row] of path.slice(0, count)) board[reel][row] = symbol;
	return board;
};

/**
 * @param {string} spec
 * @param {{ feature?: boolean, retrigger?: boolean, wilds?: boolean, bigWin?: boolean,
 *   symbolWin?: (symbol: string, count: number) => string | null }} can what this game deals;
 *   `symbolWin` answers why a symbol win cannot be dealt, or null
 * @returns {{ force: { feature?: true, retrigger?: true, wilds?: true, bigWin?: true, winX?: number,
 *   symbolWin?: { symbol: string, count: number } } } | { errors: string[] }}
 */
export const parseBaseForce = (spec, can) => {
	const force = {};
	const errors = [];
	const tokens = String(spec ?? '')
		.split(',')
		.map((t) => t.trim())
		.filter(Boolean);
	if (!tokens.length) errors.push('an empty force');
	for (const token of tokens) {
		const [name, ...args] = token.split(':');
		if (name === 'feature' && !args.length) {
			if (!can.feature) errors.push(`${token}: this game has no free spins`);
			force.feature = true;
		} else if (name === 'retrigger' && !args.length) {
			if (!can.retrigger) errors.push(`${token}: this game cannot force a retrigger`);
			force.retrigger = true;
		} else if (name === 'wilds' && !args.length) {
			if (!can.wilds) errors.push(`${token}: this game has no expanding or growing wilds`);
			force.wilds = true;
		} else if (name === 'bigwin' && !args.length) {
			if (!can.bigWin) errors.push(`${token}: this game has no captured big win`);
			force.bigWin = true;
		} else if (name === 'symbol' && args.length === 2) {
			const count = Number(args[1]);
			const why = !Number.isInteger(count)
				? 'a whole number of symbols'
				: can.symbolWin
					? can.symbolWin(args[0], count)
					: 'this game cannot force a symbol win';
			if (why) errors.push(`${token}: ${why}`);
			force.symbolWin = { symbol: args[0], count };
		} else if (name === 'win' && args.length === 1) {
			const x = Number(args[0]);
			if (!(Number.isFinite(x) && x > 0)) errors.push(`${token}: a positive multiple of the stake`);
			force.winX = x;
		} else {
			errors.push(`unknown force "${token}"`);
		}
	}
	if (force.winX !== undefined && (force.feature || force.bigWin))
		errors.push('win:<x> is a base-game win: it cannot ride a feature or a big win');
	if (force.symbolWin && (force.feature || force.bigWin || force.winX !== undefined))
		errors.push(
			'symbol:<S>:<n> is a base-game win: it cannot ride a feature, a big win or win:<x>',
		);
	return errors.length ? { errors } : { force };
};

/**
 * Answer `…/force` and `…/forces` for a mock, or return false for any other route.
 *
 * @param {{ req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse, url: URL,
 *   send: (req: unknown, res: unknown, status: number, body: unknown) => unknown,
 *   allowForce: boolean,
 *   hold: (sid: string, spec: string) => { status: number, body: unknown },
 *   menu: (sid: string) => ForceEntry[],
 *   held: (sid: string) => string | null }} o
 */
export const answerForceRoutes = ({ req, res, url, send, allowForce, hold, menu, held }) => {
	const isForce = /\/force\/?$/.test(url.pathname);
	const isMenu = /\/forces\/?$/.test(url.pathname);
	if (!isForce && !isMenu) return false;
	if (req.method !== 'GET' && req.method !== 'POST') return false;
	const sid = url.searchParams.get('sid');
	if (!sid) {
		send(req, res, 400, { error: 'missing sid' });
		return true;
	}
	if (isMenu) {
		send(req, res, 200, {
			ok: true,
			allowed: allowForce,
			menu: allowForce ? menu(sid) : [],
			held: allowForce ? held(sid) : null,
		});
		return true;
	}
	if (!allowForce) {
		send(req, res, 403, { ok: false, errors: ['forcing is off on this mock'] });
		return true;
	}
	const { status, body } = hold(sid, url.searchParams.get('beat') ?? '');
	send(req, res, status, body);
	return true;
};
