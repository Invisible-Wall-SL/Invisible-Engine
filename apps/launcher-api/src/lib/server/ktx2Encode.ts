/**
 * Encode a packed atlas PAGE to a GPU-compressed KTX2 (Basis Universal, UASTC) twin.
 *
 * Why: shipped WebP/PNG pages decode to full RGBA in VRAM (a 2048×4096 page = 32 MB),
 * and a handful of background/UI pages blow past iOS Safari's per-tab memory cap →
 * the WebContent process is jettisoned ("A problem repeatedly occurred"). A KTX2/Basis
 * page stays compressed into VRAM (the loader transcodes it to the device-native
 * ASTC/ETC2/BC), cutting texture memory 4–8× at the SAME resolution. See
 * `docs/design/gpu-compressed-textures.md` and the runtime loader in
 * `pixi-svelte/InitialiseApplication.svelte`.
 *
 * Encoder: `ktx2-encoder` (bundles the Binomial `basis_encoder.wasm`; runs in Node with
 * no browser globals). UASTC q1 + Zstd supercompression, no mipmaps, is the validated sweet
 * spot: ~9 s and ~3.5 MB for a 2048×4096 page, ~345 MB peak RSS. ETC1S is smaller on disk
 * but visibly lossy AND peaks ~940 MB (a launcher OOM risk — `gotcha_bake_export_502_launcher_oom`),
 * so UASTC only.
 *
 * Size: every page is PADDED to whole 4×4 blocks with transparent texels past its right and bottom
 * edges, so a page's pixels keep their coordinates (`ktx2Dimensions.ts` `targetSize`). Only a page
 * whose longest side exceeds {@link DEFAULT_MAX_DIMENSION} (iPhone GPUs' max texture size) is
 * DOWNSCALED (uniform) first; the result reports where the pixels sit so the caller can rescale
 * that page's atlas/sheet coordinates.
 *
 * IMPORTANT constraints (validated empirically):
 *  - The encoder has a ~12 Mpix HARD CAP and throws above it, so a page over it is encoded in
 *    bands of block rows and the bands joined into one twin (`ktx2Stitch.ts`), at full size.
 *  - Tiny pages aren't worth the encode/download cost, so pages below
 *    {@link MIN_ENCODE_PIXELS} are skipped (returns null → the caller ships the WebP/PNG).
 *  - `encode()` is a SYNCHRONOUS wasm call that blocks the event loop for its full run.
 *    Callers MUST encode sequentially (never concurrently — heaps stack) and gate the
 *    whole step behind an opt-in (`ENV.KTX2_ENCODE`) so a normal bake is unaffected.
 *  - The wasm prints progress to stdout unconditionally; we silence stdout for the call.
 *
 * Any failure (decode error, encoder throw) returns null — a missing KTX2 twin degrades to
 * the existing WebP/PNG, never a broken build.
 *
 * The twin is PREMULTIPLIED (a page that already is passes through) — see `ktx2Alpha.ts` for why
 * a straight twin dimmed every translucent layer, and for the `.pm.ktx2` name callers must give it.
 */
import sharp from 'sharp';
import { encodeToKTX2 } from 'ktx2-encoder';
import { premultiplyRgba } from './ktx2Alpha';
import {
	DEFAULT_MAX_DIMENSION,
	MAX_ENCODE_PIXELS,
	MIN_ENCODE_PIXELS,
	encodeBands,
	targetSize,
	type Ktx2Target,
} from './ktx2Dimensions';
import { stitchKtx2Bands } from './ktx2Stitch';

// The sizing rules live in `ktx2Dimensions.ts` (no `sharp`, no wasm) so a guard can drive them
// directly. Re-exported here so every existing importer of this module keeps working.
export {
	BLOCK,
	DEFAULT_MAX_DIMENSION,
	MAX_ENCODE_PIXELS,
	MIN_ENCODE_PIXELS,
	alignUp,
	encodeBands,
	targetSize,
} from './ktx2Dimensions';

/** A page decoded to raw RGBA at its encoded size: resized to the content size when it is
 *  downscaled, then extended to whole blocks along the right and bottom edges, and premultiplied
 *  unless the source already is.
 *
 *  The padding repeats the last column and row rather than being transparent. No descriptor names
 *  it, but Pixi's bilinear filter reads half a texel past a frame drawn larger than its pixels: the
 *  WebP clamps there to its edge texel, so a frame flush with the page's right or bottom edge (a
 *  full-page background on a high-DPR screen, a half-tier image) would otherwise fade into the
 *  padding on the twin alone. */
