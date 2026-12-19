import { fromPromise } from 'xstate';

import { API_AMOUNT_MULTIPLIER } from 'constants-shared/bet';
import {
	stateBet,
	stateBetDerived,
	stateUrlDerived,
	stateModal,
	stateOperator,
	stateUi,
	hasCelebrationOverlay,
	hasContinuePress,
	hasSpinHold,
	requestRoundStart,
	spinClock,
} from 'state-shared';
import { requestBet, requestEndRound } from 'rgs-requests';
import { captureError, captureRgsFailure } from 'error-tracking';
import { watchRound, type StuckRound } from 'utils-shared/roundWatchdog';

import type { BaseBet } from './types';

const handleRequestBet = async ({
	onError,
	onBetRefused,
}: {
	onError: () => void;
	onBetRefused: (error: unknown) => boolean | Promise<boolean>;
}) => {
	try {
		const isBuyMode = stateBetDerived.activeBetMode()?.type === 'buy';

		const data = await requestBet({
			rgsUrl: stateUrlDerived.rgsUrl(),
			sessionID: stateUrlDerived.sessionID(),
			currency: stateBet.currency,
			mode: stateBet.activeBetModeKey,
			amount: stateBet.betAmount,
		});

		if (data?.error) {
			throw data;
		}

		if (data?.round?.state && data?.round?.state?.length > 0) {
			stateBet.wageredBetAmount = stateBet.betAmount;
			// Capture that this committed round was a bought bonus, so the one-shot
			// reset at round end fires even if betModeMeta no longer resolves to 'buy'.
			stateBet.pendingRoundIsBuy = isBuyMode;

			return data;
		} else {
			throw {
				error: 'Empty state in data.round',
				message: JSON.stringify({ data }),
			};
		}
	} catch (error) {
		stateBet.autoSpinsCounter = 0;
		captureRgsFailure('bet', error);
		// A refusal the game handles (an operator switched an option off) is a message, not an error,
		// and the game puts its own board back.
		if (await onBetRefused(error)) throw error;
		onError();
		stateModal.modal = { name: 'error', error };
		console.error(error);
		throw error;
	}
};

const handleRequestEndRound = async () => {
	if (stateUrlDerived.replay()) return;

	try {
		const data = await requestEndRound({
			sessionID: stateUrlDerived.sessionID(),
			rgsUrl: stateUrlDerived.rgsUrl(),
		});

		if (data?.error) {
			throw data;
		}

		if (data?.balance?.amount !== undefined) {
			return data;
		}
		// An answer with no balance is not a failed end of round: there is nothing to apply.
		const empty = { error: 'Empty amount in data.balance', message: JSON.stringify({ data }) };
		console.error(empty);
		captureRgsFailure('endRound', empty);
	} catch (error) {
		// The end round is what credits the win, and the server may still hold the round open: tell
		// the player, as a failed bet does, and place no further round behind the message.
		stateBet.autoSpinsCounter = 0;
		stateBet.isSpaceHold = false;
		stateModal.modal = { name: 'error', error };
		console.error(error);
		captureRgsFailure('endRound', error);
	}
};

/**
 * A presentation that threw — a book-event handler, a flow effect, a component subscriber. The round
 * is already decided and paid for on the server, so the failure is shown and reported and the round
 * then ENDS as any other does: its end round is still sent and the controls come back. Autoplay and
 * hold-to-spin stop, so no further round is placed behind the message.
 */
const handlePresentationFailure = (error: unknown) => {
	stateBet.autoSpinsCounter = 0;
	stateBet.isSpaceHold = false;
	console.error(error);
	captureError(error, { tags: { area: 'presentation' } });
	stateModal.modal = { name: 'error', error };
};

/**
 * Time the round watchdog does not count: the game is waiting for the player, or showing them
 * something they close themselves. A celebration screen is here whole, its count-up included: it
 * ends on a tap, and its own waits carry their own guards.
 */
const roundWaitsOnPlayer = () =>
	hasContinuePress() ||
	hasSpinHold() ||
	hasCelebrationOverlay() ||
	stateModal.modal !== null ||
	stateUi.menuOpen;

