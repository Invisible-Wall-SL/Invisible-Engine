/**
 * Contract check: a shared page's KTX2 twin is PADDED to whole 4×4 blocks, never floored or
 * resampled, and a page over the encoder's pixel cap ships at full size (revision 4).
 *   pnpm --filter launcher-api check:ktx2-padded-pages
 *
 * Runs the REAL `PageStore`, `exportRigBundle` and Basis encode over an in-memory R2, then
 * transcodes each twin with the runtime's own transcoder (Pixi's vendored `libktx`, to RGBA32: the
 * UASTC decode, which its ASTC transcode is bit for bit) and compares it with the page. Proves:
 *   1. an odd-sized page (1934×1613, the shape 22 of `test6`'s pages had) gets a 1936×1616 twin
 *      whose first 1934×1613 texels ARE the page's (premultiplied), the last column and row
 *      included, and whose padding repeats the edge texel; its sidecar records the content size;
 *   2. its sheet twin keeps every frame rect and declares the padded size; its rig `.ktx2.atlas`
 *      names the padded `size:` and keeps every region coord; an image on it is framed to the
 *      page's texels;
 *   3. a page over the encoder's ~12 Mpix cap (4096×2800, two bands) gets a twin at its full size
 *      whose texels match the page on both sides of the band seam;
 *   4. only a side over 4096 downscales (4400×600): its content is rescaled, then padded, and its
 *      atlas coords rescale onto the content.
 * The sizing arithmetic and the band join are `check:ktx2-alignment` (repo root).
 */
import { createHash } from 'node:crypto';
import { copyFileSync, mkdtempSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mock } from 'node:test';
import sharp from 'sharp';

process.env.KTX2_ENCODE = '1';

const bucket = new Map<string, { body: Uint8Array; etag: string }>();
const enc = new TextEncoder();
const dec = new TextDecoder();
function put(key: string, body: Uint8Array): string {
	const etag = `"${createHash('md5').update(body).digest('hex')}"`;
	bucket.set(key, { body, etag });
	return etag;
}
const server = (path: string): string => new URL(`../src/lib/server/${path}`, import.meta.url).href;
mock.module(server('r2.ts'), {
	namedExports: {
		putObjectText: async (key: string, text: string) => put(key, enc.encode(text)),
		putObjectBytes: async (key: string, body: Uint8Array) => put(key, body),
		getObjectBytes: async (key: string) => {
			const o = bucket.get(key);
			return o ? { body: o.body, contentType: 'image/webp', etag: o.etag } : null;
		},
		getObjectText: async (key: string) => {
			const o = bucket.get(key);
			return o ? dec.decode(o.body) : null;
		},
		headObject: async (key: string) => {
			const o = bucket.get(key);
			return o ? { etag: o.etag, size: o.body.length, lastModified: 0 } : null;
		},
		objectExists: async (key: string) => bucket.has(key),
		copyObject: async (src: string, dest: string) => {
			const o = bucket.get(src);
			if (!o) return false;
			put(dest, o.body);
			return true;
		},
		listAllObjects: async (prefix: string) =>
			[...bucket.keys()]
				.filter((k) => k.startsWith(prefix))
				.map((key) => ({ key, size: bucket.get(key)!.body.length, lastModified: 0, etag: '' })),
		deleteObject: async (key: string) => void bucket.delete(key),
		listObjects: async () => [],
	},
});

const { exportRigBundle } = await import('../src/lib/server/rig.ts');
const { PageStore, PAGE_REF_PREFIX } = await import('../src/lib/server/pageStore.ts');
const { fullKtx2Image, sheetOnPage } = await import('../src/lib/server/sheetOnPage.ts');
const { premultiplyRgba } = await import('../src/lib/server/ktx2Alpha.ts');

