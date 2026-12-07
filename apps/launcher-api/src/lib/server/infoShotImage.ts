import { INFO_IMAGE_MAX_BYTES, INFO_IMAGE_MAX_EDGE, INFO_SHOT_AUTO_PREFIX } from 'game-config';

/**
 * What an info image upload is checked by, from its BYTES alone (`docs/design/game-info-pages.md`
 * §8.1): its real type (never the name's extension or the browser's `File.type`, which anyone can
 * set), its pixel size read off the file's own header, and the key it is stored under. Pure — no
 * R2, no image library — so `check:game-info-shots` runs it over real files.
 */

export const INFO_SHOT_TYPES = { png: 'image/png', webp: 'image/webp', jpg: 'image/jpeg' } as const;
export type InfoShotType = keyof typeof INFO_SHOT_TYPES;

/** The content type an info image is stored and served with: its key's extension, which the
 *  upload set from the detected type. */
export const infoShotContentType = (key: string): string =>
	INFO_SHOT_TYPES[key.slice(key.lastIndexOf('.') + 1) as InfoShotType] ??
	'application/octet-stream';

export interface ImageHeader {
	type: InfoShotType;
	/** Pixel size as displayed (a JPEG's EXIF rotation applied). */
	w: number;
	h: number;
	/** An animated WebP or PNG: the game would draw its first frame only. */
	animated: boolean;
}

const tag = (b: Uint8Array, at: number, text: string): boolean =>
	at + text.length <= b.length && [...text].every((c, i) => b[at + i] === c.charCodeAt(0));
const u16be = (b: Uint8Array, at: number): number => (b[at] << 8) | b[at + 1];
const u16le = (b: Uint8Array, at: number): number => b[at] | (b[at + 1] << 8);
const u24le = (b: Uint8Array, at: number): number => b[at] | (b[at + 1] << 8) | (b[at + 2] << 16);
const u32be = (b: Uint8Array, at: number): number =>
	b[at] * 0x1000000 + ((b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]);
const u32le = (b: Uint8Array, at: number): number =>
	b[at + 3] * 0x1000000 + ((b[at + 2] << 16) | (b[at + 1] << 8) | b[at]);

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** PNG: the 8-byte signature, then `IHDR` (always first, 13 bytes): width and height, big-endian.
 *  An `acTL` chunk before the first `IDAT` makes it an animation (APNG). */
function readPng(b: Uint8Array): ImageHeader | null {
	if (b.length < 24 || !PNG_SIGNATURE.every((byte, i) => b[i] === byte)) return null;
	if (u32be(b, 8) !== 13 || !tag(b, 12, 'IHDR')) return null;
	const w = u32be(b, 16);
	const h = u32be(b, 20);
	if (!w || !h) return null;
	let animated = false;
	for (let at = 8; at + 8 <= b.length && !tag(b, at + 4, 'IDAT'); at += 12 + u32be(b, at)) {
		if (tag(b, at + 4, 'acTL')) {
			animated = true;
			break;
		}
	}
	return { type: 'png', w, h, animated };
}

/**
 * The EXIF orientation (1–8) of a JPEG `APP1` segment's payload `[at, end)`, or null when it is
 * not EXIF or names none: `Exif\0\0`, a TIFF header (`II` little- or `MM` big-endian, 42, the
 * offset of the first directory), then 12-byte entries — tag `0x0112`, a SHORT.
 */
function exifOrientation(b: Uint8Array, at: number, end: number): number | null {
	if (!tag(b, at, 'Exif\0\0')) return null;
	const tiff = at + 6;
	if (tiff + 8 > end) return null;
	const little = tag(b, tiff, 'II');
	if (!little && !tag(b, tiff, 'MM')) return null;
	const u16 = little ? u16le : u16be;
	const u32 = little ? u32le : u32be;
	if (u16(b, tiff + 2) !== 42) return null;
	const dir = tiff + u32(b, tiff + 4);
	if (dir + 2 > end) return null;
	const count = u16(b, dir);
	for (let i = 0; i < count; i++) {
		const entry = dir + 2 + i * 12;
		if (entry + 12 > end) return null;
		if (u16(b, entry) !== 0x0112) continue;
		const value = u16(b, entry + 8);
		return u16(b, entry + 2) === 3 && value >= 1 && value <= 8 ? value : null;
	}
	return null;
}

/** A start-of-frame marker: `C0`–`CF` but the three that are tables (`C4` DHT, `C8`, `CC` DAC). */
const isFrameHeader = (marker: number): boolean =>
	marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;

/**
 * JPEG: `FF D8`, then segments `FF <marker> <length:2> …` up to the frame header (`SOFn`), whose
 * payload is precision, HEIGHT, width. An EXIF orientation of 5–8 met on the way displays the
 * image turned a quarter, so the size is the displayed one, as a browser and the game draw it.
 */
