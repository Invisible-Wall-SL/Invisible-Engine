import { error, json } from '@sveltejs/kit';
import { NO_STORE, answering } from '$lib/server/director/api';
import {
	collectPaint,
	dressCopy,
	matchFonts,
	pickTry,
	setRecipe,
	startPaint,
} from '$lib/server/director/repaintPaint';
import { repaintScope } from '$lib/server/director/repaintScope';
import { jsonBody } from '$lib/server/http';
import type { RequestHandler } from './$types';

/**
 * Painting a game's repaint copy (ADR-0016 §3). `POST /api/director/repaint/paint?project=<game>`:
 *
 *   {action:'start', elements:[id]}      paint these; one paint at a time
 *   {action:'collect'}                   bring in what is finished (the page asks while one runs)
 *   {action:'pick', element, try}        show this picture on the copy; `try: null` is the original
 *   {action:'apply'}                     follow a choice that changes what shows (left as it is)
 *   {action:'fonts', style}              match fonts to this style picture
 *   {action:'recipe', recipe}            the image model; 'gpt' says its art may go to OpenAI
 *
 * Every answer is the whole record, `{paint}`.
 */
export const POST: RequestHandler = (event) =>
	answering(async () => {
		const scope = await repaintScope(event);
		const body = (await jsonBody(event.request)) as Record<string, unknown>;
		const run = () => {
			switch (body.action) {
				case 'start': {
					const { elements } = body;
					if (!Array.isArray(elements) || !elements.every((e) => typeof e === 'string')) {
						throw error(400, 'Name the elements to paint.');
					}
					return startPaint(scope, elements);
				}
				case 'collect':
					return collectPaint(scope);
				case 'pick':
					if (typeof body.element !== 'string') throw error(400, 'Name the element.');
					if (body.try !== null && typeof body.try !== 'string') {
						throw error(400, 'Name the picture, or null for the original.');
					}
					return pickTry(scope, body.element, body.try);
				case 'apply':
					return dressCopy(scope);
				case 'fonts':
					if (typeof body.style !== 'string') throw error(400, 'Name the style picture.');
					return matchFonts(scope, body.style);
				case 'recipe':
					if (body.recipe !== 'gpt' && body.recipe !== 'sdxl') {
						throw error(400, 'Name the image model.');
					}
					return setRecipe(scope, body.recipe);
				default:
					throw error(400, 'Unknown action.');
			}
		};
		return json({ paint: await run() }, { headers: NO_STORE });
	});
