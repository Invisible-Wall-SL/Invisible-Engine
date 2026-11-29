import { lowMemoryDevice } from './textureResidency';

/**
 * What kind of device this is: the one place it is decided, and which art it loads. A `phone`
 * (every phone and tablet) loads the compressed KTX2 art. A `desktop` does too since 2026-11-29
 * (owner: "Compressed textures on desktop next"), when its GPU takes the twins as BC7 or ASTC; an
 * arcade cabinet keeps the uncompressed pages ({@link textureTier}). Owner's rule (2026-11-12): a
 * touch device is a phone unless it is an arcade.
 *
 * The user agent names iOS or Android only while the browser admits it. Chrome and Samsung
 * Internet in "Desktop site" mode, the default on Android tablets and foldables, send a Linux
 * desktop UA (a Galaxy S25 drew 333 MB of uncompressed art and 3× its screen's pixels that way). So
 * past the UA the device itself decides, once it has a touch screen whose PRIMARY pointer is a
 * finger:
 * - a page the browser zoomed out to fit is a phone or tablet showing the desktop site: it ignored
 *   the page's `width=device-width`, and a desktop browser never zooms out at load;
 * - otherwise the GPU: the families built only into phone and tablet chips are a phone, unless
 *   driven through Direct3D (a Windows PC on a Snapdragon); NVIDIA, AMD, Intel and the software
 *   renderers are a desktop, and so is a GPU the browser hides or masks (Brave).
 * A screen without touch, or a touch screen beside a mouse or touchpad (a touch laptop, a
 * clamshell Chromebook), stays a desktop and its GPU is never read. What the rule cannot tell stays
 * a desktop, as every such device was before.
 *
 * The renderer does not exist yet when the art is registered, so the GPU's name and formats come
 * from one throwaway context ({@link gpuSupport}), made for a desktop's art and for a touch-first
 * device whose UA says desktop and whose page was not zoomed out (a tablet in landscape, a
 * cabinet). A phone never needs one here: the KTX2 loader reads its formats when the first twin
 * loads, as before.
 */

export type DeviceClass = 'phone' | 'desktop';

/** Which signal decided the class (`?perf=1` reports it). */
export type DeviceReason =
	| 'phone-ua'
	| 'touch-mac'
	| 'no-touch'
	| 'fine-pointer'
	| 'zoomed-out'
	| 'phone-gpu'
	| 'windows-gpu'
	| 'desktop-gpu'
	| 'gpu-unknown'
	| 'gpu-hidden';

export interface DeviceSignals {
	userAgent: string;
	platform: string;
	maxTouchPoints: number;
	/** `(pointer: coarse)`: the primary pointer is a finger. */
	coarsePointer: boolean;
	devicePixelRatio: number;
	/** `visualViewport.scale` when first read: under 1 when the browser zoomed the page out. */
	viewportScale: number;
	/** `navigator.deviceMemory`, GB, where the browser reports it. */
	deviceMemory?: number;
}

export interface DeviceVerdict {
	class: DeviceClass;
	reason: DeviceReason;
	/** The GPU's name, when the rule had to read it. */
	gpu?: string;
}

const PHONE_UA = /iPad|iPhone|iPod/;
const ANDROID_UA = /Android/i;
/** GPU families built only into phone and tablet chips. */
const PHONE_GPU = /Adreno|Mali|Immortalis|PowerVR|Apple GPU|Xclipse|Maleoon/i;
/** A GPU driven through Direct3D belongs to a Windows PC, whoever made the chip. */
const WINDOWS_GPU = /Direct3D|D3D1[01]/i;
const DESKTOP_GPU = /NVIDIA|GeForce|Quadro|AMD|Radeon|Intel|llvmpipe|SwiftShader/i;

/** The visual viewport's zoom-out at boot, 1 when the page was not zoomed out. */
const zoomOut = (scale: number): number => (scale > 0 && scale < 1 ? scale : 1);