function readJpeg(b: Uint8Array): ImageHeader | null {
	if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8 || b[2] !== 0xff) return null;
	let orientation = 1;
	let at = 2;
	while (at + 4 <= b.length) {
		if (b[at] !== 0xff) return null;
		const marker = b[at + 1];
		if (marker === 0xff) {
			at += 1;
			continue;
		}
		at += 2;
		// Markers with no payload: TEM, the restart markers and a repeated SOI.
		if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) continue;
		// The scan or the end before any frame header: there is no size to read.
		if (marker === 0xda || marker === 0xd9) return null;
		const length = u16be(b, at);
		if (length < 2) return null;
		if (isFrameHeader(marker)) {
			if (length < 7 || at + 7 > b.length) return null;
			const h = u16be(b, at + 3);
			const w = u16be(b, at + 5);
			if (!w || !h) return null;
			const turned = orientation >= 5;
			return { type: 'jpg', w: turned ? h : w, h: turned ? w : h, animated: false };
		}
		if (marker === 0xe1) {
			orientation = exifOrientation(b, at + 2, Math.min(at + length, b.length)) ?? orientation;
		}
		at += length;
	}
	return null;
}

/**
 * WebP: `RIFF <size> WEBP`, then the first chunk says which of the three forms it is.
 *  - `VP8 ` (lossy): a 3-byte frame tag (bit 0 clear on a key frame), the start code `9D 01 2A`,
 *    then width and height, 14 bits each, little-endian.
 *  - `VP8L` (lossless): the signature byte `2F`, then width − 1 and height − 1, 14 bits each.
 *  - `VP8X` (extended — alpha, metadata, animation): flags, then the CANVAS width − 1 and
 *    height − 1, 24 bits each; flag `0x02` is an animation.
 */
function readWebp(b: Uint8Array): ImageHeader | null {
	if (!tag(b, 0, 'RIFF') || !tag(b, 8, 'WEBP')) return null;
	let w: number;
	let h: number;
	let animated = false;
	if (tag(b, 12, 'VP8 ')) {
		if (b.length < 30 || (b[20] & 1) !== 0) return null;
		if (b[23] !== 0x9d || b[24] !== 0x01 || b[25] !== 0x2a) return null;
		w = u16le(b, 26) & 0x3fff;
		h = u16le(b, 28) & 0x3fff;
	} else if (tag(b, 12, 'VP8L')) {
		if (b.length < 25 || b[20] !== 0x2f) return null;
		const bits = u32le(b, 21);
		w = (bits & 0x3fff) + 1;
		h = (Math.floor(bits / 0x4000) & 0x3fff) + 1;
	} else if (tag(b, 12, 'VP8X')) {
		if (b.length < 30) return null;
		animated = (b[20] & 0x02) !== 0;
		w = u24le(b, 24) + 1;
		h = u24le(b, 27) + 1;
	} else return null;
	if (!w || !h) return null;
	return { type: 'webp', w, h, animated };
}

/** A PNG, WebP or JPEG's type and pixel size, from its header; null for anything else, and for a
 *  file of one of those types whose header is cut short or malformed. */
export function readImageHeader(bytes: Uint8Array): ImageHeader | null {
	return readPng(bytes) ?? readJpeg(bytes) ?? readWebp(bytes);
}

/** JPEG segments that only describe the photo: `APP1` (EXIF: the camera, the time, a GPS position,
 *  a thumbnail; and XMP), `APP13` (IPTC) and comments. The colour profile (`APP2`) is not one. */
const isJpegMetadata = (marker: number): boolean =>
	marker === 0xe1 || marker === 0xed || marker === 0xfe;

/** An EXIF `APP1` segment that says only how the image is turned: one big-endian directory with
 *  the orientation entry. */
const orientationSegment = (orientation: number): Uint8Array =>
	Uint8Array.from([
		...[0xff, 0xe1, 0x00, 0x22],
		...[0x45, 0x78, 0x69, 0x66, 0x00, 0x00],
		...[0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08],
		...[0x00, 0x01],
		...[0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, 0x00, orientation, 0x00, 0x00],
		...[0x00, 0x00, 0x00, 0x00],
	]);

/**
 * An upload without what its camera wrote about it: a JPEG's EXIF, XMP, IPTC and comment segments
 * are dropped (a phone's photo carries where and when it was taken, and the game would serve the
 * file to every player). Lossless: the picture's own segments are kept byte for byte, and an
 * orientation other than upright is written back as the only EXIF entry, so the image displays as
 * it did. Anything that is not a well-formed JPEG is returned as it came.
 */
