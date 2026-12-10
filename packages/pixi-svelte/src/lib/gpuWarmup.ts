/**
 * GPU WARM-UP: the work a game would otherwise do on the frame it first needs it, done behind the
 * loading screen instead.
 *
 * Pixi uploads a texture the first time it is drawn and compiles a shader program the first time
 * it draws with it. Both block the main thread: a 2k uncompressed page costs tens of ms to upload
 * on a phone, and a program link often costs more. Measured on `commonoverlayproject` (2026-10-27,
 * a Pixel-sized page with the CPU slowed 4×): every program compiled after loading lined up with a
 * frame of 0.8–2.8 s, and the bonus uploaded 35 MB of art mid-play, each upload a stall of up to
 * 1.6 s. Players saw them as the reels or an effect skipping frames.
 *
 * The loader therefore ends with {@link warmGpu}: every texture it loaded is uploaded (and kept
 * resident, below), then every registered warm-up ({@link registerGpuWarmup}) compiles its programs. Both
 * are spread across frames by time, bytes and programs (`warmupSchedule.ts`), and report how far
 * they are, so the loading bar keeps moving.
 *
 * DRAWN, NOT ONLY LINKED. A warm-up that can draws what it compiled once, into a tiny target of its
 * own ({@link drawOnce}): on iOS WebGL runs over Metal, which builds a pipeline for a program the
 * first time it draws with it, a cost no GL call shows and a link alone does not pay.
 *
 * KEPT RESIDENT, except on a device that reports little memory (`textureResidency.ts`), which keeps
 * Pixi's collector. Pixi's GPU garbage collector unloads an image texture that has not been drawn
 * for a minute (`ImageSource.autoGarbageCollect`; compressed pages are never collected), and the
 * next draw uploads it again: a big-win sheet or a bonus intro shown once every few minutes stalls
 * every time it comes back. The game's own art is loaded up front and kept in memory regardless
 * (the decoded bitmap stays on the source after an unload), so it now stays on the GPU too.
 */

import {
	AlphaFilter,
	BitmapText,
	ColorMatrixFilter,
	Container,
	Filter,
	RenderTexture,
	RendererType,
	Sprite,
	Texture,
	TextureSource,
	type BitmapFont,
	type GlProgram,
	type Renderer,
	type WebGLRenderer,
} from 'pixi.js';

import { programLinks } from './elementFx/shaders';
import { ensureBitmapFontSpaceGlyph } from './sanitizeBitmapText';
import { createFrameWait, runWarmup, sourceBytes, type WarmupStep } from './warmupSchedule';

/** One warm-up: the steps that compile the programs some feature will draw with, one program a
 *  step, so the loader can spread them across frames. Called once per load. */
export type GpuWarmup = (renderer: Renderer) => Iterable<() => void>;

const warmups = new Set<GpuWarmup>();

/** Run `warmup` at the end of every load (once, however often it is registered); returns its
 *  removal. */
export function registerGpuWarmup(warmup: GpuWarmup): () => void {
	warmups.add(warmup);
	return () => warmups.delete(warmup);
}

const sourceOf = (value: unknown): TextureSource | undefined => {
	if (value instanceof TextureSource) return value;
	if (value instanceof Texture) return value.source;
	const source = (value as { source?: unknown } | null)?.source;
	return source instanceof TextureSource ? source : undefined;
};

/**
 * Every texture source a loaded asset holds: a texture, a spritesheet's (`textures`), a rig
 * atlas's or a bitmap font's pages (`pages[].texture`), or a dictionary of any of those (a rig's
 * raw files, a sheet's frames).
 */
