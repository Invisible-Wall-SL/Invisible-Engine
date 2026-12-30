import {
	isRespinMessageGate,
	type RespinMessageGate,
	type TextMessageNode,
	type TextMessageValue,
} from 'engine-flow-v2';
import { freeSpinsRemaining, freeSpinsTotal } from 'engine-game';
import { fillTextTokens } from 'engine-layout';
import { stateBet, stateBetDerived } from 'state-shared';
import { bookEventAmountToCurrencyString, numberToCurrencyString } from 'utils-shared/amount';

import { activeRespinMode, respinModeById } from './activeRespinMode.svelte';
import { jackpotNameText } from './holdAndWinText';
import { stateRespinMoments } from './respinMoments.svelte';
import { stateGame } from './stateGame.svelte';
import { featureWorth, stateHoldAndWin } from './stateHoldAndWin.svelte';
import { isFreeGameType } from './stateModes.svelte';
import { stateRespinBoard } from './stateRespinBoard.svelte';
import { stateXstateDerived } from './stateXstate';

/**
 * WHEN a Flow Text Message shows and WHAT it says (`FlowV2Messages.svelte` draws it). Every read is
 * live state, so a message follows it with no wiring.
 */

/** The feature has started and its board is not up yet: a held intro plays ahead of it, and the
 *  counter still reads the last feature's. */
const respinsBeforeBoard = () => stateHoldAndWin.active && !stateRespinBoard.counter.show;

/** The counter as the player sees it — what an authored respin counter binds. */
export const respinsLeftShown = (): number =>
	respinsBeforeBoard() ? stateHoldAndWin.left : stateRespinBoard.counter.left;
export const respinTotalShown = (): number =>
	respinsBeforeBoard() ? stateHoldAndWin.start : stateRespinBoard.counter.start;

const inRespins = () => stateHoldAndWin.active || stateRespinBoard.counter.show;

const RESPIN_GATES: Record<RespinMessageGate, () => boolean> = {
	holdAndWin: inRespins,
	respinsAwarded: () =>
		stateRespinBoard.counter.note === 'award' ||
		(respinsBeforeBoard() && stateHoldAndWin.played === 0),
	lastRespin: () =>
		stateHoldAndWin.active &&
		stateRespinBoard.counter.show &&
		stateRespinBoard.counter.note === null &&
		stateRespinBoard.counter.left === 1,
	holdAndWinTotal: () => stateRespinMoments.total !== null && !stateXstateDerived.isIdle(),
	respinsReset: () => stateRespinMoments.beat === 'respinsReset',
	respinsAdded: () => stateRespinMoments.beat === 'respinsAdded',
	coinsCollected: () => stateRespinMoments.beat === 'coinsCollected',
	enhancementHit: () => stateRespinMoments.beat === 'enhancementHit',
	jackpotWon: () => stateRespinMoments.beat === 'jackpotWon',
};

/**
 * Is a message's state gate on? A Hold and Win moment authored in a respin mode's own section is that
 * mode's alone; in the global graph it is every respin mode's.
 */
export const messageGateOn = (gate: TextMessageNode['visibleWhile'], mode?: string): boolean => {
	if (isRespinMessageGate(gate)) {
		// The total outlives its mode, which has left the stack by the time the bonus's exit plays.
		const speaking =
			gate === 'holdAndWinTotal' ? stateRespinMoments.total : activeRespinMode()?.mode;
		if (respinModeById(mode) && speaking !== mode) return false;
		return RESPIN_GATES[gate]();
	}
	switch (gate) {
		case 'always':
			return true;
		case 'idle':
			return stateXstateDerived.isIdle();
		case 'spinning':
			return stateXstateDerived.isPlaying();
		case 'freeSpins':
			// The game MODE flag, not `stateUi.freeSpinCounterShow`: that is HUD visibility, which the
			// intro and outro screens turn off while free spins are still on.
			return isFreeGameType(stateGame.gameType);
		default:
			return false; // 'none' | undefined ⇒ visibility driven solely by show/hide exec.
	}
};

/**
 * Which of two gated info-bar messages has the bar: the more specific moment. A passing beat over a
 * stretch of the bonus, that over the whole bonus, and the whole bonus over Spinning or Always, which
 * are also on through it.
 */
export const messageGateRank = (gate: TextMessageNode['visibleWhile']): number => {
	if (!isRespinMessageGate(gate)) return 0;
	if (gate === 'holdAndWin') return 1;
	return isRespinBeatGate(gate) ? 3 : 2;
};

/** A beat that passes: its message claims the info bar as a Show wire's does, because waiting for a
 *  toast to leave would lose it. */
export const isRespinBeatGate = (gate: TextMessageNode['visibleWhile']): boolean =>
	gate === 'respinsReset' ||
	gate === 'respinsAdded' ||
	gate === 'coinsCollected' ||
	gate === 'enhancementHit' ||
	gate === 'jackpotWon';

const VALUES: Record<TextMessageValue, () => string | number> = {
	respinsLeft: respinsLeftShown,
	respinTotal: respinTotalShown,
	respinsPlayed: () => stateRespinMoments.values.respinsPlayed,
	featureWorth: () => bookEventAmountToCurrencyString(featureWorth()),
	respinsAdded: () => stateRespinMoments.values.respinsAdded,
	collected: () => bookEventAmountToCurrencyString(stateRespinMoments.values.collected),
	enhancementHit: () => stateRespinMoments.values.enhancementHit,
	jackpot: () => {
		const tier = stateRespinMoments.values.jackpot;
		return tier && jackpotNameText(tier);
	},
	jackpotAmount: () => bookEventAmountToCurrencyString(stateRespinMoments.values.jackpotAmount),
	freeSpinsRemaining,
	freeSpinsTotal,
	win: () => bookEventAmountToCurrencyString(stateBet.winBookEventAmount),
	bet: () => numberToCurrencyString(stateBetDerived.betCost()),
	balance: () => numberToCurrencyString(stateBet.balanceAmount),
};

/** A message's line: translated first, then its `{values}` filled in, so a translation can move them.
 *  A name that is no value shows as written. */
export const messageText = (text: string): string =>
	fillTextTokens(text, (token) =>
		Object.hasOwn(VALUES, token) ? VALUES[token as TextMessageValue]() : undefined,
	);
