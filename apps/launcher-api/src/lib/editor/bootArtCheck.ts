import { builtinSheetIdForRegion, builtinSheetKey, parseScopedFrameRef } from 'engine-layout';

/**
 * THE LOADING ART CHECK. The game downloads every sheet its loading screen uses, whole, before the
 * loading bar can draw (`bootAssetKeys` in `apps/lines`), so the bar's pictures decide how long the
 * player looks at nothing. This reads the sheets a progress part's pictures sit on and says, for
 * the artist placing them, whether they are light enough — pure, so the Scene Editor and its gate
 * (`check:boot-art`) share it.
 */

/** The longest side a loading sheet's page should have, in pixels. */
export const BOOT_ART_MAX_SIDE = 1024;
/** The most a loading sheet's page should weigh on the wire, in bytes. */
export const BOOT_ART_MAX_BYTES = 150 * 1024;

export interface BootArtPicture {
	/** What the panel calls the slot ("fill"). */
	label: string;
	/** The picked frame: `<assetKey>::<region>`, or a bare name. */
	ref: string;
}

/** What the check needs of a sheet (the editor's `RegionSet`). */
export interface BootArtSheetData {
	pageKey: string;
	pageWidth: number;
	pageHeight: number;
	/** The page file's size; absent when it could not be read. */
	pageBytes?: number;
	regions: readonly { name: string }[];
}

export interface BootArtSheet {
	key: string;
	name: string;
	builtin: boolean;
	width: number;
	height: number;
	bytes?: number;
	/** The page's file type, upper case (`WEBP`); empty when unknown. */
	format: string;
	/** The slots whose picture is on this sheet. */
	pictures: string[];
	/** The sheet's other pictures, which download with it. */
	others: number;
	/** What the artist should change, one sentence each. Empty ⇒ the sheet is fine. */
	problems: string[];
}

export interface BootArtReport {
	sheets: BootArtSheet[];
	/** Problems that are not one sheet's: pictures spread over several, or not found. */
	problems: string[];
	ok: boolean;
}

/** The region set a picked frame is read from, or undefined when its name does not say. */
export function bootArtSheetKey(ref: string): string | undefined {
	const { assetKey, region } = parseScopedFrameRef(ref);
	if (assetKey) return assetKey;
	const builtin = builtinSheetIdForRegion(region);
	return builtin ? builtinSheetKey(builtin) : undefined;
}

const kb = (bytes: number): string => `${Math.max(1, Math.round(bytes / 1024))} KB`;

/** `1.2 MB` / `38 KB`, for the panel. */
export function bootArtBytesLabel(bytes: number): string {
	return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : kb(bytes);
}

const sheetName = (key: string): string =>
	(key.split('/').pop() ?? key).replace(/\.json$/i, '').replace(/^atlas_manifest_/, '');

export function bootArtReport(
	pictures: readonly BootArtPicture[],
	sheetOf: (key: string) => BootArtSheetData | undefined,
): BootArtReport {
	const sheets: BootArtSheet[] = [];
	const problems: string[] = [];
	for (const picture of pictures) {
		if (!picture.ref) continue;
		const key = bootArtSheetKey(picture.ref);
		const data = key ? sheetOf(key) : undefined;
		const region = parseScopedFrameRef(picture.ref).region;
		if (!key || !data || !data.regions.some((r) => r.name === region)) {
			problems.push(
				`The ${picture.label} picture (${region}) was not found on a sheet, so its size cannot be checked.`,
			);
			continue;
		}
		let sheet = sheets.find((s) => s.key === key);
		if (!sheet) {
			const builtin = builtinSheetIdForRegion(region) !== undefined && !key.includes('/');
			sheet = {
				key,
				name: builtin ? 'engine built-in' : sheetName(key),
				builtin,
				width: data.pageWidth,
				height: data.pageHeight,
				bytes: data.pageBytes,
				format: (/\.([a-z0-9]+)$/i.exec(data.pageKey)?.[1] ?? '').toUpperCase(),
				pictures: [],
				others: data.regions.length,
				problems: [],
			};
			sheets.push(sheet);
		}
		if (!sheet.pictures.includes(picture.label)) sheet.pictures.push(picture.label);
	}
	for (const sheet of sheets) {
		const used = new Set(
			pictures
				.filter((p) => p.ref && bootArtSheetKey(p.ref) === sheet.key)
				.map((p) => parseScopedFrameRef(p.ref).region),
		);
		sheet.others = Math.max(0, sheet.others - used.size);
		if (sheet.builtin) continue;
		if (Math.max(sheet.width, sheet.height) > BOOT_ART_MAX_SIDE)
			sheet.problems.push(
				`The sheet is ${sheet.width} × ${sheet.height} px. Keep a loading sheet within ${BOOT_ART_MAX_SIDE} × ${BOOT_ART_MAX_SIDE} px.`,
			);
		if (sheet.bytes !== undefined && sheet.bytes > BOOT_ART_MAX_BYTES)
			sheet.problems.push(
				`The sheet is ${bootArtBytesLabel(sheet.bytes)} to download. Keep a loading sheet under ${kb(BOOT_ART_MAX_BYTES)}.`,
			);
		if (sheet.format && sheet.format !== 'WEBP')
			sheet.problems.push(
				`The sheet is a ${sheet.format} file. Pack it as WebP, which is several times smaller.`,
			);
		if (sheet.problems.length > 0 && sheet.others > 0)
			sheet.problems.push(
				`It also holds ${sheet.others} other picture${sheet.others === 1 ? '' : 's'}, which download with it. Put the loading art on a small sheet of its own.`,
			);
	}
	if (sheets.length > 1)
		problems.push(
			`The bar's pictures are on ${sheets.length} sheets, and each one is a separate download. Pack them on one sheet.`,
		);
	return {
		sheets,
		problems,
		ok: problems.length === 0 && sheets.every((s) => s.problems.length === 0),
	};
}