async function decodeToTarget(
	pageBytes: Uint8Array,
	target: Ktx2Target,
	premultiply: boolean,
): Promise<Uint8Array> {
	let pipeline = sharp(Buffer.from(pageBytes)).ensureAlpha();
	if (target.scale < 1)
		pipeline = pipeline.resize(target.contentWidth, target.contentHeight, { fit: 'fill' });
	const { data, info } = await pipeline.raw().toBuffer({ resolveWithObject: true });
	if (info.width !== target.contentWidth || info.height !== target.contentHeight)
		throw new Error('the decoded page is not the size it was measured at');
	let rgba: Uint8Array = data;
	if (target.width !== info.width || target.height !== info.height) {
		rgba = new Uint8Array(target.width * target.height * 4);
		const row = info.width * 4;
		const paddedRow = target.width * 4;
		for (let y = 0; y < info.height; y++) {
			rgba.set(data.subarray(y * row, (y + 1) * row), y * paddedRow);
			const last = data.subarray((y + 1) * row - 4, (y + 1) * row);
			for (let x = info.width; x < target.width; x++) rgba.set(last, y * paddedRow + x * 4);
		}
		const lastRow = rgba.subarray((info.height - 1) * paddedRow, info.height * paddedRow);
		for (let y = info.height; y < target.height; y++) rgba.set(lastRow, y * paddedRow);
	}
	if (premultiply) premultiplyRgba(rgba);
	return rgba;
}

/** Run `fn` with stdout writes swallowed — the Basis wasm prints per-slice progress to
 *  stdout on every encode regardless of any debug flag, which would flood Railway logs. */
async function withSilencedStdout<T>(fn: () => Promise<T>): Promise<T> {
	const originalWrite = process.stdout.write.bind(process.stdout);
	// Swallow everything the encoder prints; keep the return contract of write() intact.
	process.stdout.write = (() => true) as typeof process.stdout.write;
	try {
		return await fn();
	} finally {
		process.stdout.write = originalWrite;
	}
}

/**
 * A 3D model texture (`docs/design/3d/assets-evaluation.md` §5.2), the mode a tier profile picks:
 * `etc1s` (smallest download) or `uastc` (→ BC7/ASTC), sRGB or linear, normal-map tuning, and a mip
 * chain (3D minification shimmers without one). Never premultiplied: glTF textures are straight
 * alpha. `encodePageToKtx2` is untouched, so every 2D page encodes exactly as before.
 */
export interface ModelTextureEncode {
	mode: 'uastc' | 'etc1s';
	colorSpace: 'srgb' | 'linear';
	normalMap?: boolean;
	mipmaps: boolean;
}

/** ETC1S quality (1–255): 128 is basisu's default trade-off, visibly fine on toon albedo. */
const ETC1S_QUALITY = 128;

/**
 * Encode an image whose dimensions the caller already chose (power of two, ÷4) to KTX2. Same
 * sequential, synchronous-wasm rules as {@link encodePageToKtx2}; throws instead of returning null,
 * because a model texture has no WebP twin to fall back to.
 */
export async function encodeModelTextureToKtx2(
	rgba: { width: number; height: number; data: Uint8Array },
	opts: ModelTextureEncode,
): Promise<Uint8Array> {
	if (rgba.width % 4 || rgba.height % 4)
		throw new Error(
			`model texture ${rgba.width}×${rgba.height} is not a whole number of 4×4 blocks`,
		);
	if (rgba.width * rgba.height > MAX_ENCODE_PIXELS)
		throw new Error(`model texture ${rgba.width}×${rgba.height} exceeds the encoder's pixel cap`);
	const srgb = opts.colorSpace === 'srgb' && !opts.normalMap;
	const placeholder = await sharp({
		create: { width: 4, height: 4, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 1 } },
	})
		.png()
		.toBuffer();
	const ktx2 = await withSilencedStdout(() =>
		encodeToKTX2(new Uint8Array(placeholder), {
			isUASTC: opts.mode === 'uastc',
			uastcLDRQualityLevel: 1,
			qualityLevel: ETC1S_QUALITY,
			compressionLevel: 2,
			needSupercompression: true,
			isKTX2File: true,
			isPerceptual: srgb,
			isSetKTX2SRGBTransferFunc: srgb,
			isNormalMap: !!opts.normalMap,
			generateMipmap: opts.mipmaps,
			imageDecoder: async () => rgba,
		}),
	);
	if (ktx2.byteLength === 0) throw new Error('the KTX2 encoder returned nothing');
	return ktx2;
}

