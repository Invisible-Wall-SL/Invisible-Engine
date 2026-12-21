/**
 * The client and the RGS must agree about MONEY — for every win model.
 *
 *   node --experimental-strip-types --import ./scripts/ts-loader.mjs scripts/check-stake-consistency.mjs
 *   (or just `pnpm check:stake`)
 *
 * Unlike the other gates this drives the REAL facade (`engine-facade.ts`) against the REAL mock, so it
 * covers the seam where both halves were wrong at once and neither half looked it:
 *
 *   - `requestBet` declared a hardcoded 5 lines while the server declared, evaluated and paid its
 *     own set (20 on the shared `lines` default). The facade then normalised every win against
 *     `betPerLine × 20` — the count-up showed a QUARTER of the multiplier the wallet credited, and
 *     nothing in the pipeline disagreed with itself loudly enough to notice.
 *   - A paylines-less model (cluster / scatter-pays) had 13 phantom paylines regenerated for it, so
 *     its payout base was a thirteenth of what its own paytable quotes.
 *
 * The load-bearing assertion is `finalWin ÷ BOOK_AMOUNT_MULTIPLIER === round.payoutMultiplier`: the
 * number the win presentation counts up to, against the number the wallet settles. They are computed
 * from different fields by different code paths, so they only agree when the stake agrees.
 *
 * Also pins the position payload, because a win that pays but lights up nothing reads as an art bug
 * rather than a protocol one — the SCAT (free-spin trigger) win reached the client with an empty
 * cell list for months, which emptied the win-dim set and darkened the whole board (#441).
 *
 * Last, THE STAKE SHOWN IS THE STAKE CHARGED on the legacy lines encoding, whose `betPerLine` is whole
 * credits: every rung of the ladder the facade hands the HUD is debited as itself, whatever the line
 * count, and a stake the lines do not divide is refused before anything is sent. A "$0.10" rung over
 * 20 lines used to be debited as $0.20 with the HUD still showing $0.10.
 */

import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createMockRgs } from './mock-rgs-server.mjs';

const facade = await import('../packages/rgs-translator-eagaming/engine-facade.ts');

const HERE = dirname(fileURLToPath(import.meta.url));
/** The engine's BOOK_AMOUNT_MULTIPLIER — book-event amounts are fixed-point bet multipliers. */
const BOOK_AMOUNT_MULTIPLIER = 100;
/** finalWin is rounded to a whole book-event unit, so it can sit half a unit off the exact ratio. */
const TOLERANCE = 1 / BOOK_AMOUNT_MULTIPLIER;

let failed = 0;
const check = (ok, msg, extra = '') => {
	console.log(`${ok ? '  ✓' : '  ✗'} ${msg}${extra}`);
	if (!ok) failed++;
};

/** The shipped `lines` default really does author 20 paylines — the case the hardcoded 5 broke. */
const linesPaylines = (() => {
	const doc = JSON.parse(
		readFileSync(join(HERE, '../apps/launcher-api/src/lib/data/gameConfig/lines.json'), 'utf8'),
	);
	return Object.values(doc.paylines ?? {});
})();

/** A count-keyed table in the mock's SERVER vocabulary, the shape `projectSymbolPaytable` ships. */
const scatterPaytable = Object.fromEntries(
	['PIC1', 'PIC2', 'PIC3', 'PIC4', 'PIC5', 'PIC6', 'PIC7'].map((s) => [
		s,
		{ 8: 1, 9: 2.5, 10: 6, 13: 20 },
	]),
);

const MODELS = [
	{ name: 'lines', opts: { reels: 5, rows: 3, paylines: linesPaylines } },
	{ name: 'ways', opts: { winModel: 'ways', reels: 5, rows: 3, paylines: [] } },
	{
		name: 'cluster',
		opts: { winModel: 'cluster', reels: 6, rows: 5, paylines: [], minCluster: 5 },
	},
	{
		name: 'scatter',
		opts: {
			winModel: 'scatter',
			reels: 6,
			rows: 5,
			paylines: [],
			minCount: 8,
			symbolPaytable: scatterPaytable,
		},
	},
	// The FREE-SPIN feature, forced on every base spin. A feature round is the one case where these
	// assertions are not a single spin's arithmetic: one stake buys a base spin plus ten free ones,
	// the facade drives them all and aggregates them into ONE book, so `finalWin` is the sum of
	// eleven boards and the whole-cent / no-zero-pay checks run over every win in the feature. Run
	// over `ways`, whose payout base (stake ÷ 243) is the fractional one, so a free spin that
	// skipped `roundPays` would surface here.
	//
	// What this does NOT catch: a free spin priced against the WRONG base. `finalWin` and
	// `payoutMultiplier` both derive from the same `gameEnd.win`, so they agree with each other
	// however the wins were priced — swapping the free-spin evaluator for a per-line one leaves
	// every assertion here green and merely pays less. That one is pinned in `check:freespins` §5,
	// which asserts the free spins actually pay the model's own wins.
	{
		name: 'ways + free spins',
		opts: { winModel: 'ways', reels: 5, rows: 3, paylines: [], forceTrigger: true },
	},
];

