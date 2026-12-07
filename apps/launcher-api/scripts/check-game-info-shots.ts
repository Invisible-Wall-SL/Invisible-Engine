/**
 * The info pages' IMAGE pictures on the launcher side (`docs/design/game-info-pages.md` §8.1),
 * over the REAL modules and an in-memory R2 that honours write preconditions:
 *
 *   1. header parsing — the type and pixel size of real PNG / JPEG / WebP (lossy, lossless,
 *      extended) files, read off their own bytes and held against sharp's reading of the same
 *      file; what is not one of those, or is cut short, is not an image;
 *   2. the upload checks — empty, over the byte limit, not an image, animated, too wide;
 *   3. the stored key — derived from the upload's name, never a client path, numbered past a
 *      taken one, always a well-formed key;
 *   4. storage — an upload lands under `info-shots/` with its index entry, the 25th is refused,
 *      a refused upload leaves nothing behind, and two writers of the index keep both entries;
 *   5. delete — refused while a rule the saved game info shows uses the image, allowed for a
 *      hidden rule's and an unused one;
 *   6. the export — only the images shown rules name ship to `deploy/info-shots/` with
 *      `index.json` = `{ [key]: { w, h } }`; a key the project lacks ships nothing and does not
 *      throw; with no image picture nothing is written and a previous export is pruned;
 *   7. the published snapshot keeps the shipped images (`versionFiles`);
 *   8. a captured feature shot (§8.2 "Applying") — it ships as its rule's default picture with
 *      that rule's `block` in the shipped index, from which the game derives the launcher's own
 *      map; not for a rule the author gave another picture or none, a hidden rule or a game with
 *      `info.autoShots` off; an upload's entry is `{ w, h }` as before; and it cannot be deleted
 *      while a shown rule defaults to it.
 *
 *   pnpm --filter launcher-api check:game-info-shots   (run by the root `pnpm check:game-info`)
 *
 * The runtime bundle and the bake embedding the index are `check:exporter-registry` §7.
 */
import { mock } from 'node:test';
import sharp from 'sharp';

import type { GameConfigDoc } from 'game-config';

// ── In-memory R2 with ETags and write preconditions ─────────────────────────────────────────────
interface Stored {
	body: Uint8Array;
	contentType: string;
	rev: number;
}
const bucket = new Map<string, Stored>();
let revision = 0;
const etagOf = (o: Stored) => `"r${o.rev}"`;
const under = (prefix: string) => [...bucket.keys()].filter((k) => k.startsWith(prefix)).sort();
const text = (key: string) => new TextDecoder().decode(bucket.get(key)?.body);
/** Runs once, right after the next read of `key` — another writer getting in before the CAS. */
let afterRead: { key: string; run: () => void } | null = null;

