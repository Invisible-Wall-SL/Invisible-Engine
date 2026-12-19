/**
 * Font Maker client glue: the tool-specific catalog fetch + the Import/Generate save
 * helpers. The actual font LOADING (descriptor parse, `BitmapFont` build, page +
 * web-`FontFace` loading) lives in the shared `$lib/fontLoad.client` so the Scene
 * Editor and the Font Maker share ONE implementation — re-exported here so this
 * tool's components keep importing from `./fonts.client`.
 */
import type { FontDescriptorFormat } from 'engine-layout';
import { loadCatalogBitmapFont } from '$lib/fontLoad.client';
import type { BakeEffects } from './fontBake.client';
import type { CharsetPreset } from './charsets.client';

export type { CatalogFont, ParsedDescriptor, LocalBitmapFont } from '$lib/fontLoad.client';
export {
	parseDescriptorClient,
	loadLocalBitmapFont,
	ensureWebFont,
	fitCanvasToObject,
} from '$lib/fontLoad.client';
/** A catalog bitmap font, registered with PIXI under its `name`. See the shared module. */
export const ensureBitmapFont = loadCatalogBitmapFont;

import type { CatalogFont } from '$lib/fontLoad.client';

/** Where a font write/delete lands: the active project, or the shared library. */
export type FontTarget = 'project' | 'shared';

/** The catalog + which source it resolved from (so a delete knows its target). */
export interface FontCatalogResult {
	fonts: CatalogFont[];
	/** Whether the catalog came from the project or the `_shared/fonts/` fallback. */
	source: FontTarget;
}

/** Fetch the active project's font catalog + its source. Empty on any failure. */
export async function fetchFontCatalog(): Promise<FontCatalogResult> {
	try {
		const res = await fetch('/api/fonts/catalog');
		if (!res.ok) return { fonts: [], source: 'project' };
		const body = (await res.json()) as { fonts?: CatalogFont[]; source?: FontTarget };
		return { fonts: body.fonts ?? [], source: body.source === 'shared' ? 'shared' : 'project' };
	} catch {
		return { fonts: [], source: 'project' };
	}
}

/**
 * The AUTHORING-ONLY re-bake recipe persisted next to a generated bitmap font (as
 * `recipe.json`) so the Generate tab can reopen + re-bake it with tweaked params.
 * Captures every bake input. NOT shipped to a game.
 */
export interface FontRecipeDoc {
	version: 1;
	face: string;
	sourceFileName: string;
	preset: CharsetPreset;
	custom: string;
	bakeSize: number;
	pageMaxWidth: number;
	pageMaxHeight: number;
	kerning: boolean;
	effects: BakeEffects;
}

/** One file to upload as part of a bitmap-font save (descriptor or page image). */
export interface SaveFile {
	/** Filename — must match a `<page file>` ref for pages, or the descriptor name. */
	name: string;
	blob: Blob;
	contentType: string;
}

/**
 * A refused save. `code` is the server's 409 reason: `exists` (the catalog already lists the id —
 * the author may confirm overwrite), `claimed` (another author is saving that id right now) or
 * `claim-lost`. Absent for any other failure.
 */
export class FontSaveError extends Error {
	constructor(
		message: string,
		readonly code?: string,
	) {
		super(message);
		this.name = 'FontSaveError';
	}
}

/**
 * Run the Phase-2 save sequence shared by Import + Generate: `POST /api/fonts/upload-urls`
 * claims the folder for this author and mints presigned PUT URLs (a taken id is refused here,
 * before anything is uploaded), each file is PUT straight to R2 with its content-type,
 * then `POST /api/fonts/save` (AUTHORITATIVE — re-reads the descriptor + upserts the
 * catalog). The descriptor MUST be one of `files`; `descriptorFile` names it. Throws
 * {@link FontSaveError} on a refusal; resolves to the committed entry's `{ id, name }`.
 */
