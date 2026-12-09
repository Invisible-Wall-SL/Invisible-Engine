import type { ResolvedMeter } from 'game-config';

import { potActivatesText, potLabelText } from './holdAndWinText';
import { meterLevelShown, meterMax } from './holdAndWinMeters.svelte';

/**
 * A pot's two lines, as the coded pot (`HoldAndWinPot`) draws them and the `meter.<id>.label` /
 * `meter.<id>.activates` sources feed an authored pot, so the two cannot disagree.
 */

/** The most the pot holds: the server's, else the config's. */
export const potMax = (meter: ResolvedMeter): number => meterMax(meter.id) || meter.maxLevel;

/** The level the pot shows, within 0..max. */
export const potLevel = (meter: ResolvedMeter): number =>
	Math.max(0, Math.min(potMax(meter), meterLevelShown(meter.id)));

/** "<POT> level/max", over the bar. */
export const potLevelLine = (meter: ResolvedMeter): string =>
	potLabelText(meter.id, Math.round(potLevel(meter)), potMax(meter));

/** What a full pot activates, under the bar; empty when it activates nothing. */
export const potActivatesLine = (meter: ResolvedMeter): string =>
	meter.bonus.activates ? potActivatesText(meter.bonus.activates) : '';