/** Spin one model to exhaustion-of-budget, collecting what the assertions below need. */
async function play(model) {
	const mock = createMockRgs({
		label: `stake-${model.name}`,
		seed: `stake-consistency-${model.name}`,
		startBalance: 100_000_000,
		quiet: true,
		...model.opts,
	});
	const server = createServer((req, res) => mock.handle(req, res, new URL(req.url, 'http://x')));
	await new Promise((r) => server.listen(0, '127.0.0.1', r));
	const rgsUrl = `http://127.0.0.1:${server.address().port}`;
	const sessionID = `stake-${model.name}`;

	await facade.requestAuthenticate({ rgsUrl, sessionID, language: 'en' });

	const out = {
		betEcho: null,
		winRounds: [],
		winsSeen: 0,
		scatterWin: null,
		emptyPositions: 0,
		fractionalPays: 0,
		zeroPays: 0,
		rawWinsSeen: 0,
	};
	for (let i = 0; i < 200; i++) {
		const bet = await facade.requestBet({
			rgsUrl,
			sessionID,
			currency: 'USD',
			mode: 'BASE',
			amount: 1,
		});
		if (bet.error) break;
		const raw = bet._raw?.events ?? [];
		out.betEcho ??= raw.find((e) => e.event === 'bet')?.context ?? null;

		// The RAW wire, before the facade converts to bet-multipliers: the protocol's only
		// denomination is the whole cent.
		for (const e of raw) {
			if (e.event !== 'spinWin') continue;
			out.rawWinsSeen++;
			const pay = e.context?.pay;
			if (!Number.isInteger(pay)) out.fractionalPays++;
			else if (pay <= 0) out.zeroPays++;
		}

		const state = bet.round?.state ?? [];
		for (const e of state) {
			if (e.type !== 'winInfo') continue;
			for (const w of e.wins ?? []) {
				out.winsSeen++;
				if (!w.positions?.length) out.emptyPositions++;
				if (w.symbol === 'S') out.scatterWin ??= w;
			}
		}
		const finalWin = state.find((e) => e.type === 'finalWin');
		if (finalWin && finalWin.amount > 0) {
			out.winRounds.push({ finalWin: finalWin.amount, mult: bet.round?.payoutMultiplier ?? 0 });
		}
		await facade.requestEndRound({ rgsUrl, sessionID });
		if (out.winRounds.length >= 20 && out.scatterWin) break;
	}
	server.close();
	return out;
}

for (const model of MODELS) {
	console.log(`\n${model.name}:`);
	const r = await play(model);

	// 1. The stake the client BOUGHT is the stake the server CHARGED. `betPerLine × numLines` is the
	//    facade's normalisation base; `total` is the debit. A paylines-less model declares no lines
	//    and buys one unit, which is the same statement with numLines = 1.
	const echo = r.betEcho;
	check(!!echo, 'the server echoes the bet');
	if (echo) {
		const numLines = Math.max(1, Array.isArray(echo.paylines) ? echo.paylines.length : 0);
		check(
			echo.betPerLine * numLines === echo.total,
			'betPerLine × numLines === the charged total',
			` (${echo.betPerLine} × ${numLines} vs ${echo.total})`,
		);
	}

	// 2. THE assertion. What the win presentation counts up to, against what the wallet settles.
	check(r.winRounds.length > 0, 'at least one paying round', ` (${r.winRounds.length})`);
	const desynced = r.winRounds.filter(
		(w) => Math.abs(w.finalWin / BOOK_AMOUNT_MULTIPLIER - w.mult) > TOLERANCE,
	);
	check(
		desynced.length === 0,
		'every round: finalWin ÷ 100 === round.payoutMultiplier',
		desynced.length
			? ` (${desynced.length}/${r.winRounds.length} desynced, e.g. counts up to ${
					desynced[0].finalWin / BOOK_AMOUNT_MULTIPLIER
				}× while the wallet credits ${desynced[0].mult}×)`
			: ` (${r.winRounds.length} rounds)`,
	);

	// 3. The wire carries WHOLE CENTS, and never a zero-pay win — a zero would still start a win
	//    presentation, so the player would count up to nothing. `roundPays`/`payCents` is what
	//    guarantees both, and `ways` is the model that would break it on its own: its payout base is
	//    the stake ÷ the ways count, which is routinely fractional.
	//
	//    Scoped to the four models of the LINES mock on purpose. The BOOK mock deliberately emits a
	//    zero-pay SCAT entry so the scatters still glow on the trigger spin — it must NOT be
	//    "fixed" to match this.
	check(r.rawWinsSeen > 0, 'wins reach the wire', ` (${r.rawWinsSeen})`);
	check(
		r.fractionalPays === 0,
		'every win pays a WHOLE cent',
		` (${r.fractionalPays}/${r.rawWinsSeen} fractional)`,
	);
	check(
		r.zeroPays === 0,
		'no win is emitted at pay 0',
		` (${r.zeroPays}/${r.rawWinsSeen} zero-pay)`,
	);

	// 4. A win that pays must light something up.
	check(r.winsSeen > 0, 'wins reach the client', ` (${r.winsSeen})`);
	check(
		r.emptyPositions === 0,
		'no win arrives with an empty position list',
		` (${r.emptyPositions}/${r.winsSeen} empty)`,
	);

	// 5. The SCAT (free-spin trigger) win specifically — the one whose cells used to go missing.
	check(!!r.scatterWin, 'a SCAT (free-spin trigger) win occurs');
	if (r.scatterWin) {
		check(
			r.scatterWin.positions.length === r.scatterWin.kind,
			'the SCAT win carries one position per scatter',
			` (${r.scatterWin.positions.length} positions, kind ${r.scatterWin.kind})`,
		);
	}
}