/** The class for `signals`. `readGpu` is called only when nothing else decides. */
export function classifyDevice(
	signals: DeviceSignals,
	readGpu: () => string | undefined,
): DeviceVerdict {
	if (PHONE_UA.test(signals.userAgent) || ANDROID_UA.test(signals.userAgent))
		return { class: 'phone', reason: 'phone-ua' };
	if (signals.platform === 'MacIntel' && signals.maxTouchPoints > 1)
		return { class: 'phone', reason: 'touch-mac' };
	if (signals.maxTouchPoints <= 0) return { class: 'desktop', reason: 'no-touch' };
	if (!signals.coarsePointer) return { class: 'desktop', reason: 'fine-pointer' };
	if (zoomOut(signals.viewportScale) < 1) return { class: 'phone', reason: 'zoomed-out' };
	const gpu = readGpu();
	if (!gpu) return { class: 'desktop', reason: 'gpu-hidden' };
	if (WINDOWS_GPU.test(gpu)) return { class: 'desktop', reason: 'windows-gpu', gpu };
	if (PHONE_GPU.test(gpu)) return { class: 'phone', reason: 'phone-gpu', gpu };
	return { class: 'desktop', reason: DESKTOP_GPU.test(gpu) ? 'desktop-gpu' : 'gpu-unknown', gpu };
}

/**
 * Screen pixels per CSS pixel: the device pixel ratio, times the zoom-out when the browser zoomed
 * the page out to fit. A phone showing the desktop site lays the page out 980 px wide and zooms it
 * out onto a ~384 px screen while `devicePixelRatio` stays the screen's own (2.8125), so a canvas
 * drawn at that ratio holds ~3× the pixels the screen shows. `devicePixelRatio` never includes the
 * visual viewport's zoom (only the browser's own page zoom, which leaves `scale` at 1), so each
 * factor counts once. A zoom-in counts as 1: never above the device's own ratio.
 */
export function screenPixelRatio(
	signals: Pick<DeviceSignals, 'devicePixelRatio' | 'viewportScale'>,
): number {
	const dpr = signals.devicePixelRatio > 0 ? signals.devicePixelRatio : 1;
	return dpr * zoomOut(signals.viewportScale);
}

/** The renderer's resolution: the screen pixel ratio, never below 1:1 (thin text ghosts drawn
 *  sub-native) and never above the render tier's cap (`renderSettings().maxResolution`). */
export const canvasResolution = (ratio: number, maxResolution: number): number =>
	Math.min(Math.max(ratio, 1), maxResolution);

export type TextureQuality = 'high' | 'low';

/** The `?quality=` pin in a query string: `high` forces the uncompressed art, `low` the KTX2. */
export function readTextureQuality(search: string): TextureQuality | undefined {
	const pin = new URLSearchParams(search).get('quality');
	return pin === 'high' || pin === 'low' ? pin : undefined;
}

/** Why a page loads the art it does (`?perf=1` reports it). */
export type TextureReason =
	| 'pinned'
	| 'phone'
	| 'low-memory'
	| 'touch-desktop'
	| 'desktop-bc7'
	| 'desktop-astc'
	| 'desktop-no-bc7'
	| 'software-gpu'
	| 'no-webgl';

export interface TextureTier {
	compressed: boolean;
	reason: TextureReason;
}

/** What the GPU says about itself, from a throwaway WebGL context. `bptc` is BC7, `astc` ASTC. */
export interface GpuSupport {
	name?: string;
	bptc: boolean;
	astc: boolean;
}

/** Apple's GPUs, whose ASTC is native and whose BC7 drew black on iPhones (`ktx2TranscodeTarget`). */
const APPLE_GPU = /Apple/i;
/** A renderer drawing on the CPU: its compressed formats save nothing and the transcode is CPU. */
const SOFTWARE_GPU = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i;

/** The classes a touch-first desktop is given: by the owner's rule, an arcade cabinet. */
const TOUCH_DESKTOP: ReadonlySet<DeviceReason> = new Set([
	'windows-gpu',
	'desktop-gpu',
	'gpu-unknown',
	'gpu-hidden',
]);

/**
 * Which art a page loads, unless `?quality=` pins it. A phone, or a device reporting 4 GB or less,
 * loads the KTX2 art, as since 2026-11-12. A desktop with a mouse or touchpad loads it when its GPU
 * offers BC7 or ASTC: the twins are UASTC, which transcodes to either with nothing lost beyond its
 * own encode, where BC3 or BC1 would band and an emulated ETC2 saves no memory. ASTC is the target
 * on an Apple GPU or without BC7, BC7 everywhere else (a driver may offer ASTC it only emulates). A software renderer
 * keeps the uncompressed pages (no GPU memory to save, a CPU transcode, and the current-games
 * renders), as does a touch-first desktop, by the owner's rule an arcade cabinet (pristine art on
 * the screen it was made for; a Windows tablet without its keyboard goes with it). `device` and
 * `gpu` are asked only when needed, so a pinned page never reads the GPU and a phone reads it no
 * earlier than its first KTX2 load.
 */
