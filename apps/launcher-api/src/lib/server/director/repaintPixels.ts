import sharp from 'sharp';
import type { EditorRegion } from '../editorRegions';

/**
 * The pixel work of a repaint (ADR-0016 §3), all of it code: the white outline a model paints on,
 * cutting the painted piece out of its render, and packing the pieces on one page.
 *
 * The outline is known, so the cut never has to guess what a piece is. Well inside it everything is
 * kept solid, which is what stops glass from turning see-through; well outside it (a frame's opening
 * included) everything is dropped; only the band between the two is read from the render.
 */

/** Both models paint a square this big. */
export const RENDER_PX = 1024;
/** How much of the square the outline fills: atlas-tool's `shape_ref_fill_pct` is set to it. */
export const RENDER_FILL = 0.8;
/** The band around the outline that ornament may move into, as a share of the piece's short side. */
const BAND = 0.06;
const MAX_BAND = 40;
/** The least part of an outline that has to be left once the band is taken off its inside. */
const MIN_CORE = 0.35;
/** A pixel this close to the background's colour is background. */
const SAME_COLOUR = 34;
const SEE_THROUGH = 40;
const MAX_PIXELS = 50_000_000;
const PAGE_GAP = 2;
export const MAX_PAGE_PX = 4096;

/** How light the middle of a piece is kept that the game colours itself: dark words sit on it. */
const TINTED_LIGHT = 235;
const TINTED_GAIN = 4;

const OPEN = { limitInputPixels: MAX_PIXELS } as const;
const AREA = RENDER_PX * RENDER_PX;

/** Where a piece's drawn content sits in its picture; the rest of the picture is empty margin. */
export interface PieceFrame {
	width: number;
	height: number;
	box: { x: number; y: number; w: number; h: number };
}

export interface Outline {
	/** 255 inside the piece, 0 outside, on the render's square. */
	mask: Uint8Array;
	frame: PieceFrame;
}

const bytesOf = (b: Buffer) => new Uint8Array(b.buffer, b.byteOffset, b.byteLength);

/** The size and place atlas-tool's `normalize_shape_ref` gives content of this shape. */
function fitted(w: number, h: number) {
	const fill = Math.floor(RENDER_PX * RENDER_FILL);
	const scale = Math.min(fill / w, fill / h);
	const width = Math.max(1, Math.round(w * scale));
	const height = Math.max(1, Math.round(h * scale));
	return {
		scale,
		width,
		height,
		left: Math.floor((RENDER_PX - width) / 2),
		top: Math.floor((RENDER_PX - height) / 2),
	};
}

/** The outline of a plain shape: a rectangle with its corner radius. */
export async function shapeOutline(
	width: number,
	height: number,
	radius: number,
): Promise<Outline> {
	const at = fitted(width, height);
	const r = Math.min(radius, width / 2, height / 2) * at.scale;
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${RENDER_PX}" height="${RENDER_PX}"><rect width="100%" height="100%" fill="#000"/><rect x="${at.left}" y="${at.top}" width="${at.width}" height="${at.height}" rx="${r}" fill="#fff"/></svg>`;
	const raw = await sharp(Buffer.from(svg)).extractChannel(0).raw().toBuffer();
	return {
		mask: threshold(raw, 128),
		frame: {
			width: Math.round(width),
			height: Math.round(height),
			box: { x: 0, y: 0, w: Math.round(width), h: Math.round(height) },
		},
	};
}

/**
 * Whether a picture is a soft light or shadow: it fades over a good part of its size, so it has no
 * outline to paint on. An object with a soft shadow or halo of its own is not one.
 */
