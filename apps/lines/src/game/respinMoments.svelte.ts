import type { RespinMessageGate } from 'engine-flow-v2';
import { stateBetDerived } from 'state-shared';

/**
 * THE HOLD AND WIN MOMENTS a Flow Text Message can be visible in (`RespinMessageGate`), raised by the
 * beats in `holdAndWinPresentation.ts` as they play. Raising one takes nothing over: a message on a
 * moment needs no wire, so the flow does not come to own the event and its coded beat still plays.
 */

/** A beat that passes: its message is up for a readable moment, then goes. */
export type RespinBeat = Extract<
	RespinMessageGate,
	'respinsReset' | 'respinsAdded' | 'coinsCollected' | 'enhancementHit' | 'jackpotWon'
>;

/** What the last beats said. Each stays until the next one of its kind, or a new round, so a message
 *  of another moment can still print it. */
export type RespinMomentValues = {
	respinsPlayed: number;
	respinsAdded: number;
	/** Book-event units, like every win amount. */
	collected: number;
	enhancementHit: string;
	jackpot: string;
	jackpotAmount: number;
};

/** The shortest a beat's message is up, at normal speed: the beats themselves are often shorter
 *  than a sentence takes to read. */
const READABLE_MS = 1_500;

const noValues = (): RespinMomentValues => ({
	respinsPlayed: 0,
	respinsAdded: 0,
	collected: 0,
	enhancementHit: '',
	jackpot: '',
	jackpotAmount: 0,
});

export const stateRespinMoments = $state({
	beat: null as RespinBeat | null,
	/** The respin mode whose bonus announced its total, until another starts or a new round does. */
	total: null as string | null,
	values: noValues(),
});

let timer: ReturnType<typeof setTimeout> | undefined;

/** `beat` is playing: its message goes up, replacing another beat's, for `ms` or as long as it takes
 *  to read. */
export const raiseRespinMoment = (
	beat: RespinBeat,
	values: Partial<RespinMomentValues> = {},
	ms = 0,
) => {
	clearTimeout(timer);
	Object.assign(stateRespinMoments.values, values);
	stateRespinMoments.beat = beat;
	timer = setTimeout(
		() => {
			stateRespinMoments.beat = null;
		},
		Math.max(ms, READABLE_MS) / stateBetDerived.timeScale(),
	);
};

/** The bonus of respin mode `mode` has its total on the Total Win bar. */
export const announceRespinTotal = (mode: string) => {
	stateRespinMoments.total = mode;
};

/** A new round or another bonus starts: nothing of the last one is left to say. */
export const clearRespinMoments = () => {
	clearTimeout(timer);
	stateRespinMoments.beat = null;
	stateRespinMoments.total = null;
	stateRespinMoments.values = noValues();
};