export async function saveBitmapFont(args: {
	folder: string;
	descriptorFile: string;
	descriptorFormat: FontDescriptorFormat;
	files: SaveFile[];
	/** Where to save (default `project`; `shared` needs the `fontPublish` capability). */
	target?: FontTarget;
	/** Replace an existing entry with the same id (the server rejects collisions otherwise). */
	overwrite?: boolean;
	/**
	 * Optional AUTHORING-ONLY re-bake sidecar: the original source TTF/OTF + the bake
	 * params. Uploaded alongside the font (as `_src.<ext>` + `recipe.json`) and recorded
	 * in the catalog so the Generate tab can reopen it. Never shipped to a game.
	 */
	recipe?: {
		sourceBlob: Blob;
		sourceFileName: string;
		sourceContentType: string;
		doc: FontRecipeDoc;
	};
}): Promise<{ id: string; name: string }> {
	const {
		folder,
		descriptorFile,
		descriptorFormat,
		files,
		target = 'project',
		overwrite,
		recipe,
	} = args;

	const upload = [...files];
	let recipeRef: { file: string; sourceFile: string } | undefined;
	if (recipe) {
		const srcName = '_src.' + (ext(recipe.sourceFileName) || 'ttf');
		const recipeName = 'recipe.json';
		upload.push(
			{ name: srcName, blob: recipe.sourceBlob, contentType: recipe.sourceContentType },
			{
				name: recipeName,
				blob: new Blob([JSON.stringify(recipe.doc)], { type: 'application/json' }),
				contentType: 'application/json',
			},
		);
		recipeRef = { file: recipeName, sourceFile: srcName };
	}

	await putFiles(folder, upload, target, overwrite);

	const saveRes = await fetch('/api/fonts/save', {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({
			folder,
			target,
			kind: 'bitmap',
			descriptorFile,
			descriptorFormat,
			overwrite,
			recipe: recipeRef,
		}),
	});
	if (!saveRes.ok) throw await saveError(saveRes, 'Save failed.');
	const { font } = (await saveRes.json()) as { font: { name: string; id: string } };
	return { id: font.id, name: font.name };
}

/** One web-font file to upload + register: blob + its `@font-face` format token. */
export interface WebSaveFile {
	name: string;
	blob: Blob;
	contentType: string;
	format: string;
	weight?: string;
	style?: string;
}

/**
 * Save a WEB font (woff2/woff/ttf/otf) via the SAME presign → PUT → save sequence as
 * `saveBitmapFont`, but the save call carries `kind: 'web'` + the family `name` + each
 * file's `format`/`weight`/`style` (web fonts have no embedded descriptor, so the
 * server can't re-derive them). Throws on failure; resolves to the committed entry.
 */
export async function saveWebFont(args: {
	folder: string;
	name: string;
	files: WebSaveFile[];
	target?: FontTarget;
	/** Replace an existing entry with the same id (the server rejects collisions otherwise). */
	overwrite?: boolean;
}): Promise<{ id: string; name: string }> {
	const { folder, name, files, target = 'project', overwrite } = args;
	await putFiles(folder, files, target, overwrite);

	const saveRes = await fetch('/api/fonts/save', {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({
			folder,
			target,
			kind: 'web',
			name,
			overwrite,
			files: files.map((f) => ({
				file: f.name,
				format: f.format,
				weight: f.weight,
				style: f.style,
			})),
		}),
	});
	if (!saveRes.ok) throw await saveError(saveRes, 'Save failed.');
	const { font } = (await saveRes.json()) as { font: { name: string; id: string } };
	return { id: font.id, name: font.name };
}

/** Claim `folder`, mint presigned PUT URLs for `files` and upload each blob straight to R2. */
async function putFiles(
	folder: string,
	files: { name: string; blob: Blob; contentType: string }[],
	target: FontTarget,
	overwrite: boolean | undefined,
): Promise<void> {
	const byName = new Map(files.map((f) => [f.name, f]));
	const urlsRes = await fetch('/api/fonts/upload-urls', {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({
			folder,
			target,
			overwrite,
			files: files.map((f) => ({ name: f.name, contentType: f.contentType })),
		}),
	});
	if (!urlsRes.ok) throw await saveError(urlsRes, 'Failed to mint upload URLs.');
	const { uploads } = (await urlsRes.json()) as {
		uploads: { name: string; url: string; contentType: string }[];
	};

	for (const up of uploads) {
		const file = byName.get(up.name);
		if (!file) throw new Error(`Internal: no local file for "${up.name}".`);
		const put = await fetch(up.url, {
			method: 'PUT',
			headers: { 'content-type': up.contentType },
			body: file.blob,
		});
		if (!put.ok) throw new Error(`Upload of "${up.name}" failed (${put.status}).`);
	}
}