export function collectTextureSources(value: unknown, into: Set<TextureSource>, depth = 0): void {
	if (!value || typeof value !== 'object' || ArrayBuffer.isView(value)) return;
	const direct = sourceOf(value);
	if (direct) {
		into.add(direct);
		return;
	}
	if (depth > 2) return;
	const { pages, textures } = value as { pages?: unknown; textures?: unknown };
	if (Array.isArray(pages)) {
		for (const page of pages) {
			const source = sourceOf((page as { texture?: unknown } | null)?.texture);
			if (source) into.add(source);
		}
		return;
	}
	if (textures && typeof textures === 'object') {
		for (const texture of Object.values(textures)) collectTextureSources(texture, into, depth + 1);
		return;
	}
	if (Array.isArray(value)) {
		for (const item of value) collectTextureSources(item, into, depth + 1);
		return;
	}
	if (Object.getPrototypeOf(value) === Object.prototype) {
		for (const item of Object.values(value)) collectTextureSources(item, into, depth + 1);
	}
}

const isWebGL = (renderer: Renderer): renderer is WebGLRenderer =>
	renderer.type === RendererType.WEBGL;

/** Compile `program` now on a WebGL renderer, as Pixi's first draw with it would. */
export function compileProgram(renderer: Renderer, program: GlProgram | undefined): void {
	if (program && isWebGL(renderer)) {
		programLinks(renderer, program);
	}
}

/** Compile a filter's program, and those of the passes it runs inside (a blur's X and Y). */
export function compileFilter(renderer: Renderer, filter: Filter): void {
	compileProgram(renderer, filter.glProgram);
	for (const pass of Object.values(filter)) {
		if (pass instanceof Filter && pass !== filter) compileProgram(renderer, pass.glProgram);
	}
}

/** The side of the target a warm-up draws into, pixels: enough for a filter pass to run. */
export const WARMUP_DRAW_PX = 4;

/**
 * Draw `view` once into a {@link WARMUP_DRAW_PX}-square target of its own, then destroy the target:
 * every program the draw uses is compiled and, on Metal, its pipeline built, while nothing reaches
 * the screen. The caller owns `view`. A draw that fails is logged and skipped; a throw inside a
 * filter pass can leave Pixi's filter stack as the same throw in play would.
 */
export function drawOnce(renderer: Renderer, view: Container): void {
	const target = RenderTexture.create({ width: WARMUP_DRAW_PX, height: WARMUP_DRAW_PX });
	try {
		renderer.render({ container: view, target, clear: true, clearColor: [0, 0, 0, 0] });
	} catch (error) {
		console.warn('[gpu-warmup] draw', error);
	} finally {
		target.destroy(true);
	}
}

/** A white square the size of the warm-up target, at its origin. */
const warmupSquare = (): Sprite => {
	const sprite = new Sprite(Texture.WHITE);
	sprite.setSize(WARMUP_DRAW_PX, WARMUP_DRAW_PX);
	return sprite;
};

/** Draw a square through `filters` once ({@link drawOnce}). The caller owns the filters. */
export function drawThroughFilters(renderer: Renderer, filters: Filter[]): void {
	const square = warmupSquare();
	square.filters = filters;
	const holder = new Container();
	holder.addChild(square);
	try {
		drawOnce(renderer, holder);
	} finally {
		square.filters = [];
		holder.destroy({ children: true });
	}
}

/** {@link compileFilter}, then draw a square through it once ({@link drawThroughFilters}). */
export function warmFilter(renderer: Renderer, filter: Filter): void {
	compileFilter(renderer, filter);
	drawThroughFilters(renderer, [filter]);
}

/**
 * Draw a square over a backdrop square in `mode` (a backdrop-reading blend: `overlay`, `lighten`):
 * Pixi builds a mode's blend filter the first time it draws one and keeps it for the renderer's
 * life (`BlendModePipe`), so this builds the filter play draws with.
 */
export function warmBlendMode(renderer: Renderer, mode: string): void {
	const holder = new Container();
	const top = warmupSquare();
	top.blendMode = mode as Sprite['blendMode'];
	holder.addChild(warmupSquare(), top);
	try {
		drawOnce(renderer, holder);
	} finally {
		holder.destroy({ children: true });
	}
}

/** The colour and fade looks drawn through Pixi's own filters: a gold tint, a cross-fade. */
export interface LookFilterUses {
	/** A `ColorMatrixFilter` (a marked player's gold). */
	tint?: boolean;
	/** An `AlphaFilter` (a character's rig flattened while it cross-fades). */
	fade?: boolean;
}

