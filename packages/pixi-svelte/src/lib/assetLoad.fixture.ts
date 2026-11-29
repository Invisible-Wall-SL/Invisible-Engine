/**
 * Offline fixture for how a standalone image's texture is made (`assetLoad.ts` `sprite`) — run with:
 *   pnpm check:all --only assetLoad
 *
 * Pins: a KTX2 twin padded to whole 4×4 blocks (`frame`) is framed to the image's texels, so it
 * lays out at the image's size and never draws its transparent padding; a downscaled twin
 * (`resolution`) framed the same way keeps the image's logical size; a texture with neither is
 * handed back untouched (the WebP, the fallback).
 */

import { Texture, TextureSource } from 'pixi.js';

import { getProcessed } from './assetLoad.ts';

let failures = 0;
const check = (label: string, ok: boolean, detail = ''): void => {
	if (ok) console.log(`  ok  ${label}`);
	else {
		failures += 1;
		console.log(`  FAIL ${label}${detail ? `\n       ${detail}` : ''}`);
	}
};

const texture = (width: number, height: number) =>
	new Texture({ source: new TextureSource({ width, height, resolution: 1 }) });
const sprite = (
	raw: Texture,
	opts: { resolution?: number; frame?: { width: number; height: number } },
) =>
	(
		getProcessed({
			key: 'img',
			type: 'sprite',
			rawAsset: raw as never,
			src: 'img.pm.ktx2',
			...opts,
		}) as Record<string, Texture>
	).img;

console.log('a padded twin');
{
	const out = sprite(texture(1936, 1616), { frame: { width: 1934, height: 1613 } });
	check(
		'lays out at the image size',
		out.width === 1934 && out.height === 1613,
		`${out.width}×${out.height}`,
	);
	check('from the top-left texel', out.frame.x === 0 && out.frame.y === 0);
	check("on the twin's own texture", out.source.width === 1936 && out.source.height === 1616);
}

console.log('a downscaled, padded twin');
{
	const out = sprite(texture(4096, 560), {
		resolution: 4096 / 4400,
		frame: { width: 4096, height: 559 },
	});
	check("keeps the image's logical width", Math.abs(out.width - 4400) < 1e-6, String(out.width));
	check('and its height, within a texel', Math.abs(out.height - 600) < 1.1, String(out.height));
}

console.log('the WebP');
{
	const raw = texture(1934, 1613);
	check('is handed back as loaded', sprite(raw, {}) === raw);
}

if (failures) throw new Error(`assetLoad.fixture: ${failures} check(s) failed`);
console.log('\nassetLoad.fixture: all ok');