/** Delete a font (by catalog id) from the given target. Throws on failure. */
export async function deleteFont(id: string, target: FontTarget): Promise<void> {
	const res = await fetch('/api/fonts/delete', {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ id, target }),
	});
	if (!res.ok) throw new Error(await errText(res, 'Delete failed.'));
}

/** Lowercased file extension (no dot), or `''` when there is none. */
function ext(name: string): string {
	return name.split('.').pop()?.toLowerCase() ?? '';
}

/**
 * Fetch a generated bitmap font's AUTHORING re-bake recipe (`GET /api/fonts/recipe`):
 * the parsed bake-params doc + a gated stream URL for the original source TTF/OTF.
 * Returns `null` on any non-ok / parse failure / throw (no recipe ⇒ not editable).
 */
export async function fetchFontRecipe(
	id: string,
): Promise<{ doc: FontRecipeDoc; sourceUrl: string; name: string; folder: string } | null> {
	try {
		const res = await fetch('/api/fonts/recipe?id=' + encodeURIComponent(id));
		if (!res.ok) return null;
		const body = (await res.json()) as {
			recipe?: FontRecipeDoc;
			sourceUrl?: string;
			name?: string;
			folder?: string;
		};
		if (!body.recipe || !body.sourceUrl || !body.folder) return null;
		return {
			doc: body.recipe,
			sourceUrl: body.sourceUrl,
			name: body.name ?? '',
			folder: body.folder,
		};
	} catch {
		return null;
	}
}

/** A failed save response as a {@link FontSaveError}, carrying the server's 409 reason. */
async function saveError(res: Response, fallback: string): Promise<FontSaveError> {
	try {
		const body = (await res.json()) as { message?: string; error?: string };
		return new FontSaveError(body.message ?? fallback, body.error);
	} catch {
		return new FontSaveError(`${fallback} (${res.status})`);
	}
}

/** Read a JSON error `message` off a failed response, falling back to a default. */
async function errText(res: Response, fallback: string): Promise<string> {
	try {
		const body = (await res.json()) as { message?: string };
		return body.message ?? fallback;
	} catch {
		return `${fallback} (${res.status})`;
	}
}

/** One doc's part of a swap report (`$lib/server/fontSwap` `FontSwapPart`). */
export interface FontSwapPart {
	doc: string;
	label: string;
	path: '/editor' | '/flow-v2' | '/symbols';
	refs: string[];
	status: 'none' | 'planned' | 'written' | 'skipped' | 'error';
	note?: string;
}

/** What a swap found (dry run) or did (apply). */
export interface FontSwapReport {
	from: { id: string; name: string };
	to: { id: string; name: string };
	applied: boolean;
	parts: FontSwapPart[];
	rigText: { bundle: string; elements: string[] }[];
	blocked?: string;
}

/** Every font the project's game renders (own catalog + shared library) — the swap choices. */
export async function fetchSwapFonts(): Promise<CatalogFont[]> {
	try {
		const res = await fetch('/api/fonts/swap');
		if (!res.ok) return [];
		return ((await res.json()) as { fonts?: CatalogFont[] }).fonts ?? [];
	} catch {
		return [];
	}
}

/**
 * Report (dry run) or perform (`expect` set: the reference count the user confirmed) a swap of
 * `from` for `to` in `projectKey`, the project this page loaded. Throws on failure.
 */
export async function swapFont(args: {
	from: string;
	to: string;
	projectKey: string;
	expect?: number;
}): Promise<FontSwapReport> {
	const res = await fetch('/api/fonts/swap', {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ ...args, apply: args.expect !== undefined }),
	});
	if (!res.ok) throw new Error(await errText(res, 'Swap failed.'));
	return (await res.json()) as FontSwapReport;
}
