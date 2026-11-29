/**
 * A TexturePacker sheet moved onto another copy of its page: the KTX2 twin (padded to whole 4×4
 * blocks and, only when a side is over 4096, downscaled first, `ktx2Dimensions.ts` `targetSize`)
 * or a resolution tier's smaller page (`PageStore` tiers, `docs/design/arcade-4k-builds.md`
 * Phase 3).
 *
 * Every pixel coordinate is rescaled onto the page's content (a padded twin's content is the
 * source size, so nothing moves), `meta.size` is the copy's texture size, and `meta.scale` says by
 * how much the content was scaled, so PIXI divides the coordinates back out (`Spritesheet` reads
 * `meta.scale` as the page's resolution) and every frame keeps its full-resolution LOGICAL size —
 * the copy draws the art at the same size, just from fewer pixels. Borders are logical too (PIXI's
 * nine-slice reads them against `orig`), so they stay as authored. This is the one place such a
 * sheet is derived, so the editor-art and symbol exports cannot disagree about it.
 */
import type { ResolutionTierId } from 'engine-layout';

import type { SharedPage, TierPage } from './pageStore';

export type SheetRect = { x: number; y: number; w: number; h: number };

export interface SheetFrame {
	frame: SheetRect;
	rotated: boolean;
	trimmed: boolean;
	spriteSourceSize: SheetRect;
	sourceSize: { w: number; h: number };
	/** 9-slice insets — PIXI reads them into `Texture.defaultBorders`. */
	borders?: { left: number; top: number; right: number; bottom: number };
}

export interface SheetJson {
	frames: Record<string, SheetFrame>;
	meta: {
		app: string;
		format: string;
		image: string;
		scale: string;
		size: { w: number; h: number };
	};
}

/** PIXI takes one resolution per page; a copy is a uniform scale of the page with each side
 *  rounded to a whole pixel, so the two axes differ by under a pixel and their mean is exact to well
 *  under a pixel. 1 ⇒ `'1'`, so a page copied at its own size writes what it always did. */
export function twinScale(sx: number, sy: number): string {
	const scale = (sx + sy) / 2;
	return scale === 1 ? '1' : String(Number(scale.toFixed(6)));
}

/** `width`×`height` is the copy's texture size; `contentWidth`×`contentHeight` where the page's
 *  pixels sit in it (a padded twin's content is smaller than its texture), the copy's size when it
 *  has no padding. */
export function sheetOnPage(
	sheet: SheetJson,
	image: string,
	width: number,
	height: number,
	contentWidth = width,
	contentHeight = height,
): SheetJson {
	const sx = sheet.meta.size.w ? contentWidth / sheet.meta.size.w : 1;
	const sy = sheet.meta.size.h ? contentHeight / sheet.meta.size.h : 1;
	const rx = (n: number) => Math.round(n * sx);
	const ry = (n: number) => Math.round(n * sy);
	const rect = (r: SheetRect): SheetRect => ({ x: rx(r.x), y: ry(r.y), w: rx(r.w), h: ry(r.h) });
	// One output entry per input entry, so frames a sheet lists under two keys stay one object.
	const twins = new Map<SheetFrame, SheetFrame>();
	const frames: Record<string, SheetFrame> = {};
	for (const [name, f] of Object.entries(sheet.frames)) {
		let twin = twins.get(f);
		if (!twin) {
			twin = {
				...f,
				frame: rect(f.frame),
				spriteSourceSize: rect(f.spriteSourceSize),
				sourceSize: { w: rx(f.sourceSize.w), h: ry(f.sourceSize.h) },
			};
			twins.set(f, twin);
		}
		frames[name] = twin;
	}
	return {
		frames,
		meta: { ...sheet.meta, image, scale: twinScale(sx, sy), size: { w: width, h: height } },
	};
}

/** Where a sheet's copy for one resolution tier ships: on the tier's WebP page, and on its KTX2
 *  twin when the tier page was big enough to encode. Paths are relative to `deploy/`. */
export interface SheetTierRefs {
	json: string;
	ktx2Json?: string;
}

/**
 * Every resolution-tier copy of a sheet the page store made for its page: the files to write
 * (`path` relative to `deploy/`) and the index entry naming them. `jsonFor(suffix)` names a file
 * beside the full sheet (`@half.json`, `@half.ktx2.json`); `pageRef(file)` turns a shared page's
 * filename into the reference a sheet in that folder uses. `refs` is absent when the page has no
 * tiers, so a project that asked for none indexes exactly what it did.
 */