export async function isSoftLight(page: Uint8Array, region: EditorRegion): Promise<boolean> {
	const [width, height] = region.rotated ? [region.h, region.w] : [region.w, region.h];
	const alpha = await sharp(page, OPEN)
		.extract({ left: region.x, top: region.y, width, height })
		.ensureAlpha()
		.extractChannel(3)
		.raw()
		.toBuffer();
	const most = alpha.reduce((a, b) => Math.max(a, b), 0);
	if (most < 8) return false;
	const [faint, half, full] = [most * 0.1, most * 0.5, most * 0.9];
	let [lower, upper, solid, edge] = [0, 0, 0, 0];
	for (let i = 0; i < alpha.length; i++) {
		const a = alpha[i];
		if (a >= full) solid++;
		else if (a >= half) upper++;
		else if (a > faint) lower++;
		const inside = a >= half;
		if ((i + 1) % width && alpha[i + 1] >= half !== inside) edge++;
		if (i + width < alpha.length && alpha[i + width] >= half !== inside) edge++;
	}
	// How wide the fade is across its edge. A shadow only has the lower half of one.
	const fade = (2 * Math.min(lower, upper)) / Math.max(1, edge);
	if (fade < 5 || fade < Math.min(width, height) * 0.05) return false;
	const middle = alpha[(height >> 1) * width + (width >> 1)];
	return solid * 2 < solid + upper + lower || middle < faint;
}

/** `picture` whole on a square, for a model that would cut a longer one down to its middle. */
export async function onSquare(picture: Uint8Array): Promise<Uint8Array> {
	const { dominant } = await sharp(picture, OPEN).stats();
	return bytesOf(
		await sharp(picture, OPEN)
			.rotate()
			.flatten({ background: '#000' })
			.resize(RENDER_PX, RENDER_PX, { fit: 'contain', background: dominant, kernel: 'lanczos3' })
			.png()
			.toBuffer(),
	);
}

/** Takes the colour out of `pixels` (RGBA) and lifts its solid middle to a light grey. */
function withoutColour(pixels: Uint8Array, core: Uint8Array): void {
	const tones: number[] = [];
	for (let i = 0; i < AREA; i++) {
		const at = i * 4;
		const tone = pixels[at] * 0.299 + pixels[at + 1] * 0.587 + pixels[at + 2] * 0.114;
		pixels.fill(tone, at, at + 3);
		if (core[i]) tones.push(tone);
	}
	const middle = tones.sort((a, b) => a - b)[tones.length >> 1] ?? TINTED_LIGHT;
	const gain = Math.min(TINTED_GAIN, Math.max(1, TINTED_LIGHT / Math.max(1, middle)));
	for (let i = 0; i < AREA; i++) {
		pixels.fill(Math.min(255, pixels[i * 4] * gain), i * 4, i * 4 + 3);
	}
}

/** The outline of a picture the game draws now, read from its own transparency; null when the
 *  picture is empty. */
export async function pictureOutline(
	page: Uint8Array,
	region: EditorRegion,
): Promise<Outline | null> {
	const { x, y, w, h, rotated } = region;
	const cut = sharp(page, OPEN).extract({
		left: x,
		top: y,
		width: rotated ? h : w,
		height: rotated ? w : h,
	});
	// Packed a quarter turn clockwise.
	const upright = await (rotated ? cut.rotate(-90) : cut)
		.ensureAlpha()
		.extractChannel(3)
		.raw()
		.toBuffer();
	const inside = threshold(upright, SEE_THROUGH);
	const found = boundsOf(inside, w, h);
	if (!found) return null;
	const at = fitted(found.w, found.h);
	const scaled = await sharp(Buffer.from(inside), { raw: { width: w, height: h, channels: 1 } })
		.extract({ left: found.x, top: found.y, width: found.w, height: found.h })
		.resize(at.width, at.height, { fit: 'fill' })
		.extractChannel(0)
		.raw()
		.toBuffer();
	const mask = new Uint8Array(AREA);
	for (let row = 0; row < at.height; row++) {
		for (let col = 0; col < at.width; col++) {
			if (scaled[row * at.width + col] >= 128) {
				mask[(at.top + row) * RENDER_PX + at.left + col] = 255;
			}
		}
	}
	return {
		mask,
		frame: {
			width: region.origW ?? w,
			height: region.origH ?? h,
			box: {
				x: (region.offX ?? 0) + found.x,
				y: (region.offY ?? 0) + found.y,
				w: found.w,
				h: found.h,
			},
		},
	};
}

/** The outline as the picture a model is given: white on black. */
export const outlinePng = async (outline: Outline): Promise<Uint8Array> =>
	bytesOf(
		await sharp(Buffer.from(outline.mask), {
			raw: { width: RENDER_PX, height: RENDER_PX, channels: 1 },
		})
			.png()
			.toBuffer(),
	);

