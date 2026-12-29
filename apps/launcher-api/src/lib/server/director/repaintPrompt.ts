import Anthropic from '@anthropic-ai/sdk';
import { colourWords, type CardPrint } from '$lib/repaintCards';
import type { RepaintRecipe } from '$lib/repaintPaint';
import { ENV } from '../env';
import { downscaleForModel } from './mockupPixels';
import { RENDER_PX, type Outline } from './repaintPixels';

/** The words a piece is painted with (ADR-0016 §3). Style only: never a logo, a character or a word
 *  from the style picture (§7), and no text in the art, since labels stay live text over it. */

/** Reads a style picture. */
export const STYLE_MODEL = 'claude-sonnet-5-5';
const MAX_WORDS = 400;

/** In place of `gpt_ui_piece`'s own instruction. Picture 2 is often a whole screen. */
const GPT_PROMPT = [
	'Picture 1 is the white silhouette of one game interface piece on black. Picture 2 is a style reference.',
	'Look only at the buttons, bars and panels in Picture 2, and ignore its photos, illustrations, game thumbnails, logos, lettering and any plain margin around it.',
	'Paint the piece from Picture 1 as finished game interface art that belongs to the same set as those buttons, bars and panels: the same materials, colours, brightness, lighting, border thickness and border colour.',
	'Match how plain or how decorated they are. If they are flat with thin borders, paint a flat piece with a thin border. Never add ornament, leaves, scrollwork, gems, metal or glow that they do not have.',
	'Keep the exact outline, proportions, position and size of the silhouette in Picture 1.',
	'Keep the middle calm and even, so text can sit on it.',
	'Do not copy any object, character, logo or word from Picture 2.',
	'One single piece, seen flat from the front. Plain flat light grey background, no shadow, no text, no letters, no numbers.',
].join(' ');

/** What a card or a pack is, for either model. A wrapper keeps its tier's colour, which is how the
 *  shelf tells its packs apart. */
const CARD_SUBJECT: Record<CardPrint['kind'], { is: string; holds: string; words: string }> = {
	tier: {
		is: 'the flat printed front of a sealed foil booster pack of collectible cards',
		holds:
			'A ribbed, crimped foil seal runs across the very top and the very bottom. One bold emblem or ornament sits in the middle.',
		words:
			'printed front of a sealed foil booster pack of trading cards, crimped seals at top and bottom, bold emblem in the middle',
	},
	mystery: {
		is: 'the flat printed front of a sealed foil booster pack of collectible cards, a mystery pack whose content is a secret',
		holds:
			'A ribbed, crimped foil seal runs across the very top and the very bottom. It is darker and more secretive than a normal pack, with one large question mark as its emblem, which is the only character on it.',
		words:
			'printed front of a sealed foil mystery booster pack of trading cards, crimped seals at top and bottom, dark, one large question mark emblem',
	},
	back: {
		is: 'the back of a collectible trading card',
		holds:
			'A decorative border runs along its edge, with a symmetrical pattern inside it and one emblem in the middle. It looks the same upside down.',
		words:
			'back of a collectible trading card, decorative border, symmetrical pattern, emblem in the middle',
	},
};

const cardPrompt = (print: CardPrint, wish: string): string => {
	const subject = CARD_SUBJECT[print.kind];
	return [
		`Picture 1 is the white silhouette of ${subject.is}, on black. Picture 2 is a style reference.`,
		'Paint it as finished game art in the style of Picture 2: its materials, colours, lighting, edge treatment and level of ornament.',
		'Fill the whole silhouette from edge to edge, and keep its exact outline, proportions, position and size.',
		subject.holds,
		print.kind === 'back'
			? ''
			: `Its main colour is ${colourWords(print.color)} (${print.color}), with the style's own colours as accents.`,
		'Do not copy any object, character, logo or word from Picture 2.',
		'Seen flat from the front, with no perspective and no shadow, on a plain flat light grey background.',
		wish
			? `Also asked for it: ${wish.replace(/[.!?\s]+$/, '')}. Paint no other text, letters or numbers than that asks for.`
			: 'No text, no letters, no numbers.',
	]
		.filter(Boolean)
		.join(' ');
};

/** For a piece the game colours itself. The colour is also taken out of the render. */
const COLOURLESS =
	'Paint it in white and light grey only, with no other colour, whatever the colours of Picture 2, and make the middle nearly white: the game colours it afterwards.';

const OPENING =
	'The black area inside the silhouette is an opening: leave the plain background there.';

export const SDXL_NEGATIVE =
	'text, letters, lettering, typography, numbers, words, label, watermark, logo, character, person, face, hands, several objects, scenery';