const r2Url = new URL('../src/lib/server/r2.ts', import.meta.url).href;
const realR2 = await import(r2Url);
type Cond = { ifMatch?: string; ifNoneMatch?: string } | undefined;
/** While it names a way to fail for a key, a write to that key fails that way. */
let failWrite: ((key: string) => 'refused' | 'answer lost' | null) | null = null;
/** Run before every server-side copy: where a check changes a source under the copier. */
let onCopy: ((from: string) => void) | null = null;
const write = (key: string, body: Uint8Array, contentType: string, cond: Cond) => {
	const fail = failWrite?.(key);
	if (fail === 'refused') throw new Error('fixture: R2 refused the write');
	if (fail === 'answer lost') {
		bucket.set(key, { body, contentType, rev: ++revision });
		throw new Error('fixture: the write landed and its answer was lost');
	}
	const current = bucket.get(key);
	if (cond?.ifNoneMatch === '*' && current) throw new realR2.ConflictError(key);
	if (cond?.ifMatch && (!current || etagOf(current) !== cond.ifMatch)) {
		throw new realR2.ConflictError(key);
	}
	const stored = { body, contentType, rev: ++revision };
	bucket.set(key, stored);
	return etagOf(stored);
};
mock.module(r2Url, {
	namedExports: {
		...realR2,
		getObjectText: async (key: string) => (bucket.has(key) ? text(key) : null),
		getObjectTextWithEtag: async (key: string) => {
			const o = bucket.get(key);
			const answer = o ? { text: text(key), etag: etagOf(o) } : null;
			if (afterRead?.key === key) {
				const { run } = afterRead;
				afterRead = null;
				run();
			}
			return answer;
		},
		getObjectBytes: async (key: string) => {
			const o = bucket.get(key);
			return o ? { body: o.body, contentType: o.contentType, etag: etagOf(o) } : null;
		},
		putObjectText: async (key: string, body: string, contentType: string, cond: Cond) =>
			write(key, new TextEncoder().encode(body), contentType, cond),
		putObjectBytes: async (key: string, body: Uint8Array, contentType: string, cond: Cond) =>
			write(key, body, contentType, cond),
		copyObject: async (from: string, to: string, contentType?: string, sourceEtag?: string) => {
			onCopy?.(from);
			const o = bucket.get(from);
			if (!o || (sourceEtag && etagOf(o) !== sourceEtag)) return false;
			bucket.set(to, { ...o, contentType: contentType ?? o.contentType, rev: ++revision });
			return true;
		},
		deleteObject: async (key: string) => void bucket.delete(key),
		deleteObjects: async (keys: string[]) => keys.forEach((key) => bucket.delete(key)),
		listAllKeys: async (prefix: string) => under(prefix),
		listAllObjects: async (prefix: string) =>
			under(prefix).map((key) => ({
				key,
				size: bucket.get(key)!.body.length,
				lastModified: 0,
				etag: etagOf(bucket.get(key)!).replace(/"/g, ''),
			})),
		listObjects: async (prefix: string) => ({
			keys: under(prefix).filter((key) => !key.slice(prefix.length).includes('/')),
			prefixes: [],
		}),
		objectExists: async (key: string) => bucket.has(key),
	},
});

const {
	INFO_IMAGE_KEY,
	INFO_IMAGE_MAX_BYTES,
	INFO_IMAGE_MAX_COUNT,
	INFO_IMAGE_MAX_EDGE,
	HARVEST_INFO_CTX,
	bookOfThermopylaePreset,
	featureShotsFromIndex,
	gameInfoImageRefs,
	infoShotAutoKey,
	normalizeGameConfigDoc,
	normalizeInfoShotsIndex,
	resolveGameInfo,
} = await import('game-config');
const {
	InfoShotRefusal,
	checkInfoShot,
	infoShotKeyFor,
	infoShotStem,
	readImageHeader,
	stripImageMetadata,
} = await import('../src/lib/server/infoShotImage.ts');
const { addInfoShot, listInfoShots, loadInfoShots, removeInfoShot, updateInfoShots, readInfoShot } =
	await import('../src/lib/server/infoShotsStorage.ts');
const { exportInfoShots } = await import('../src/lib/server/infoShotsExport.ts');
const { EXPORTERS } = await import('../src/lib/server/exporters.ts');
const { SUB, gameConfigDocKey, infoShotKey, infoShotsIndexKey } =
	await import('../src/lib/server/projectPaths.ts');
const { GENERATED_SUBTREES, versionFiles } = (await import('./lib/assetReachability.mjs')) as {
	GENERATED_SUBTREES: string[];
	versionFiles: (
		rels: string[],
		bundle: unknown,
		readText: (rel: string) => Promise<string | null>,
	) => Promise<string[]>;
};

let failures = 0;
let checks = 0;
const check = (name: string, ok: boolean, extra: unknown = ''): void => {
	checks += 1;
	if (ok) return;
	failures += 1;
	console.log(`FAIL  ${name}${extra === '' ? '' : ` — ${JSON.stringify(extra)}`}`);
};
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** The refusal `run` throws (its code), `'ok'` when it does not refuse. */
const refusalOf = async (run: () => unknown): Promise<string> => {
	try {
		await run();
		return 'ok';
	} catch (e) {
		if (e instanceof InfoShotRefusal) return e.code;
		throw e;
	}
};

// ── 1. header parsing ───────────────────────────────────────────────────────────────────────────
console.log('1. type and size from the header bytes');
const b64 = (s: string) => new Uint8Array(Buffer.from(s, 'base64'));
/** Real 3 × 2 files, kept as bytes so the reader is held to files it did not help make. */
const TINY = {
	png: b64(
		'iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEElEQVQImWM4oaEBQQxwFgBFdAaRHdDwtgAAAABJRU5ErkJggg==',
	),
	jpg: b64(
		'/9j/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAACAAMDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAb/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAABQf/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCKAAK2/9k=',
	),
	webpLossy: b64(
		'UklGRjYAAABXRUJQVlA4ICoAAACQAQCdASoDAAIAAsBMJaACdLoAA5gA/uwmX18AU9Uf/OJfyR+gXaAAAAA=',
	),
	webpLossless: b64('UklGRh4AAABXRUJQVlA4TBEAAAAvAkAAAAdQlCIXpf+BiOh/AAA='),
	webpExtended: b64(
		'UklGRlgAAABXRUJQVlA4WAoAAAAQAAAAAgAAAQAAQUxQSAcAAAAAgICAgICAAFZQOCAqAAAAkAEAnQEqAwACAALATCWgAnS6AAOYAP7sJl9fAFPVH/ziX8kfoF2gAAAA',
	),
};
const fourCc = (b: Uint8Array) => String.fromCharCode(...b.subarray(12, 16));
for (const [name, type] of [
	['png', 'png'],
	['jpg', 'jpg'],
	['webpLossy', 'webp'],
	['webpLossless', 'webp'],
	['webpExtended', 'webp'],
] as const) {
	check(
		`a real 3 × 2 ${name} reads as ${type}, 3 × 2`,
		same(readImageHeader(TINY[name]), { type, w: 3, h: 2, animated: false }),
		readImageHeader(TINY[name]),
	);
}
check(
	'the three WebP files are the three forms',
	same(
		[fourCc(TINY.webpLossy), fourCc(TINY.webpLossless), fourCc(TINY.webpExtended)],
		['VP8 ', 'VP8L', 'VP8X'],
	),
);

/** A flat image sharp encodes; `alpha` < 1 gives a WebP its extended (`VP8X`) form. */
const flat = (w: number, h: number, alpha = 1) =>
	sharp({
		create: {
			width: w,
			height: h,
			channels: alpha < 1 ? 4 : 3,
			background: { r: 30, g: 120, b: 200, alpha },
		},
	});
const bytesOf = async (image: sharp.Sharp) => new Uint8Array(await image.toBuffer());
const ENCODERS: Record<string, (w: number, h: number) => sharp.Sharp> = {
	png: (w, h) => flat(w, h).png(),
	'png (palette)': (w, h) => flat(w, h).png({ palette: true }),
	jpg: (w, h) => flat(w, h).jpeg(),
	'jpg (progressive)': (w, h) => flat(w, h).jpeg({ progressive: true }),
	'webp lossy': (w, h) => flat(w, h).webp({ quality: 60 }),
	'webp lossless': (w, h) => flat(w, h).webp({ lossless: true }),
	'webp extended': (w, h) => flat(w, h, 0.5).webp({ quality: 60 }),
};
const SIZES: [number, number][] = [
	[1, 1],
	[257, 3],
	[640, 1136],
	[INFO_IMAGE_MAX_EDGE, 900],
	[INFO_IMAGE_MAX_EDGE + 1, 2],
	[5000, 300],
];
for (const [label, encode] of Object.entries(ENCODERS)) {
	const wrong: unknown[] = [];
	for (const [w, h] of SIZES) {
		const bytes = await bytesOf(encode(w, h));
		const meta = await sharp(bytes).metadata();
		const read = readImageHeader(bytes);
		if (read?.w !== w || read.h !== h || meta.width !== w || meta.height !== h || read.animated) {
			wrong.push({ w, h, read });
		}
	}
	check(`${label}: every size reads as sharp reads it`, wrong.length === 0, wrong);
}
const turned = await bytesOf(flat(40, 10).jpeg().withMetadata({ orientation: 6 }));
check(
	'a JPEG turned a quarter by its EXIF orientation reads as it is displayed (10 × 40)',
	same(readImageHeader(turned), { type: 'jpg', w: 10, h: 40, animated: false }),
	readImageHeader(turned),
);
const upright = await bytesOf(flat(40, 10).jpeg().withMetadata({ orientation: 3 }));
check(
	'…and one turned half way keeps its size',
	same(readImageHeader(upright), { type: 'jpg', w: 40, h: 10, animated: false }),
	readImageHeader(upright),
);

const animatedWebp = TINY.webpExtended.slice();
animatedWebp[20] |= 0x02;
check('a WebP with the animation flag reads as animated', readImageHeader(animatedWebp)?.animated === true); // prettier-ignore
// An `acTL` chunk (8 bytes of data, CRC unread) between `IHDR` and the rest makes a PNG an APNG.
const actl = [0, 0, 0, 8, 0x61, 0x63, 0x54, 0x4c, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0];
const apng = new Uint8Array([...TINY.png.subarray(0, 33), ...actl, ...TINY.png.subarray(33)]);
check('a PNG with an acTL chunk reads as animated', readImageHeader(apng)?.animated === true);
check('a plain PNG does not', readImageHeader(TINY.png)?.animated === false);

const ascii = (s: string) => new TextEncoder().encode(s);
const NOT_IMAGES: Record<string, Uint8Array> = {
	'no bytes': new Uint8Array(),
	text: ascii('just some text, long enough to pass any length test there is'),
	'an SVG': ascii('<svg xmlns="http://www.w3.org/2000/svg" width="3" height="2"></svg>'),
	'HTML named .png': ascii('<!doctype html><script>alert(1)</script><p>hello there</p>'),
	'a GIF': new Uint8Array([...ascii('GIF89a'), 3, 0, 2, 0, 0, 0, 0, ...new Array(30).fill(0)]),
	'a PNG signature and nothing else': TINY.png.subarray(0, 8),
	'a PNG cut inside IHDR': TINY.png.subarray(0, 20),
	'a JPEG cut before its frame header': TINY.jpg.subarray(0, 100),
	'a lossy WebP cut before its size': TINY.webpLossy.subarray(0, 24),
	'a RIFF that is not WebP': new Uint8Array([...ascii('RIFF'), 9, 9, 9, 9, ...ascii('WAVEfmt '), ...new Array(20).fill(0)]), // prettier-ignore
	'a WebP of an unknown form': new Uint8Array([...ascii('RIFF'), 9, 9, 9, 9, ...ascii('WEBPVP9 '), ...new Array(20).fill(0)]), // prettier-ignore
};
for (const [label, bytes] of Object.entries(NOT_IMAGES)) {
	check(`${label} is not an image`, readImageHeader(bytes) === null, readImageHeader(bytes));
}

// ── 2. the upload checks ────────────────────────────────────────────────────────────────────────
console.log('2. what an upload is refused for');
const padded = (bytes: Uint8Array, length: number) => {
	const out = new Uint8Array(length);
	out.set(bytes);
	return out;
};
check('an empty file', (await refusalOf(() => checkInfoShot(new Uint8Array()))) === 'empty_file');
check(
	'a real image one byte over the limit',
	(await refusalOf(() => checkInfoShot(padded(TINY.png, INFO_IMAGE_MAX_BYTES + 1)))) === 'too_large', // prettier-ignore
);
check(
	'…and one at the limit is taken',
	(await refusalOf(() => checkInfoShot(padded(TINY.png, INFO_IMAGE_MAX_BYTES)))) === 'ok',
);
check('text', (await refusalOf(() => checkInfoShot(NOT_IMAGES.text))) === 'not_an_image');
check('an SVG', (await refusalOf(() => checkInfoShot(NOT_IMAGES['an SVG']))) === 'not_an_image');
check('an animated WebP', (await refusalOf(() => checkInfoShot(animatedWebp))) === 'animated');
check('an animated PNG', (await refusalOf(() => checkInfoShot(apng))) === 'animated');
const widest = await bytesOf(flat(INFO_IMAGE_MAX_EDGE, 900).webp({ quality: 60 }));
const tooWide = await bytesOf(flat(INFO_IMAGE_MAX_EDGE + 1, 2).png());
const tooTall = await bytesOf(flat(2, INFO_IMAGE_MAX_EDGE + 1).jpeg());
check('an image at the longest edge is taken', (await refusalOf(() => checkInfoShot(widest))) === 'ok'); // prettier-ignore
check('one a pixel wider', (await refusalOf(() => checkInfoShot(tooWide))) === 'too_wide');
check('one a pixel taller', (await refusalOf(() => checkInfoShot(tooTall))) === 'too_wide');
let wording = '';
try {
	checkInfoShot(padded(TINY.png, INFO_IMAGE_MAX_BYTES + 1));
} catch (e) {
	wording = (e as Error).message;
}
check(
	'a file just over the limit is not described as the limit',
	wording === 'An info image is at most 1 MB; this one is 1.01 MB.',
	wording,
);

// ── 3. the stored key ───────────────────────────────────────────────────────────────────────────
console.log('3. the key is derived from the name');
const none = new Set<string>();
const KEYS: [string, 'png' | 'webp' | 'jpg', string][] = [
	['Free Spins.PNG', 'png', 'free-spins.png'],
	['shot.jpeg', 'jpg', 'shot.jpg'],
	// The extension is the DETECTED type's, whatever the name claims.
	['wild.png', 'webp', 'wild.webp'],
	['../../etc/passwd', 'png', 'passwd.png'],
	['C:\\Users\\me\\Desktop\\Bonus Round (2).webp', 'webp', 'bonus-round-2.webp'],
	['Écran d’accueil.png', 'png', 'ecran-d-accueil.png'],
	['__hold_and_win__.png', 'png', 'hold_and_win.png'],
	['.png', 'png', 'png.png'],
	['日本語.png', 'png', 'image.png'],
	['', 'jpg', 'image.jpg'],
	// `auto-` is the captured pictures' namespace: an upload never lands in it.
	['auto-freeSpins.award.webp', 'webp', 'freespins-award.webp'],
	['AUTO-auto-wild.png', 'png', 'wild.png'],
	['index.json', 'png', 'index.png'],
	[`${'a'.repeat(200)}.png`, 'png', `${'a'.repeat(63)}.png`],
];
for (const [name, type, key] of KEYS) {
	const got = infoShotKeyFor(name, type, none);
	check(`${JSON.stringify(name.slice(0, 40))} → ${key}`, got === key && INFO_IMAGE_KEY.test(got), got); // prettier-ignore
}
check(
	'a taken key is numbered past',
	infoShotKeyFor('shot.png', 'png', new Set(['shot.png', 'shot-2.png'])) === 'shot-3.png',
);
const longTaken = infoShotKeyFor(
	`${'b'.repeat(80)}.png`,
	'png',
	new Set([`${'b'.repeat(63)}.png`]),
);
check(
	'…within the length a key takes',
	longTaken === `${'b'.repeat(61)}-2.png` && INFO_IMAGE_KEY.test(longTaken),
	longTaken,
);
check('the same stem under another type is its own key', infoShotKeyFor('shot.png', 'jpg', new Set(['shot.png'])) === 'shot.jpg'); // prettier-ignore
check(
	'a stem is never empty',
	infoShotStem('---') === 'image' && infoShotStem('auto-') === 'image',
);

// ── 4. storage ──────────────────────────────────────────────────────────────────────────────────
console.log('4. an upload is stored and listed');
const CLIENT = 'invisible_wall';
const PROJECT = 'info_shots';
const folder = `${SUB.infoShots(CLIENT, PROJECT)}/`;
const indexKey = infoShotsIndexKey(CLIENT, PROJECT);
const upload = (name: string, bytes: Uint8Array, project = PROJECT) =>
	addInfoShot({ clientKey: CLIENT, projectKey: project, name, bytes });

check('the folder is <client>/<project>/info-shots/', folder === 'invisible_wall/info_shots/info-shots/'); // prettier-ignore
check('a project with no folder lists nothing', same(await listInfoShots(CLIENT, PROJECT), []));
check('…and wrote nothing to say so', under(folder).length === 0);

const shotA = await bytesOf(flat(1280, 720).webp({ quality: 60 }));
const shotB = await bytesOf(flat(600, 800).png());
const first = await upload('Free Spins.png', shotA);
check('the key takes the detected type, not the name\'s', first.key === 'free-spins.webp', first.key); // prettier-ignore
check(
	'the bytes land under the key with their own content type',
	same([...(bucket.get(`${folder}free-spins.webp`)?.body ?? [])], [...shotA]) &&
		bucket.get(`${folder}free-spins.webp`)?.contentType === 'image/webp',
);
check(
	'the index is { version: 1, shots: { [key]: { w, h, bytes, source } } }',
	same(JSON.parse(text(indexKey)), {
		version: 1,
		shots: { 'free-spins.webp': { w: 1280, h: 720, bytes: shotA.length, source: 'upload' } },
	}),
	text(indexKey),
);
const second = await upload('free spins.PNG', shotB);
const third = await upload('Free-Spins.webp', shotA);
check(
	'the same name again is a new key',
	second.key === 'free-spins.png' && third.key === 'free-spins-2.webp',
	[second.key, third.key],
);
check(
	'the list is every image, by key',
	same(
		third.shots.map((s) => [s.key, s.w, s.h, s.source]),
		[
			['free-spins-2.webp', 1280, 720, 'upload'],
			['free-spins.png', 600, 800, 'upload'],
			['free-spins.webp', 1280, 720, 'upload'],
		],
	),
	third.shots,
);
check(
	'an image reads back as it was stored, and nothing else is addressable',
	(await readInfoShot(CLIENT, PROJECT, 'free-spins.png'))?.contentType === 'image/png' &&
		(await readInfoShot(CLIENT, PROJECT, 'index.json')) === null &&
		(await readInfoShot(CLIENT, PROJECT, '../config/config.json')) === null &&
		(await readInfoShot(CLIENT, PROJECT, 'nope.png')) === null,
);
let pathRefused = false;
try {
	infoShotKey(CLIENT, PROJECT, '../config/config.json');
} catch {
	pathRefused = true;
}
check('the path builder refuses a key that is not a bare image name', pathRefused);

const before = under(folder).join();
check('a refused upload', (await refusalOf(() => upload('big.png', tooWide))) === 'too_wide');
check('…leaves the folder as it was', under(folder).join() === before);

// A file an earlier failed delete left under a key the index no longer lists is passed over.
bucket.set(`${folder}orphan.png`, { body: TINY.png, contentType: 'image/png', rev: ++revision });
const pastOrphan = await upload('orphan.png', TINY.png);
check('an upload does not overwrite a file the index does not list', pastOrphan.key === 'orphan-2.png', pastOrphan.key); // prettier-ignore
bucket.delete(`${folder}orphan.png`);
await removeInfoShot(CLIENT, PROJECT, 'orphan-2.png');

// Another writer adds an entry between this upload's read of the index and its write.
afterRead = {
	key: indexKey,
	run: () => {
		// Runs on the upload's first read (its count check); the next read is the CAS's own.
		afterRead = {
			key: indexKey,
			run: () => {
				const doc = JSON.parse(text(indexKey));
				doc.shots['theirs.png'] = { w: 3, h: 2, bytes: 94, source: 'upload' };
				write(indexKey, ascii(JSON.stringify(doc)), 'application/json', undefined);
			},
		};
	},
};
const raced = await upload('mine.png', TINY.png);
check(
	"an index write that loses its race re-reads: both writers' entries are kept",
	raced.shots.some((s) => s.key === 'mine.png') && raced.shots.some((s) => s.key === 'theirs.png'),
	raced.shots.map((s) => s.key),
);
await updateInfoShots(CLIENT, PROJECT, (shots) => {
	delete shots['theirs.png'];
	delete shots['mine.png'];
});
bucket.delete(`${folder}mine.png`);

// A corrupt index is replaced (If-Match on what is stored), not refused for good.
const CORRUPT = 'info_corrupt';
bucket.set(infoShotsIndexKey(CLIENT, CORRUPT), {
	body: ascii('{ not json'),
	contentType: 'application/json',
	rev: ++revision,
});
/** Run with the server log caught: what an unreadable index is reported as. */
const logged = async <T>(run: () => Promise<T>): Promise<{ value: T; log: string }> => {
	const realError = console.error;
	let log = '';
	console.error = (...args: unknown[]) => void (log += `${args.join(' ')}\n`);
	try {
		return { value: await run(), log };
	} finally {
		console.error = realError;
	}
};
const corruptRead = await logged(() => loadInfoShots(CLIENT, CORRUPT));
check(
	'a corrupt index reads as empty, and the log says so',
	same(corruptRead.value.doc.shots, {}) && /does not parse/.test(corruptRead.log),
	corruptRead.log,
);
const afterCorrupt = (await logged(() => upload('a.png', TINY.png, CORRUPT))).value;
check('…and the next upload replaces it', same(afterCorrupt.shots.map((s) => s.key), ['a.png'])); // prettier-ignore

// What the folder still holds is carried over: replacing the index drops no image.
const REBUILT = 'info_rebuilt';
const rebuiltFolder = `${SUB.infoShots(CLIENT, REBUILT)}/`;
const keptKey = (await upload('kept one.png', shotB, REBUILT)).key;
const wide = await bytesOf(flat(1280, 720).webp({ quality: 60 }));
bucket.set(`${rebuiltFolder}auto-wild.webp`, { body: wide, contentType: 'image/webp', rev: ++revision }); // prettier-ignore
await updateInfoShots(CLIENT, REBUILT, (shots) => {
	shots['auto-wild.webp'] = { w: 1280, h: 720, bytes: wide.length, source: 'capture', block: 'wild', scenario: 'lines', screen: 'wild', capturedAt: '2026-12-07T10:00:00.000Z', basis: 'b1' }; // prettier-ignore
});
// Not images, and a capture's staging: none of them is an entry.
for (const name of ['notes.txt', 'captures/dp_1/shot.webp']) {
	bucket.set(`${rebuiltFolder}${name}`, { body: wide, contentType: 'x', rev: ++revision });
}
bucket.set(`${rebuiltFolder}broken.png`, { body: ascii('not a png'), contentType: 'image/png', rev: ++revision }); // prettier-ignore
const TRUNCATED = '{"version":1,"shots":{"kept-one.png":{"w":600';
bucket.set(infoShotsIndexKey(CLIENT, REBUILT), {
	body: ascii(TRUNCATED),
	contentType: 'application/json',
	rev: ++revision,
});
const rebuilt = await logged(() => upload('new.png', TINY.png, REBUILT));
check(
	'an upload over a corrupt index keeps every image the folder holds, sized from its own bytes',
	same(
		rebuilt.value.shots.map((s) => [s.key, s.w, s.h, s.bytes, s.source]),
		[
			['auto-wild.webp', 1280, 720, wide.length, 'capture'],
			[keptKey, 600, 800, shotB.length, 'upload'],
			['new.png', 3, 2, TINY.png.length, 'upload'],
		],
	),
	rebuilt.value.shots,
);
check(
	'the text that did not parse is kept beside it, and the log names both',
	text(`${rebuiltFolder}index.corrupt.json`) === TRUNCATED &&
		/rebuilt from the folder with 3 image/.test(rebuilt.log) &&
		JSON.parse(text(infoShotsIndexKey(CLIENT, REBUILT))).version === 1,
	rebuilt.log,
);
check(
	'the kept text is not an image: it is not listed, and not addressable as one',
	!(await listInfoShots(CLIENT, REBUILT)).some((s) => s.key.includes('corrupt')) &&
		(await readInfoShot(CLIENT, REBUILT, 'index.corrupt.json')) === null,
);
check(
	'a rebuilt capture no longer names a rule (only the index knew it), and the next one of its rule replaces it',
	same(featureShotsFromIndex((await loadInfoShots(CLIENT, REBUILT)).doc.shots), {}),
);

// A recording that fails takes the file back — unless the index turns out to list it.
const ROLLBACK = 'info_rollback';
const rollbackIndex = infoShotsIndexKey(CLIENT, ROLLBACK);
const fails = async (run: () => Promise<unknown>) =>
	run().then(
		() => false,
		() => true,
	);
failWrite = (key) => (key === rollbackIndex ? 'refused' : null);
const refusedUpload = await fails(() => upload('refused.png', TINY.png, ROLLBACK));
failWrite = null;
check(
	'the index write is refused: the upload fails and leaves no file',
	refusedUpload && under(`${SUB.infoShots(CLIENT, ROLLBACK)}/`).length === 0,
	under(`${SUB.infoShots(CLIENT, ROLLBACK)}/`),
);
failWrite = (key) => (key === rollbackIndex ? 'answer lost' : null);
const lostAnswer = await fails(() => upload('landed.png', TINY.png, ROLLBACK));
failWrite = null;
check(
	'the index write landed and its answer was lost: the file the index now lists is not deleted',
	lostAnswer &&
		bucket.has(`${SUB.infoShots(CLIENT, ROLLBACK)}/landed.png`) &&
		same(
			(await listInfoShots(CLIENT, ROLLBACK)).map((s) => s.key),
			['landed.png'],
		),
	under(`${SUB.infoShots(CLIENT, ROLLBACK)}/`),
);
// An index a newer build wrote: unknown fields are dropped, an unknown source claims nothing.
bucket.set(infoShotsIndexKey(CLIENT, CORRUPT), {
	body: ascii(
		JSON.stringify({
			version: 2,
			later: true,
			shots: {
				'a.png': { w: 3, h: 2, bytes: 94, source: 'generated', mood: 'x' },
				'auto-wild.webp': { w: 8, h: 4, bytes: 10, source: 'capture', block: 'wild', scenario: 'lines', screen: 'wild-win', capturedAt: '2026-12-07T10:00:00Z', basis: 'abc' }, // prettier-ignore
				'../x.png': { w: 1, h: 1, bytes: 1, source: 'upload' },
				'nosize.png': { bytes: 1, source: 'upload' },
			},
		}),
	),
	contentType: 'application/json',
	rev: ++revision,
});
check(
	"a stored index is read by the fields this build knows, a capture's kept",
	same((await loadInfoShots(CLIENT, CORRUPT)).doc, {
		version: 1,
		shots: {
			'a.png': { w: 3, h: 2, bytes: 94, source: 'upload' },
			'auto-wild.webp': { w: 8, h: 4, bytes: 10, source: 'capture', block: 'wild', scenario: 'lines', screen: 'wild-win', capturedAt: '2026-12-07T10:00:00Z', basis: 'abc' }, // prettier-ignore
		},
	}),
	(await loadInfoShots(CLIENT, CORRUPT)).doc,
);

const FULL = 'info_full';
for (let i = 0; i < INFO_IMAGE_MAX_COUNT; i++) await upload(`shot ${i}.png`, TINY.png, FULL);
check(`${INFO_IMAGE_MAX_COUNT} images are taken`, (await listInfoShots(CLIENT, FULL)).length === INFO_IMAGE_MAX_COUNT); // prettier-ignore
const fullBefore = under(`${SUB.infoShots(CLIENT, FULL)}/`).length;
check('one more is refused', (await refusalOf(() => upload('extra.png', TINY.png, FULL))) === 'too_many'); // prettier-ignore
check('…and leaves no file', under(`${SUB.infoShots(CLIENT, FULL)}/`).length === fullBefore);
// The limit holds against what another upload saved meanwhile, not what this one first read.
await removeInfoShot(CLIENT, FULL, 'shot-0.png');
afterRead = {
	key: infoShotsIndexKey(CLIENT, FULL),
	run: () => {
		const doc = JSON.parse(text(infoShotsIndexKey(CLIENT, FULL)));
		doc.shots['theirs.png'] = { w: 3, h: 2, bytes: 94, source: 'upload' };
		write(infoShotsIndexKey(CLIENT, FULL), ascii(JSON.stringify(doc)), 'application/json', undefined); // prettier-ignore
	},
};
check(
	'the last free place taken by another upload meanwhile: refused, and the file removed again',
	(await refusalOf(() => upload('late.png', TINY.png, FULL))) === 'too_many' &&
		!bucket.has(`${SUB.infoShots(CLIENT, FULL)}/late.png`),
);

// ── 5. delete ───────────────────────────────────────────────────────────────────────────────────
console.log('5. an image a shown rule uses cannot be deleted');
const base = normalizeGameConfigDoc(bookOfThermopylaePreset()) as GameConfigDoc;
const saveConfig = (info: unknown, project = PROJECT) =>
	bucket.set(gameConfigDocKey(CLIENT, project), {
		body: ascii(JSON.stringify(info === undefined ? base : { ...base, info })),
		contentType: 'application/json',
		rev: ++revision,
	});
const image = (key: string) => ({ kind: 'image', key });
saveConfig({
	sections: {
		rules: {
			blocks: {
				wild: { picture: image('free-spins.webp') },
				scatter: { hidden: true, picture: image('free-spins.png') },
			},
			custom: [{ id: 'custom-1', heading: 'BONUS', body: 'Play it.', picture: image('lost.png') }],
		},
	},
});
const saved = normalizeGameConfigDoc(JSON.parse(text(gameConfigDocKey(CLIENT, PROJECT))));
check(
	"the saved game info shows the wild's image and the author rule's, not the hidden rule's",
	same(gameInfoImageRefs(saved), ['free-spins.webp', 'lost.png']),
	gameInfoImageRefs(saved),
);
let inUseMessage = '';
try {
	await removeInfoShot(CLIENT, PROJECT, 'free-spins.webp');
} catch (e) {
	if (e instanceof InfoShotRefusal && e.code === 'in_use') inUseMessage = e.message;
}
check('deleting the wild\'s image is refused, with the reason', inUseMessage.includes('free-spins.webp') && inUseMessage.includes('rule'), inUseMessage); // prettier-ignore
check('…and it is still there', bucket.has(`${folder}free-spins.webp`) && 'free-spins.webp' in JSON.parse(text(indexKey)).shots); // prettier-ignore
const afterDelete = await removeInfoShot(CLIENT, PROJECT, 'free-spins-2.webp');
check(
	'an image no rule uses is deleted: its file and its index entry',
	!bucket.has(`${folder}free-spins-2.webp`) && !afterDelete.some((s) => s.key === 'free-spins-2.webp'), // prettier-ignore
);
check('deleting it again is "no such image"', (await refusalOf(() => removeInfoShot(CLIENT, PROJECT, 'free-spins-2.webp'))) === 'unknown_image'); // prettier-ignore
check('a key that is not an image name is "no such image"', (await refusalOf(() => removeInfoShot(CLIENT, PROJECT, '../config/config.json'))) === 'unknown_image'); // prettier-ignore
check('…and the config it named is untouched', bucket.has(gameConfigDocKey(CLIENT, PROJECT)));

// ── 6. the export ───────────────────────────────────────────────────────────────────────────────
console.log('6. only the images shown rules name ship');
const deploy = `${SUB.deploy(CLIENT, PROJECT)}/info-shots/`;
let warned = '';
const realWarn = console.warn;
console.warn = (...args: unknown[]) => void (warned += args.join(' '));
let exported: Awaited<ReturnType<typeof exportInfoShots>>;
try {
	exported = await exportInfoShots(CLIENT, PROJECT);
} finally {
	console.warn = realWarn;
}
check(
	'the result is the shown images the project has, with their sizes; the lost one is reported',
	same(exported, { shots: { 'free-spins.webp': { w: 1280, h: 720 } }, missing: ['lost.png'] }),
	exported,
);
check('…and said in the log', warned.includes('lost.png'));
check(
	'deploy/info-shots/ holds that image and index.json, nothing else',
	same(under(deploy), [`${deploy}free-spins.webp`, `${deploy}index.json`]),
	under(deploy),
);
check(
	'the shipped file is the uploaded bytes, served as its type',
	same([...(bucket.get(`${deploy}free-spins.webp`)?.body ?? [])], [...shotA]) &&
		bucket.get(`${deploy}free-spins.webp`)?.contentType === 'image/webp',
);
check(
	'index.json is { [key]: { w, h } }, and the game reads it as that',
	same(JSON.parse(text(`${deploy}index.json`)), { 'free-spins.webp': { w: 1280, h: 720 } }) &&
		same(normalizeInfoShotsIndex(JSON.parse(text(`${deploy}index.json`))), exported.shots),
	text(`${deploy}index.json`),
);
check('the hidden rule\'s image and the unused upload stay in the project', bucket.has(`${folder}free-spins.png`)); // prettier-ignore

saveConfig({
	sections: {
		rules: {
			blocks: {
				scatter: { picture: image('free-spins.png') },
				wild: { picture: image('free-spins.webp') },
			},
		},
	},
});
const two = await exportInfoShots(CLIENT, PROJECT);
check(
	'two shown images ship, in the order the page shows them',
	same(Object.keys(two.shots), gameInfoImageRefs(normalizeGameConfigDoc(JSON.parse(text(gameConfigDocKey(CLIENT, PROJECT)))))) && // prettier-ignore
		Object.keys(two.shots).length === 2 &&
		two.missing.length === 0,
	two,
);

// A file the index lists but R2 lost: left out, not thrown over.
bucket.delete(`${folder}free-spins.png`);
console.warn = () => {};
let lostFile: Awaited<ReturnType<typeof exportInfoShots>>;
try {
	lostFile = await exportInfoShots(CLIENT, PROJECT);
} finally {
	console.warn = realWarn;
}
check(
	'a listed image whose file is gone ships nothing of it, and its earlier copy is pruned',
	same(lostFile, { shots: { 'free-spins.webp': { w: 1280, h: 720 } }, missing: ['free-spins.png'] }) && // prettier-ignore
		same(under(deploy), [`${deploy}free-spins.webp`, `${deploy}index.json`]),
	[lostFile, under(deploy)],
);

// Every shown image missing: no index is written at all.
saveConfig({ sections: { rules: { blocks: { wild: { picture: image('lost.png') } } } } });
console.warn = () => {};
let allLost: Awaited<ReturnType<typeof exportInfoShots>>;
try {
	allLost = await exportInfoShots(CLIENT, PROJECT);
} finally {
	console.warn = realWarn;
}
check(
	'when every shown image is missing nothing is written, not an empty index',
	same(allLost, { shots: {}, missing: ['lost.png'] }) && under(deploy).length === 0,
	[allLost, under(deploy)],
);

saveConfig({ sections: { rules: { blocks: { wild: { picture: image('free-spins.webp') } } } } });
await exportInfoShots(CLIENT, PROJECT);
check('(an image ships again)', under(deploy).length === 2);
saveConfig({ sections: { rules: { blocks: { wild: { picture: { kind: 'symbol', id: 'W' } } } } } });
const emptyResult = EXPORTERS.find((e) => e.id === 'infoShots')?.emptyResult;
check(
	"with no image picture the export is the registry's emptyResult",
	same(await exportInfoShots(CLIENT, PROJECT), emptyResult) && same(emptyResult, { shots: {}, missing: [] }), // prettier-ignore
);
check('…and the earlier export is pruned: no index, no folder', under(deploy).length === 0, under(deploy)); // prettier-ignore

// A project that never had an image: nothing is read into being.
const PLAIN = 'info_plain';
saveConfig(undefined, PLAIN);
const plainBefore = [...bucket.keys()].sort().join();
check('a game with no info block exports nothing', same(await exportInfoShots(CLIENT, PLAIN), emptyResult)); // prettier-ignore
check('…and writes nothing anywhere', [...bucket.keys()].sort().join() === plainBefore);
const NEVER = 'info_never';
const neverBefore = [...bucket.keys()].sort().join();
check('a project with no config at all exports nothing', same(await exportInfoShots(CLIENT, NEVER), emptyResult)); // prettier-ignore
check('…and writes nothing anywhere', [...bucket.keys()].sort().join() === neverBefore);

// ── 7. the published snapshot ───────────────────────────────────────────────────────────────────
console.log('7. a published version keeps the shipped images');
check("'info-shots' is a generated subtree (the pull mirrors it)", GENERATED_SUBTREES.includes('info-shots')); // prettier-ignore
const rels = [
	'info-shots/free-spins.webp',
	'info-shots/index.json',
	'editor-art/S_Coins/S_Coins.json',
	'sprites/unused/unused.png',
];
const kept = await versionFiles(
	rels,
	{ doc: { scenes: [] }, infoShots: { 'free-spins.webp': { w: 1280, h: 720 } } },
	async () => null,
);
check(
	'the snapshot filter keeps the image and its index, and still drops a raw tool folder',
	kept.includes('info-shots/free-spins.webp') &&
		kept.includes('info-shots/index.json') &&
		!kept.includes('sprites/unused/unused.png'),
	kept,
);

// ── 8. captured feature shots ───────────────────────────────────────────────────────────────────
console.log("8. a captured feature shot ships as its rule's default picture");
const AUTO = 'info_auto';
const autoFolder = `${SUB.infoShots(CLIENT, AUTO)}/`;
const autoDeploy = `${SUB.deploy(CLIENT, AUTO)}/info-shots/`;
/** A capture as the pipeline stores one: the file, then its index entry. */
const capture = async (block: string, capturedAt: string, key = infoShotAutoKey(block)) => {
	bucket.set(`${autoFolder}${key}`, { body: shotA, contentType: 'image/webp', rev: ++revision });
	await updateInfoShots(CLIENT, AUTO, (shots) => {
		shots[key] = { w: 1280, h: 720, bytes: shotA.length, source: 'capture', block, scenario: 'lines', screen: block, capturedAt, basis: 'b1' }; // prettier-ignore
	});
	return key;
};
const WILD = await capture('wild', '2026-12-07T10:00:00.000Z');
const WILD_OLD = await capture('wild', '2026-12-01T10:00:00.000Z', 'auto-wild-old.webp');
const AWARD = await capture('freeSpins.award', '2026-12-07T10:00:00.000Z');
const GHOST = await capture('holdAndWin.gone', '2026-12-07T10:00:00.000Z');
const OWN = (await upload('own.png', shotB, AUTO)).key;
// An upload's entry never makes a default, whatever it carries.
await updateInfoShots(CLIENT, AUTO, (shots) => {
	shots[OWN].block = 'scatter';
});
const projectShots = async () => featureShotsFromIndex((await loadInfoShots(CLIENT, AUTO)).doc.shots); // prettier-ignore
check(
	"the project's shots: the newest capture of each rule, never an upload",
	same(await projectShots(), { 'freeSpins.award': AWARD, 'holdAndWin.gone': GHOST, wild: WILD }),
	await projectShots(),
);
const SHOT_SIZE = { w: 1280, h: 720 };
const autoIndex = () => JSON.parse(text(`${autoDeploy}index.json`));
const savedAuto = () => normalizeGameConfigDoc(JSON.parse(text(gameConfigDocKey(CLIENT, AUTO)))) as GameConfigDoc; // prettier-ignore
/** The rules page as resolved with one map of shots: every block's id and picture. */
const picturesWith = (featureShots: Record<string, string>) =>
	resolveGameInfo(savedAuto(), { ...HARVEST_INFO_CTX, featureShots })
		.sections.flatMap((s) => s.blocks)
		.map((b) => [b.id, b.picture ?? null]);
/** The game reads the shipped index; the launcher the project's. Both must draw the same pages. */
const gameAgrees = async () =>
	same(
		picturesWith(featureShotsFromIndex(normalizeInfoShotsIndex(autoIndex()))),
		picturesWith(await projectShots()),
	);

saveConfig(undefined, AUTO);
const defaults = await exportInfoShots(CLIENT, AUTO);
check(
	'a game with no info block ships the shots its shown rules default to, each with its rule',
	same(defaults, { shots: { [WILD]: { ...SHOT_SIZE, block: 'wild' }, [AWARD]: { ...SHOT_SIZE, block: 'freeSpins.award' } }, missing: [] }), // prettier-ignore
	defaults,
);
check(
	'…the files and the index, nothing else: not an older capture, one for a rule the game lacks, or an unused upload',
	same(under(autoDeploy), [`${autoDeploy}${AWARD}`, `${autoDeploy}${WILD}`, `${autoDeploy}index.json`]) && same(autoIndex(), defaults.shots), // prettier-ignore
	under(autoDeploy),
);
check(
	'the game derives the same shots from the shipped index, and draws the same pictures',
	same(featureShotsFromIndex(normalizeInfoShotsIndex(autoIndex())), { 'freeSpins.award': AWARD, wild: WILD }) && // prettier-ignore
		(await gameAgrees()) &&
		same(picturesWith(featureShotsFromIndex(normalizeInfoShotsIndex(autoIndex()))).filter(([, p]) => (p as { kind?: string } | null)?.kind === 'image').map(([id]) => id), ['wild', 'freeSpins.award']), // prettier-ignore
);

saveConfig({ sections: { rules: { blocks: { wild: { picture: { kind: 'none' } }, scatter: { picture: image(OWN) } } } } }, AUTO); // prettier-ignore
const overridden = await exportInfoShots(CLIENT, AUTO);
check(
	"a rule the author gave no picture ships no shot; an upload's entry is { w, h } as before",
	same(overridden, { shots: { [OWN]: { w: 600, h: 800 }, [AWARD]: { ...SHOT_SIZE, block: 'freeSpins.award' } }, missing: [] }) && // prettier-ignore
		same(Object.keys(autoIndex()[OWN]), ['w', 'h']) &&
		!bucket.has(`${autoDeploy}${WILD}`) &&
		(await gameAgrees()),
	overridden,
);

saveConfig({ sections: { rules: { blocks: { wild: { picture: { kind: 'none' } }, scatter: { picture: image(WILD) } } } } }, AUTO); // prettier-ignore
const byHand = await exportInfoShots(CLIENT, AUTO);
check(
	'a shot picked by hand for another rule ships once, and the game still draws what the launcher does',
	same(Object.keys(byHand.shots), [WILD, AWARD]) && byHand.shots[WILD].block === 'wild' && (await gameAgrees()) && same(picturesWith(featureShotsFromIndex(normalizeInfoShotsIndex(autoIndex()))).filter(([id]) => id === 'wild' || id === 'scatter'), [['wild', null], ['scatter', image(WILD)]]), // prettier-ignore
	byHand,
);

saveConfig({ sections: { rules: { blocks: { wild: { hidden: true } } } } }, AUTO);
check("a hidden rule's shot does not ship", same(Object.keys((await exportInfoShots(CLIENT, AUTO)).shots), [AWARD]) && (await gameAgrees())); // prettier-ignore

// A captured file R2 lost: reported, its rule falls back to its symbol in the game.
saveConfig(undefined, AUTO);
bucket.delete(`${autoFolder}${AWARD}`);
console.warn = () => {};
let lostShot: Awaited<ReturnType<typeof exportInfoShots>>;
try {
	lostShot = await exportInfoShots(CLIENT, AUTO);
} finally {
	console.warn = realWarn;
}
check(
	'a captured shot whose file is gone is reported and left out of the index',
	same(lostShot, { shots: { [WILD]: { ...SHOT_SIZE, block: 'wild' } }, missing: [AWARD] }) &&
		same(featureShotsFromIndex(normalizeInfoShotsIndex(autoIndex())), { wild: WILD }),
	lostShot,
);
bucket.set(`${autoFolder}${AWARD}`, { body: shotA, contentType: 'image/webp', rev: ++revision });

// Delete: a default a shown rule draws keeps its file.
let defaultMessage = '';
try {
	await removeInfoShot(CLIENT, AUTO, WILD);
} catch (e) {
	if (e instanceof InfoShotRefusal && e.code === 'in_use') defaultMessage = e.message;
}
check(
	'deleting a captured shot a shown rule defaults to is refused, saying how to free it',
	defaultMessage.includes(WILD) && defaultMessage.includes('by default') && defaultMessage.includes('Use captured pictures') && bucket.has(`${autoFolder}${WILD}`), // prettier-ignore
	defaultMessage,
);
check('…an older capture of the same rule is not held', (await refusalOf(() => removeInfoShot(CLIENT, AUTO, WILD_OLD))) === 'ok' && !bucket.has(`${autoFolder}${WILD_OLD}`)); // prettier-ignore
check('…nor one for a rule the game does not have', (await refusalOf(() => removeInfoShot(CLIENT, AUTO, GHOST))) === 'ok'); // prettier-ignore
check('…nor the upload (its entry names a rule, but an upload is no default)', (await refusalOf(() => removeInfoShot(CLIENT, AUTO, OWN))) === 'ok'); // prettier-ignore

saveConfig({ autoShots: false }, AUTO);
check(
	'with "Use captured pictures" off nothing ships: the registry\'s emptyResult, and the earlier export is pruned',
	same(await exportInfoShots(CLIENT, AUTO), emptyResult) && under(autoDeploy).length === 0,
	under(autoDeploy),
);
check('…and its shots can be deleted', (await refusalOf(() => removeInfoShot(CLIENT, AUTO, AWARD))) === 'ok'); // prettier-ignore
saveConfig({ sections: { rules: { blocks: { wild: { picture: { kind: 'symbol', id: 'S' } } } } } }, AUTO); // prettier-ignore
check('a rule given another picture frees its shot too', (await refusalOf(() => removeInfoShot(CLIENT, AUTO, WILD))) === 'ok' && same((await loadInfoShots(CLIENT, AUTO)).doc.shots, {})); // prettier-ignore

// ── 9. what a camera wrote about a photo ────────────────────────────────────────────────────────
console.log('9. an uploaded photo is stored without what its camera wrote about it');
{
	const photo = (orientation?: number) =>
		bytesOf(
			sharp({
				create: {
					width: 40,
					height: 24,
					channels: 3,
					noise: { type: 'gaussian', mean: 128, sigma: 40 },
				},
			})
				.jpeg({ quality: 90 })
				.withExif({
					IFD0: { Copyright: 'Fixture Owner', Make: 'PhoneCo', ImageDescription: 'at home' },
					IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '51/1 30/1 0/1' },
				})
				.withMetadata(orientation ? { orientation } : {}),
		);
	const has = (bytes: Uint8Array, word: string) => Buffer.from(bytes).includes(word);
	const pixels = async (bytes: Uint8Array) => [...(await sharp(bytes).raw().toBuffer())];
	const upright = await photo();
	const stripped = stripImageMetadata(upright);
	const meta = await sharp(stripped).metadata();
	check(
		'the fixture photo carries an owner, a camera and a GPS position',
		has(upright, 'Fixture Owner') && has(upright, 'PhoneCo') && has(upright, 'Exif'),
	);
	check(
		'stripped, it carries none of them: no EXIF at all',
		!has(stripped, 'Fixture Owner') &&
			!has(stripped, 'PhoneCo') &&
			!has(stripped, 'Exif') &&
			meta.exif === undefined,
		meta,
	);
	const scan = (bytes: Uint8Array) => {
		const at = Buffer.from(bytes).indexOf(Buffer.from([0xff, 0xda]));
		return Buffer.from(bytes.subarray(at)).toString('base64');
	};
	check(
		"nothing is re-encoded: the scan is byte for byte the upload's, and it decodes to the same pixels",
		stripped.length < upright.length &&
			scan(stripped) === scan(upright) &&
			same(await pixels(stripped), await pixels(upright)),
		[upright.length, stripped.length],
	);
	check(
		'it still passes the byte-sniffed checks, at the same size',
		same(checkInfoShot(stripped), checkInfoShot(upright)) && checkInfoShot(stripped).type === 'jpg',
		checkInfoShot(stripped),
	);

	const turned = await photo(6);
	const turnedOut = stripImageMetadata(turned);
	const turnedMeta = await sharp(turnedOut).metadata();
	check(
		'a photo held sideways keeps how it is turned, and nothing else',
		turnedMeta.orientation === 6 &&
			!has(turnedOut, 'Fixture Owner') &&
			!has(turnedOut, 'PhoneCo') &&
			same(checkInfoShot(turnedOut), { ...checkInfoShot(turned) }) &&
			checkInfoShot(turnedOut).w === 24 &&
			checkInfoShot(turnedOut).h === 40,
		[turnedMeta.orientation, checkInfoShot(turnedOut)],
	);
	check(
		'…and shows the same picture once turned',
		same(
			await pixels(await bytesOf(sharp(turnedOut).rotate())),
			await pixels(await bytesOf(sharp(turned).rotate())),
		),
	);
	check(
		'stripping twice changes nothing more',
		same([...stripImageMetadata(turnedOut)], [...turnedOut]) &&
			stripImageMetadata(stripped) === stripped,
	);

	// A comment and an XMP packet are dropped the same way; the colour profile is not.
	const segment = (marker: number, body: string) =>
		Uint8Array.from([0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 0xff, ...Buffer.from(body, 'latin1')]); // prettier-ignore
	const withExtras = new Uint8Array(
		Buffer.concat([
			TINY.jpg.subarray(0, 2),
			segment(0xfe, 'shot on my phone'),
			segment(0xe1, 'http://ns.adobe.com/xap/1.0/\0<x:xmpmeta author="me"/>'),
			segment(0xed, 'Photoshop 3.0\0caption'),
			segment(0xe2, 'ICC_PROFILE\0\x01\x01profile-bytes'),
			TINY.jpg.subarray(2),
		]),
	);
	const extrasOut = stripImageMetadata(withExtras);
	check(
		'a comment, an XMP packet and an IPTC block go; the colour profile stays',
		!has(extrasOut, 'shot on my phone') &&
			!has(extrasOut, 'xmpmeta') &&
			!has(extrasOut, 'caption') &&
			has(extrasOut, 'profile-bytes') &&
			same(readImageHeader(extrasOut), readImageHeader(TINY.jpg)),
		extrasOut.length,
	);
	check(
		'a JPEG with nothing to drop, a PNG and a WebP come back as they were',
		stripImageMetadata(TINY.jpg) === TINY.jpg &&
			stripImageMetadata(TINY.png) === TINY.png &&
			stripImageMetadata(TINY.webpExtended) === TINY.webpExtended,
	);
	const cut = upright.subarray(0, 40);
	check(
		'a JPEG cut short is left to the checks to refuse, not guessed at',
		stripImageMetadata(cut) === cut && stripImageMetadata(new Uint8Array()).length === 0,
	);

	const EXIF = 'info_exif';
	const stored = await upload('holiday.jpg', turned, EXIF);
	const storedBytes = bucket.get(`${SUB.infoShots(CLIENT, EXIF)}/${stored.key}`)!.body;
	check(
		'an upload is stored stripped, and listed at the size of what is stored',
		!has(storedBytes, 'Fixture Owner') &&
			same([...storedBytes], [...turnedOut]) &&
			same(
				stored.shots.map((s) => [s.key, s.w, s.h, s.bytes]),
				[['holiday.jpg', 24, 40, turnedOut.length]],
			),
		stored.shots,
	);
}