let checks = 0;
const ok = (label: string, condition: boolean, detail = ''): void => {
	if (!condition) {
		console.error(`\n  FAIL  ${label}${detail ? `\n        ${detail}` : ''}\n`);
		process.exit(1);
	}
	checks += 1;
	console.log(`  [ok] ${label}`);
};

/** The runtime's transcoder: an Emscripten UMD build, evaluated as the CommonJS module it is. */
interface KtxTexture {
	baseWidth: number;
	baseHeight: number;
	transcodeBasis(target: number, flags: number): number;
	getImageData(level: number, layer: number, face: number): Uint8Array;
	delete(): void;
}
interface Libktx {
	ktxTexture: new (bytes: Uint8Array) => KtxTexture;
	TranscodeTarget: { RGBA32: number };
	ErrorCode: { SUCCESS: number };
}
const KTX_DIR = new URL('../../../packages/pixi-svelte/src/lib/transcoders/ktx/', import.meta.url);
// Its package is `type: module`, so the `.js` would load as ESM: copy it out under `.cjs`.
const libktxCopy = join(mkdtempSync(join(tmpdir(), 'libktx-')), 'libktx.cjs');
copyFileSync(new URL('libktx.js', KTX_DIR), libktxCopy);
const LIBKTX = createRequire(import.meta.url)(libktxCopy) as (opts: {
	wasmBinary: Uint8Array;
}) => Promise<Libktx>;
const ktx = await LIBKTX({
	wasmBinary: readFileSync(new URL('libktx.wasm', KTX_DIR)),
});
function transcode(bytes: Uint8Array): { width: number; height: number; rgba: Uint8Array } {
	const texture = new ktx.ktxTexture(bytes);
	try {
		if (texture.transcodeBasis(ktx.TranscodeTarget.RGBA32, 0) !== ktx.ErrorCode.SUCCESS)
			throw new Error('transcode failed');
		return {
			width: texture.baseWidth,
			height: texture.baseHeight,
			rgba: new Uint8Array(texture.getImageData(0, 0, 0)),
		};
	} finally {
		texture.delete();
	}
}

/** Art with detail up to the right and bottom edges: a gradient, a checker, and a 1 px border in a
 *  colour found nowhere else, so a floored or resampled twin cannot match it. */
async function page(
	width: number,
	height: number,
): Promise<{ webp: Uint8Array; rgba: Uint8Array }> {
	const raw = new Uint8Array(width * height * 4);
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			const i = (y * width + x) * 4;
			const edge = x === width - 1 || y === height - 1;
			const checker = ((x >> 3) + (y >> 3)) & 1;
			raw[i] = edge ? 255 : (x * 255) / width;
			raw[i + 1] = edge ? 0 : checker ? 200 : 40;
			raw[i + 2] = edge ? 255 : (y * 255) / height;
			raw[i + 3] = edge ? 255 : x < width / 2 ? 255 : 128;
		}
	}
	const image = sharp(Buffer.from(raw), { raw: { width, height, channels: 4 } });
	const webp = new Uint8Array(await image.webp({ lossless: true }).toBuffer());
	const decoded = await sharp(Buffer.from(webp)).ensureAlpha().raw().toBuffer();
	const rgba = new Uint8Array(decoded);
	premultiplyRgba(rgba);
	return { webp, rgba };
}

/** The worst channel difference and PSNR of `twin`'s top-left `width`×`height` against `page`. */
function compare(
	twin: { width: number; rgba: Uint8Array },
	page: Uint8Array,
	width: number,
	height: number,
	rows: [number, number] = [0, height],
): { worst: number; psnr: number } {
	let worst = 0;
	let sq = 0;
	let n = 0;
	for (let y = rows[0]; y < rows[1]; y++) {
		for (let x = 0; x < width; x++) {
			for (let c = 0; c < 4; c++) {
				const d = twin.rgba[(y * twin.width + x) * 4 + c] - page[(y * width + x) * 4 + c];
				worst = Math.max(worst, Math.abs(d));
				sq += d * d;
				n += 1;
			}
		}
	}
	return { worst, psnr: sq === 0 ? Infinity : 10 * Math.log10((255 * 255) / (sq / n)) };
}