/** The placeholder ladder, in engine API units: what a line count that divides every rung keeps. */
const PLACEHOLDER_LADDER = [0.1, 0.2, 0.5, 1, 2, 5, 10, 50, 100].map((money) => money * 1_000_000);
/** Engine API units per credit at the protocol's 0.01. */
const UNITS_PER_CREDIT = 10_000;

for (const lineCount of [5, 20, 3]) {
	console.log(`\nthe stake shown is the stake charged — ${lineCount} lines:`);
	const mock = createMockRgs({
		label: `stake-ladder-${lineCount}`,
		seed: `stake-ladder-${lineCount}`,
		startBalance: 100_000_000,
		quiet: true,
		reels: 5,
		rows: 3,
		paylines: linesPaylines.slice(0, lineCount),
	});
	const server = createServer((req, res) => mock.handle(req, res, new URL(req.url, 'http://x')));
	await new Promise((r) => server.listen(0, '127.0.0.1', r));
	const rgsUrl = `http://127.0.0.1:${server.address().port}`;
	const sessionID = `stake-ladder-${lineCount}`;
	const wallet = () => mock.sessions.get(sessionID).balance;

	const boot = await facade.requestAuthenticate({ rgsUrl, sessionID, language: 'en' });
	const ladder = boot.config?.betLevels ?? [];
	const credits = ladder.map((level) => level / UNITS_PER_CREDIT);
	check(ladder.length > 0, 'the boot hands the HUD a ladder', ` (${credits.join(', ')} credits)`);
	check(
		credits.every((rung) => Number.isInteger(rung) && rung % lineCount === 0),
		'every rung is a whole number of credits on each line',
	);
	check(
		ladder.includes(boot.config?.defaultBetLevel),
		'the opening stake is a rung of it',
		` (${boot.config?.defaultBetLevel / UNITS_PER_CREDIT} credits)`,
	);
	if (lineCount === 5) {
		check(
			JSON.stringify(ladder) === JSON.stringify(PLACEHOLDER_LADDER) &&
				boot.config?.defaultBetLevel === 1_000_000,
			'a line count that divides every rung leaves the ladder as it was',
		);
	}
	if (lineCount === 20) {
		check(
			JSON.stringify(credits) === JSON.stringify([20, 60, 100, 200, 500, 1000, 5000, 10000]),
			'over 20 lines the 10 and 20 credit rungs are the 20 they were charged as, and 50 is 60',
		);
	}

	const mischarged = [];
	for (const level of ladder) {
		const bet = await facade.requestBet({
			rgsUrl,
			sessionID,
			currency: 'USD',
			mode: 'BASE',
			amount: level / 1_000_000,
		});
		const charged = (bet._raw?.events ?? []).find((e) => e.event === 'bet')?.context?.total;
		if (charged !== level / UNITS_PER_CREDIT || bet.round?.amount !== level) {
			mischarged.push(`${level / UNITS_PER_CREDIT} charged as ${charged ?? bet.error}`);
		}
		await facade.requestEndRound({ rgsUrl, sessionID });
	}
	check(
		mischarged.length === 0,
		'every rung is debited as the stake it shows',
		mischarged.length ? ` (${mischarged.join('; ')})` : ` (${ladder.length} rungs)`,
	);

	// One credit more than a rung: a stake the HUD can reach off the ladder (the balance clamp).
	const before = wallet();
	const odd = await facade.requestBet({
		rgsUrl,
		sessionID,
		currency: 'USD',
		mode: 'BASE',
		amount: (ladder[0] / UNITS_PER_CREDIT + 1) / 100,
	});
	check(
		odd.status?.statusCode === 'ERR_GE' && typeof odd.error === 'string' && !odd.round,
		'a stake the lines do not divide is refused in the engine’s shape',
		` (${odd.status?.statusCode})`,
	);
	check(wallet() === before, '…and nothing is charged for it');
	server.close();
}

console.log(failed ? `\n${failed} check(s) FAILED` : '\nstake consistency OK');
process.exit(failed ? 1 : 0);
