import { packCardBeats, type PackBeat, type ResolvedPackReveal } from 'game-config/src/packGame';

/**
 * When each beat of an opening plays, from the reveal's values alone: the ruler of Invisible Pack
 * Lab's timeline. It is the opening as it plays BY ITSELF (the stage's `auto`), because how long a
 * player takes to tap is not a length. `STAGE_SECONDS` are the beats no one authors; the stage
 * reads them from here.
 */
export const STAGE_SECONDS = {
	enter: 0.6,
	unmask: 0.9,
	/** The pack waits this long before it opens itself. */
	armed: 0.45,
	autoSlice: 0.4,
	finishCut: 0.14,
	/** After the last rarity step, before the card comes. */
	ladderTail: 0.1,
	/** A lone card stays this long before its rewards. */
	lone: 0.45,
} as const;

/** The share of the cut at which the pack tears. */
export const SLICE_DONE = 0.8;

export type OpeningSpan = {
	beat: PackBeat | 'enter';
	/** The card it is about, by its place in the opening; absent for the pack and the summary. */
	card?: number;
	start: number;
	end: number;
};

/** `ranks` are the cards' steps on the rarity ladder, `ids` its rarities, lowest first. */
export function openingTimeline(
	reveal: ResolvedPackReveal,
	ids: readonly string[],
	ranks: readonly number[],
): OpeningSpan[] {
	const spans: OpeningSpan[] = [];
	let at = 0;
	const add = (beat: OpeningSpan['beat'], seconds: number, card?: number) => {
		if (seconds <= 0) return;
		spans.push({ beat, start: at, end: at + seconds, ...(card === undefined ? {} : { card }) });
		at += seconds;
	};
	const { open, summary } = reveal;
	const cut = open.by === 'tap' ? 0 : STAGE_SECONDS.autoSlice * SLICE_DONE;
	add('enter', STAGE_SECONDS.enter);
	add('open', STAGE_SECONDS.armed + cut + open.seconds);
	const several = ranks.length > 1;
	ranks.forEach((rank, card) => {
		const beats = packCardBeats(reveal, ids[rank] ?? '');
		if (beats.ladder.on)
			add('ladder', (rank + 1) * beats.ladder.seconds + STAGE_SECONDS.ladderTail, card);
		add('cardIn', beats.cardIn.seconds, card);
		if (beats.flip.by !== 'arrives' || beats.cardIn.by === 'rise')
			add('flip', beats.flip.delay + beats.flip.seconds, card);
		add('hold', several ? beats.hold.seconds : STAGE_SECONDS.lone, card);
		if (several) add('cardOut', beats.cardOut.seconds, card);
	});
	if (several) add('summary', summary.seconds + summary.stagger * (ranks.length - 1));
	return spans;
}
