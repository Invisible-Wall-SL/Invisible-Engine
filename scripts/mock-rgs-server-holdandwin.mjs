/**
 * Mock Play4Fun RGS server — HOLD AND WIN variant (docs/design/hold-and-win.md, Phase 3).
 *
 * ⚠️ THE WIRE IS OURS. The partner has not shown us a Hold and Win round, so every Hold and Win
 * event here is invented and documented as a SWAP SEAM in docs/reference/hold-and-win-wire.md. It
 * is rewritten when the partner delivers their format (Phase 10); nothing above the facade may
 * depend on it. What IS the partner's: the transport, `seq` as a position, the stored-action replay,
 * resume through the boot `config`, and the respin feature as partner-shaped free spins — one
 * context-less `play` per respin between `enterBonus` and `gameEnd`, counted by `playedBonusSpin`.
 *
 * The game is decided ONLY by the project's Game Config, as the launcher hands it over
 * (`holdAndWinMockInputs` in packages/game-config): the `holdAndWin` block, the symbol dictionary's
 * roles and line pays, the paylines and the bet modes. The base game pays lines through the lines
 * mock's own evaluator — except on a COIN BOARD (the inputs' `coinBoard`), which has no line game:
 * `bet[0]` is the player's line count there, and the bet echo lists only the lines it plays. Draw
 * RATES (how often a coin lands) are this mock's pacing, not math — the config's weights pick WHICH
 * value lands, never how often something does.
 *
 * Symbols travel under the config's own names (`H1`, `BONUS`, `BOOST` …), and a cell that carries a
 * value carries it after a colon: `BONUS:1.5` (× the base total stake), `JACKPOT:MINI`,
 * `JACKPOT:MINI*2` (a jackpot a multiplier doubled), `BOOST:4`, `MULTI:3`, `COLLECT:12.5`, `ADD:2`
 * (an add-respins worth 2 respins), `UPG:0.5` (an upgrade's cash step).
 *
 * Forced outcomes: a force spec (see `parseForce`) arrives as `play.context = "force:<spec>"`, as
 * `POST …/force?sid=<sid>&beat=<spec>` (held for that session's next round — how a playtest reaches
 * it from a live client), or as `opts.force` / `FORCE=<spec>` for every round.
 *
 * CLI (the presets are TypeScript, so through the repo's loader):
 *   node --experimental-strip-types --import ./scripts/ts-loader.mjs scripts/mock-rgs-server-holdandwin.mjs
 *   PORT=7799 · PRESET=pots|classic|collector|pots-progressive|pots-extra (the last two are test
 *   fixtures)|coinBoard (Game Maker's coin board template) · CONFIG=<raw Game Config .json> (dealt
 *   instead of a preset) · SEED=… · START_BALANCE=10000 · FORCE=<spec>
 */

import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';

import { createPlatformJackpot } from './mock-platform-jackpot.mjs';
import {
	createHoldAndWinEngine,
	HOLD_AND_WIN_WIRE_VERSION,
	splitPoolNames,
	tidy,
} from './mock-holdandwin-engine.mjs';
import { bonusSnapshot } from './mock-rgs-server.mjs';

export { HOLD_AND_WIN_WIRE_VERSION };

// ---------- pure HTTP plumbing (the book mock's) ----------

const corsHeaders = (req) => {
	const origin = req.headers.origin;
	if (origin) {
		return {
			'Access-Control-Allow-Origin': origin,
			'Access-Control-Allow-Credentials': 'true',
			'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
			'Access-Control-Allow-Headers': 'Content-Type',
			Vary: 'Origin',
		};
	}
	return {
		'Access-Control-Allow-Origin': '*',
		'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
		'Access-Control-Allow-Headers': 'Content-Type',
	};
};
const sendJson = (req, res, status, body) => {
	const text = JSON.stringify(body);
	res.writeHead(status, {
		'Content-Type': 'application/json',
		...corsHeaders(req),
		'Content-Length': Buffer.byteLength(text),
	});
	res.end(text);
};
const sendCorsPreflight = (req, res) => {
	res.writeHead(204, { ...corsHeaders(req), 'Access-Control-Max-Age': '86400' });
	res.end();
};
const readBody = (req) =>
	new Promise((resolve, reject) => {
		const chunks = [];
		req.on('data', (c) => chunks.push(c));
		req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
		req.on('error', reject);
	});
const pathEndsWith = (pathname, route) => {
	const p = pathname.replace(/\/+$/, '') || '/';
	return p === route || p.endsWith(route);
};
const makeRoundId = () => 'G' + Math.random().toString(36).slice(2, 14);

