// The capture step of an info shot: the board plus a margin, WebP, with the text that sits over the
// board hidden for the one frame (docs/design/game-info-pages.md §8.2). One picture must serve every
// language and currency, so a win amount or a banner drawn over the board is not in it. Symbol art
// that carries its own lettering (a SCATTER plate) is pixels, not text, and stays.

import { boardClip } from './crop.mjs';

/** WebP quality: symbol art stays crisp; a 700 × 450 board is about 60-120 KB. */
export const WEBP_QUALITY = 88;

// Hides every Pixi text node whose bounds meet `clip` (but, with `keep`, the ones centred inside the
// board rectangle `keep`: a coin's value is the subject there), plus the wide plate a text sat on (a
// banner's rounded box is no picture without its words), draws once and returns what it needs to put
// them back. Runs in the page; `__PIXI_APP__` is the game's Pixi application.
const HIDE_TEXT = (clip, keep) => `(() => {
	const app = window.__PIXI_APP__;
	if (!app) return 0;
	const hidden = [];
	const texts = new Set(['text', 'bitmapText', 'htmlText']);
	const keep = ${JSON.stringify(keep ?? null)};
	const meets = (b) =>
		b.x < ${clip.x + clip.width} && b.x + b.width > ${clip.x} && b.y < ${clip.y + clip.height} && b.y + b.height > ${clip.y};
	const centred = (g, b) =>
		g.x + g.width / 2 >= b.x && g.x + g.width / 2 <= b.x + b.width && g.y + g.height / 2 >= b.y && g.y + g.height / 2 <= b.y + b.height;
	const plates = [];
	const walk = (node) => {
		if (!node.visible) return;
		if (texts.has(node.renderPipeId)) {
			const b = node.getBounds();
			if (!meets(b)) return;
			if (keep && b.x + b.width / 2 >= keep.x && b.x + b.width / 2 <= keep.x + keep.w && b.y + b.height / 2 >= keep.y && b.y + b.height / 2 <= keep.y + keep.h) return;
			node.visible = false;
			hidden.push(node);
			let climbing = node;
			for (let level = 0; level < 4 && climbing.parent; level++) {
				for (const sibling of climbing.parent.children) {
					if (sibling === climbing || !sibling.visible || sibling.renderPipeId !== 'graphics') continue;
					const g = sibling.getBounds();
					if (g.width >= g.height * 2 && centred(g, b)) plates.push(sibling);
				}
				climbing = climbing.parent;
			}
			return;
		}
		for (const child of node.children ?? []) walk(child);
	};
	walk(app.stage);
	for (const plate of plates) {
		if (plate.visible) {
			plate.visible = false;
			hidden.push(plate);
		}
	}
	window.__IE_SHOT_HIDDEN__ = hidden;
	if (hidden.length) app.render();
	return hidden.length;
})()`;

// The HUD (its panels as well as its text) is not part of a rule's picture: the game keeps its
// containers on `__IE_INFO_SHOT__` (the determinism probe's `infoShotProbe`).
const HIDE_HUD = `(() => {
	const hud = (window.__IE_INFO_SHOT__ && window.__IE_INFO_SHOT__.hud) || [];
	const hidden = hud.filter((node) => node.visible && !node.destroyed);
	for (const node of hidden) node.visible = false;
	window.__IE_SHOT_HUD__ = hidden;
	if (hidden.length) window.__PIXI_APP__.render();
	return hidden.length;
})()`;

const SHOW_TEXT = `(() => {
	for (const node of window.__IE_SHOT_HIDDEN__ ?? []) node.visible = true;
	window.__IE_SHOT_HIDDEN__ = [];
	for (const node of window.__IE_SHOT_HUD__ ?? []) node.visible = true;
	window.__IE_SHOT_HUD__ = [];
})()`;

const union = (rects) => {
	const list = rects.filter(Boolean);
	const x = Math.min(...list.map((r) => r.x));
	const y = Math.min(...list.map((r) => r.y));
	return {
		x,
		y,
		w: Math.max(...list.map((r) => r.x + r.w)) - x,
		h: Math.max(...list.map((r) => r.y + r.h)) - y,
	};
};

/** The rectangle a capture crops to: the board, widened to the pots' or the respin counter's
 *  rect when the capture's `include` names them (a rule whose subject hangs beside the board). */
export function subjectRect(state, op) {
	const extra = { pots: state.infoShot?.pots, respins: state.infoShot?.respins };
	const wanted = (op?.include ?? []).map((name) => extra[name]);
	return union([state.boardRect, ...wanted]);
}

/**
 * `state` is the probe state at the capture (its `boardRect`), `op` the script's capture step
 * (`margin`: px around the board instead of the default; `include`: `pots` / `respins` widen the
 * crop to those rects; `keepText`: leave the text on, for a subject whose lettering is the point). Returns
 * `{ data: Buffer (WebP), clip, board, hiddenText }`, or `{ error }` when the page reports no board.
 */
export async function takeBoardShot(page, state, op) {
	const margin = Number.isFinite(op?.margin) ? Math.max(0, Math.round(op.margin)) : undefined;
	if (!state.boardRect) return { error: 'the page reports no board on screen' };
	const clip = boardClip(subjectRect(state, op), undefined, margin);
	if (!clip) return { error: 'the page reports no board on screen' };
	const hiddenHud = await page.evaluate(HIDE_HUD);
	const hiddenText = await page.evaluate(
		HIDE_TEXT(clip, op?.keepText ? state.boardRect : undefined),
	);
	try {
		const { result, error } = await page.page('Page.captureScreenshot', {
			format: 'webp',
			quality: WEBP_QUALITY,
			clip,
		});
		if (error) return { error: `screenshot: ${error.message}` };
		return {
			data: Buffer.from(result.data, 'base64'),
			clip,
			board: state.boardRect,
			hiddenText,
			hiddenHud,
		};
	} finally {
		if (hiddenText || hiddenHud) await page.evaluate(SHOW_TEXT);
	}
}