function threshold(values: Uint8Array, at: number): Uint8Array {
	const out = new Uint8Array(values.length);
	for (let i = 0; i < values.length; i++) out[i] = values[i] >= at ? 255 : 0;
	return out;
}

function boundsOf(mask: Uint8Array, width: number, height: number) {
	let left = width;
	let right = -1;
	let top = height;
	let bottom = -1;
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			if (!mask[y * width + x]) continue;
			if (x < left) left = x;
			if (x > right) right = x;
			if (y < top) top = y;
			bottom = y;
		}
	}
	return right < 0 ? null : { x: left, y: top, w: right - left + 1, h: bottom - top + 1 };
}

/** `mask` grown by `by` pixels each way; the square's edge counts as empty. */
function grow(mask: Uint8Array, by: number): Uint8Array {
	const pass = (from: Uint8Array, step: number, line: number): Uint8Array => {
		const out = new Uint8Array(AREA);
		for (let l = 0; l < RENDER_PX; l++) {
			const base = l * line;
			let last = -Infinity;
			for (let i = 0; i < RENDER_PX; i++) {
				if (from[base + i * step]) last = i;
				if (i - last <= by) out[base + i * step] = 255;
			}
			last = Infinity;
			for (let i = RENDER_PX - 1; i >= 0; i--) {
				if (from[base + i * step]) last = i;
				if (last - i <= by) out[base + i * step] = 255;
			}
		}
		return out;
	};
	return pass(pass(mask, 1, RENDER_PX), RENDER_PX, 1);
}

const invert = (mask: Uint8Array) => mask.map((v) => 255 - v);
const shrink = (mask: Uint8Array, by: number) => invert(grow(invert(mask), by));
const count = (mask: Uint8Array) => mask.reduce((n, v) => n + (v ? 1 : 0), 0);

/** Every pixel reached from `seeds` through pixels `open` lets through. */
function flood(seeds: Uint8Array, open: (i: number) => boolean): Uint8Array {
	const out = Uint8Array.from(seeds);
	const queue: number[] = [];
	for (let i = 0; i < AREA; i++) if (seeds[i]) queue.push(i);
	while (queue.length) {
		const i = queue.pop()!;
		const x = i % RENDER_PX;
		for (const next of [
			x > 0 ? i - 1 : -1,
			x < RENDER_PX - 1 ? i + 1 : -1,
			i - RENDER_PX,
			i + RENDER_PX,
		]) {
			if (next < 0 || next >= AREA || out[next] || !open(next)) continue;
			out[next] = 255;
			queue.push(next);
		}
	}
	return out;
}

/** The background's colour, read around the edge of the square. */
function edgeColour(pixels: Uint8Array): [number, number, number] {
	const channels: number[][] = [[], [], []];
	for (let i = 0; i < RENDER_PX; i += 4) {
		for (const at of [i, AREA - RENDER_PX + i, i * RENDER_PX, i * RENDER_PX + RENDER_PX - 1]) {
			for (let c = 0; c < 3; c++) channels[c].push(pixels[at * 4 + c]);
		}
	}
	const [r, g, b] = channels.map((c) => c.sort((a, z) => a - z)[c.length >> 1]);
	return [r, g, b];
}

/**
 * The painted piece cut out of `render` and fitted to its frame, `scale` times the frame's size.
 * `render` may keep a plain background (GPT Image) or come with one already taken away (SDXL).
 * A `tinted` piece loses its colour, as the game multiplies its own over it.
 */