const CLIENT = 'acme';
const PROJECT = 'p1';
const DEPLOY = `${CLIENT}/${PROJECT}/deploy/`;

const exportRig = (
	rig: string,
	atlas: string,
	webp: Uint8Array,
	pageStore: InstanceType<typeof PageStore>,
) => {
	const bundle = `${CLIENT}/${PROJECT}/spines/${rig}`;
	put(`${bundle}/${rig}.json`, enc.encode('{}'));
	put(`${bundle}/page.webp`, webp);
	put(`${bundle}/${rig}.atlas`, enc.encode(atlas));
	return exportRigBundle({
		clientKey: CLIENT,
		projectKey: PROJECT,
		assetKey: `${bundle}/`,
		deployPrefix: DEPLOY,
		subtree: 'editor-art',
		stem: rig,
		skeletonIndex: [
			{
				name: rig,
				folder: rig,
				skeleton_file: `${rig}.json`,
				atlas_file: `${rig}.atlas`,
				format: 'json' as const,
				runtime: '4.2',
				dir_b64: '',
			},
		],
		pageStore,
	});
};
const deployed = (rel: string) => dec.decode(bucket.get(`${DEPLOY}${rel}`)!.body);
const twinBytes = (file: string) => bucket.get(`${DEPLOY}_pages/${file}`)!.body;

