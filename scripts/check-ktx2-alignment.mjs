/**
 * Guard the KTX2 encode dimensions (`ktx2Dimensions.ts`).
 *
 *     node --experimental-strip-types --import ./scripts/ts-loader.mjs scripts/check-ktx2-alignment.mjs
 *
 * WHY THIS GUARD EXISTS — it is the only thing standing between this rule and a silent black board.
 *
 * BC7, ASTC 4×4 and ETC2 store pixels in 4×4 blocks. A page encoded at a size that is not a
 * multiple of 4 uploads WITHOUT ERROR and samples as fully black: no exception, no console
 * warning, nothing in the network tab, HTTP 200 on a valid-looking `.ktx2` file. From the outside
 * it is indistinguishable from art that failed to load, and it only happens on the compressed tier
 * — which is the tier phones get and desktops do not, so it does not show up in normal testing.
 *
 * It shipped exactly that way. Measured on the live Book of Borut build: of the nine KTX2 pages on
 * the board, the three whose dimensions were not 4-aligned rendered black —
 *   • 1851×2800 (R_Board)            → the reel interior and cabinet
 *   • 3250×2048 (S_Game_UI2 sheet)   → the Win/Balance panel frames
 *   • 3250×2048 (UI button rig page) → the spin button, ±, turbo, auto, buy bonus
 * — while all six 4-aligned pages on the same board rendered correctly.
 *
 * The old rule had two faults and needed both to be wrong: it aligned only when the page was being
 * DOWNSCALED, and it aligned to a multiple of 2 rather than 4. `3250` is even, so it passed the old
 * check; `3250 / 4 = 812.5`, so the GPU rejected it. Any future edit that reintroduces either fault
 * is caught below.
 *
 * Since revision 4 a page is PADDED up to whole blocks rather than floored, so its pixels keep
 * their coordinates, and a page over the encoder's pixel cap is encoded in bands that
 * `ktx2Stitch.ts` joins, rather than downscaled. Both are pinned here too.
 */
import { zstdCompressSync, zstdDecompressSync } from 'node:zlib';

import {
	BLOCK,
	DEFAULT_MAX_DIMENSION,
	KTX2_ENCODER_REVISION,
	MAX_ENCODE_PIXELS,
	MIN_ENCODE_PIXELS,
	alignUp,
	encodeBands,
	targetSize,
} from '../apps/launcher-api/src/lib/server/ktx2Dimensions.ts';
import { stitchKtx2Bands } from '../apps/launcher-api/src/lib/server/ktx2Stitch.ts';

let checks = 0;
const ok = (label, condition, detail = '') => {
	if (!condition) {
		console.error(`\n  FAIL  ${label}${detail ? `\n        ${detail}` : ''}\n`);
		process.exit(1);
	}
	checks += 1;
	console.log(`  [ok] ${label}`);
};
const aligned = (t) => t.width % BLOCK === 0 && t.height % BLOCK === 0;
const unmoved = (t, w, h) => t.contentWidth === w && t.contentHeight === h && t.scale === 1;

console.log('1. the block constant is 4 — not 2, which is what shipped black');
ok('BLOCK === 4', BLOCK === 4, `got ${BLOCK}`);
ok('alignUp(3250) === 3252', alignUp(3250) === 3252, String(alignUp(3250)));
ok('alignUp(1851) === 1852', alignUp(1851) === 1852, String(alignUp(1851)));
ok('alignUp(2048) === 2048 (already aligned, untouched)', alignUp(2048) === 2048);
ok('alignUp never returns 0', alignUp(0) === BLOCK && alignUp(1) === BLOCK);
ok('the encoder revision is 4 (padding and bands)', KTX2_ENCODER_REVISION === 4);

