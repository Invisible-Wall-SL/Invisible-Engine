import type { DialRollKind } from 'engine-layout';

/**
 * WHEN A ROLLING DIAL STOPS (`docs/design/hold-and-win-enhancements.md` §7): the pure half of a Dial
 * Roll's `stopReel`. A respin's hit or miss comes in the same book as its board, a few events later,
 * so a roll that stops as a reel lands reads its stop ahead; nothing is decided here.
 */

/** What the server dealt a dial this respin: a hit's value, or a miss. */
export type DialOutcome = { hit: true; by: number } | { hit: false };
export type DialOutcomes = Partial<Record<DialRollKind, DialOutcome>>;

type OutcomeEvent = { type: string; kind?: unknown; by?: unknown };

/**
 * What each dial is dealt on the respin `reveal` opens: its first `enhancementHit` or
 * `enhancementMiss` before the next respin's reveal. A dial with none is absent.
 */
export const respinDialOutcomes = (
	reveal: OutcomeEvent,
	bookEvents: readonly OutcomeEvent[],
): DialOutcomes => {
	const outcomes: DialOutcomes = {};
	const at = bookEvents.indexOf(reveal);
	if (at < 0) return outcomes;
	for (const event of bookEvents.slice(at + 1)) {
		if (event.type === 'respinReveal') break;
		if (event.type !== 'enhancementHit' && event.type !== 'enhancementMiss') continue;
		const kind = event.kind as DialRollKind;
		outcomes[kind] ??=
			event.type === 'enhancementHit' ? { hit: true, by: Number(event.by) } : { hit: false };
	}
	return outcomes;
};

/**
 * The reel whose landing stops a roll set to `stopReel` (1 = the leftmost), of the reels that spin
 * this respin (0-based, a reel full of held coins does not spin): that reel, else the last one to
 * its left that spins, else the first to its right. `undefined` when none spins.
 */
export const landingReel = (spinning: readonly number[], stopReel: number): number | undefined => {
	const reels = [...spinning].sort((a, b) => a - b);
	return reels.findLast((reel) => reel < stopReel) ?? reels[0];
};

/** Follows a respin's reels as their cells land. */
export const createReelLandings = () => {
	type Landing = { rolling: number; landed: Promise<void>; land: () => void };
	let reels = new Map<number, Landing>();
	return {
		/** A respin starts: `cells` names the reel of each cell it spins. */
		start: (cells: readonly number[]) => {
			reels = new Map();
			for (const reel of cells) {
				const landing = reels.get(reel);
				if (landing) {
					landing.rolling += 1;
					continue;
				}
				let land = () => {};
				const landed = new Promise<void>((resolve) => (land = resolve));
				reels.set(reel, { rolling: 1, landed, land });
			}
		},
		cellLanded: (reel: number) => {
			const landing = reels.get(reel);
			if (landing && --landing.rolling === 0) landing.land();
		},
		/** Resolves once the reel that stops a `stopReel` roll ({@link landingReel}) is at rest. */
		landed: async (stopReel: number): Promise<void> => {
			const reel = landingReel([...reels.keys()], stopReel);
			if (reel !== undefined) await reels.get(reel)?.landed;
		},
	};
};
