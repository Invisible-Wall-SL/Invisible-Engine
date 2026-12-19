import type { EmitterEventBoard } from '../components/Board.svelte';
import type { EmitterEventBoardFrame } from '../components/BoardFrame.svelte';
import type { EmitterEventFreeSpinIntro } from '../components/FreeSpinIntroVisual.svelte';
import type { EmitterEventFreeSpinCounter } from '../components/FreeSpinCounter.svelte';
import type { EmitterEventFreeSpinOutro } from '../components/FreeSpinOutroDriver.svelte';
import type { EmitterEventSpecialBook } from '../components/SpecialBook.svelte';
import type { EmitterEventWin } from '../components/Win.svelte';
import type { EmitterEventWinLine } from '../components/WinLine.svelte';
import type { EmitterEventSound } from '../components/Sound.svelte';
import type { EmitterEventTumbleBoard } from '../components/TumbleBoard.svelte';
import type { EmitterEventMultiplierBoard } from '../components/MultiplierBoard.svelte';
import type { EmitterEventRespinBoard } from '../components/RespinBoard.svelte';
import type { EmitterEventTransition } from 'engine-game';
import type { EmitterEventFlight } from 'engine-game';

/**
 * The operator platform jackpot's cue (any kind) — a NOTIFICATION, for authored sound and FX, that
 * its celebration has started (`presentPlatformJackpotWin`). `scope` is the tier again, the key a
 * jackpot tile listens on (Phase 12a).
 */
export type EmitterEventPlatformJackpot = {
	type: 'platformJackpotCelebration';
	tier: string;
	amount: number;
	scope?: string;
};

export type EmitterEventGame =
	| EmitterEventBoard
	| EmitterEventBoardFrame
	| EmitterEventWin
	| EmitterEventWinLine
	| EmitterEventFreeSpinIntro
	| EmitterEventFreeSpinCounter
	| EmitterEventFreeSpinOutro
	| EmitterEventSpecialBook
	| EmitterEventSound
	| EmitterEventTumbleBoard
	| EmitterEventMultiplierBoard
	| EmitterEventRespinBoard
	| EmitterEventPlatformJackpot
	| EmitterEventTransition
	| EmitterEventFlight;