export function tierSheets(
	sheet: SheetJson,
	tiers: SharedPage['tiers'],
	pageRef: (file: string) => string,
	jsonFor: (suffix: string) => string,
): {
	files: { path: string; sheet: SheetJson }[];
	refs?: Partial<Record<ResolutionTierId, SheetTierRefs>>;
} {
	const files: { path: string; sheet: SheetJson }[] = [];
	const refs: Partial<Record<ResolutionTierId, SheetTierRefs>> = {};
	for (const [id, page] of Object.entries(tiers ?? {}) as [ResolutionTierId, TierPage][]) {
		const json = jsonFor(`@${id}.json`);
		files.push({
			path: json,
			sheet: sheetOnPage(sheet, pageRef(page.file), page.width, page.height),
		});
		const entry: SheetTierRefs = { json };
		if (page.ktx2File) {
			entry.ktx2Json = jsonFor(`@${id}.ktx2.json`);
			files.push({
				path: entry.ktx2Json,
				sheet: sheetOnPage(
					sheet,
					pageRef(page.ktx2File),
					page.ktx2Width,
					page.ktx2Height,
					page.ktx2ContentWidth,
					page.ktx2ContentHeight,
				),
			});
		}
		refs[id] = entry;
	}
	return files.length > 0 ? { files, refs } : { files };
}

/** The texels an image covers on its padded twin (`ktx2Dimensions.ts` `targetSize`), from the
 *  top-left corner: the runtime frames the twin's texture to them, so the transparent padding is
 *  not drawn as part of the image. */
export interface ImageFrame {
	width: number;
	height: number;
}

/** Where a standalone image's copy for one resolution tier ships, and the texture resolution each
 *  file must load at so it lays out at the full image's size. */
export interface ImageTierRefs {
	file: string;
	resolution: number;
	ktx2?: string;
	ktx2Resolution?: number;
	ktx2Frame?: ImageFrame;
}

const ratio = (part: number, whole: number) => Number((part / whole).toFixed(6));

/** A standalone image's tier copies (paths under `_pages/`), or `undefined` when it has none. */
export function imageTiers(
	tiers: SharedPage['tiers'],
): Partial<Record<ResolutionTierId, ImageTierRefs>> | undefined {
	const out: Partial<Record<ResolutionTierId, ImageTierRefs>> = {};
	for (const [id, page] of Object.entries(tiers ?? {}) as [ResolutionTierId, TierPage][]) {
		out[id] = {
			file: `_pages/${page.file}`,
			resolution: ratio(page.width, page.sourceWidth),
			...(page.ktx2File && {
				ktx2: `_pages/${page.ktx2File}`,
				ktx2Resolution: ratio(page.ktx2ContentWidth, page.sourceWidth),
				...twinFrame(
					page.ktx2Width,
					page.ktx2Height,
					page.ktx2ContentWidth,
					page.ktx2ContentHeight,
				),
			}),
		};
	}
	return Object.keys(out).length > 0 ? out : undefined;
}

/** The frame a padded image twin needs, as an `ktx2Frame` entry; none when the image fills it. */
function twinFrame(
	width: number,
	height: number,
	contentWidth: number,
	contentHeight: number,
): { ktx2Frame?: ImageFrame } {
	return contentWidth === width && contentHeight === height
		? {}
		: { ktx2Frame: { width: contentWidth, height: contentHeight } };
}

/** How a standalone image loads its FULL KTX2 twin: the resolution that keeps it at the image's
 *  size when the encoder downscaled it, and the frame that leaves the padding out. Each is absent
 *  when it is not needed, so such an image writes what it always did. */
export function fullKtx2Image(shared: SharedPage): {
	ktx2Resolution?: number;
	ktx2Frame?: ImageFrame;
} {
	if (!shared.ktx2File) return {};
	return {
		...(shared.ktx2Scale > 0 && shared.ktx2Scale < 1 && { ktx2Resolution: shared.ktx2Scale }),
		...twinFrame(
			shared.ktx2Width,
			shared.ktx2Height,
			shared.ktx2ContentWidth,
			shared.ktx2ContentHeight,
		),
	};
}
