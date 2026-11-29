/**
 * One KTX2 twin from the bands a page over the encoder's pixel cap was encoded in
 * (`ktx2Dimensions.ts` `encodeBands`).
 *
 * A UASTC level is the page's 4×4 blocks in row-major order, 16 bytes each, every block encoded on
 * its own. So bands of whole block rows, encoded top to bottom, hold the whole page's blocks once
 * their level data is laid end to end: the file is band 0's header, descriptor and key/value data
 * with the full height, and the joined level supercompressed again with Zstd. Pure (`node:zlib`
 * only), so `scripts/check-ktx2-alignment.mjs` drives it without the encoder.
 */
import { constants, zstdCompressSync, zstdDecompressSync } from 'node:zlib';

const IDENTIFIER = [0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a];
/** `supercompressionScheme` Zstandard: what `needSupercompression` writes for UASTC. Only it is
 *  joined: an uncompressed level's descriptor and alignment differ, and no caller writes one. */
const SCHEME_ZSTD = 2;
/** Byte offsets in the KTX2 header (KTX 2.0 §3) and the first level's index entry. */
const AT = {
	vkFormat: 12,
	width: 20,
	height: 24,
	depth: 28,
	layers: 32,
	faces: 36,
	levels: 40,
	scheme: 44,
	sgdLength: 72,
	levelOffset: 80,
	levelLength: 88,
	levelUncompressed: 96,
} as const;
/** The Zstd level the joined data is written at: within 0.5 % of the encoder's own output. */
const ZSTD_LEVEL = 6;

interface Band {
	view: DataView;
	bytes: Uint8Array;
	width: number;
	height: number;
	/** The band's level 0 with its supercompression removed. */
	level: Uint8Array;
}

function readBand(bytes: Uint8Array): Band {
	if (bytes.byteLength < 104 || IDENTIFIER.some((b, i) => bytes[i] !== b))
		throw new Error('not a KTX2 file');
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const u32 = (at: number) => view.getUint32(at, true);
	const u64 = (at: number) => Number(view.getBigUint64(at, true));
	if (u32(AT.depth) > 1 || u32(AT.layers) > 1 || u32(AT.faces) !== 1 || u32(AT.levels) > 1)
		throw new Error('a band must be one 2D image with no mip levels');
	const scheme = u32(AT.scheme);
	if (scheme !== SCHEME_ZSTD || u64(AT.sgdLength) !== 0)
		throw new Error(`supercompression scheme ${scheme} cannot be joined`);
	const offset = u64(AT.levelOffset);
	const level = new Uint8Array(
		zstdDecompressSync(bytes.subarray(offset, offset + u64(AT.levelLength))),
	);
	if (level.byteLength !== u64(AT.levelUncompressed))
		throw new Error('a band level is not the size its index says');
	return { view, bytes, width: u32(AT.width), height: u32(AT.height), level };
}

/** Join bands encoded top to bottom into one twin `height` texels tall. Throws on any band that is
 *  not one Zstd level of the same format and width, or whose blocks do not add
 *  up to the page, so a caller ships the WebP rather than a scrambled twin. */
export function stitchKtx2Bands(bands: readonly Uint8Array[], height: number): Uint8Array {
	if (bands.length === 0) throw new Error('no bands');
	const parsed = bands.map(readBand);
	const [first] = parsed;
	const format = first.view.getUint32(AT.vkFormat, true);
	for (const band of parsed) {
		if (band.width !== first.width || band.view.getUint32(AT.vkFormat, true) !== format)
			throw new Error('bands differ in width or format');
	}
	if (parsed.reduce((sum, band) => sum + band.height, 0) !== height)
		throw new Error('the bands do not add up to the page height');
	const blockRow = (first.width / 4) * 16;
	const total = parsed.reduce((sum, band) => sum + band.level.byteLength, 0);
	if (total !== (height / 4) * blockRow) throw new Error('the bands are not whole block rows');

	const level = new Uint8Array(total);
	let at = 0;
	for (const band of parsed) {
		level.set(band.level, at);
		at += band.level.byteLength;
	}
	const stored = new Uint8Array(
		zstdCompressSync(level, { params: { [constants.ZSTD_c_compressionLevel]: ZSTD_LEVEL } }),
	);
	// Everything before band 0's level data is the header, the descriptor and the key/value data;
	// a supercompressed level needs no alignment, so the joined level follows it directly.
	const prefixLength = Number(first.view.getBigUint64(AT.levelOffset, true));
	const out = new Uint8Array(prefixLength + stored.byteLength);
	out.set(first.bytes.subarray(0, prefixLength));
	out.set(stored, prefixLength);
	const view = new DataView(out.buffer);
	view.setUint32(AT.height, height, true);
	view.setBigUint64(AT.levelLength, BigInt(stored.byteLength), true);
	view.setBigUint64(AT.levelUncompressed, BigInt(total), true);
	return out;
}