const refuse = (req, res, session, error, errorCode = 110) =>
	sendJson(req, res, 200, {
		result: 0,
		error,
		errorCode,
		platform: session ? { balance: session.balance } : {},
	});

// ---------- the respin modes ----------

/**
 * One engine per respin mode (`holdAndWin.modes`, primary first), or the one engine of a game whose
 * only respin mode is the default. The PRIMARY deals the base game, and every route of every mode is
 * on its trigger, so a cause is detected exactly where it always was; a cause routed to another mode
 * starts that mode's engine on the dealt board (`setRouter`). Every engine draws from the primary's
 * stream, so the deal stays one seeded sequence.
 */
export function createRespinEngines(opts) {
	const inputs = opts.holdAndWin;
	const modes = Array.isArray(inputs?.modes) && inputs.modes.length ? inputs.modes : null;
	if (!modes) {
		const engine = createHoldAndWinEngine(opts);
		return { engine, engines: [engine], wire: false };
	}
	const list = (v) => (Array.isArray(v) ? v : []);
	const [primary, ...others] = modes;
	const keys = new Set();
	for (const m of modes) {
		if (keys.has(m.gameType))
			throw new Error(`[${opts.label}] two respin modes play on the "${m.gameType}" strips`);
		keys.add(m.gameType);
	}
	/** Which mode each route starts: the first mode (primary first) that has it. */
	const owner = {};
	const buyOwner = new Map();
	const meterOwner = new Map();
	const trigger = {};
	const meters = [];
	for (const m of modes) {
		const t = m.block.trigger ?? {};
		for (const cause of ['count', 'pattern', 'luckySpin', 'randomMetre']) {
			const has = cause === 'pattern' ? list(t.pattern).length > 0 : Boolean(t[cause]);
			if (has && !owner[cause]) {
				owner[cause] = m.mode;
				trigger[cause] = t[cause];
			}
		}
		for (const tier of list(t.buy)) {
			if (buyOwner.has(tier.mode)) continue;
			buyOwner.set(tier.mode, m.mode);
			(trigger.buy ??= []).push(tier);
		}
		for (const meter of list(m.block.meters)) {
			if (meterOwner.has(meter.id)) continue;
			meterOwner.set(meter.id, m.mode);
			meters.push(meter);
		}
	}
	const splitPools = splitPoolNames(modes.map((m) => m.block));
	const own = (m, block) => ({
		...opts,
		splitPools,
		mode: m.mode,
		bonus: m.gameType,
		blank: m.blank,
		wire: true,
		holdAndWin: { block, lineSymbols: inputs.lineSymbols, symbols: m.symbols },
	});
	const primaryOpts = own(primary, { ...primary.block, trigger, meters });
	// The base game is the primary's, so only it deals the base-game coin values.
	if (inputs.baseCoins) primaryOpts.holdAndWin.baseCoins = inputs.baseCoins;
	const engine = createHoldAndWinEngine(primaryOpts);
	const engines = [
		engine,
		...others.map((m) => createHoldAndWinEngine({ ...own(m, m.block), rand: engine.rand })),
	];
	const byMode = new Map(engines.map((e) => [e.mode, e]));
	engine.setRouter((cause, round, full) => {
		const id =
			cause === 'buy'
				? buyOwner.get(round.buyTier?.mode)
				: cause === 'meter'
					? meterOwner.get(full[0])
					: owner[cause];
		const target = byMode.get(id) ?? engine;
		// A full meter of another mode stays full: its own mode starts once its symbol lands again.
		const meterIds = full.filter((m) => (meterOwner.get(m) ?? primary.mode) === target.mode);
		return { ...(target === engine ? {} : { engine: target }), meterIds };
	});
	return { engine, engines, wire: true };
}

// ---------- factory ----------

/**
 * @param {{ label?: string, seed?: string, startBalance?: number, quiet?: boolean,
 *   reels?: number, rows?: number, rowsPerReel?: number[], paylines?: number[][],
 *   betModes?: { mode: string, cost: number, kind: 'base' | 'ante' | 'buy' }[],
 *   holdAndWin: { block: object, lineSymbols: string[],
 *     symbols: Record<string, { roles: string[], wild?: true, paytable?: Record<string, number> }>,
 *     modes?: { mode: string, gameType: string, block: object, blank: string, symbols: object }[] },
 *   force?: string }} opts
 */