console.log('1. an odd-sized page: padded, every texel where the page has it');
{
	const W = 1934;
	const H = 1613;
	const { webp, rgba } = await page(W, H);
	put(`${CLIENT}/${PROJECT}/sprites/odd.webp`, webp);
	const store = new PageStore(DEPLOY);
	const shared = await store.ensure(`${CLIENT}/${PROJECT}/sprites/odd.webp`, 'webp');
	ok('the page has a twin', !!shared?.ktx2File, JSON.stringify(shared));
	ok(
		'named for the encoder revision',
		shared!.ktx2File === shared!.file.replace('.webp', '.r4.pm.ktx2'),
		shared!.ktx2File,
	);
	ok(
		'at 1936×1616, the page padded to whole blocks',
		shared!.ktx2Width === 1936 && shared!.ktx2Height === 1616,
		`${shared!.ktx2Width}×${shared!.ktx2Height}`,
	);
	ok(
		'with the page itself as its content, unscaled',
		shared!.ktx2ContentWidth === W && shared!.ktx2ContentHeight === H && shared!.ktx2Scale === 1,
		JSON.stringify(shared),
	);
	const twin = transcode(twinBytes(shared!.ktx2File!));
	ok('the file decodes at that size', twin.width === 1936 && twin.height === 1616);
	const all = compare(twin, rgba, W, H);
	ok(
		'its texels are the page, premultiplied (UASTC q1)',
		all.psnr > 40,
		`PSNR ${all.psnr.toFixed(1)} dB, worst ${all.worst}`,
	);
	const lastColumn = (() => {
		let worst = 0;
		for (let y = 0; y < H; y++)
			for (let c = 0; c < 4; c++)
				worst = Math.max(
					worst,
					Math.abs(twin.rgba[(y * 1936 + W - 1) * 4 + c] - rgba[(y * W + W - 1) * 4 + c]),
				);
		return worst;
	})();
	ok("its last column is the page's last column", lastColumn <= 24, `worst ${lastColumn}`);
	// The padding repeats the edge texel, so a frame flush with the edge drawn larger than its
	// pixels blends with its own edge (as the WebP clamps), never with transparency.
	let padding = 0;
	for (let y = 0; y < 1616; y++)
		for (let x = 0; x < 1936; x++)
			if (x >= W || y >= H) {
				const edge = (Math.min(y, H - 1) * 1936 + Math.min(x, W - 1)) * 4;
				for (let c = 0; c < 4; c++)
					padding = Math.max(
						padding,
						Math.abs(twin.rgba[(y * 1936 + x) * 4 + c] - twin.rgba[edge + c]),
					);
			}
	ok('its padding repeats the edge texel', padding <= 24, `worst ${padding}`);
	const meta = JSON.parse(
		dec.decode(bucket.get(`${DEPLOY}_pages/${shared!.file.replace('.webp', '.meta.json')}`)!.body),
	);
	ok(
		'the sidecar records the content size',
		meta.cw === W && meta.ch === H && meta.enc === 4,
		JSON.stringify(meta),
	);
	const again = await new PageStore(DEPLOY).ensure(`${CLIENT}/${PROJECT}/sprites/odd.webp`, 'webp');
	ok(
		'and the next assemble reads it back unchanged',
		JSON.stringify(again) === JSON.stringify(shared),
		JSON.stringify(again),
	);

	console.log('2. its consumers read the same texels');
	const edge = { x: W - 120, y: H - 80, w: 120, h: 80 };
	const sheet = sheetOnPage(
		{
			frames: {
				edge: {
					frame: edge,
					rotated: false,
					trimmed: false,
					spriteSourceSize: { x: 0, y: 0, w: edge.w, h: edge.h },
					sourceSize: { w: edge.w, h: edge.h },
				},
			},
			meta: {
				app: 'check',
				format: 'RGBA8888',
				image: 'odd.webp',
				scale: '1',
				size: { w: W, h: H },
			},
		},
		`${PAGE_REF_PREFIX}${shared!.ktx2File}`,
		shared!.ktx2Width,
		shared!.ktx2Height,
		shared!.ktx2ContentWidth,
		shared!.ktx2ContentHeight,
	);
	ok(
		'a sheet twin keeps the frame at the page edge',
		JSON.stringify(sheet.frames.edge.frame) === JSON.stringify(edge) && sheet.meta.scale === '1',
		JSON.stringify(sheet.frames.edge),
	);
	ok('and declares the padded page', sheet.meta.size.w === 1936 && sheet.meta.size.h === 1616);
	const rig = await exportRig(
		'R_Odd',
		`page.webp\nsize:${W},${H}\nfilter:Linear,Linear\nedge\nbounds:${edge.x},${edge.y},${edge.w},${edge.h}\noffsets:0,0,${edge.w},${edge.h}\n`,
		webp,
		store,
	);
	const atlas = deployed(rig!.entry.ktx2Atlas!);
	ok(
		'the rig twin atlas names the twin',
		atlas.split('\n')[0] === `${PAGE_REF_PREFIX}${shared!.ktx2File}`,
		atlas,
	);
	ok('at its padded size', atlas.includes('size:1936,1616'), atlas);
	ok(
		'with every region coord unchanged',
		atlas.includes(`bounds:${edge.x},${edge.y},${edge.w},${edge.h}`) &&
			atlas.includes(`offsets:0,0,${edge.w},${edge.h}`),
		atlas,
	);
	ok(
		'an image on it is framed to the page, at resolution 1',
		JSON.stringify(fullKtx2Image(shared!)) ===
			JSON.stringify({ ktx2Frame: { width: W, height: H } }),
		JSON.stringify(fullKtx2Image(shared!)),
	);
}

