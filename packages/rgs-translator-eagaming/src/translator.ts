/**
 * Bidirectional translator between the Invisible Engine internal request shape
 * and the Play4Fun batched-action `/rgs/engine` protocol.
 *
 *   Invisible Engine                        Play4Fun
 *   ────────────                        ────────
 *   requestBet({amount, mode, …}) ──►   [{action:'bet', context:[a,b]},
 *                                        {action:'play', context:''|null}]
 *
 *   res_play { round: { state: [] } } ◄── { events:[], platform:{balance,…} }
 *
 * The Play4Fun `events` array IS already a sequence of book events in the
 * shape Invisible Engine consumes — translation mostly relays them through and
 * reshapes the platform/balance envelope.
 */

import {
	isPlay4FunError,
	type BetContext,
	type PlayContext,
	type Play4FunActionEnvelope,
	type Play4FunBookEvent,
	type Play4FunMoveContext,
	type Play4FunPlatformBlock,
	type Play4FunRequestBody,
	type Play4FunResponse,
} from './types';

export interface EngineBetRequest {
	/** Bet amount in Invisible Engine's integer units (already multiplied). */
	amount: number;
	mode: string;
	currency: string;
	/** The line count the stake buys — the first element of the bet context tuple, as the server
	 *  declared it. The second element is `amount` divided by it. No default: a guessed count prices
	 *  the bet wrong (see `refuseUnpricedBet` in the facade). */
	lineCount: number;
	/** Override `play.context`. Default '' (auto-collect). Pass null to keep
	 *  the round open and explicitly call buildCollectAction next. */
	playContext?: PlayContext;
}

export interface EngineBetResponse {
	status: { statusCode: 'SUCCESS' | string; statusMessage?: string };
	balance?: { amount: number; currency: string };
	round?: {
		roundID?: string;
		amount?: number;
		payout?: number;
		payoutMultiplier?: number;
		active?: boolean;
		mode?: string;
		state?: Play4FunBookEvent[];
	};
	error?: unknown;
	/** Raw response retained for debugging. */
	_raw?: Play4FunResponse;
}

/**
 * What the legacy lines encoding CHARGES for a stake of `amount` credits over `lineCount` lines:
 * `betPerLine` is whole credits, at least one, so the charge is the nearest stake the lines can
 * carry. It is `amount` itself exactly when the lines divide it — the only stake the facade places
 * (`refuseIndivisibleStake`), and what its placeholder ladder is made of.
 */
export const lineStake = (amount: number, lineCount: number): number =>
	lineCount * Math.max(1, Math.round(amount / lineCount));

const buildBetContext = (req: EngineBetRequest): BetContext => [
	req.lineCount,
	lineStake(req.amount, req.lineCount) / req.lineCount,
];

/** Build the request body for a bet+play round. Default is auto-collect mode
 *  (`play.context = ''`) which closes the round in a single round-trip. */
export const buildBetActions = (req: EngineBetRequest): Play4FunRequestBody => {
	const playContext: PlayContext = req.playContext === undefined ? '' : req.playContext;
	return [
		{ action: 'bet', context: buildBetContext(req) },
		{ action: 'play', context: playContext },
	];
};

/** Heartbeat: empty body returns `{events:[], platform:{balance}}`. */
export const buildHeartbeat = (): Play4FunRequestBody => [];

/** Close an in-flight round when bet+play was sent with `play.context = null`. */
export const buildCollectAction = (): Play4FunRequestBody => [{ action: 'collect' }];

/** Build a single arbitrary action — used by the probe story. */
export const buildSingleAction = <T>(action: string, context?: T): Play4FunRequestBody => [
	{ action, context } as Play4FunActionEnvelope,
];

/** A match-3 `move` (ours — `docs/reference/match3-wire.md`): swap `from` with `to`, visible rows.
 *  Stored, so the fetcher advances `seq` by one; posted under the round's `gid`. */
export const buildMoveAction = (
	from: { reel: number; row: number },
	to: { reel: number; row: number },
): Play4FunRequestBody =>
	buildSingleAction<Play4FunMoveContext>('move', {
		from: [from.reel, from.row],
		to: [to.reel, to.row],
	});

const computeRoundFinancials = (
	events: Play4FunBookEvent[],
): { amount?: number; payout?: number; payoutMultiplier?: number; active: boolean } => {
	let amount: number | undefined;
	let payout: number | undefined;
	let active = true;
	for (const e of events) {
		if (e.event === 'bet' && typeof (e.context as { total?: number })?.total === 'number') {
			amount = (e.context as { total: number }).total;
		}
		if (e.event === 'gameEnd' && typeof (e.context as { win?: number })?.win === 'number') {
			payout = (e.context as { win: number }).win;
		}
		if (e.event === 'gameRoundOver') {
			active = false;
		}
	}
	const payoutMultiplier =
		amount && amount > 0 && payout !== undefined ? payout / amount : undefined;
	return { amount, payout, payoutMultiplier, active };
};

/** Reshape a Play4Fun response into the Invisible Engine `res_play` shape so the
 *  existing book-event pipeline can consume it. */
export const translateBetResponse = (
	raw: Play4FunResponse | null | undefined,
	currency = 'USD',
): EngineBetResponse => {
	if (!raw) {
		return { status: { statusCode: 'ERR_UE', statusMessage: 'no response' } };
	}

	if (isPlay4FunError(raw)) {
		return {
			status: {
				statusCode: `ERR_${raw.errorCode}`,
				statusMessage: raw.error,
			},
			balance:
				typeof raw.platform?.balance === 'number'
					? { amount: raw.platform.balance, currency }
					: undefined,
			_raw: raw,
		};
	}

	const fin = computeRoundFinancials(raw.events ?? []);
	// A success answer is not guaranteed its `platform` block, or a balance in it: an absent balance
	// stays absent, so the engine keeps the last one the server stated instead of showing a guess.
	const platform: Partial<Play4FunPlatformBlock> | undefined = raw.platform;

	return {
		status: { statusCode: 'SUCCESS' },
		balance:
			typeof platform?.balance === 'number' ? { amount: platform.balance, currency } : undefined,
		round: {
			roundID: platform?.gameRound?.id,
			amount: fin.amount,
			payout: fin.payout,
			payoutMultiplier: fin.payoutMultiplier,
			/** Active = server says round is updating AND we haven't seen
			 *  gameRoundOver in the events. The server auto-closes rounds with
			 *  zero win even when play.context=null, so this is the
			 *  authoritative signal — don't trust the request intent. */
			active: platform?.gameRound?.updating === true && fin.active,
			state: raw.events ?? [],
		},
		_raw: raw,
	};
};

/** Did the response close the round? Look for gameRoundOver in events. The
 *  fetcher uses this to keep session.gid in sync with server-side state. */
export const responseClosedRound = (raw: Play4FunResponse | null | undefined): boolean => {
	if (!raw || isPlay4FunError(raw)) return false;
	return (raw.events ?? []).some((e) => e.event === 'gameRoundOver');
};
