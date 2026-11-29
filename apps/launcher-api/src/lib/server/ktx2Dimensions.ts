/**
 * What size a page gets encoded at, as pure arithmetic.
 *
 * Split out of `ktx2Encode.ts` so it can be driven by a guard (`scripts/check-ktx2-alignment.mjs`)
 * without importing `sharp` and the Basis wasm encoder — the rule below is the part that can be
 * wrong, and it needs to be checkable in milliseconds rather than behind a real encode.
 */

/**
 * Below this source area (a 256×256 page, 0.26 MB as RGBA) the GPU saving is under 0.2 MB a page,
 * so the WebP/PNG ships alone. It was 1 Mpix, which left every page between the two uncompressed
 * on phones: on `overlay-buffaloduel` that was its baked FX flipbooks and the shared static symbol
 * sheet, 9.3 MB of its compressed tier (2026-11-12).
 */
export const MIN_ENCODE_PIXELS = 65_536;
/** The most one call of the bundled Basis v2.5 encoder takes: it refuses a slice over ~12 Mpix
 *  (12,582,912 texels). A page over this is encoded in bands of whole block rows
 *  ({@link encodeBands}) and the bands' blocks joined into one twin (`ktx2Stitch.ts`), so it keeps
 *  its full resolution; until revision 4 it was downscaled to fit (a 4096² page shipped at 3316²). */
export const MAX_ENCODE_PIXELS = 11_000_000;
/** Cap the longest side of the COMPRESSED variant at every iPhone GPU's `MAX_TEXTURE_SIZE` (4096
 *  even on older A-series). Pages at or under this ship at full resolution; only larger ones (e.g.
 *  a 4096×8096 cinematic) downscale. */
export const DEFAULT_MAX_DIMENSION = 4096;

/**
 * The block size every transcode target uses. BC7, ASTC 4×4 and ETC2 all store pixels in 4×4
 * blocks, so a texture dimension that is not a multiple of 4 has no valid encoding.
 *
 * THIS IS NOT COSMETIC. A page encoded at a non-multiple-of-4 size uploads without error and
 * samples as FULLY BLACK — no exception, no console warning, nothing in the network tab. Measured
 * on the Book of Borut build: at the compressed tier the three pages whose dimensions were not
 * 4-aligned (`1851×2800` = R_Board, and `3250×2048` shared by the UI sheet and every UI button
 * rig) rendered black, while every 4-aligned page on the same board rendered correctly. That is
 * the reel interior, the panel frames and the entire bottom button bar, gone on exactly the tier
 * phones get — and indistinguishable from "the art failed to load" from the outside.
 */
export const BLOCK = 4;

/**
 * Bump this whenever a change here would produce DIFFERENT bytes for the same source page.
 *
 * `PageStore` content-addresses a page by its source ETag+size, so an already-encoded twin is
 * reused without re-encoding — which is what keeps the per-boot runtime assemble fast. That cache
 * is keyed on the SOURCE, though, and knows nothing about the encoder, so fixing a bug in here
 * would otherwise leave every previously-encoded project serving the broken twin forever. Exactly
 * that applied to the 4-alignment fix: the art had not changed, so nothing would have re-encoded.
 *
 * 1 → 2: dimensions are floored to whole 4×4 blocks on BOTH the downscale and the pass-through
 *        path (was: multiple of 2, downscale path only), so unaligned pages stop decoding black.
 * 2 → 3: twins are premultiplied and named `.pm.ktx2` (`ktx2Alpha.ts`), so a translucent layer
 *        stops drawing dimmer on the compressed tier than it does from the PNG.
 * 3 → 4: pages are PADDED to whole blocks instead of floored and resampled, and a page over the
 *        encoder's pixel cap is encoded in bands at full size instead of downscaled, so a twin's
 *        texels sit where the WebP's do.
 */
export const KTX2_ENCODER_REVISION = 4;

/** Round UP to a whole block. */
export const alignUp = (n: number) => Math.max(BLOCK, Math.ceil(n / BLOCK) * BLOCK);

/** The size a page is encoded at, and where its pixels sit inside it. */
export interface Ktx2Target {
	/** The twin's texture size: the content grown to whole 4×4 blocks. */
	width: number;
	height: number;
	/** The page's pixels inside the twin, from its top-left corner: the source size, or the source
	 *  downscaled by `scale` when a side was over `maxDimension`. The texels past it are transparent. */
	contentWidth: number;
	contentHeight: number;
	scale: number;
}

/**
 * The dimensions a page is encoded at: the source size, uniformly downscaled only when its longest
 * side is over `maxDimension` (a GPU limit: every iPhone's `MAX_TEXTURE_SIZE` is 4096), then PADDED
 * to whole 4×4 blocks with transparent texels along the right and bottom edges.
 *
 * Padded, not floored (revision 4). Flooring a 1934-wide page to 1932 made every referencing atlas
 * and sheet rescale its coordinates by 1932/1934, so the twin was a resample of the whole page:
 * on `test6` the 22 floored pages measured 33–41 dB against the WebP where the pages encoded at
 * their own size measured ~43 dB. Padded, every coordinate of a page that is not downscaled is
 * unchanged, and the region at the page edge keeps its last column because the padding lies past
 * it. Every side is a whole number of blocks on every path, which is what keeps a twin from
 * sampling black (see {@link BLOCK}). There is no area cap here: the encoder's is met by banding.
 */
export function targetSize(
	width: number,
	height: number,
	maxDimension: number = DEFAULT_MAX_DIMENSION,
): Ktx2Target {
	const limit = Math.max(BLOCK, Math.floor(maxDimension / BLOCK) * BLOCK);
	const scale = Math.min(1, limit / Math.max(width, height));
	const contentWidth = scale === 1 ? width : Math.max(1, Math.round(width * scale));
	const contentHeight = scale === 1 ? height : Math.max(1, Math.round(height * scale));
	return {
		width: alignUp(contentWidth),
		height: alignUp(contentHeight),
		contentWidth,
		contentHeight,
		scale,
	};
}

/**
 * The bands of block rows a page of `width`×`height` (whole blocks) is encoded in, each within
 * {@link MAX_ENCODE_PIXELS}: one band for every page under the cap, else bands of equal height.
 * UASTC encodes every 4×4 block on its own, so the bands' blocks laid end to end are the blocks of
 * the whole page (measured: identical for a 2048² `test6` page encoded whole and in halves).
 */
export function encodeBands(width: number, height: number): { y: number; height: number }[] {
	const maxRows = Math.max(BLOCK, Math.floor(MAX_ENCODE_PIXELS / width / BLOCK) * BLOCK);
	const count = Math.ceil(height / maxRows);
	const rows = alignUp(Math.ceil(height / count));
	const bands: { y: number; height: number }[] = [];
	for (let y = 0; y < height; y += rows) bands.push({ y, height: Math.min(rows, height - y) });
	return bands;
}
