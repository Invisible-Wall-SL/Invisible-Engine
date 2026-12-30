import {
	consumedMeters,
	createPlayBook,
	createSymbolInfo,
	drainedMeters,
	isHoldAndWinEvent,
} from 'engine-game';
import { jackpotArtKey } from 'engine-layout';
import { HOLD_AND_WIN_MODE } from 'game-config';

import { activeWinLevelData, getActiveGameConfig } from './gameConfig';
import { symbolMap } from './symbolMap';
import { symbolPlaceholder } from './symbolPlaceholder';
import { eventEmitter } from './eventEmitter';
import { bookEventHandlerMap } from './bookEventHandlerMap';
import {
	cueBigWinCountUp,
	setPendingScatterAwardFs,
	showAllWinLines,
	winsOnThisBoard,
} from './flowEffects';
import { getFlowV2 } from './flowV2InterpreterHolder';
import { runBookEventPresentation, startsCelebration } from './unskippablePresentation';
import { trackCascadeStep } from './soundBindings';
import {
	explodeSpinWinners,
	explodeWinnersBeforeBoardChange,
	forgetWinCycleWins,
	recordWinCycleWins,
	startWinCycle,
	stopWinCycle,
} from './winSymbolCycle';
import { bakedJackpotCoinArt, bakedWinLineConfig } from '../editor-scenes';
import { clearSpinHold, holdAfterBigWin } from './freeSpinHold';
import { activeRespinMode } from './activeRespinMode.svelte';
import { holdBeforeRespin } from './respinHold.svelte';
import { stateModes } from './stateModes.svelte';
import { drainHoldAndWinMeters, recordHoldAndWinEvent } from './stateHoldAndWin.svelte';
import { recordOverlayEvent } from './stateOverlay.svelte';
import { pinDrainedMeters, releaseDrainedMeters } from './holdAndWinMeters.svelte';
import { presentEntryDrain, readDialOutcomes } from './holdAndWinPresentation';
import { releaseHeldPlatformJackpotWin } from './platformJackpot.svelte';

/**
 * THE SYMBOL RESOLVER, built on this game's symbol map. The resolution itself — the memo, the
 * missing-art guards, the state inheritance — is type-agnostic and lives in `engine-game`
 * (Phase A of `docs/design/game-type-templates.md`); the only thing per-game about it is WHICH map
 * it reads, so the map instance is the whole seam.
 *
 * Constructed here rather than in `symbolMap.ts` so the ten components that import `getSymbolInfo`
 * from `../game/utils` keep the import they already have.
 */
export const { getSymbolInfo, hasAuthoredSymbolState, symbolArtName } = createSymbolInfo({
	symbolMap,
	drawsPlaceholder: (name) => symbolPlaceholder(getActiveGameConfig(), name) !== undefined,
	// A jackpot coin's tier row, only while "Jackpot coins have their own art" is on.
	tierArtKey: (rawSymbol) =>
		rawSymbol.jackpot !== undefined && bakedJackpotCoinArt()
			? jackpotArtKey(rawSymbol.name, rawSymbol.jackpot)
			: undefined,
});

/**
 * THE PLAY PIPELINE, wired to this game's presentation. How a round is played — the seams every
 * book event crosses and which path presents it — is the engine's (`createPlayBook`); what each
 * seam DOES is this game's, handed in by name.
 */
export const { playBookEvent, playBookEvents, playBet, convertTorResumableBet } = createPlayBook({
	bookEventHandlerMap,
	getFlowV2,
	eventEmitter,
	runBookEventPresentation,
	// A Hold and Win entry whose flow holds it for a tap presents like the free-spin intro.
	startsCelebration: (bookEvent) =>
		startsCelebration(bookEvent) ||
		(bookEvent.type === 'holdAndWinTrigger' &&
			!!getFlowV2()?.entryHolds(bookEvent.mode ?? HOLD_AND_WIN_MODE, bookEvent.type)),
	recordWinCycleWins,
	forgetWinCycleWins,
	stopWinCycle,
	startWinCycle,
	explodeSpinWinners,
	explodeWinnersBeforeBoardChange,
	bakedWinLineConfig,
	winsOnThisBoard,
	showAllWinLines,
	activeWinLevelData,
	cueBigWinCountUp,
	setPendingScatterAwardFs,
	holdAfterBigWin,
	clearSpinHold,
	holdBeforeEvent: holdBeforeRespin,
	trackCascadeStep,
	recordBookEvent: (bookEvent, bookEvents) => {
		// A hand-built book may leave the respin mode out of these two; a flow reading the `mode` pin
		// then reads the respin mode playing (`holdAndWin` with none declared), never `undefined`.
		// Written on the event itself: it is the very object every dispatch path hands the flow as
		// its trigger, and the facade always sends the field, so only a hand-built book is touched.
		if (
			(bookEvent.type === 'respinReveal' || bookEvent.type === 'holdAndWinState') &&
			bookEvent.mode === undefined
		) {
			bookEvent.mode = activeRespinMode()?.mode ?? HOLD_AND_WIN_MODE;
		}
		// Pinned before Hold and Win's reducer empties its pots, so they read the level they showed.
		const consumed = consumedMeters(bookEvent);
		if (consumed.length) pinDrainedMeters(consumed);
		else releaseDrainedMeters();
		if (bookEvent.type === 'respinReveal') readDialOutcomes(bookEvent, bookEvents);
		if (isHoldAndWinEvent(bookEvent)) recordHoldAndWinEvent(bookEvent);
		drainHoldAndWinMeters(drainedMeters(bookEvent));
		recordOverlayEvent(bookEvent);
		// A platform jackpot win a flow presented itself (owning `platformJackpotWin`) is let into
		// the balance at the latest as the round closes; the coded celebration already did.
		if (bookEvent.type === 'finalWin') releaseHeldPlatformJackpotWin();
	},
	modes: stateModes,
	// A pot drains as the mode it started begins, whoever presents the entry: a flow that owns
	// `freeSpinTrigger` / `modeEnter` without `drainPots` on that chain gets the coded drain first,
	// unless the mode's enter chain already played it.
	beforeFlowOwnedEvent: async (bookEvent) => {
		if (
			drainedMeters(bookEvent).length &&
			!getFlowV2()?.chainCallsAction(bookEvent.type, 'drainPots')
		)
			await presentEntryDrain();
	},
});