/**
 * A round whose presentation stopped moving (`utils-shared/roundWatchdog` has the definition). The
 * step is still awaited and nothing here ends it: the player is told to reload, which resumes the
 * round from the server, and the stuck step is reported. Autoplay and hold-to-spin stop, so no
 * further round is placed behind the message if the step does come back.
 */
const handleRoundStuck = ({ step, quietMs }: StuckRound) => {
	stateBet.autoSpinsCounter = 0;
	stateBet.isSpaceHold = false;
	const error = new Error(`Round stuck: "${step}" has not finished`);
	console.error(error);
	captureError(error, {
		tags: { area: 'round-stuck', step },
		extra: { quietMs },
		fingerprint: ['round-stuck', step],
	});
	stateModal.modal = {
		name: 'error',
		error: { message: 'The game has stopped responding. Please reload it to continue.' },
	};
};

const handleUpdateBalance = ({ balanceAmountFromApi }: { balanceAmountFromApi: number }) => {
	stateBet.balanceAmount = balanceAmountFromApi / API_AMOUNT_MULTIPLIER;
};

type Options<TBet extends BaseBet> = {
	onResumeGameActive: (betToResume: TBet) => TBet;
	onResumeGameInactive: (betToResume: TBet) => void;
	onNewGameStart: () => Promise<void> | undefined;
	onNewGameError: () => any;
	/**
	 * A bet the server refused, offered to the game before `onNewGameError` and the error modal.
	 * Resolve true when the game handled it — it then owns the board, and the round ends quietly with
	 * no modal (the failure is still reported). Absent or false ⇒ `onNewGameError` and the error
	 * modal, as before.
	 */
	onBetRefused?: (error: unknown) => boolean | Promise<boolean>;
	onPlayGame: (bet: TBet) => Promise<void>;
	checkIsBonusGame: (bet: TBet) => boolean;
	/**
	 * An INTERACTIVE round (`docs/design/game-families.md` §2.2): the bet's book deals a board and the
	 * round stays open while the player makes moves, each its own request. `onInteractiveRound` runs
	 * after the bet's book has played and resolves once the server has ended the round; the round is
	 * then collected, whatever it won. Absent ⇒ no round is interactive (every slot).
	 */
	checkIsInteractiveRound?: (bet: TBet) => boolean;
	onInteractiveRound?: (bet: TBet) => Promise<void>;
};