/** The warm-up steps for `uses` on `renderer`, one filter a step ({@link warmFilter}). */
export function lookFilterWarmups(renderer: Renderer, uses: LookFilterUses): (() => void)[] {
	const warm = (make: () => Filter) => () => {
		const filter = make();
		try {
			warmFilter(renderer, filter);
		} finally {
			filter.destroy();
		}
	};
	return [
		...(uses.tint ? [warm(() => new ColorMatrixFilter())] : []),
		...(uses.fade ? [warm(() => new AlphaFilter({ alpha: 0.5 }))] : []),
	];
}

/** Whether a loaded asset is a distance-field bitmap font: Pixi draws one with its SDF shader. */
export function isDistanceFieldFont(value: unknown): value is BitmapFont {
	const field = (value as { distanceField?: { type?: unknown } } | null)?.distanceField;
	const family = (value as { fontFamily?: unknown } | null)?.fontFamily;
	const chars = (value as { chars?: unknown } | null)?.chars;
	return (
		!!field &&
		typeof field.type === 'string' &&
		field.type !== 'none' &&
		typeof family === 'string' &&
		!!chars &&
		typeof chars === 'object'
	);
}

/**
 * Draw one glyph of `font` once: the renderer's SDF shader (one for every distance-field font) is
 * built the first time such a text draws. The glyph is one the font has, and the font is given the
 * space glyph `<BitmapText>` gives it (`sanitizeBitmapText.ts`): Pixi's layout fails without.
 */
export function warmDistanceFieldText(renderer: Renderer, font: BitmapFont): void {
	ensureBitmapFontSpaceGlyph(font);
	const glyph = Object.keys(font.chars).find((char) => char.trim() !== '');
	if (!glyph) return;
	const text = new BitmapText({
		text: glyph,
		style: { fontFamily: font.fontFamily, fontSize: WARMUP_DRAW_PX },
	});
	const holder = new Container();
	holder.addChild(text);
	try {
		drawOnce(renderer, holder);
	} finally {
		holder.destroy({ children: true });
	}
}

/**
 * Upload `sources`, then run every registered warm-up. `keepResident` opts the sources out of
 * Pixi's GC; a low-memory device leaves it off, trading the re-upload stall for memory.
 * `onProgress` hears the share done, 0–1.
 */
export async function warmGpu(
	renderer: Renderer,
	sources: Iterable<TextureSource>,
	{
		keepResident,
		onProgress,
		fonts = [],
	}: {
		keepResident: boolean;
		onProgress?: (done: number) => void;
		/** Distance-field bitmap fonts the load brought ({@link isDistanceFieldFont}): one is drawn. */
		fonts?: Iterable<BitmapFont>;
	},
): Promise<void> {
	const uploads: WarmupStep[] = [...sources]
		.filter((source) => !source.destroyed && source.resource)
		.map((source) => ({
			bytes: sourceBytes(source),
			run: () => {
				if (keepResident) source.autoGarbageCollect = false;
				renderer.texture.initSource(source);
			},
		}));
	const [font] = fonts;
	const loaded: WarmupStep[] = font
		? [{ run: () => warmDistanceFieldText(renderer, font), compiles: true }]
		: [];
	const compiles: WarmupStep[] = [...warmups].flatMap((warmup) => {
		try {
			return [...warmup(renderer)].map((run) => ({ run, compiles: true }));
		} catch (error) {
			console.warn('[gpu-warmup]', error);
			return [];
		}
	});
	const nextFrame = createFrameWait({
		requestFrame: (callback) => requestAnimationFrame(callback),
		setTimer: (callback, ms) => window.setTimeout(callback, ms),
		clearTimer: (id) => window.clearTimeout(id),
	});
	await runWarmup(
		[...uploads, ...loaded, ...compiles],
		{ now: () => performance.now(), nextFrame },
		{ onProgress },
	);
}