// ── 10. a picture that is not the one the index describes ───────────────────────────────────────
console.log('10. the export ships a picture at the size of the bytes it copied');
{
	const SIZED = 'info_sized';
	const sizedFolder = `${SUB.infoShots(CLIENT, SIZED)}/`;
	const sizedDeploy = `${SUB.deploy(CLIENT, SIZED)}/info-shots/`;
	const KEY = infoShotAutoKey('wild');
	const small = await bytesOf(flat(1280, 720).webp({ quality: 60 }));
	const large = await bytesOf(flat(1600, 900).webp({ quality: 60 }));
	const other = await bytesOf(flat(800, 450).webp({ quality: 60 }));
	saveConfig(undefined, SIZED);
	bucket.set(`${sizedFolder}${KEY}`, { body: small, contentType: 'image/webp', rev: ++revision });
	await updateInfoShots(CLIENT, SIZED, (shots) => {
		shots[KEY] = { w: 1280, h: 720, bytes: small.length, source: 'capture', block: 'wild', scenario: 'lines', screen: 'wild', capturedAt: '2026-12-07T10:00:00.000Z', basis: 'b1' }; // prettier-ignore
	});
	check(
		"a file the index describes ships at the index's size",
		same((await exportInfoShots(CLIENT, SIZED)).shots[KEY], { w: 1280, h: 720, block: 'wild' }),
	);
	// A capture has put its new file and not yet written the entry.
	bucket.set(`${sizedFolder}${KEY}`, { body: large, contentType: 'image/webp', rev: ++revision });
	const mid = await exportInfoShots(CLIENT, SIZED);
	check(
		'a file replaced ahead of its entry ships at the size its own bytes have',
		same(mid.shots[KEY], { w: 1600, h: 900, block: 'wild' }) &&
			same([...bucket.get(`${sizedDeploy}${KEY}`)!.body], [...large]) &&
			same(JSON.parse(text(`${sizedDeploy}index.json`))[KEY], { w: 1600, h: 900, block: 'wild' }),
		mid.shots,
	);
	// Replaced between being sized and being copied.
	onCopy = (from) => {
		if (from !== `${sizedFolder}${KEY}`) return;
		onCopy = null;
		bucket.set(from, { body: other, contentType: 'image/webp', rev: ++revision });
	};
	const realWarn2 = console.warn;
	console.warn = () => {};
	let raced: Awaited<ReturnType<typeof exportInfoShots>>;
	try {
		raced = await exportInfoShots(CLIENT, SIZED);
	} finally {
		console.warn = realWarn2;
		onCopy = null;
	}
	check(
		"a file replaced under the copy is left out, not shipped under the other one's size",
		same(raced.missing, [KEY]) && !(KEY in raced.shots) && !bucket.has(`${sizedDeploy}${KEY}`),
		raced,
	);
	const settled = await exportInfoShots(CLIENT, SIZED);
	check(
		'the next export ships what is there by then',
		same(settled.shots[KEY], { w: 800, h: 450, block: 'wild' }) &&
			same([...bucket.get(`${sizedDeploy}${KEY}`)!.body], [...other]),
		settled.shots,
	);
}

console.log(
	failures ? `\n${failures} of ${checks} FAILED` : `\nall ${checks} game-info shots checks passed`,
);
process.exit(failures ? 1 : 0);