export function stripImageMetadata(bytes: Uint8Array): Uint8Array {
	const b = bytes;
	if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return bytes;
	const kept: Uint8Array[] = [b.subarray(0, 2)];
	let orientation = 1;
	let dropped = false;
	let at = 2;
	while (at + 4 <= b.length) {
		if (b[at] !== 0xff) return bytes;
		const marker = b[at + 1];
		if (marker === 0xff) {
			at += 1;
			continue;
		}
		// The scan, or the end: from here on it is the picture.
		if (marker === 0xda || marker === 0xd9) break;
		if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
			kept.push(b.subarray(at, at + 2));
			at += 2;
			continue;
		}
		const end = at + 2 + u16be(b, at + 2);
		if (end < at + 4 || end > b.length) return bytes;
		if (isJpegMetadata(marker)) {
			if (marker === 0xe1) orientation = exifOrientation(b, at + 4, end) ?? orientation;
			dropped = true;
		} else kept.push(b.subarray(at, end));
		at = end;
	}
	if (!dropped) return bytes;
	kept.push(b.subarray(at));
	if (orientation !== 1) {
		// After a leading JFIF header, which a reader expects first.
		const afterJfif = kept[1]?.[1] === 0xe0 ? 2 : 1;
		kept.splice(afterJfif, 0, orientationSegment(orientation));
	}
	const out = new Uint8Array(kept.reduce((sum, part) => sum + part.length, 0));
	let offset = 0;
	for (const part of kept) {
		out.set(part, offset);
		offset += part.length;
	}
	return out;
}

/** A refusal the info-shots endpoints answer with `{ error: code, message }` at `status`. */
export class InfoShotRefusal extends Error {
	constructor(
		readonly status: 400 | 404 | 409 | 413 | 415,
		readonly code: string,
		message: string,
	) {
		super(message);
		this.name = 'InfoShotRefusal';
	}
}

/** Rounded UP to a hundredth, so a file one byte over the limit never reads as the limit. */
const megabytes = (bytes: number): string => `${Math.ceil(bytes / 10_000) / 100} MB`;

/**
 * An upload's header, or the {@link InfoShotRefusal} that says why it is not taken: empty, over
 * `INFO_IMAGE_MAX_BYTES`, not a PNG / WebP / JPEG, animated, or wider than `INFO_IMAGE_MAX_EDGE`
 * on its longer side.
 */
export function checkInfoShot(bytes: Uint8Array): ImageHeader {
	if (bytes.length === 0) throw new InfoShotRefusal(400, 'empty_file', 'The file is empty.');
	if (bytes.length > INFO_IMAGE_MAX_BYTES) {
		throw new InfoShotRefusal(
			413,
			'too_large',
			`An info image is at most ${megabytes(INFO_IMAGE_MAX_BYTES)}; this one is ` +
				`${megabytes(bytes.length)}.`,
		);
	}
	const header = readImageHeader(bytes);
	if (!header) {
		throw new InfoShotRefusal(415, 'not_an_image', 'Only PNG, WebP and JPEG images are accepted.');
	}
	if (header.animated) {
		throw new InfoShotRefusal(
			415,
			'animated',
			'An animated image is not accepted: the game draws a still picture.',
		);
	}
	if (Math.max(header.w, header.h) > INFO_IMAGE_MAX_EDGE) {
		throw new InfoShotRefusal(
			413,
			'too_wide',
			`An info image is at most ${INFO_IMAGE_MAX_EDGE} px on its longer side; this one is ` +
				`${header.w} × ${header.h}.`,
		);
	}
	return header;
}

/** The longest stem a key takes: `INFO_IMAGE_KEY` allows 63 characters before the extension. */
const STEM_MAX = 63;

/**
 * Keys starting `auto-` are the captured pictures' (`auto-<block>.webp`, §8.2), which a capture
 * rewrites in place; an upload never takes one, so a capture never overwrites an author's file.
 */
export const CAPTURE_KEY_PREFIX = INFO_SHOT_AUTO_PREFIX;

/**
 * An upload's name as a key stem: the file name alone (no folder, no extension), accents dropped,
 * lower-cased, every run of other characters one `-`, starting with a letter or digit; `image`
 * when nothing is left.
 */
export function infoShotStem(name: string): string {
	const file = name.split(/[\\/]/).pop() ?? '';
	const dot = file.lastIndexOf('.');
	let stem = (dot > 0 ? file.slice(0, dot) : file)
		.normalize('NFKD')
		.replace(/[̀-ͯ]/g, '')
		.toLowerCase()
		.replace(/[^a-z0-9_-]+/g, '-')
		.replace(/^[^a-z0-9]+/, '');
	while (stem.startsWith(CAPTURE_KEY_PREFIX)) {
		stem = stem.slice(CAPTURE_KEY_PREFIX.length).replace(/^[^a-z0-9]+/, '');
	}
	return stem.slice(0, STEM_MAX).replace(/[-_]+$/, '') || 'image';
}

/**
 * The key an upload named `name` of detected `type` is stored under: its stem with the type's
 * extension, numbered (`-2`, `-3`, …) past every key in `taken`. Always matches `INFO_IMAGE_KEY`;
 * nothing of a client's path survives into it.
 */
export function infoShotKeyFor(
	name: string,
	type: InfoShotType,
	taken: { has(key: string): boolean },
): string {
	const stem = infoShotStem(name);
	for (let n = 1; ; n++) {
		const suffix = n === 1 ? '' : `-${n}`;
		const key = `${stem.slice(0, STEM_MAX - suffix.length)}${suffix}.${type}`;
		if (!taken.has(key)) return key;
	}
}
