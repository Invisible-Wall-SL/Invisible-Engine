import { getContext, setContext, untrack } from 'svelte';
import { Tween } from 'svelte/motion';
import { BOOK_AMOUNT_MULTIPLIER } from 'constants-shared/bet';
import {
	DIAL_ROLL_KINDS,
	isDialRollKind,
	type DialRollKind,
	type DialRollStyle,
} from 'engine-layout';
import { enhancementStops } from 'game-config';
import { bookEventAmountToCurrencyString } from 'utils-shared/amount';
import { roundSkip } from 'utils-shared/skipToken';

import { activeRespinRules } from './activeRespinMode.svelte';
import {
	boostHitText,
	dialStateValue,
	enhancementsVisible,
	multiplyHitText,
	setDialRolling,
	stateEnhancements,
	type EnhancementDial,
} from './holdAndWinEnhancements.svelte';
import { haltRollStrip, rollStripStopSlot, spinRollStrip, stopRollStrip } from './rollStrip';

/**
 * THE DIAL ROLL (`docs/design/hold-and-win-enhancements.md` §7): while a respin spins, the face of
 * each lit Boost and Multiply Enhancement Dial rolls a strip of text through what it can stop on,
 * and stops on what the server dealt that respin — the hit's value ("+$3.00", "×4") or the miss
 * stop. The dial's own Hit or Miss look then takes the face and holds it until the next respin
 * starts rolling.
 *
 * THE OUTCOME IS THE SERVER'S. The strip cycles through the Game Config's
 * `holdAndWin.enhancementValues` (decoration); the slot it stops on is written with the dealt value,
 * whatever the table says. A respin that brings a dial no outcome stops it on none: the strip just
 * goes away (`dropDialRolls`).
 *
 * DRAWN ONLY FROM THE LAYOUT. A placed Dial Roll component publishes its look
 * ({@link dialRollLook}). One that draws `onDial` leaves the strip to each mounted dial of its
 * kinds (`DialRollFace`, {@link dialFaceLook}); one placed `here` draws the strip of its one kind
 * in its own box, and the dial then draws none for that kind. With none placed no dial rolls, and
 * a hit or a miss plays exactly as it did.
 */

/** How a rolling dial's strip reads — its Dial Roll component's params — and the dials it rolls. */
export type DialRollLook = DialRollStyle & { kinds: readonly DialRollKind[] };

let looks = $state.raw<{ id: number; look: DialRollLook }[]>([]);
let nextLookId = 1;

/**
 * The look `kind`'s strip rolls in, or `null` while no Dial Roll is placed for it (reactive). A
 * roll placed `here` comes before one that draws on the dials, wherever each sits in the layout.
 */
export const dialRollLook = (kind: DialRollKind): DialRollLook | null => {
	const ofKind = looks.filter((entry) => entry.look.kinds.includes(kind));
	return (ofKind.findLast((entry) => entry.look.place === 'here') ?? ofKind.at(-1))?.look ?? null;
};

/** The look `kind`'s dial draws its own rolling face in: none while a placed roll draws the kind. */
export const dialFaceLook = (kind: DialRollKind): DialRollLook | null => {
	const look = dialRollLook(kind);
	return look?.place === 'onDial' ? look : null;
};

const DIAL_KIND_CONTEXT = Symbol('enhancementDialKind');

/** An Enhancement Dial names its kind to what is drawn inside it (a Dial Roll placed in its art). */
export const setEnclosingDialKind = (kind: () => string) => setContext(DIAL_KIND_CONTEXT, kind);

/** The kind of the Enhancement Dial this component is drawn inside, if it is inside one. */
export const getEnclosingDialKind = (): (() => string) | undefined =>
	getContext<(() => string) | undefined>(DIAL_KIND_CONTEXT);

/** Start publishing a look; returns its setter and its release (the Collector Roll's claim model). */
export const claimDialRollLook = () => {
	const id = nextLookId++;
	return {
		set: (look: DialRollLook) => {
			const others = untrack(() => looks.filter((entry) => entry.id !== id));
			looks = [...others, { id, look }];
		},
		release: () => {
			looks = untrack(() => looks.filter((entry) => entry.id !== id));
		},
	};
};

export type DialRollView = {
	kind: DialRollKind;
	/** The labels the strip cycles through, in strip order. */
	labels: string[];
	/** The strip's position, in labels: slot `n` is centred when it reads `n`. */
	pos: Tween<number>;
	alpha: Tween<number>;
	/** The slot it stops on, what that slot reads and whether it is the miss stop, from the stop on. */
	landAt?: number;
	landLabel?: string;
	landMiss?: boolean;
	/** The speed it was started at, labels a second. */
	speed: number;
	/** It rests on its stop and holds it: a roll placed `here`, until its next respin. */
	rested?: boolean;
};

let rolls = $state.raw<DialRollView[]>([]);

/** The strip rolling on `kind`'s dial, if one is (reactive). */
export const dialRollOf = (kind: DialRollKind): DialRollView | undefined =>
	rolls.find((roll) => roll.kind === kind);

/** Does `kind`'s strip draw something: it rolls, or it holds a stop that is not blank. */
export const dialRollShows = (kind: DialRollKind): boolean => {
	const roll = dialRollOf(kind);
	return !!roll && !(roll.rested && !roll.landLabel);
};

