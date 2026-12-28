/**
 * Shared baked-font runtime — the engine-owned half of the font publish pipeline
 * (docs/design/live-assets.md → "Font export"). A game's `bake-editor-doc.mjs`
 * embeds the project's font catalog in `baked-editor-bundle.json`; these helpers
 * turn that catalog into the things a game needs at boot. Defined ONCE here so
 * every game (current and future) gets the same behaviour by calling them —
 * fixes propagate through the engine submodule, not per-game copy-paste.
 *
 * A game's `editor-scenes.ts` extracts `bundle.fonts?.catalog` (it owns its own
 * bundle import + baked/un-baked gate) and passes it in; un-baked dev passes
 * `undefined` and every helper is an inert no-op.
 */
import type { FontCatalog, FontEntry } from './fontCatalog';

/** A pixi asset entry (structurally the game's `RawAsset` for a bitmap font). */
export interface BakedFontAsset {
	type: 'font';
	src: string;
	/** The descriptor naming the uncompressed pages, when `src` is its KTX2 twin. */
	fallback?: string;
	preload: boolean;
	/** The family key to register the loaded `BitmapFont` under — the font's unique
	 *  `id`, so variants sharing a `<info face>` don't collide (see `bakedFontAssets`). */
	family: string;
}

/**
 * Bitmap fonts from a baked catalog as pixi `{type:'font'}` asset entries, keyed
 * `bakedFont/<id>`. Spread into `createApp({assets})`: `AssetsLoader` preloads the
 * descriptor before first paint. pixi's font loader installs the `BitmapFont` under
 * its `<info face>`, but several fonts can share one face (gradient variants of a
 * typeface), so that key collides. The `family: f.id` here tells `AssetsLoader` to
 * ALSO register the loaded font under `` `${id}-bitmap` `` — the unique key
 * `<CatalogText>`/`fontFamilyForRef` resolves — so `<BitmapText>` picks the right
 * variant. The `src` is `<srcBase><prefix>/<folder>/<descriptor>`.
 *
 * `srcBase` is REQUIRED, with no default, and that is the point. It used to default to the
 * page-relative `assets/`, which is correct only while the document and the bundle share a
 * folder — false for a DELIVERY, where the page is the operator's. A caller that merely forgot
 * the argument got a silently wrong URL instead of a compile error, which is how `stateApp.ts`
 * became the third path here to resolve against the page rather than the bundle. Pass
 * `bakedFontSrcBase()`; the live-runtime path (Invisible Game Maker) passes the launcher's
 * absolute `/api/deploy?…&rel=` base so a cross-origin generic bundle resolves the same files. Web fonts load via
 * {@link registerBakedWebFonts}. Empty catalog (un-baked / no fonts) ⇒ `{}`.
 *
 * `compressed` is the device's texture tier (`preferCompressedTextures` in `apps/lines`): there a
 * font the export gave KTX2 twins loads its twin descriptor ({@link FontEntry.ktx2DescriptorFile}),
 * with the plain descriptor as the `fallback` `AssetsLoader` loads if it fails.
 */
export function bakedFontAssets(
	catalog: FontCatalog | undefined,
	srcBase: string,
	compressed: boolean,
): Record<string, BakedFontAsset> {
	const out: Record<string, BakedFontAsset> = {};
	if (!catalog) return out;
	for (const f of catalog.fonts) {
		if (f.kind !== 'bitmap' || !f.descriptorFile) continue;
		const at = (file: string) => `${srcBase}${catalog.prefix}/${f.folder}/${file}`;
		out[`bakedFont/${f.id}`] = {
			type: 'font',
			...(compressed && f.ktx2DescriptorFile
				? { src: at(f.ktx2DescriptorFile), fallback: at(f.descriptorFile) }
				: { src: at(f.descriptorFile) }),
			preload: true,
			family: f.id,
		};
	}
	return out;
}

/**
 * Merge a baked project font catalog over the game's built-in font entries for
 * `registerFontCatalog`. Keyed by the unique `id`: a baked entry overrides a built-in
 * of the SAME id, and two fonts that share a family `name` (gradient variants) both
 * survive instead of one clobbering the other. Un-baked ⇒ just the built-ins (parity).
 * `prefix` is irrelevant to the engine's bitmap-vs-`<Text>` decision (it keys on
 * `id`/`kind`), so it is left empty here — the per-font `folder` in
 * {@link bakedFontAssets} drives loading.
 */
export function mergeBakedFontCatalog(
	builtins: FontEntry[],
	baked: FontCatalog | undefined,
): FontCatalog {
	const merged = new Map<string, FontEntry>(builtins.map((f) => [f.id, f]));
	for (const f of baked?.fonts ?? []) merged.set(f.id, f);
	return { prefix: '', fonts: [...merged.values()] };
}

/** One `@font-face` to register: a family the runtime draws with, and where its file is. */
export interface BakedWebFace {
	family: string;
	/** The whole CSS `src` value (`url("…")`). */
	source: string;
	weight: string;
	style: string;
}

/**
 * The faces a baked catalog's WEB fonts need. The file name is the author's own ("Bebas Neue.ttf"),
 * so the URL is encoded AND quoted: a bare `url(…)` with a space or a bracket in it is not valid
 * CSS, and the browser refuses the face without requesting the file.
 *
 * A doc stores the font's `id`, and most text turns it into the CSS `name` (`fontFamilyForRef`);
 * the coded parts drawing a plain `<Text>` (loading bar, logo, info pages) pass it through as is.
 * So a font whose two differ is registered under both, unless another font is NAMED that id.
 */
export function bakedWebFaces(catalog: FontCatalog | undefined, srcBase: string): BakedWebFace[] {
	const web = (catalog?.fonts ?? []).filter((f) => f.kind === 'web');
	const names = new Set(web.map((f) => f.name));
	return web.flatMap((f) =>
		(f.files ?? []).flatMap((wf) => {
			const path = [f.folder, wf.file].map(encodeURIComponent).join('/');
			const face = {
				source: `url("${srcBase}${catalog?.prefix}/${path}")`,
				weight: wf.weight ?? 'normal',
				style: wf.style ?? 'normal',
			};
			const families = names.has(f.id) ? [f.name] : [f.name, f.id];
			return families.map((family) => ({ family, ...face }));
		}),
	);
}

/**
 * Load a baked catalog's WEB fonts via the FontFace API (bitmap fonts go through
 * the pixi asset loader in {@link bakedFontAssets} instead) and add them to `document.fonts`,
 * so a `<Text fontFamily={name}>` renders the real face. Best-effort: a face that fails is
 * reported and skipped, and the promise never rejects. `srcBase` is required — see
 * {@link bakedFontAssets} for why it has no default. No-op server-side / un-baked / when the
 * project has no web fonts.
 *
 * Wait for it before drawing text (`stateApp.fontsReady`): pixi rasterises a `<Text>` once, so
 * one drawn while its face is still loading keeps the fallback font for good.
 */
export async function registerBakedWebFonts(
	catalog: FontCatalog | undefined,
	srcBase: string,
): Promise<void> {
	if (typeof document === 'undefined') return;
	await Promise.all(
		bakedWebFaces(catalog, srcBase).map(async ({ family, source, weight, style }) => {
			try {
				const face = new FontFace(family, source, { weight, style });
				await face.load();
				document.fonts.add(face);
			} catch (err) {
				console.warn(`[fonts] web font "${family}" (${source}) failed to load:`, err);
			}
		}),
	);
}