/** What the piece is, read off its outline, for a model that is told in words. */
export function pieceWords({ mask, frame }: Outline): string {
	if (hasOpening(mask)) return 'an ornate frame, open and empty in the middle';
	const ratio = frame.box.w / frame.box.h;
	const corner = mask[cornerProbe(frame.box)] === 0;
	if (ratio > 0.85 && ratio < 1.18 && corner) return 'a round button';
	if (ratio >= 4.5) return 'a long narrow bar';
	if (ratio >= 2) return corner ? 'a wide button with rounded ends' : 'a wide plate';
	return 'a large panel for a popup window';
}

const hasOpening = (mask: Uint8Array) => mask[(RENDER_PX / 2) * RENDER_PX + RENDER_PX / 2] === 0;

/** A pixel just inside the corner of the box the outline fills: empty when the corner is round. */
function cornerProbe(box: { w: number; h: number }): number {
	const side = RENDER_PX * 0.8;
	const scale = Math.min(side / box.w, side / box.h);
	const inset = Math.min(box.w, box.h) * scale * 0.12;
	const x = Math.round((RENDER_PX - box.w * scale) / 2 + inset);
	const y = Math.round((RENDER_PX - box.h * scale) / 2 + inset);
	return y * RENDER_PX + x;
}

const LETTERING = /letter|typograph|\bfonts?\b|\btexts?\b|\bwords?\b|\bnumerals?\b|\blabels?\b/i;

/** A style in words without its lettering: SDXL paints letters wherever it is told of them. */
const withoutLettering = (words: string): string =>
	words
		.split(',')
		.map((phrase) => phrase.trim())
		.filter((phrase) => phrase && !LETTERING.test(phrase))
		.join(', ');

export function piecePrompt(
	recipe: RepaintRecipe,
	outline: Outline,
	note: string,
	words: string,
	tinted = false,
	card?: CardPrint,
): string {
	const wish = note.trim().replace(/\s+/g, ' ');
	if (card && recipe === 'gpt') return cardPrompt(card, wish);
	if (card) {
		return [
			CARD_SUBJECT[card.kind].words,
			card.kind === 'back' ? '' : `${colourWords(card.color)} colour scheme`,
			withoutLettering(words),
			wish,
			'flat front view, single isolated object, plain background',
		]
			.filter(Boolean)
			.join(', ');
	}
	if (recipe === 'gpt') {
		return [
			GPT_PROMPT,
			tinted ? COLOURLESS : '',
			hasOpening(outline.mask) ? OPENING : '',
			wish ? `Also asked for this piece: ${wish}` : '',
		]
			.filter(Boolean)
			.join(' ');
	}
	return [
		pieceWords(outline),
		// No subject word such as "casino" here: SDXL writes it on the piece.
		'blank video game interface element',
		tinted ? 'white and light grey, colourless' : '',
		withoutLettering(words),
		wish,
		hasOpening(outline.mask) ? '' : 'smooth empty middle',
		'flat front view, single isolated object, plain background',
	]
		.filter(Boolean)
		.join(', ');
}

/**
 * A style picture in a line of words: SDXL follows a picture's mood, but its materials only when it
 * is told them. Empty when Claude can't be asked, and the picture then speaks alone.
 */
export async function describeStyle(
	bytes: Uint8Array,
	mediaType: 'image/png' | 'image/jpeg',
): Promise<string> {
	if (!ENV.ANTHROPIC_API_KEY) return '';
	try {
		const image = await downscaleForModel(bytes, mediaType, 1024);
		const client = new Anthropic({ apiKey: ENV.ANTHROPIC_API_KEY, timeout: 30_000 });
		const answer = await client.messages.create({
			model: STYLE_MODEL,
			// Room to think first, which counts towards it.
			max_tokens: 4000,
			output_config: { effort: 'low' },
			messages: [
				{
					role: 'user',
					content: [
						{
							type: 'image',
							source: {
								type: 'base64',
								media_type: image.mediaType,
								data: Buffer.from(image.bytes).toString('base64'),
							},
						},
						{
							type: 'text',
							text: 'Describe only the look of the interface art in this picture, for an image model that will paint new buttons and panels in it: materials, colours, lighting, borders, ornament. Answer with 5 to 9 short phrases separated by commas, for example "glossy dark glass, thick polished gold frame, small gems, soft inner glow". Say nothing about its lettering or its theme, and name no object, character, brand, word or number from the picture. Answer with the phrases alone.',
						},
					],
				},
			],
		});
		const text = answer.content.map((c) => (c.type === 'text' ? c.text : '')).join(' ');
		return text.replace(/\s+/g, ' ').replace(/["\n]/g, '').trim().slice(0, MAX_WORDS);
	} catch (e) {
		console.warn('[repaint] the style picture was not described:', e);
		return '';
	}
}
