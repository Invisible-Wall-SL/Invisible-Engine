import type { RepaintElement, RepaintModel } from './repaint';
import type { FontLooks } from './repaintFonts';

/**
 * What the Repaint tab has painted (ADR-0016 §1, §3): the server's own record on the repaint copy,
 * beside the person's choices (`RepaintDoc`). The page only ever reads it.
 */

/** GPT Image is OpenAI's and paid per picture; SDXL runs on our own GPU. */
export type RepaintRecipe = 'gpt' | 'sdxl';

export interface RepaintTry {
	id: string;
	recipe: RepaintRecipe;
	/** The style picture and note it was painted with, so a later change can say it is out of date. */
	style: string;
	note: string;
	at: string;
}

export interface RepaintBatch {
	id: string;
	recipe: RepaintRecipe;
	status: 'painting' | 'done' | 'failed';
	at: string;
	by: string;
	/** Empty until the Atlas Maker has taken the job. */
	jobRef: string;
	regions: Record<string, RepaintRegion>;
	error?: string;
}

export interface RepaintRegion {
	element: string;
	style: string;
	note: string;
	/** Its picture's size, where the piece sits in it, and how much bigger than that it is kept. */
	frame: { width: number; height: number; box: { x: number; y: number; w: number; h: number } };
	scale: number;
	/** Painted without a colour: the game gives it one while it plays. */
	tinted?: true;
}

export interface RepaintPaint {
	version: 1;
	/** Who chose GPT Image, and so said that this game's art may be sent to OpenAI; null is SDXL. */
	openai: { by: { uid: string; name: string }; at: string } | null;
	/** Pictures paid for so far. */
	paid: number;
	/** The newest one last; one paints at a time. */
	batches: RepaintBatch[];
	/** By element id, newest last. */
	tries: Record<string, RepaintTry[]>;
	/** The try each element shows on the copy; null is what the game draws there itself. */
	picks: Record<string, string | null>;
	/** Why an element's last paint gave nothing. */
	failed: Record<string, string>;
	/** Pieces the copy's screens and components were changed for. */
	dressed: string[];
	/** A style picture in words, for the model that needs them. */
	words: Record<string, string>;
	/** By style picture: the fonts that were matched to it. */
	fonts: Record<string, FontLooks>;
}

export const emptyRepaintPaint = (): RepaintPaint => ({
	version: 1,
	openai: null,
	paid: 0,
	batches: [],
	tries: {},
	picks: {},
	failed: {},
	dressed: [],
	words: {},
	fonts: {},
});

/** Measured on six pieces, 2026-12-28 (ADR-0016 "As built (16C)"). */
export const GPT_PICTURE_USD = 0.06;
/** Paid pictures per game before the tab stops; an own-GPU paint does not count. */
export const MAX_PAID_PICTURES = 200;
export const MAX_PAINT_BATCH = 24;
/** The refusal a second try can't change, so such a piece is not offered with its page again. */
export const TOO_THIN = 'It is too thin to paint.';
export const TRIES_PER_PAINT: Record<RepaintRecipe, number> = { gpt: 1, sdxl: 2 };

/** The model a person chose for the game. Nothing goes to OpenAI until somebody has. */
export const recipeOf = (paint: Pick<RepaintPaint, 'openai'>): RepaintRecipe =>
	paint.openai ? 'gpt' : 'sdxl';

export const paintingNow = (paint: RepaintPaint): RepaintBatch | undefined =>
	paint.batches.find((b) => b.status === 'painting');

/** The look-alikes a piece was taken out of, whose pictures it can still use. */
function groupOf(model: RepaintModel, element: RepaintElement): string | null {
	if (!element.id.startsWith('one:')) return null;
	const look = model.pieces.get(element.refs[0])?.look;
	return look ? `look:${look}` : null;
}

/** Every picture painted for an element, oldest first. */
export function triesOf(
	paint: RepaintPaint,
	model: RepaintModel,
	element: RepaintElement,
): RepaintTry[] {
	const group = groupOf(model, element);
	return [...((group && paint.tries[group]) || []), ...(paint.tries[element.id] ?? [])];
}

/** The try an element shows on the copy, or null for the game's own art. A piece taken out of its
 *  look-alikes keeps theirs until it gets its own. */
export function pickOf(
	paint: RepaintPaint,
	model: RepaintModel,
	element: RepaintElement,
): string | null {
	const own = paint.picks[element.id];
	if (own !== undefined) return own;
	const group = groupOf(model, element);
	return (group && paint.picks[group]) || null;
}