export function createMockRgs(opts = {}) {
	const label = opts.label ?? 'mock-hnw';
	/** Whether a client may force outcomes (`play.context` / `…/force`). The test server allows it on
	 *  a runtime game's AUTHORING mock only, never on the one its players use. */
	const allowForce = opts.allowForce !== false;
	const quiet = opts.quiet === true;
	const startBalance = Number(opts.startBalance ?? process.env.START_BALANCE ?? 10_000);
	const seed = opts.seed ?? process.env.SEED;

	const { engine, engines, wire } = createRespinEngines({ ...opts, label, seed });
	const { list, trigger, meters, paylines, betTable, parseForce, forceMenu, playBase, coinBoard } =
		engine;
	/** The engine playing a round's feature — the respin mode that started it. */
	const engineOf = (round) => engines.find((e) => e.mode === round.feature?.mode) ?? engine;
	const playRespin = (events, round) => engineOf(round).playRespin(events, round);
	const featureState = (f) => engineOf({ feature: f }).featureState(f);
	/** Every respin mode's progressive pools, by key: one per tier name, or per mode for a name
	 *  progressive in several modes (`splitPoolNames`). */
	const poolKeys = new Set();
	const progressiveTiers = engines
		.flatMap((e) => e.progressiveTiers)
		.filter((t) => !poolKeys.has(t.key) && poolKeys.add(t.key));
	const setLivePools = (pools) => engines.forEach((e) => e.setLivePools(pools));
	const wonProgressive = {
		has: (name) => engines.some((e) => e.wonProgressive.has(name)),
		clear: () => engines.forEach((e) => e.wonProgressive.clear()),
	};
	// One respin mode: the boot config is the engine's, byte for byte. Several: it lists each beside
	// the legacy `holdAndWin` (the primary's) — the shared wire contract, docs/design/bonus-games.md §2.2.
	// ---- free spins a bonus sends the base into (bonus-games Phase 7a) ----
	/** The approximate free spins: line spins on this game's board, in the lines mock's events. */
	const FREE_SPINS = 10;
	const freeSpinsTrigger = { occurs: [0], of: '', mode: 'scatter', from: '' };
	const startFreeSpins = (
		events,
		round,
		{ occurs = 0, spins, extra = {}, bonus = 'feature' } = {},
	) => {
		const total = Math.max(1, Math.round(spins ?? FREE_SPINS));
		round.bonus = { active: true, total, played: 0, left: total, key: bonus };
		events.push({
			event: 'spinTrigger',
			context: {
				spins: [{ prob: 1, spins: total }],
				occurs,
				bonus,
				trigger: freeSpinsTrigger,
				...extra,
			},
		});
		events.push({
			event: 'enterBonus',
			context: bonusSnapshot(round, freeSpinsTrigger, { played: 0, left: total }),
		});
	};
	/** One free spin; after the last, the bonus waiting behind it starts, else the round ends. */
	const playFreeSpin = (events, session, round) => {
		engine.playSpin(events, round, round.bonus.key);
		round.bonus.played += 1;
		round.bonus.left -= 1;
		events.push({ event: 'playedBonusSpin', context: bonusSnapshot(round, freeSpinsTrigger) });
		if (round.bonus.left > 0) return;
		round.bonus.active = false;
		events.push({ event: 'playedBonusSpins', context: bonusSnapshot(round, freeSpinsTrigger) });
		if (!overlay?.takeOver(events, session, round))
			events.push({ event: 'gameEnd', context: { win: round.win } });
	};

	/**
	 * The seam a coin overlay deals through (`withPotsOverlay`, `mock-pots-overlay.mjs`), as the lines
	 * and book mocks give it (bonus-games Phase 7a): it starts THIS engine's respin modes
	 * (`respinEngines`) from its pots and dropped coins, and this game's free spins. Every route of the
	 * reels stays this engine's. Absent, not one byte of any answer changes.
	 */
	const overlay = (() => {
		if (!opts.overlay) return null;
		const rows = Array.isArray(opts.rowsPerReel) ? opts.rowsPerReel : null;
		if (rows && rows.some((r) => r !== rows[0]))
			throw new Error(`[${label}] a pots overlay needs a rectangular board`);
		return opts.overlay({
			label,
			seed,
			reels: Math.max(1, Math.round(Number(opts.reels ?? 5))),
			rows: Math.max(1, Math.round(Number(rows?.[0] ?? opts.rows ?? 3))),
			bonuses: { feature: 'freeSpins' },
			freeSpinsMode: 'freeSpins',
			freeSpinsOn: true,
			startFreeSpins,
			respinEngines: new Map(engines.map((e) => [e.mode, e])),
			reportsMeters: true,
			bonusModes: opts.bonusModes,
		});
	})();

	const configContext = (session) => ({
		...(!wire
			? engine.configContext(session)
			: {
					...engine.configContext(session),
					bonusModes: engines.map((e) => ({
						mode: e.mode,
						gameType: e.bonus,
						...e.holdAndWinConfig(session),
					})),
				}),
		...(overlay ? overlay.configContext(session) : {}),
	});
	const tableFor = (session) => ('betTable' in session ? session.betTable : betTable);

	const defaultForce = (() => {
		const spec = opts.force ?? process.env.FORCE;
		if (!spec) return null;
		const parsed = parseForce(spec);
		if (parsed.errors) throw new Error(`[${label}] FORCE: ${parsed.errors.join('; ')}`);
		return parsed.force;
	})();

	// ---- sessions ----
	const sessions = new Map();
	const settledRounds = new Map();
	const settle = (sid, round) => {
		settledRounds.set(`${sid}:${round.id}`, round);
		if (settledRounds.size > 500) settledRounds.delete(settledRounds.keys().next().value);
	};
	const getSession = (sid) => {
		if (!sessions.has(sid))
			sessions.set(sid, { balance: startBalance, round: null, configSent: false });
		const session = sessions.get(sid);
		// Persistent meters: per session, across rounds — and across a contract swap, which carries
		// `meters` over (`carrySession`). A meter the contract no longer has is dropped; a new one
		// starts empty; a level above a lowered max is clamped.
		const levels = session.meters ?? {};
		session.meters = {
			// An overlay's pots keep their levels beside the meters (it clamps them itself).
			...(overlay ? levels : {}),
			...Object.fromEntries(
				meters.map((m) => [m.id, Math.min(m.maxLevel, Math.max(0, Number(levels[m.id]) || 0))]),
			),
		};
		// Progressive pools: per session, across rounds and contract swaps like the meters. A tier
		// that became progressive starts at its seed; a pool above a lowered cap is clamped.
		const pools = session.jackpots ?? {};
		session.jackpots = Object.fromEntries(
			progressiveTiers.map((t) => {
				const level = Number(pools[t.key]);
				return [t.key, Math.min(t.cap, Number.isFinite(level) && level > 0 ? level : t.seed)];
			}),
		);
		return session;
	};
	const meterList = (session) =>
		meters.map((m) => ({ id: m.id, level: session.meters[m.id], max: m.maxLevel }));
	/** `jackpotLevels` — every progressive pool as it stands, × base total bet. Null without one. */
	const jackpotLevels = (session) =>
		progressiveTiers.length
			? {
					event: 'jackpotLevels',
					context: {
						jackpots: progressiveTiers.map((t) => ({
							name: t.name,
							value: tidy(session.jackpots[t.key]),
							...(t.mode ? { mode: t.mode } : {}),
						})),
					},
				}
			: null;
	const growPools = (session) => {
		for (const t of progressiveTiers) {
			session.jackpots[t.key] = tidy(Math.min(t.cap, session.jackpots[t.key] + t.contribution));
		}
	};
	const resetWonPools = (session) => {
		for (const t of progressiveTiers)
			if (wonProgressive.has(t.key)) session.jackpots[t.key] = t.seed;
		wonProgressive.clear();
	};

	/**
	 * A `bet` with no `gid` opens a NEW round even while one is open — the partner's behaviour
	 * ("a fresh boot against an open round does not replay"). The one left behind is settled the way
	 * the server settles a round nobody finishes: its feature played out and its win credited.
	 */
	const settleAbandoned = (sid, session, round) => {
		while (round.feature && !round.feature.ended) playRespin([], round);
		// …and whatever an overlay started or queued: its respin feature, the free spins, the rest.
		if (overlay && round.played) {
			const events = [];
			if (!round.potsFeature && !round.bonus) handOver(events, session, round, overlay);
			for (let guard = 0; guard < 10_000; guard++) {
				if (round.potsFeature?.feature && !round.potsFeature.feature.ended)
					overlay.playOwned(events, session, round);
				else if (round.bonus?.active) playFreeSpin(events, session, round);
				else break;
			}
		}
		session.balance += round.win;
		round.closed = true;
		settle(sid, round);
		session.round = null;
	};

	/**
	 * A `force:` play context split between this engine and an overlay riding it: the overlay's own
	 * tokens (`overlay:…`, `pot:…`) and the rest, each `force:`-prefixed or null; a context that is no
	 * force is the rest unchanged.
	 */
	const forceParts = (context) => {
		if (typeof context !== 'string' || !context.startsWith('force:'))
			return { overlay: null, rest: context };
		const tokens = context
			.slice('force:'.length)
			.split(',')
			.map((t) => t.trim())
			.filter(Boolean);
		const mine = (t) => /^(overlay|pot)(:|$)/.test(t);
		const pick = (list) => (list.length ? `force:${list.join(',')}` : null);
		return {
			overlay: pick(tokens.filter(mine)),
			rest: pick(tokens.filter((t) => !mine(t))),
		};
	};

	/**
	 * This round's base game (or its own feature) has ended: a bonus the overlay queued starts in place
	 * of the round's end, which moves to the end of that bonus.
	 */
	const handOver = (events, session, round, addOn) => {
		if (!round.potsQueue?.length) return;
		const tail = [];
		const closed = events.at(-1)?.event === 'gameRoundOver';
		if (closed) {
			tail.unshift(events.pop());
			session.balance -= round.win;
			round.closed = false;
		}
		if (events.at(-1)?.event === 'gameEnd') tail.unshift(events.pop());
		if (addOn.takeOver(events, session, round)) return;
		events.push(...tail);
		if (closed) {
			session.balance += round.win;
			round.closed = true;
		}
	};

	// ---- the engine endpoint ----
	const handleEngine = async (req, res, url) => {
		const sid = url.searchParams.get('sid');
		const seq = Number(url.searchParams.get('seq') ?? 0);
		const gid = url.searchParams.get('gid');
		if (!sid)
			return sendJson(req, res, 400, { error: { code: 'ERR_VAL', message: 'missing sid' } });
		const session = getSession(sid);
		let actions;
		try {
			const text = await readBody(req);
			actions = text ? JSON.parse(text) : [];
		} catch {
			return sendJson(req, res, 400, {
				error: { code: 'ERR_VAL', message: 'body must be JSON array' },
			});
		}
		if (!Array.isArray(actions)) {
			return sendJson(req, res, 400, {
				error: { code: 'ERR_VAL', message: 'body must be an array' },
			});
		}
		if (!quiet) {
			console.log(
				`[${label}] sid=${sid} seq=${seq} gid=${gid ?? '-'} actions=${JSON.stringify(actions.map((a) => a.action))}`,
			);
		}

		const events = [];
		const openRound = (round) => ({ updating: true, id: round.id });
		// A session told a different game than this mock deals, and not being re-told now: an open tab
		// from before a contract swap. It is dealt the plain game until it reloads (the lines mock's rule).
		const isConfigCall = actions.length === 1 && actions[0]?.action === 'config';
		const stale =
			session.configSent && !isConfigCall && (session.potsOverlay === true) !== Boolean(overlay);
		const addOn = stale ? null : overlay;
		const sendConfig = () => {
			session.configSent = true;
			if (overlay) session.potsOverlay = true;
			session.betTable = betTable;
			const config = { event: 'config', context: configContext(session) };
			if (session.round) {
				config.actions = session.round.stored.map((s) => s.action);
				config.resume = true;
			}
			events.push(config);
		};
		// A line-config game volunteers its config on first contact; a table game only when asked,
		// so a stale tab is never pinned to a table it did not see (the lines mock's rule).
		// From here to the answer nothing awaits, so this request alone reads the pools it points at —
		// set after the body read, the request's only await, or another player's request in between
		// would leave it dealing their pools.
		setLivePools(session.jackpots);
		wonProgressive.clear();
		if (!session.configSent && !betTable) sendConfig();
		if (actions.length === 0) {
			// The heartbeat restates the progressive pools, so a bar open between rounds stays current.
			const levels = jackpotLevels(session);
			if (levels) events.push(levels);
			const platform = { balance: session.balance };
			if (session.round) platform.gameRound = openRound(session.round);
			return sendJson(req, res, 200, { events, platform });
		}

		// A batch is ATOMIC: a refusal (or a throw) anywhere in it stores nothing, charges nothing and
		// consumes nothing — the partner's rule, and the only one under which a resend is safe.
		const saved = {
			balance: session.balance,
			meters: { ...session.meters },
			jackpots: { ...session.jackpots },
			force: session.force,
			forceSpec: session.forceSpec,
			round: session.round ? structuredClone(session.round) : session.round,
		};
		const settledBefore = new Set(settledRounds.keys());
		const rollback = () => {
			session.balance = saved.balance;
			session.meters = saved.meters;
			session.jackpots = saved.jackpots;
			setLivePools(session.jackpots);
			wonProgressive.clear();
			session.force = saved.force;
			session.forceSpec = saved.forceSpec;
			session.round = saved.round;
			for (const k of settledRounds.keys()) if (!settledBefore.has(k)) settledRounds.delete(k);
		};
		const fail = (error, code = 110) => {
			rollback();
			return refuse(req, res, session, error, code);
		};

		const refusedByOverlay = addOn?.refuse(
			actions.map((a) =>
				a?.action === 'play' ? { ...a, context: forceParts(a.context).overlay } : a,
			),
		);
		if (refusedByOverlay) return fail(refusedByOverlay, 101);

		let round = session.round;
		// `config` is never stored, so it takes no position — only stored actions advance this.
		let position = seq;
		try {
			for (const a of actions) {
				if (a.action === 'config') {
					if (!events.some((e) => e.event === 'config')) sendConfig();
					continue;
				}
				const target = !gid
					? undefined
					: round?.id === gid
						? round
						: settledRounds.get(`${sid}:${gid}`);
				const stored = target?.stored[position];
				if (stored) {
					if (stored.action.action !== a.action) {
						return fail(
							`replay mismatch at ${position}: stored ${stored.action.action}, got ${a.action}`,
						);
					}
					events.push(...stored.events);
					position += 1;
					continue;
				}
				// A fresh action goes to the NEXT free position of its round, and nowhere else: a gap
				// would put holes in the resume list, and a stale position is another client's.
				const next = a.action === 'bet' ? 0 : (round?.stored.length ?? 0);
				if (position !== next) return fail(`seq ${position} is not the next position (${next})`);
				if (a.action !== 'bet' && round?.played && gid !== round.id) {
					return fail(`${a.action} under gid ${gid ?? '-'}, but the open round is ${round.id}`);
				}
				const dealtFrom = events.length;
				switch (a.action) {
					case 'bet': {
						if (betTable && !('betTable' in session)) {
							return fail('this session never asked for the game config — reload the game');
						}
						const table = tableFor(session);
						const lineCount = coinBoard ? coinBoard.defaultCount : paylines.length;
						const ctx = Array.isArray(a.context) ? a.context : table ? [0, 1] : [lineCount, 1];
						const option = table ? Number(ctx[0] ?? 0) : 0;
						const multiplier = Number(ctx[1] ?? 1);
						// A coin board's line set: the player's count from `bet[0]` (none with a table, which
						// sends an option there), else its fixed lines.
						const coinLines = coinBoard?.linesFor(table ? lineCount : Number(ctx[0] ?? lineCount));
						const lines = coinLines ? coinLines.count : table ? 1 : Number(ctx[0] ?? lineCount);
						if (
							!(multiplier > 0) ||
							!(lines > 0) ||
							(coinBoard && !coinLines) ||
							(table && (!Number.isInteger(option) || option < 0 || option >= table.options.length))
						) {
							return fail(`invalid bet [${ctx[0]}, ${ctx[1]}]`, 101);
						}
						const betPerLine = multiplier;
						const baseTotal = table ? table.options[0] * betPerLine : lines * betPerLine;
						const total = table
							? Math.max(1, Math.round(table.options[option] * betPerLine))
							: baseTotal;
						const isBuy = table ? Boolean(table.buys[option]) : false;
						// A table pinned by another mock (a contract swap) may not name its modes; the
						// option index means the same mode in both.
						const modeName = (table?.modes ?? betTable?.modes)?.[option];
						if (round && !round.closed) {
							settleAbandoned(sid, session, round);
							resetWonPools(session);
						}
						if (session.balance < total) return fail('insufficient balance', 200);
						session.balance -= total;
						growPools(session);
						round = {
							id: makeRoundId(),
							betPerLine,
							total,
							baseTotal,
							isBuy,
							buyTier: isBuy ? list(trigger.buy).find((t) => t.mode === modeName) : undefined,
							win: 0,
							feature: null,
							closed: false,
							stored: [],
							...(coinLines ? { coinBoard: coinLines } : {}),
						};
						// A coin board echoes only the lines this bet plays: how the client learns them.
						events.push({
							event: 'bet',
							context: {
								total,
								betPerLine,
								paylines: coinLines ? coinLines.rows : paylines,
								...(coinLines ? { paylineIds: coinLines.ids } : {}),
								maxWinCap: 0,
							},
						});
						events.push({ event: 'gameStart', context: { totalBet: total, betPerLine } });
						break;
					}
					case 'play': {
						if (!round || round.closed) {
							return fail('error executing requested actions: play without bet');
						}
						let context = a.context;
						if (addOn) {
							// The base's own feature, then whatever the overlay queued behind it.
							if (round.feature && !round.feature.ended) {
								playRespin(events, round);
								if (round.feature.ended) handOver(events, session, round, addOn);
								break;
							}
							// Refused before the overlay draws anything: a play the round no longer takes.
							const overlayOwns = round.potsFeature?.feature && !round.potsFeature.feature.ended;
							if (!overlayOwns && !round.bonus?.active && (round.played || round.feature)) {
								return fail('unexpected action: play (was expecting: collect)');
							}
							const parts = forceParts(a.context);
							const turn = addOn.beginPlay(session, round, parts.overlay, {
								mode: round.bonus?.active ? 'freeSpins' : 'basegame',
								sid,
							});
							if (turn.refused) return fail(turn.refused);
							if (turn.owned) {
								addOn.playOwned(events, session, round);
								break;
							}
							if (round.bonus?.active) {
								playFreeSpin(events, session, round);
								addOn.endPlay(events, dealtFrom, session, round);
								break;
							}
							context = parts.rest;
						}
						if (round.feature) {
							if (round.feature.ended) {
								return fail('unexpected action: play (was expecting: collect)');
							}
							playRespin(events, round);
							break;
						}
						if (round.played) return fail('unexpected action: play (was expecting: collect)');
						if (typeof context === 'string' && context.startsWith('force:')) {
							if (!allowForce) return fail('forcing is off on this mock', 101);
							const parsed = parseForce(context.slice('force:'.length));
							if (parsed.errors) return fail(`force: ${parsed.errors.join('; ')}`, 101);
							round.force = parsed.force;
							context = null;
						} else if (session.force) {
							round.force = session.force;
							session.force = null;
							session.forceSpec = null;
						} else if (defaultForce) {
							round.force = defaultForce;
						}
						if (round.force?.instant && round.isBuy) {
							return fail('force: instant cannot ride a bought feature', 101);
						}
						round.played = true;
						playBase(events, round, session, context);
						if (addOn) {
							if (!round.feature) handOver(events, session, round, addOn);
							addOn.endPlay(events, dealtFrom, session, round);
						}
						break;
					}
					case 'collect': {
						if (
							!round ||
							round.id !== gid ||
							(round.feature && !round.feature.ended) ||
							(round.potsFeature?.feature && !round.potsFeature.feature.ended) ||
							round.bonus?.active ||
							!round.played
						) {
							return fail('error executing requested actions: unexpected action: collect');
						}
						if (!round.closed) {
							session.balance += round.win;
							round.closed = true;
						}
						events.push({ event: 'gameRoundOver', context: { win: round.win } });
						break;
					}
					default:
						return fail(`error executing requested actions: unknown action: ${a.action}`);
				}
				round.stored[position] = { action: a, events: events.slice(dealtFrom) };
				resetWonPools(session);
				// A bet grows the pools before its play is dealt, so it reports them too: every jackpot
				// worth in the play's answer is read against the pools it was dealt at.
				const grown = a.action === 'bet' ? jackpotLevels(session) : null;
				if (grown) {
					events.push(grown);
					round.stored[position].events.push(grown);
				}
				const reported = [...meterList(session), ...(addOn?.potLevels(session) ?? [])];
				if (a.action === 'play' && reported.length) {
					// Every play answer reports the meters as they stand (an overlay's pots beside them) —
					// the client never computes one.
					const levels = { event: 'meterLevels', context: { meters: reported } };
					events.push(levels);
					round.stored[position].events.push(levels);
				}
				// …and the progressive pools, after any this play won went back to their seed.
				const pools = a.action === 'play' ? jackpotLevels(session) : null;
				if (pools) {
					events.push(pools);
					round.stored[position].events.push(pools);
				}
				position += 1;
			}
		} catch (err) {
			rollback();
			throw err;
		}

		if (round?.closed) settle(sid, round);
		session.round = round && !round.closed ? round : null;
		const platform = { balance: session.balance };
		if (round && !round.closed) platform.gameRound = openRound(round);
		return sendJson(req, res, 200, { events, platform });
	};

	/** `…/force?sid=&beat=<spec>` — hold a force for that session's next round (`beat=` clears it). */
	const handleForce = (req, res, url) => {
		const sid = url.searchParams.get('sid');
		if (!sid) return sendJson(req, res, 400, { error: 'missing sid' });
		if (!allowForce) {
			return sendJson(req, res, 403, { ok: false, errors: ['forcing is off on this mock'] });
		}
		const spec = url.searchParams.get('beat') ?? '';
		const session = getSession(sid);
		if (!spec) {
			session.force = null;
			session.forceSpec = null;
			return sendJson(req, res, 200, { ok: true, sid, force: null });
		}
		const parsed = parseForce(spec);
		if (parsed.errors) return sendJson(req, res, 400, { ok: false, errors: parsed.errors });
		session.force = parsed.force;
		session.forceSpec = spec;
		return sendJson(req, res, 200, { ok: true, sid, force: parsed.force });
	};

	const handle = async (req, res, url) => {
		if (req.method === 'OPTIONS') return sendCorsPreflight(req, res);
		if (req.method === 'GET' && pathEndsWith(url.pathname, '/healthz')) {
			return sendJson(req, res, 200, { ok: true, sessions: sessions.size, protocol: 'holdAndWin' });
		}
		if (req.method === 'GET' && pathEndsWith(url.pathname, '/state')) {
			const sid = url.searchParams.get('sid');
			if (!sid) return sendJson(req, res, 400, { error: 'missing sid' });
			const { round, ...session } = getSession(sid);
			return sendJson(req, res, 200, {
				...session,
				round: round && {
					id: round.id,
					stored: round.stored.length,
					...(round.coinBoard ? { lineCount: round.coinBoard.count } : {}),
					feature: round.feature && featureState(round.feature),
				},
			});
		}
		if ((req.method === 'POST' || req.method === 'GET') && pathEndsWith(url.pathname, '/force')) {
			return handleForce(req, res, url);
		}
		if (req.method === 'GET' && pathEndsWith(url.pathname, '/forces')) {
			const sid = url.searchParams.get('sid');
			if (!sid) return sendJson(req, res, 400, { error: 'missing sid' });
			return sendJson(req, res, 200, {
				ok: true,
				allowed: allowForce,
				menu: allowForce ? forceMenu() : [],
				held: allowForce ? (getSession(sid).forceSpec ?? null) : null,
			});
		}
		if (req.method === 'POST' && pathEndsWith(url.pathname, '/rgs/engine')) {
			try {
				return await handleEngine(req, res, url);
			} catch (err) {
				console.error(`[${label}] handler error:`, err);
				return sendJson(req, res, 500, { error: { code: 'ERR_UE', message: String(err) } });
			}
		}
		return sendJson(req, res, 404, { error: 'not found' });
	};

	/** The held force's menu for the debug window (`scripts/mock-force.mjs`); `…/force` holds it. */
	const forceRoutes = {
		menu: () => forceMenu(),
		held: (sid) => getSession(sid).forceSpec ?? null,
	};

	return { handle, sessions, startBalance, seed, parseForce, forceRoutes };
}

