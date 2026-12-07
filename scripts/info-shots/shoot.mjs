// The capture step of an info shot: the board plus a margin, WebP, with the text that sits over the
// board hidden for the one frame (docs/design/game-info-pages.md §8.2). One picture must serve every
// language and currency, so a win amount or a banner drawn over the board is not in it. Symbol art
// that carries its own lettering (a SCATTER plate) is pixels, not text, and stays.

import { boardClip } from './crop.mjs';

/** WebP quality: symbol art stays crisp; a 700 × 450 board is about 60-120 KB. */
export const WEBP_QUALITY = 88;

// Hides every Pixi text node whose bounds meet `clip`, draws once and returns what it needs to put
// them back. Runs in the page; `__PIXI_APP__` is the game's Pixi application.
const HIDE_TEXT = (clip) => `(() => {
	const app = window.__PIXI_APP__;
	if (!app) return 0;
	const hidden = [];
	const texts = new Set(['text', 'bitmapText', 'htmlText']);
	const walk = (node) => {
		if (!node.visible) return;
		if (texts.has(node.renderPipeId)) {
			const b = node.getBounds();
			if (b.x < ${clip.x + clip.width} && b.x + b.width > ${clip.x} && b.y < ${clip.y + clip.height} && b.y + b.height > ${clip.y}) {
				node.visible = false;
				hidden.push(node);
			}
			return;
		}
		for (const child of node.children ?? []) walk(child);
	};
	walk(app.stage);
	window.__IE_SHOT_HIDDEN__ = hidden;
	if (hidden.length) app.render();
	return hidden.length;
})()`;

const SHOW_TEXT = `(() => {
	for (const node of window.__IE_SHOT_HIDDEN__ ?? []) node.visible = true;
	window.__IE_SHOT_HIDDEN__ = [];
})()`;

/**
 * `state` is the probe state at the capture (its `boardRect`), `op` the script's capture step
 * (`margin`: px around the board instead of the default). Returns
 * `{ data: Buffer (WebP), clip, board, hiddenText }`, or `{ error }` when the page reports no board.
 */
export async function takeBoardShot(page, state, op) {
	const margin = Number.isFinite(op?.margin) ? Math.max(0, Math.round(op.margin)) : undefined;
	const clip = boardClip(state.boardRect, undefined, margin);
	if (!clip) return { error: 'the page reports no board on screen' };
	const hiddenText = await page.evaluate(HIDE_TEXT(clip));
	try {
		const { result, error } = await page.page('Page.captureScreenshot', {
			format: 'webp',
			quality: WEBP_QUALITY,
			clip,
		});
		if (error) return { error: `screenshot: ${error.message}` };
		return { data: Buffer.from(result.data, 'base64'), clip, board: state.boardRect, hiddenText };
	} finally {
		if (hiddenText) await page.evaluate(SHOW_TEXT);
	}
}