/** The encoded KTX2 twin: its texture size, where the page's pixels sit in it, and the source's
 *  size. The content is the source unless the page was downscaled; callers rescale that page's
 *  atlas/sheet coords by `contentWidth/sourceWidth`, `contentHeight/sourceHeight` and declare the
 *  page at `width`×`height`. */
export interface EncodedKtx2 {
	bytes: Uint8Array;
	width: number;
	height: number;
	contentWidth: number;
	contentHeight: number;
	sourceWidth: number;
	sourceHeight: number;
	/** The uniform downscale the content took (1 unless a side was over the max dimension). */
	scale: number;
}

const UASTC_PAGE = {
	isUASTC: true, // UASTC LDR — near-lossless, transcodes to ASTC/BC7
	uastcLDRQualityLevel: 1, // validated sweet spot (0–3)
	needSupercompression: true, // UASTC + Zstd — ~3× smaller download, no quality cost
	isKTX2File: true, // .ktx2 container (not .basis)
	isPerceptual: true, // sRGB albedo/photo content
	isSetKTX2SRGBTransferFunc: true,
} as const;

/**
 * Encode a page to a KTX2 twin padded to whole blocks, downscaled (uniform) only when its longest
 * side is over `maxDimension`. Returns the bytes and the sizes in {@link EncodedKtx2}, or null when
 * the page is too small to bother or anything throws (→ the caller ships the WebP/PNG, parity).
 * `sourcePremultiplied` is for a page whose bytes already are (a rig atlas page declaring
 * `pma: true`). `noDownscale` is for a descriptor whose coordinates are whole pixels a rescale
 * cannot keep (a bitmap font's glyph rects): a page that would need a downscale gets no twin.
 *
 * A page over {@link MAX_ENCODE_PIXELS} is encoded in bands and joined into one twin.
 */
export async function encodePageToKtx2(
	pageBytes: Uint8Array,
	opts: {
		maxDimension?: number;
		sourcePremultiplied?: boolean;
		noDownscale?: boolean;
	} = {},
): Promise<EncodedKtx2 | null> {
	try {
		// Cheap dimension read first, so a sub-threshold page never pays the decode or the encode.
		const meta = await sharp(Buffer.from(pageBytes)).metadata();
		const sourceWidth = meta.width ?? 0;
		const sourceHeight = meta.height ?? 0;
		if (sourceWidth * sourceHeight < MIN_ENCODE_PIXELS) return null;

		const target = targetSize(
			sourceWidth,
			sourceHeight,
			opts.maxDimension ?? DEFAULT_MAX_DIMENSION,
		);
		if (opts.noDownscale && target.scale < 1) return null;
		const bands = encodeBands(target.width, target.height);
		const rgba = await decodeToTarget(pageBytes, target, !opts.sourcePremultiplied);
		const row = target.width * 4;
		const encoded: Uint8Array[] = [];
		for (const band of bands) {
			const data = rgba.subarray(band.y * row, (band.y + band.height) * row);
			encoded.push(
				await withSilencedStdout(() =>
					// The input bytes only reach `imageDecoder`, which hands over the decoded band.
					encodeToKTX2(pageBytes, {
						...UASTC_PAGE,
						// No mipmaps: a 2D game draws art near 1:1, so a mip chain mostly adds ~33% VRAM
						// and transcode cost, which is what the compressed tier exists to save. A mip
						// chain could not be joined across bands either.
						generateMipmap: false,
						imageDecoder: async () => ({ width: target.width, height: band.height, data }),
					}),
				),
			);
		}
		if (encoded.some((band) => band.byteLength === 0)) return null;
		return {
			bytes: encoded.length === 1 ? encoded[0] : stitchKtx2Bands(encoded, target.height),
			width: target.width,
			height: target.height,
			contentWidth: target.contentWidth,
			contentHeight: target.contentHeight,
			sourceWidth,
			sourceHeight,
			scale: target.scale,
		};
	} catch {
		// Decode/encoder/join failure ⇒ no twin ⇒ the WebP/PNG ships (parity).
		return null;
	}
}