// ---------- standalone CLI entry (local dev) ----------

const isMainModule = import.meta.url === pathToFileURL(process.argv[1] ?? '').href;

if (isMainModule) {
	const gameConfig = await import('../packages/game-config/index.ts');
	// CONFIG=<file.json> deals a Game Config of your own (a coin board variant, a project's export);
	// PRESET=coinBoard is Game Maker's coin board template.
	const preset = process.env.CONFIG ?? process.env.PRESET ?? gameConfig.DEFAULT_HOLD_AND_WIN_PRESET;
	const raw = process.env.CONFIG
		? JSON.parse(readFileSync(process.env.CONFIG, 'utf8'))
		: preset === 'coinBoard'
			? gameConfig.HOLD_AND_WIN_COIN_BOARD_TEMPLATE
			: (gameConfig.HOLD_AND_WIN_PRESETS[preset] ?? gameConfig.HOLD_AND_WIN_TEST_FIXTURES[preset]);
	if (!raw) {
		const ids = [
			...gameConfig.HOLD_AND_WIN_PRESET_IDS,
			...Object.keys(gameConfig.HOLD_AND_WIN_TEST_FIXTURES),
		];
		console.error(`[mock-hnw] PRESET="${preset}" — use ${[...ids, 'coinBoard'].join(' | ')}`);
		process.exit(1);
	}
	const doc = gameConfig.normalizeGameConfigDoc(raw);
	const modes = Object.entries(doc.betModes);
	const PORT = Number(process.env.PORT ?? 7799);
	const mock = createMockRgs({
		label: 'mock-hnw',
		reels: doc.numReels,
		rows: Math.max(...doc.numRows),
		rowsPerReel: doc.numRows,
		paylines: Object.values(doc.paylines),
		betModes:
			modes.length > 1
				? modes.map(([mode, m]) => ({ mode, cost: m.cost, kind: m.buyBonus ? 'buy' : 'base' }))
				: undefined,
		holdAndWin: gameConfig.holdAndWinMockInputs(doc),
	});
	// PLATFORM_JACKPOT=1 adds the operator platform jackpot on top (`mock-platform-jackpot.mjs`).
	const platform = process.env.PLATFORM_JACKPOT === '1' ? createPlatformJackpot() : null;
	const serve = (req, res, url) =>
		platform ? platform.handle(req, res, url, mock.handle) : mock.handle(req, res, url);
	createServer((req, res) =>
		serve(req, res, new URL(req.url, `http://${req.headers.host}`)),
	).listen(PORT, () => {
		console.log(
			`[mock-hnw] Hold and Win (${preset}) on http://localhost:${PORT}  balance=${mock.startBalance} seed=${mock.seed ?? '(time)'}`,
		);
		console.log(
			`[mock-hnw] force a beat: curl "http://localhost:${PORT}/force?sid=<sid>&beat=trigger:count"`,
		);
	});
}