console.log('3. a page over the encoder cap: two bands, one full-size twin');
{
	const W = 4096;
	const H = 2800;
	const { webp, rgba } = await page(W, H);
	put(`${CLIENT}/${PROJECT}/sprites/big.webp`, webp);
	const shared = await new PageStore(DEPLOY).ensure(
		`${CLIENT}/${PROJECT}/sprites/big.webp`,
		'webp',
	);
	ok('the page has a twin', !!shared?.ktx2File);
	ok(
		'at its full size, not downscaled',
		shared!.ktx2Width === W && shared!.ktx2Height === H && shared!.ktx2Scale === 1,
		`${shared!.ktx2Width}×${shared!.ktx2Height} scale ${shared!.ktx2Scale}`,
	);
	const twin = transcode(twinBytes(shared!.ktx2File!));
	ok('the joined file decodes at that size', twin.width === W && twin.height === H);
	const top = compare(twin, rgba, W, H, [0, H / 2]);
	const bottom = compare(twin, rgba, W, H, [H / 2, H]);
	const seam = compare(twin, rgba, W, H, [H / 2 - 4, H / 2 + 4]);
	ok(
		'its top band is the page',
		top.psnr > 40,
		`PSNR ${top.psnr.toFixed(1)} dB, worst ${top.worst}`,
	);
	ok(
		'its bottom band is the page',
		bottom.psnr > 40,
		`PSNR ${bottom.psnr.toFixed(1)} dB, worst ${bottom.worst}`,
	);
	ok(
		'the rows either side of the seam are the page',
		seam.psnr > 40,
		`PSNR ${seam.psnr.toFixed(1)} dB`,
	);
}

console.log('4. only a side over 4096 downscales: content rescaled, then padded');
{
	const W = 4400;
	const H = 600;
	const { webp } = await page(W, H);
	const store = new PageStore(DEPLOY);
	const rig = await exportRig(
		'R_Wide',
		`page.webp\nsize:${W},${H}\nfilter:Linear,Linear\nbox\nbounds:2200,300,1100,200\n`,
		webp,
		store,
	);
	const shared = await store.ensure(`${CLIENT}/${PROJECT}/spines/R_Wide/page.webp`, 'webp');
	const s = 4096 / W;
	ok(
		'its content is the page scaled to 4096 wide',
		shared!.ktx2ContentWidth === 4096 && shared!.ktx2ContentHeight === Math.round(H * s),
		JSON.stringify(shared),
	);
	ok(
		'padded to whole blocks',
		shared!.ktx2Width === 4096 &&
			shared!.ktx2Height % 4 === 0 &&
			shared!.ktx2Height - shared!.ktx2ContentHeight < 4,
	);
	const atlas = deployed(rig!.entry.ktx2Atlas!);
	const sy = shared!.ktx2ContentHeight / H;
	const want = `bounds:${Math.round(2200 * s)},${Math.round(300 * sy)},${Math.round(1100 * s)},${Math.round(200 * sy)}`;
	ok('its atlas coords rescale onto the content', atlas.includes(want), `${want}\n${atlas}`);
	ok(
		'and its size is the padded twin',
		atlas.includes(`size:${shared!.ktx2Width},${shared!.ktx2Height}`),
		atlas,
	);
	ok(
		'an image on it loads at its scale, framed to its content',
		fullKtx2Image(shared!).ktx2Resolution === shared!.ktx2Scale &&
			fullKtx2Image(shared!).ktx2Frame?.height === shared!.ktx2ContentHeight,
		JSON.stringify(fullKtx2Image(shared!)),
	);
}

console.log('5. a tall page over 4096 keeps its full height as an image');
{
	const W = 600;
	const H = 4400;
	const { webp } = await page(W, H);
	put(`${CLIENT}/${PROJECT}/sprites/tall.webp`, webp);
	const shared = await new PageStore(DEPLOY).ensure(
		`${CLIENT}/${PROJECT}/sprites/tall.webp`,
		'webp',
	);
	const image = fullKtx2Image(shared!);
	const height = shared!.ktx2ContentHeight / image.ktx2Resolution!;
	ok(
		'its resolution is the uniform scale, so the long side lays out at the image size',
		Math.abs(height - H) < 1e-3 &&
			Math.abs(shared!.ktx2ContentWidth / image.ktx2Resolution! - W) < 1,
		`${shared!.ktx2ContentWidth / image.ktx2Resolution!}×${height}`,
	);
}

console.log(`\nPASS: ${checks} checks.`);