console.log('\n2. the three pages that actually rendered black are aligned, and keep every pixel');
for (const [w, h, what] of [
	[1851, 2800, 'R_Board — reel interior + cabinet'],
	[3250, 2048, 'S_Game_UI2 sheet — panel frames'],
	[3250, 2048, 'UI button rig page — spin / ± / turbo / auto'],
]) {
	const t = targetSize(w, h, DEFAULT_MAX_DIMENSION);
	ok(`${w}x${h} (${what}) → ${t.width}x${t.height}, block-aligned`, aligned(t), JSON.stringify(t));
	ok(
		`  ${w}x${h} content is the page itself, padded by under a block`,
		unmoved(t, w, h) && t.width - w < BLOCK && t.height - h < BLOCK,
	);
}

console.log('\n3. the pages that rendered CORRECTLY are returned unchanged (byte-parity)');
for (const [w, h] of [
	[2048, 4096],
	[4096, 2048],
	[2048, 1100],
	[2048, 1024],
	[1024, 1800],
	[4096, 4096],
]) {
	const t = targetSize(w, h, DEFAULT_MAX_DIMENSION);
	ok(`${w}x${h} unchanged`, t.width === w && t.height === h && unmoved(t, w, h), JSON.stringify(t));
}

console.log('\n4. only a side over the max dimension downscales — then padded, not floored');
{
	const t = targetSize(4096, 8096, DEFAULT_MAX_DIMENSION); // the oversized-cinematic case
	ok('a downscaled page is aligned', aligned(t), JSON.stringify(t));
	ok('and respects the max dimension', Math.max(t.width, t.height) <= DEFAULT_MAX_DIMENSION);
	ok('its long side fills the max dimension', t.contentHeight === DEFAULT_MAX_DIMENSION);
	ok(
		'its content is the page scaled, within a pixel',
		Math.abs(t.contentWidth - 4096 * t.scale) <= 0.5,
	);
	ok(
		'and its padding is under a block',
		t.width - t.contentWidth < BLOCK && t.height - t.contentHeight < BLOCK,
	);
	const big = targetSize(4000, 3000, DEFAULT_MAX_DIMENSION);
	ok(
		'a page over the encoder area cap but within 4096 is NOT downscaled',
		unmoved(big, 4000, 3000),
		JSON.stringify(big),
	);
}

console.log('\n5. exhaustive — NOTHING may come out unaligned, shrunk or moved');
{
	let worst = null;
	for (let w = 1; w <= 9000 && !worst; w += 7) {
		for (const h of [1, 512, 1023, 1851, 2048, 2800, 3250, 4093, 4096, 6000, 8096]) {
			const t = targetSize(w, h, DEFAULT_MAX_DIMENSION);
			const fits = Math.max(w, h) <= DEFAULT_MAX_DIMENSION;
			if (!aligned(t)) worst = `${w}x${h} -> ${t.width}x${t.height}`;
			else if (Math.max(t.width, t.height) > DEFAULT_MAX_DIMENSION)
				worst = `${w}x${h} over max dim`;
			else if (t.width < t.contentWidth || t.height < t.contentHeight)
				worst = `${w}x${h} content outside the twin`;
			else if (t.width - t.contentWidth >= BLOCK || t.height - t.contentHeight >= BLOCK)
				worst = `${w}x${h} grew a block`;
			else if (fits !== unmoved(t, w, h)) worst = `${w}x${h} moved (${JSON.stringify(t)})`;
			if (worst) break;
		}
	}
	ok(
		'every size in a 14,000-case sweep is aligned, within 4096, and moves only when over it',
		worst === null,
		worst || '',
	);
}

console.log('\n6. bands: every page fits the encoder in whole block rows that tile it');
{
	let worst = null;
	for (let w = 4; w <= 4096 && !worst; w += 4 * 37) {
		for (let h = 4; h <= 4096 && !worst; h += 4 * 53) {
			const bands = encodeBands(w, h);
			let y = 0;
			for (const band of bands) {
				if (band.y !== y || band.height % BLOCK !== 0 || band.height <= 0)
					worst = `${w}x${h} band ${JSON.stringify(band)}`;
				else if (w * band.height > MAX_ENCODE_PIXELS) worst = `${w}x${h} band over the cap`;
				y += band.height;
			}
			if (!worst && y !== h) worst = `${w}x${h} bands cover ${y} rows`;
			if (!worst && w * h <= MAX_ENCODE_PIXELS && bands.length !== 1)
				worst = `${w}x${h} split under the cap`;
		}
	}
	ok('bands tile the page, each under the cap, one band under the cap', !worst, worst);
	const b = encodeBands(4096, 4096);
	ok(
		'a 4096² page is two 4096×2048 bands',
		b.length === 2 && b.every((x) => x.height === 2048),
		JSON.stringify(b),
	);
}