function createPrimaryMachines<TBet extends BaseBet>(options: Options<TBet>) {
	const {
		onResumeGameActive,
		onResumeGameInactive,
		onNewGameStart,
		onNewGameError,
		onBetRefused = () => false,
		onPlayGame,
		checkIsBonusGame,
		checkIsInteractiveRound = () => false,
		onInteractiveRound = async () => undefined,
	} = options;

	let balanceAmountFromApiHolder: null | number = null;

	const BET_TYPE_METHODS_MAP = {
		noWin: {
			newGame: async () => undefined,
			endGame: async () => undefined,
		},
		singleRoundWin: {
			newGame: async () => {
				const endRoundData = await handleRequestEndRound();
				if (endRoundData?.balance) {
					balanceAmountFromApiHolder = endRoundData.balance.amount;
				}
			},
			endGame: async () => {
				if (balanceAmountFromApiHolder !== null) {
					handleUpdateBalance({ balanceAmountFromApi: balanceAmountFromApiHolder });
					balanceAmountFromApiHolder = null;
				}
			},
		},
		bonusWin: {
			newGame: async () => undefined,
			endGame: async () => {
				const data = await handleRequestEndRound();
				if (data?.balance) {
					handleUpdateBalance({ balanceAmountFromApi: data.balance.amount });
					balanceAmountFromApiHolder = null;
				}
			},
		},
		// Open until its end round: the win is known only once the player has made the moves, and the
		// end round is what closes it on the server, so it is sent whatever the round won.
		interactive: {
			newGame: async () => undefined,
			endGame: async () => {
				const data = await handleRequestEndRound();
				if (data?.balance) handleUpdateBalance({ balanceAmountFromApi: data.balance.amount });
			},
		},
	} as const;

	const getBetType: (args: { bet: TBet }) => keyof typeof BET_TYPE_METHODS_MAP = ({ bet }) => {
		if (checkIsInteractiveRound(bet)) return 'interactive';
		const isBonusGame = checkIsBonusGame(bet);

		if (bet.active === true) {
			if (isBonusGame) return 'bonusWin';
		}

		if (bet.payoutMultiplier && bet.payoutMultiplier > 0) {
			if (isBonusGame) return 'bonusWin';
			return 'singleRoundWin';
		}

		return 'noWin';
	};

	// newGame
	const newGame = fromPromise(async () => {
		// The operator's round-start confirmation, asked BEFORE `onNewGameStart` so a refused round
		// never rolled. A refusal is a clean `bet: null` — the machine runs out through its empty
		// play/end steps with no request and no error modal. Every paid round passes through here,
		// autoplay and Space-hold rounds included; free spins never do.
		const roundStart = requestRoundStart();
		if (roundStart && !(await roundStart)) return { bet: null };

		// The press is where this round's first spin STARTED (`minSpinDuration`), marked before the
		// pre-spin so autoplay, Space hold and turbo — which skip the pre-spin — are timed the same.
		if (stateOperator.minSpinDuration > 0 && !stateUrlDerived.replay()) spinClock.markPress();

		await onNewGameStart();

		const data = await handleRequestBet({ onError: onNewGameError, onBetRefused });

		if (data) {
			if (data.balance) {
				handleUpdateBalance({ balanceAmountFromApi: data.balance.amount });
			}

			const bet = data.round as TBet;
			const betType = getBetType({ bet });
			await BET_TYPE_METHODS_MAP[betType].newGame();

			return { bet };
		}

		return { bet: null };
	});

	// resumeGame
	const resumeGame = fromPromise(async () => {
		const betToResume = stateBet.betToResume as TBet;

		if (betToResume && betToResume.active) {
			// Optional chaining doesn't work here with build-node. 🤷‍♂️
			stateBet.betToResume = null;

			//End Round resumed active bet
			const bet = betToResume as TBet;
			const betType = getBetType({ bet });
			await BET_TYPE_METHODS_MAP[betType].newGame();

			return { bet: onResumeGameActive(betToResume), rawBet: betToResume };
		}

		if (betToResume && betToResume.state && betToResume.state.length > 0) {
			onResumeGameInactive(betToResume);
		}

		throw new Error('inactive Bet');
	});

	// playGame
	const playGame = fromPromise<void, { bet: TBet | null }>(async ({ input }) => {
		if (!input.bet) return; // context.bet is hydrated from newGame
		// Caught apart: an interactive round whose presentation threw is still open on the server, and
		// a collect before the player's moves ended it is refused, so the wait for them is not skipped.
		const guarded = async (step: () => Promise<void>) => {
			try {
				await step();
			} catch (error) {
				handlePresentationFailure(error);
			}
		};
		const bet = input.bet;
		// Watched for a step that stops moving. Not the wait for an interactive round's moves, which
		// is the player's for as long as they like.
		const endWatch = watchRound({
			isWaitingOnPlayer: roundWaitsOnPlayer,
			onStuck: handleRoundStuck,
		});
		try {
			await guarded(() => onPlayGame(bet));
		} finally {
			endWatch();
		}
		if (checkIsInteractiveRound(bet)) await guarded(() => onInteractiveRound(bet));
	});

	// endGame
	const endGame = fromPromise<void, { bet: TBet | null; rawBet: TBet | null }>(
		async ({ input }) => {
			const targetBet = input.rawBet || input.bet;
			if (targetBet) {
				const betType = getBetType({ bet: targetBet });
				await BET_TYPE_METHODS_MAP[betType].endGame();
			}
		},
	);

	return {
		newGame,
		playGame,
		endGame,
		resumeGame,
	};
}

export { createPrimaryMachines };
