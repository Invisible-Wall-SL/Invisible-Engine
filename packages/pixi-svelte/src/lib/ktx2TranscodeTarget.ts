import { getSupportedTextureFormats, loadKTX2 } from 'pixi.js';

import { gpuSupport, textureTierInForce } from './deviceClass';

/**
 * Make a `.ktx2` page transcode to the format its tier chose (`textureTier` in `deviceClass.ts`).
 *
 * Pixi's KTX2 worker picks the FIRST of `bc7 → astc-4x4 → etc2 → bc3 → rgba8` that the device
 * reports. Recent Apple GPUs expose BC7 (`EXT_texture_compression_bptc`) to Safari as well as their
 * native ASTC, so the newest iPhones took a path no older iPhone takes: an older one reports no BC7
 * and transcodes to ASTC. Owner-reported on `test6` (2026-10-09): flipbook symbols and FX drew as
 * solid black rectangles on the latest iPhones only. So a device with ASTC transcodes to ASTC — a
 * phone, an Apple-silicon Mac — unless its tier is `desktop-bc7`: a desktop GPU whose driver also
 * offers an ASTC it may only emulate keeps BC7.
 *
 * Pixi's list is what WebGL AND, where there is an adapter, WebGPU both offer, so a desktop that
 * WebGL said takes BC7 or ASTC can still be handed neither (a WebGPU adapter without texture
 * compression) and would transcode to ETC2 or RGBA8: the encode's loss for no memory saved. Its
 * loads then fail before the transcoder is fetched, and each falls back to its WebP/PNG twin
 * (`ktx2Fallbacks` names why).
 *
 * Pixi caches the format list as one array and hands the KTX2 worker that array at the worker's
 * first load, so this edits the cached array in place, from inside `loadKTX2.load`, before the first
 * `.ktx2` is transcoded. Doing it there rather than at boot keeps a game that loads no `.ktx2` (a
 * `?quality=high` page, a cabinet) exactly as it was: no WebGPU adapter request, no extra await in
 * its boot.
 */
let installed = false;

export function preferAstcForKtx2(): void {
	if (installed) return;
	installed = true;
	const load = loadKTX2.load.bind(loadKTX2);
	let ready: Promise<void> | undefined;
	loadKTX2.load = async (...args) => {
		ready ??= settleTarget();
		await ready;
		return load(...args);
	};
}

const DESKTOP_TIERS = new Set(['desktop-bc7', 'desktop-astc']);

async function settleTarget(): Promise<void> {
	if (typeof document === 'undefined') return;
	const tier = textureTierInForce().reason;
	const desktop = DESKTOP_TIERS.has(tier);
	const astc = gpuSupport()?.astc ?? false;
	// A phone without ASTC never asks Pixi, so it makes no WebGPU adapter request.
	if (!astc && !desktop) return;
	const formats = await getSupportedTextureFormats();
	if (astc && tier !== 'desktop-bc7' && formats.includes('astc-4x4-unorm')) {
		for (let i = formats.length - 1; i >= 0; i--) {
			if (formats[i].startsWith('bc')) formats.splice(i, 1);
		}
	}
	if (desktop && !formats.includes('bc7-rgba-unorm') && !formats.includes('astc-4x4-unorm')) {
		throw new Error(
			`KTX2: this desktop (${tier}) is offered neither BC7 nor ASTC by Pixi's format list`,
		);
	}
}