/** The value `enhancement.<kind>.state` has while the dial spins, for a component that waits for it. */
export const DIAL_SPINNING_VALUE = 4;

/**
 * A dial's state as a component with a state of its own for spinning reads it: {@link
 * DIAL_SPINNING_VALUE} from the respin's start until the dial shows its hit or its miss, else
 * {@link dialStateValue}.
 */
export const dialSpinStateValue = (dial: EnhancementDial): number =>
	enhancementsVisible() &&
	stateEnhancements.dials[dial] === 'on' &&
	isDialRollKind(dial) &&
	dialRollOf(dial)
		? DIAL_SPINNING_VALUE
		: dialStateValue(dial);

/** Does `kind`'s dial hold its stop until the next respin: a Dial Roll is placed for it. */
export const dialHoldsStop = (kind: DialRollKind): boolean => dialRollLook(kind) !== null;

/** A value as its dial's hit reads: "+$3.00" (Win Text `boostHit`), "×4" (`multiplyHit`). */
export const dialHitText = (kind: DialRollKind, by: number): string =>
	kind === 'boost'
		? boostHitText(bookEventAmountToCurrencyString(by * BOOK_AMOUNT_MULTIPLIER))
		: multiplyHitText(by);

/**
 * The labels a dial's strip cycles through: the miss stop, then each value its enhancement can
 * hit with (the Game Config's table, or the default stops), in table order.
 */
const stripLabels = (kind: DialRollKind, look: DialRollLook): string[] => [
	...(look.missText ? [look.missText] : []),
	...enhancementStops(activeRespinRules(), kind).map((value) => dialHitText(kind, value)),
];

const FADE_IN_MS = 120;

/**
 * Start `kind`'s dial rolling. Nothing happens without a placed Dial Roll for it, on a dial the
 * feature did not draw, or on one already rolling; returns whether a strip started.
 */
export const startDialRoll = (kind: DialRollKind): boolean => {
	const look = dialRollLook(kind);
	if (!look || stateEnhancements.dials[kind] === 'off') return false;
	const held = dialRollOf(kind);
	if (held && !held.rested) return false;
	remove(kind);
	const labels = stripLabels(kind, look);
	const roll: DialRollView = {
		kind,
		labels,
		// The two dials start on different labels, so they never roll in step.
		pos: new Tween(DIAL_ROLL_KINDS.indexOf(kind) * 2 + 1),
		alpha: new Tween(0),
		speed: look.speed,
	};
	rolls = [...rolls, roll];
	setDialRolling(kind, true);
	spinRollStrip(roll.pos, roll.speed);
	void roll.alpha.set(1, { duration: roundSkip.isSkipped() ? 0 : FADE_IN_MS });
	return true;
};

const remove = (kind: DialRollKind) => {
	const roll = dialRollOf(kind);
	if (!roll) return;
	haltRollStrip(roll.pos);
	rolls = rolls.filter((entry) => entry.kind !== kind);
	setDialRolling(kind, false);
};

/**
 * Roll on for the look's `stopDelay`, then ease `kind`'s strip onto `label` (the dealt hit, or the
 * miss stop when `miss`). A strip a dial draws on its face is then taken off, and the dial's own Hit
 * or Miss look shows the stop; a roll placed `here` keeps its stop in its window until the next
 * respin rolls it. Resolves once it rests; a slam lands it at once. Returns whether it rests on its stop: a dial that was not rolling,
 * or whose strip was taken off meanwhile, stops on nothing.
 */
export const stopDialRoll = async (
	kind: DialRollKind,
	label: string,
	miss: boolean,
): Promise<boolean> => {
	const roll = dialRollOf(kind);
	if (!roll || roll.landAt !== undefined) return false;
	const { stopDelay = 0, stopTime = 0 } = dialRollLook(kind) ?? {};
	if (stopDelay > 0) {
		await roundSkip.wait(stopDelay);
		if (dialRollOf(kind) !== roll) return false;
	}
	const landAt = rollStripStopSlot(roll.pos.current, roll.speed, stopTime);
	rolls = rolls.map((entry) =>
		entry.kind === kind ? { ...entry, landAt, landLabel: label, landMiss: miss } : entry,
	);
	await stopRollStrip(roll.pos, landAt, roll.speed, stopTime);
	if (dialRollOf(kind)?.landAt !== landAt) return false;
	if (dialRollLook(kind)?.place === 'here') {
		rolls = rolls.map((entry) => (entry.kind === kind ? { ...entry, rested: true } : entry));
		setDialRolling(kind, false);
	} else remove(kind);
	return true;
};

/** The miss stop as `kind`'s strip prints it. */
export const dialMissText = (kind: DialRollKind): string => dialRollLook(kind)?.missText ?? '';

/** Take every strip off, a held stop included: the board opened or went away. */
export const dropDialRolls = () => {
	for (const roll of rolls) remove(roll.kind);
};

/** Take off every strip still rolling: the respin brought it no outcome, so it shows no stop. A
 *  stop a placed roll holds stays. */
export const dropUnstoppedDialRolls = () => {
	for (const roll of rolls) if (!roll.rested) remove(roll.kind);
};
