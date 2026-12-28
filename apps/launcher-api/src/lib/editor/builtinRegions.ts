import type { BuiltinSheet } from 'engine-layout';

/** Where the launcher serves the engine's built-in sheets from (`static/builtin/sheets/`). */
export const BUILTIN_SHEET_DIR = '/builtin/sheets';

/** A TexturePacker json-hash manifest, as the vendored built-in sheets store it. */
export interface BuiltinManifest {
	frames?: Record<
		string,
		{
			frame: { x: number; y: number; w: number; h: number };
			rotated?: boolean;
			spriteSourceSize?: { x: number; y: number; w: number; h: number };
			sourceSize?: { w: number; h: number };
		}
	>;
	meta?: { size?: { w: number; h: number } };
}

export const builtinManifestPath = (sheet: BuiltinSheet) =>
	`${BUILTIN_SHEET_DIR}/${sheet.id}/${sheet.json}`;

/** A built-in sheet's page and regions, in the shape the editor reads every sheet in. */
export const builtinRegionSet = (sheet: BuiltinSheet, assetKey: string, body: BuiltinManifest) => ({
	assetKey,
	pageKey: `${BUILTIN_SHEET_DIR}/${sheet.id}/${sheet.page}`,
	pageWidth: body.meta?.size?.w ?? 0,
	pageHeight: body.meta?.size?.h ?? 0,
	regions: Object.entries(body.frames ?? {}).map(([name, f]) => ({
		name,
		x: f.frame.x,
		y: f.frame.y,
		w: f.frame.w,
		h: f.frame.h,
		rotated: f.rotated === true,
		offX: f.spriteSourceSize?.x,
		offY: f.spriteSourceSize?.y,
		origW: f.sourceSize?.w,
		origH: f.sourceSize?.h,
	})),
});
