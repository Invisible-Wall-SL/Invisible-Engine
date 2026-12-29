import type { BoardLook, BoardLookGroup } from './board/boardDoc';
import type { RepaintDoc, RepaintStyle } from './repaint';

/**
 * How a repaint follows the game's concept board. A section of the board is marked with a look
 * (`BoardSection.look`); the Repaint tab brings those sections' pictures in as style pictures, and
 * the leading picture of a look becomes the style that look stands for.
 */

/** One marked section as the Repaint tab lists it. */
export interface BoardOfferGroup {
	look: BoardLook;
	section: string;
	pictures: { id: string; file: string; name: string }[];
}

export const boardOffer = (groups: readonly BoardLookGroup[]): BoardOfferGroup[] =>
	groups.map(({ look, section, pictures }) => ({
		look,
		section: section.title,
		pictures: pictures.map(({ id, file, name }) => ({ id, file, name })),
	}));

/** The style picture each board picture already is in the repaint, by board picture id. */
export const heldBoardPictures = (styles: readonly RepaintStyle[]): Map<string, string> =>
	new Map(styles.flatMap((s) => (s.board ? [[s.board.image, s.id] as const] : [])));

/** The board pictures a repaint does not hold yet, in the order they would come in. */
export function newBoardPictures(
	groups: readonly BoardOfferGroup[],
	styles: readonly RepaintStyle[],
): BoardOfferGroup['pictures'] {
	const held = heldBoardPictures(styles);
	return groups.flatMap((g) => g.pictures.filter((p) => !held.has(p.id)));
}

/** The looks that decide a style of the repaint; each is kept on the doc under its own name. */
const LEADING = ['main', 'ui', 'card'] as const satisfies readonly BoardLook[];

/**
 * `doc` with its main, UI and card styles following the board: each takes the leading picture the repaint
 * holds of the first section marked for it. A style follows while it is empty or still what the
 * board last set (`led`); one a person chose since stays, so a choice made by hand is never taken
 * back.
 */
export function followBoard(doc: RepaintDoc, groups: readonly BoardOfferGroup[]): RepaintDoc {
	const held = heldBoardPictures(doc.styles);
	const next = { ...doc, led: { ...doc.led } };
	for (const look of LEADING) {
		const lead = groups
			.filter((g) => g.look === look)
			.flatMap((g) => g.pictures)
			.map((p) => held.get(p.id))
			.find((id) => id !== undefined);
		if (!lead || (doc[look] !== null && doc[look] !== doc.led[look])) continue;
		next[look] = lead;
		next.led[look] = lead;
	}
	return next;
}
