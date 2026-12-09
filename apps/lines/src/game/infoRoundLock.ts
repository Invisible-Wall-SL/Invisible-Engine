import { isInfoOpen, stateBetDerived } from 'state-shared';

/** The intents whose body arms a paid round's stake: the buy menu and the ante switch. */
const ROUND_ARMING_INTENTS: ReadonlySet<string> = new Set(['buyBonus', 'ante']);

/**
 * Whether an open info page locks the body behind `intent` (`state-shared` `isInfoOpen`): the ones
 * that arm a stake, and starting auto spin. Stopping a running auto spin stays live, and so does
 * everything that starts no round (bet −/+, menu, sound, fullscreen). `spin` is not here — its own
 * lock is `runSpinOrSlamStop`'s, which still lets a STOP through mid-round.
 */
export const infoLocksIntent = (intent: string): boolean => {
	if (!isInfoOpen()) return false;
	if (ROUND_ARMING_INTENTS.has(intent)) return true;
	return intent === 'autoSpin' && !stateBetDerived.hasAutoBetCounter();
};

/**
 * Whether a tap anywhere releases a Manual respin parked on SPIN (`respinHold.svelte.ts`): not while
 * an info page is open — the respin stays parked, as its SPIN press does, and the tap is the page's.
 */
export const tapReleasesParkedRespin = (parked: boolean): boolean => parked && !isInfoOpen();