export async function cutPiece(
	render: Uint8Array,
	outline: Outline,
	scale = 1,
	tinted = false,
): Promise<{ png: Uint8Array; width: number; height: number }> {
	const { mask, frame } = outline;
	const pixels = await sharp(render, OPEN)
		.resize(RENDER_PX, RENDER_PX, { fit: 'fill' })
		.toColourspace('srgb')
		.ensureAlpha()
		.raw()
		.toBuffer();

	const bounds = boundsOf(mask, RENDER_PX, RENDER_PX)!;
	let band = Math.min(MAX_BAND, Math.max(4, Math.round(Math.min(bounds.w, bounds.h) * BAND)));
	const whole = count(mask);
	let core = shrink(mask, band);
	while (band > 1 && count(core) < whole * MIN_CORE) {
		band = band >> 1;
		core = shrink(mask, band);
	}
	const reach = grow(mask, band);

	let clear = 0;
	for (let i = 3; i < pixels.length; i += 4) if (pixels[i] < SEE_THROUGH) clear++;
	const cutAlready = clear > AREA * 0.02;
	const [r, g, b] = edgeColour(pixels);
	const isBackground = cutAlready
		? (i: number) => pixels[i * 4 + 3] < SEE_THROUGH
		: (i: number) =>
				Math.max(
					Math.abs(pixels[i * 4] - r),
					Math.abs(pixels[i * 4 + 1] - g),
					Math.abs(pixels[i * 4 + 2] - b),
				) < SAME_COLOUR;

	const outside = flood(invert(reach), (i) => !core[i] && isBackground(i));
	// Specks that are not part of the piece go too.
	const kept = flood(core, (i) => !outside[i]);
	const edge = shrink(kept, 1);
	const soft = await sharp(Buffer.from(edge), {
		raw: { width: RENDER_PX, height: RENDER_PX, channels: 1 },
	})
		.blur(0.8)
		.extractChannel(0)
		.raw()
		.toBuffer();
	for (let i = 0; i < AREA; i++) pixels[i * 4 + 3] = soft[i];

	if (tinted) withoutColour(pixels, core);

	const found = boundsOf(edge, RENDER_PX, RENDER_PX) ?? bounds;
	const width = Math.max(1, Math.round(frame.width * scale));
	const height = Math.max(1, Math.round(frame.height * scale));
	const left = Math.min(width - 1, Math.max(0, Math.round(frame.box.x * scale)));
	const top = Math.min(height - 1, Math.max(0, Math.round(frame.box.y * scale)));
	const boxW = Math.min(width - left, Math.max(1, Math.round(frame.box.w * scale)));
	const boxH = Math.min(height - top, Math.max(1, Math.round(frame.box.h * scale)));
	const piece = await sharp(pixels, {
		raw: { width: RENDER_PX, height: RENDER_PX, channels: 4 },
	})
		.extract({ left: found.x, top: found.y, width: found.w, height: found.h })
		.resize(boxW, boxH, { fit: 'fill' })
		.png()
		.toBuffer();
	const png = await sharp({
		create: { width, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
	})
		.composite([{ input: piece, left, top }])
		.png()
		.toBuffer();
	return { png: bytesOf(png), width, height };
}

export interface PagePiece {
	name: string;
	png: Uint8Array;
	width: number;
	height: number;
}

/** The pieces on one page, tallest first in rows; null when they do not fit on one. */
export async function packPage(pieces: readonly PagePiece[]): Promise<{
	png: Uint8Array;
	width: number;
	height: number;
	regions: { name: string; x: number; y: number; w: number; h: number }[];
} | null> {
	const order = [...pieces].sort((a, b) => b.height - a.height || a.name.localeCompare(b.name));
	const area = order.reduce((sum, p) => sum + (p.width + PAGE_GAP) * (p.height + PAGE_GAP), 0);
	const widest = Math.max(1, ...order.map((p) => p.width + PAGE_GAP * 2));
	const limit = Math.min(MAX_PAGE_PX, Math.max(widest, Math.ceil(Math.sqrt(area * 1.15))));
	if (widest > MAX_PAGE_PX) return null;
	let x = PAGE_GAP;
	let y = PAGE_GAP;
	let row = 0;
	let width = 1;
	const regions = order.map((p) => {
		if (x + p.width + PAGE_GAP > limit) {
			x = PAGE_GAP;
			y += row + PAGE_GAP;
			row = 0;
		}
		const at = { name: p.name, x, y, w: p.width, h: p.height };
		x += p.width + PAGE_GAP;
		row = Math.max(row, p.height);
		width = Math.max(width, x);
		return at;
	});
	const height = y + row + PAGE_GAP;
	if (height > MAX_PAGE_PX) return null;
	const png = await sharp({
		create: { width, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
	})
		.composite(
			order.map((p, i) => ({ input: Buffer.from(p.png), left: regions[i].x, top: regions[i].y })),
		)
		.png()
		.toBuffer();
	return { png: bytesOf(png), width, height, regions };
}