export function textureTier(input: {
	quality: TextureQuality | undefined;
	device: () => DeviceVerdict;
	lowMemory: boolean;
	gpu: () => GpuSupport | undefined;
}): TextureTier {
	if (input.quality) return { compressed: input.quality === 'low', reason: 'pinned' };
	const device = input.device();
	if (device.class === 'phone') return { compressed: true, reason: 'phone' };
	if (input.lowMemory) return { compressed: true, reason: 'low-memory' };
	if (TOUCH_DESKTOP.has(device.reason)) return { compressed: false, reason: 'touch-desktop' };
	const gpu = input.gpu();
	if (!gpu) return { compressed: false, reason: 'no-webgl' };
	if (gpu.name && SOFTWARE_GPU.test(gpu.name)) return { compressed: false, reason: 'software-gpu' };
	if (gpu.astc && (!gpu.bptc || APPLE_GPU.test(gpu.name ?? '')))
		return { compressed: true, reason: 'desktop-astc' };
	if (gpu.bptc) return { compressed: true, reason: 'desktop-bc7' };
	return { compressed: false, reason: 'desktop-no-bc7' };
}

/** This browser's signals. */
export function readDeviceSignals(): DeviceSignals {
	const nav = navigator as Navigator & { deviceMemory?: number };
	return {
		userAgent: nav.userAgent || '',
		platform: nav.platform || '',
		maxTouchPoints: nav.maxTouchPoints || 0,
		coarsePointer: window.matchMedia?.('(pointer: coarse)').matches ?? false,
		devicePixelRatio: window.devicePixelRatio,
		viewportScale: window.visualViewport?.scale ?? 1,
		deviceMemory: nav.deviceMemory,
	};
}

/** The GPU's name and formats, from a 1×1 WebGL context made for them and lost at once (the
 *  `webgl` kind Pixi reads its formats from); undefined without WebGL. */
export function readGpuSupport(): GpuSupport | undefined {
	const canvas = document.createElement('canvas');
	canvas.width = canvas.height = 1;
	const gl = canvas.getContext('webgl', { antialias: false, depth: false });
	if (!gl) return undefined;
	const debug = gl.getExtension('WEBGL_debug_renderer_info');
	const name: unknown = gl.getParameter(debug ? debug.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
	const support: GpuSupport = {
		name: typeof name === 'string' && name ? name : undefined,
		bptc: gl.getExtension('EXT_texture_compression_bptc') !== null,
		astc: gl.getExtension('WEBGL_compressed_texture_astc') !== null,
	};
	gl.getExtension('WEBGL_lose_context')?.loseContext();
	return support;
}

let signals: DeviceSignals | undefined;
let verdict: DeviceVerdict | undefined;
let gpu: { support: GpuSupport | undefined } | undefined;
let tier: TextureTier | undefined;

/** This device's signals, read when first asked: the zoom at boot, never a later pinch. */
export const deviceSignals = (): DeviceSignals => (signals ??= readDeviceSignals());

/** This GPU's name and formats, read once, the first time anything asks. */
export const gpuSupport = (): GpuSupport | undefined =>
	(gpu ??= { support: readGpuSupport() }).support;

/** This device's class, decided the first time anything asks. */
export const deviceClass = (): DeviceVerdict =>
	(verdict ??= classifyDevice(deviceSignals(), () => gpuSupport()?.name));

/** This device's {@link screenPixelRatio} at boot. */
export const deviceScreenPixelRatio = (): number => screenPixelRatio(deviceSignals());

/** Which art this page loads and why ({@link textureTier}), decided once. */
export const textureTierInForce = (): TextureTier =>
	(tier ??= textureTier({
		quality: readTextureQuality(window.location.search),
		device: deviceClass,
		lowMemory: lowMemoryDevice({ deviceMemory: deviceSignals().deviceMemory }),
		gpu: gpuSupport,
	}));

/** Whether this page loads the KTX2 art ({@link textureTier}). */
export const compressedTextures = (): boolean => textureTierInForce().compressed;