console.log('\n7. the join: bands of UASTC blocks become one twin of the whole page');
{
	/** A minimal KTX2 file: UASTC (vkFormat 0), Zstd, one level of `blocks`. */
	const ktx2 = (width, height, blocks, kvd = new Uint8Array([7, 7, 7])) => {
		const level = zstdCompressSync(blocks);
		const prefix = 104 + 4 + kvd.length;
		const out = new Uint8Array(prefix + level.length);
		out.set([0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a]);
		const v = new DataView(out.buffer);
		v.setUint32(20, width, true);
		v.setUint32(24, height, true);
		v.setUint32(36, 1, true);
		v.setUint32(40, 1, true);
		v.setUint32(44, 2, true);
		v.setUint32(48, 104, true);
		v.setUint32(52, 4, true);
		v.setUint32(56, 108, true);
		v.setUint32(60, kvd.length, true);
		v.setBigUint64(80, BigInt(prefix), true);
		v.setBigUint64(88, BigInt(level.length), true);
		v.setBigUint64(96, BigInt(blocks.length), true);
		out.set(kvd, 108);
		out.set(level, prefix);
		return out;
	};
	const blocks = (width, height, seed) =>
		Uint8Array.from({ length: (width / 4) * (height / 4) * 16 }, (_, i) => (i * 31 + seed) & 255);
	const top = blocks(16, 8, 1);
	const bottom = blocks(16, 12, 2);
	const joined = stitchKtx2Bands([ktx2(16, 8, top), ktx2(16, 12, bottom)], 20);
	const v = new DataView(joined.buffer, joined.byteOffset);
	const offset = Number(v.getBigUint64(80, true));
	const level = zstdDecompressSync(
		joined.subarray(offset, offset + Number(v.getBigUint64(88, true))),
	);
	ok('the twin is the full height', v.getUint32(24, true) === 20 && v.getUint32(20, true) === 16);
	ok(
		"its level is the bands' blocks, top then bottom",
		Buffer.compare(level, Buffer.concat([top, bottom])) === 0,
	);
	ok(
		'its index names the joined level',
		Number(v.getBigUint64(96, true)) === top.length + bottom.length,
	);
	ok(
		"band 0's header, descriptor and key/value data are kept",
		joined[108] === 7 && joined[110] === 7,
	);
	const refuses = (label, run) => {
		let threw = false;
		try {
			run();
		} catch {
			threw = true;
		}
		ok(label, threw);
	};
	refuses('bands of different widths are refused', () =>
		stitchKtx2Bands([ktx2(16, 8, top), ktx2(20, 12, blocks(20, 12, 3))], 20),
	);
	refuses('bands that do not add up to the page are refused', () =>
		stitchKtx2Bands([ktx2(16, 8, top), ktx2(16, 12, bottom)], 24),
	);
	refuses('a band whose level is short is refused', () =>
		stitchKtx2Bands([ktx2(16, 8, top), ktx2(16, 12, top)], 20),
	);
	refuses('a file that is not KTX2 is refused', () => stitchKtx2Bands([new Uint8Array(200)], 4));
}

console.log('\n8. the floor below which a page keeps no twin is a 256×256 page');
ok('MIN_ENCODE_PIXELS === 256 * 256', MIN_ENCODE_PIXELS === 256 * 256, String(MIN_ENCODE_PIXELS));

console.log(`\nPASS: ${checks} checks.\n`);
