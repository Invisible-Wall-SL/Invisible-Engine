import { stateBet } from 'state-shared';
import { checkIsMultipleRevealEvents } from 'utils-book';
import { createPrimaryMachines, createIntermediateMachines, createGameActor } from 'utils-xstate';

import type { Bet } from './typesBookEvent';
import type { RawSymbol } from './types';
import { stateXstateDerived } from './stateXstate';
import { playBet, convertTorResumableBet } from './utils';
import { clearWinPresentation } from './winSymbolCycle';
import { resetLuckySpinReveal } from './luckySpin';
import { clearOverlay } from './stateOverlay.svelte';
import { clearRespinMoments } from './respinMoments.svelte';
import { startHoldAndWinRound } from './stateHoldAndWin.svelte';
import { stateGame, stateGameDerived } from './stateGame.svelte';
import { spinPaddingReels } from './gameConfig';
import { handleBetOptionRefused } from './betRefusal';
import { isCoinBoard } from './coinBoard.svelte';
import { resetFlowV2Round } from './flowV2InterpreterHolder';
import { gameMechanic } from './mechanic';
import { awaitMatch3Round } from '../families/match3';

/** The board on screen when the last round began — restored if the server refuses that round's bet
 *  option, so a refused ante or buy leaves the reels as they were rather than blank. */
let boardAtRoundStart: RawSymbol[][] = [];

const primaryMachines = createPrimaryMachines<Bet>({
	onResumeGameActive: (betToResume) => convertTorResumableBet(betToResume),
	onResumeGameInactive: (betToResume) => {
		const lastRevealEvent = betToResume.state?.findLast(
			(bookEvent) => bookEvent?.type === 'reveal',
		);

		// A coin board has no reels to settle: it boots on its blank board.
		if (lastRevealEvent && !isCoinBoard()) {
			stateGameDerived.enhancedBoard.settle(lastRevealEvent.board);
		}
	},
	onNewGameStart: async () => {
		boardAtRoundStart = stateGameDerived.enhancedBoard.board.map((reel) =>
			reel.reelState.symbols.map((symbol) => symbol.rawSymbol),
		);
		// The reels are about to roll — clear the previous round's win line, stamped amount/message
		// and info toast NOW (on the button press, before the RGS responds) so the board is clean the
		// instant the spin starts. Runs BEFORE the continuous-bet guard below so autoplay/space-hold
		// rounds clean up too.
		clearWinPresentation();
		clearOverlay();
		resetLuckySpinReveal();
		startHoldAndWinRound();
		clearRespinMoments();
		resetFlowV2Round();
		if ((stateBet.isTurbo && stateXstateDerived.isAutoBetting()) || stateBet.isSpaceHold) return;
		stateBet.winBookEventAmount = 0;
		// A swap-in-place board has no roll to pre-start, and this is the ONE place the roll begins
		// that the reveal cannot stand down: the pre-spin fires on the BUTTON PRESS, before the RGS
		// has answered, so `presentReveal` skipping `enhancedBoard.spin` never unwinds it. Left in, the
		// reels roll from the press until the drop-in hides them — which is exactly what a swap-in-place
		// board is defined as not doing, and it reads as "the reels spin, then stop mid-spin and new
		// symbols appear". It also flattens the board on the way: a rolling strip runs far past the
		// visible rows, and the seat's depth ramp clamps there, so every symbol draws at front-row
		// size for the length of the roll. Off ⇒ this is unreachable and the pre-spin is untouched.
		if (stateGameDerived.boardSwapsInPlace()) return;
		// A board that never spins (an RGS match-3 round) is dealt by the bet's own book.
		if (!gameMechanic().spins) return;
		// A coin board's base game spins on the respin board, from the reveal: no reels to roll.
		if (isCoinBoard()) return;
		await stateGameDerived.enhancedBoard.preSpin({
			paddingBoard: spinPaddingReels(stateGame.gameType),
		});
	},
	onNewGameError: () => stateGameDerived.enhancedBoard.settle(),
	onBetRefused: async (error) => {
		if (!handleBetOptionRefused(error)) return false;
		// The roll began on the press: end it, then put back the board it left.
		const { enhancedBoard } = stateGameDerived;
		await enhancedBoard.cancelPreSpin();
		enhancedBoard.settle(boardAtRoundStart);
		return true;
	},
	onPlayGame: async (bet) => await playBet(bet),
	checkIsBonusGame: (bet) => checkIsMultipleRevealEvents({ bookEvents: bet.state }),
	// An RGS match-3 round stays open while the player swaps (`match3.svelte.ts`); a slot's never does.
	checkIsInteractiveRound: (bet) =>
		gameMechanic().interactiveRound &&
		bet.state.some((bookEvent) => bookEvent.type === 'boardInit'),
	onInteractiveRound: () => awaitMatch3Round(),
});

const intermediateMachines = createIntermediateMachines(primaryMachines);

export const gameActor = createGameActor(intermediateMachines);
