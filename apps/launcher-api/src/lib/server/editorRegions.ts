/**
 * Locate + parse a sheet/atlas manifest into a flat list of draggable regions
 * for the Invisible Editor. Mirrors the style of `projectAssets.ts`: read-only,
 * defensive, never throws on a missing/garbage manifest (returns empty regions).
 *
 * A sheet/atlas is a CONTAINER of frames, not a single texture. The editor lists
 * each frame as its own draggable thumbnail (cropped out of the packed page),
 * and a dropped region becomes a `SpriteNode { assetKey, region }`.
 *
 * `assetKey` is the stable identifier the node keeps AND the value the
 * `/api/editor/regions` endpoint accepts again later (so a reopened doc can
 * re-resolve its preview data). For both kinds we use the manifest's R2 key as
 * `assetKey` — for a `sheet` we resolve the manifest key under its output prefix
 * here, then hand the resolved manifest key back to the client as `assetKey`.
 */
import { pickManifestKey } from '../pickSheets';
import { createSingleFlight } from './concurrency';
import { isDeployedPageStale, pickDeployedPage } from './deployedPage';
import {
	getObjectText,
	headObject,
	listAllObjects,
	listObjects,
	objectExists,
	type ListedObject,
} from './r2';

export interface EditorRegion {
	name: string;
	x: number;
	y: number;
	w: number;
	h: number;
	rotated?: boolean;
	offX?: number;
	offY?: number;
	origW?: number;
	origH?: number;
}

export interface EditorRegionSet {
	/** Resolved manifest R2 key — the value the node stores as `assetKey`. */
	assetKey: string;
	/** R2 key of the packed page image, streamable via `/api/editor/asset`. */
	pageKey: string;
	pageWidth: number;
	pageHeight: number;
	regions: EditorRegion[];
}

/**
 * A manifest region as written by either producer.
 *
 * **Deliberately camelCase-only.** The Atlas Maker also writes trim in snake_case
 * (`off_x`/`orig_w` — `batch_atlas.py` `merge_atlas_regions`, `ui_server.py`
 * `_tp_frame_to_region`), and reading it here looks like an obvious bug fix. It is
 * not — it was tried (660c424) and reverted (see below). Do NOT "fix" it without
 * doing the two things that fix actually needs:
 *
 * 1. **Convert `off_y`.** `_tp_frame_to_region` copies TexturePacker's
 *    `spriteSourceSize.y` raw, which is Y-DOWN from the frame's top. The atlas
 *    `offsets` offY is Y-UP from the bottom — the rig runtime's mesh UV math does
 *    `v -= (originalHeight - offsetY - height) / textureHeight`. The correct value is
 *    `orig_h - h - sss.y`. Reading the raw field applies a wrong vertical offset.
 * 2. **Migrate existing rigs.** Emitting `offsets:` (see `regionsToRigAtlas`)
 *    re-bases the atlas coordinate space. Every `.irig` bakes geometry in the space
 *    it was authored in — a region attachment's `width`/`height` (`view.html`
 *    `attachRegion`) and a mesh's `uvs` are both relative to `originalWidth`. Turning
 *    trim on under frozen geometry shrinks the art by `w/orig_w` and anchors it to a
 *    corner. `⟳ Re-sync atlas` rewrites the `.atlas` but deliberately never touches
 *    the `.irig`, so it is the trigger, not the cure.
 *
 * Dropping the trim is wrong-but-consistent, and every existing rig is authored
 * against it. Fixing it is a versioned migration, not a parser tweak.
 */
interface RawRegion {
	name?: unknown;
	x?: unknown;
	y?: unknown;
	w?: unknown;
	h?: unknown;
	rotated?: unknown;
	offX?: unknown;
	offY?: unknown;
	origW?: unknown;
	origH?: unknown;
}

interface RawManifest {
	atlas?: {
		source_image?: unknown;
		source_image_path?: unknown;
		atlas_file?: unknown;
		/** R2 key of the sheet's TexturePacker JSON — the authoritative packing. */
		texturepacker_json?: unknown;
		width?: unknown;
		height?: unknown;
	};
	width?: unknown;
	height?: unknown;
	export_prefix?: unknown;
	/** Atlas-tool deploy hints — used to locate the DEPLOYED page (preferred). */
	deploy_basename?: unknown;
	deploy_path?: unknown;
	regions?: unknown;
	/** Set by a verbatim `.plist` import (`{kind:'plist'}`) — the only manifests whose frames may
	 * be TRIMMED, so the only ones that need trim pulled from the TexturePacker JSON. */
	import?: { kind?: unknown };
}

function num(v: unknown): number | undefined {
	return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

function str(v: unknown): string | undefined {
	return typeof v === 'string' && v.length > 0 ? v : undefined;
}

function isRecord(v: unknown): v is Record<string, unknown> {
	return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function basename(key: string): string {
	const i = key.lastIndexOf('/');
	return i === -1 ? key : key.slice(i + 1);
}

function isManifestKey(key: string): boolean {
	return key.endsWith('.json');
}

/**
 * Resolve a sheet/atlas identifier to its manifest R2 key.
 *
 * - An `atlas-manifest` library item already IS the manifest key (`*.json`).
 * - A `sheet` library item is the output prefix `…/output/<sheet>/`; the
 *   manifest there is `atlas_manifest_<basename>.json` (Sheet Maker naming).
 *
 * Exported so the Symbols export can canonicalize a sprite cell's sheet-prefix scoped ref
 * (`.../sheets/S_Lotus/::region`) to the real `.json` manifest key the sheet ships + registers
 * under — otherwise the flat `<prefix>::region` key it stored never lands in `loadedAssets`.
 */
export async function resolveManifestKey(sheet: string): Promise<string | null> {
	if (isManifestKey(sheet)) return sheet;
	const prefix = sheet.endsWith('/') ? sheet : `${sheet}/`;
	const listed = await listObjects(prefix, 500);
	// `pickManifestKey` is shared with the asset listing that feeds the region picker, so the key a
	// pick is SCOPED BY and the key this repair resolves to can never be different JSONs.
	return pickManifestKey(listed.keys.filter((k) => k.endsWith('.json')));
}

/**
 * `<client>/<project>/` of a manifest key (`_shared/sheets/` for a shared-library sheet), or `''`.
 *
 * A manifest's fields (`source_image_path`, `export_prefix`, `texturepacker_json`, …) are written by
 * whoever can write its project, so every R2 read they drive stays under this prefix: a manifest
 * planted in one project must not probe — or read — keys of another. It is also where the page
 * lives: an atlas BORROWED from a sibling project resolves its page in THAT project's `deploy/` and
 * `atlas/`, never the caller's (a same-stem page there carries the wrong packing).
 */
function manifestHome(manifestKey: string): string {
	const [client, project] = manifestKey.split('/');
	return client && project && manifestKey.length > client.length + project.length + 2
		? `${client}/${project}/`
		: '';
}

/** May a key named by this manifest's own fields be read? */
export function ownedByManifest(manifestKey: string, key: string | undefined): key is string {
	const home = manifestHome(manifestKey);
	return !!key && !!home && !key.includes('..') && key.startsWith(home);
}

/** The manifest's project `deploy/` (with slash), or null for a shared-library sheet, which has none. */
function manifestDeployPrefix(manifestKey: string): string | null {
	const home = manifestHome(manifestKey);
	return home && !home.startsWith('_') ? `${home}deploy/` : null;
}

/**
 * Every manifest of a project shares one `deploy/` prefix, and a page loader resolves its atlases
 * side by side — without this each one paged the whole folder again. Dedupes only overlapping
 * calls (nothing is kept once settled), so a fresh deploy is never hidden.
 */
const deployListing = createSingleFlight();

/**
 * Prefer the DEPLOYED page so the editor shows the latest Atlas Maker deploy —
 * i.e. exactly what the game loads (deploy/ is the live-asset source of truth).
 * Matches a page under `deploy/` by the sheet's basename stem (the manifest's
 * `deploy_basename`, its source-page name, or its own stem) via the shared
 * `pickDeployedPage` ranking. Returns null when nothing is deployed for this
 * sheet → the caller falls back to the source page.
 *
 * Note: this swaps only the PAGE, keeping the manifest's region rects — correct
 * ONLY when the deployed page shares the manifest's current packing. The region
 * rects come from the LIVE manifest (Atlas Maker rewrites it the instant you add
 * or re-pack a region), while `deploy/` only updates on an explicit deploy — so a
 * re-pack without a re-deploy leaves the deployed page a packing behind. Pairing
 * fresh rects with that stale page crops empty/wrong pixels (the "new region shows
 * up but the image is blank" bug). `isDeployedPageStale` decides that — and it needs
 * the SOURCE page's mtime, not just the manifest's, because a manifest re-save is not
 * evidence that any rect moved (read its comment before touching this; the mtime-only
 * version served an older page of a DIFFERENT SIZE and no reload could fix it).
 * `manifestModified` is the manifest object's mtime (epoch ms; 0 = unknown → no guard).
 */
async function findDeployedPage(
	man: RawManifest,
	manifestKey: string,
	manifestModified: number,
): Promise<string | null> {
	const deployPrefix = manifestDeployPrefix(manifestKey);
	if (!deployPrefix) return null;
	const stems = new Set<string>();
	const addStem = (s: string | undefined): void => {
		if (!s) return;
		const b = basename(s.replace(/\\/g, '/'));
		const stem = b.replace(/\.[^.]+$/, '').toLowerCase();
		if (stem) stems.add(stem);
	};
	/**
	 * Also add the name the Atlas Maker's Deploy would have WRITTEN for this page.
	 *
	 * A deploy lands at `deploy/<path>/<out_base>.<ext>`, where `out_base` is the manifest's
	 * `deploy_basename` or — absent that — its stem with `atlas_manifest_` stripped. Neither
	 * of the two names a pack atlas carries matches that: its page is `<stem>_new.webp` (the
	 * Atlas Maker's own composed output, which Deploy renames) and its manifest key is
	 * `atlas_manifest_<stem>.json`. So a from-scratch atlas with no `deploy_basename` set
	 * matched NOTHING under `deploy/` and could never show its deployed page.
	 */
	const addDeployName = (s: string | undefined): void => {
		if (!s) return;
		const b = basename(s.replace(/\\/g, '/'));
		const stem = b.replace(/\.[^.]+$/, '').toLowerCase();
		const out = stem.replace(/^atlas_manifest_/, '').replace(/_new$/, '');
		if (out && out !== stem) stems.add(out);
	};
	addStem(str(man.deploy_basename));
	addStem(str(man.atlas?.source_image_path));
	addStem(str(man.atlas?.source_image));
	addStem(manifestKey);
	addDeployName(str(man.atlas?.source_image_path));
	addDeployName(manifestKey);
	if (stems.size === 0) return null;

	let objs: ListedObject[];
	try {
		objs = await deployListing(deployPrefix, () => listAllObjects(deployPrefix));
	} catch {
		return null;
	}
	const picked = pickDeployedPage(objs, stems, deployPrefix);
	if (!picked) return null;

	// Stale-deploy guard — fall back to the source page only when it is the BETTER page
	// (see `isDeployedPageStale`). The manifest-newer-than-deploy test below is just the
	// cheap half of that rule, used to decide whether the extra HEAD is worth paying for
	// on this hot path; the predicate re-tests it and stays the single source of truth.
	const deployedModified = objs.find((o) => o.key === picked)?.lastModified ?? 0;
	if (manifestModified <= 0 || deployedModified <= 0 || deployedModified >= manifestModified) {
		return picked;
	}
	const sourceKey = str(man.atlas?.source_image_path);
	let sourceModified = 0;
	if (ownedByManifest(manifestKey, sourceKey)) {
		try {
			sourceModified = (await headObject(sourceKey))?.lastModified ?? 0;
		} catch {
			sourceModified = 0;
		}
	}
	return isDeployedPageStale(deployedModified, sourceModified, manifestModified) ? null : picked;
}

/**
 * The source-page keys to probe, in order — the manifest's `source_image_path`, then its page
 * basename (`.png`/`.webp`/as given) in the manifest's folder, its `export_prefix` and its project's
 * atlas output — each kept only inside the manifest's own project (`ownedByManifest`).
 */
function pageCandidates(man: RawManifest, manifestKey: string): string[] {
	const out: string[] = [];
	const direct = str(man.atlas?.source_image_path);
	if (direct) out.push(direct);
	const rawName = str(man.atlas?.source_image) ?? direct;
	if (rawName) {
		// Strip any local/Windows directory components → bare filename.
		const base = rawName.replace(/\\/g, '/').split('/').pop() ?? rawName;
		const stem = base.replace(/\.[^.]+$/, '');
		const home = manifestHome(manifestKey);
		const sheetExport = str(man.export_prefix);
		const dirs = [
			manifestKey.slice(0, manifestKey.lastIndexOf('/') + 1),
			sheetExport ? `${sheetExport}/` : '',
			home && !home.startsWith('_') ? `${home}atlas/` : '',
		];
		for (const dir of dirs.filter((d) => d.length > 0)) {
			out.push(`${dir}${stem}.png`, `${dir}${stem}.webp`, `${dir}${base}`);
		}
	}
	return [...new Set(out)].filter((key) => ownedByManifest(manifestKey, key));
}

/**
 * Resolve the packed page image to a real R2 key inside the manifest's project. The
 * manifest's `source_image_path` is an R2 key when authored by the cloud Sheet
 * Maker (B14); legacy manifests carry a local Windows path in `source_image`.
 * In the latter case we resolve by basename against the manifest's own folder
 * and its project's atlas output prefix, tolerating a `.png`/`.webp` mismatch.
 */
async function resolvePageKey(
	man: RawManifest,
	manifestKey: string,
	manifestModified: number,
): Promise<string | null> {
	// Prefer the deployed page so the editor reflects the latest deploy — unless a NEWER
	// source page proves a re-pack hasn't shipped yet, in which case `findDeployedPage`
	// returns null and we fall through to that source page.
	const deployed = await findDeployedPage(man, manifestKey, manifestModified);
	if (deployed) return deployed;
	for (const candidate of pageCandidates(man, manifestKey)) {
		if (await objectExists(candidate)) return candidate;
	}
	return null;
}

function parseRegions(raw: unknown): EditorRegion[] {
	if (!Array.isArray(raw)) return [];
	const out: EditorRegion[] = [];
	for (const r of raw as RawRegion[]) {
		const name = str(r.name);
		const x = num(r.x);
		const y = num(r.y);
		const w = num(r.w);
		const h = num(r.h);
		if (!name || x === undefined || y === undefined || w === undefined || h === undefined) {
			continue;
		}
		const region: EditorRegion = { name, x, y, w, h };
		if (r.rotated === true) region.rotated = true;
		const offX = num(r.offX);
		const offY = num(r.offY);
		const origW = num(r.origW);
		const origH = num(r.origH);
		if (offX !== undefined) region.offX = offX;
		if (offY !== undefined) region.offY = offY;
		if (origW !== undefined) region.origW = origW;
		if (origH !== undefined) region.origH = origH;
		out.push(region);
	}
	return out;
}

/**
 * A TexturePacker frame's UPRIGHT `w/h`. `frame.w/h` already IS the upright size in every file
 * written to the convention — TexturePacker's own, the Atlas Maker's, the `.plist` import's, and
 * the Sheet Maker's since 2026-11-10 — and there `spriteSourceSize.w/h` equals it. Sheet Maker
 * exports before that swapped a ROTATED frame's `frame.w/h` to its on-page footprint while
 * `spriteSourceSize` kept the upright size, and those files are still in R2 (every rotated
 * `bookofborutremake` sheet), so a rotated frame that is exactly its `spriteSourceSize`
 * transposed is that legacy form: read it back upright. A square frame reads the same either way.
 */
function uprightFrameSize(
	w: number,
	h: number,
	rotated: boolean,
	sss: Record<string, unknown>,
): { w: number; h: number } {
	const legacyFootprint = rotated && w !== h && num(sss.w) === h && num(sss.h) === w;
	return legacyFootprint ? { w: h, h: w } : { w, h };
}

/**
 * Detect + normalize a **TexturePacker** (json-hash or json-array) manifest into
 * the Invisible shape this module already parses, so a game's own atlas (e.g.
 * Book of Borut's `reels_frame.json`) renders in the editor with NO conversion
 * step — drop the `.json` + page image in R2 and the editor reads it directly.
 *
 * TexturePacker per-frame: `{ frame:{x,y,w,h}, rotated, spriteSourceSize:{x,y,w,h},
 * sourceSize:{w,h} }`. Maps to the Invisible region: `frame.x/y` → on-page origin and
 * `frame.w/h` → the UPRIGHT size, rotated or not (TexturePacker's convention, the one PixiJS's
 * `Spritesheet` reads: a rotated frame sits on the page as `(h×w)`); `spriteSourceSize.x/y` →
 * trim `offX/offY`; `sourceSize` → `origW/origH`. Page + size come from `meta.image` /
 * `meta.size`. Returns `null` if not TexturePacker.
 */
function texturePackerToInvisible(raw: unknown): RawManifest | null {
	if (!isRecord(raw)) return null;
	const frames = raw.frames;
	const meta = isRecord(raw.meta) ? raw.meta : null;
	if (!meta || (!isRecord(frames) && !Array.isArray(frames))) return null;

	const entries: [string, unknown][] = Array.isArray(frames)
		? frames.map((f) => [isRecord(f) ? (str(f.filename) ?? '') : '', f])
		: Object.entries(frames as Record<string, unknown>);

	const regions: RawRegion[] = [];
	for (const [name, f] of entries) {
		if (!name || !isRecord(f)) continue;
		const fr = isRecord(f.frame) ? f.frame : {};
		const sss = isRecord(f.spriteSourceSize) ? f.spriteSourceSize : {};
		const src = isRecord(f.sourceSize) ? f.sourceSize : {};
		const rotated = f.rotated === true;
		const { w, h } = uprightFrameSize(num(fr.w) ?? 0, num(fr.h) ?? 0, rotated, sss);
		regions.push({
			name,
			x: num(fr.x) ?? 0,
			y: num(fr.y) ?? 0,
			w,
			h,
			rotated,
			offX: num(sss.x) ?? 0,
			offY: num(sss.y) ?? 0,
			origW: num(src.w) ?? w,
			origH: num(src.h) ?? h,
		});
	}

	const size = isRecord(meta.size) ? meta.size : {};
	const w = num(size.w) ?? 0;
	const h = num(size.h) ?? 0;
	return {
		atlas: { source_image: str(meta.image), width: w, height: h },
		width: w,
		height: h,
		regions,
	};
}

/**
 * Reconcile a manifest's cached region geometry against the sheet's TexturePacker JSON (the
 * `atlas.texturepacker_json` the manifest already references) — the packer's own, authoritative
 * description of the packed page the bundle ships. Three jobs:
 *
 *  1. GEOMETRY for a region listed but WITHOUT `x/y/w/h` — a sprite added to the sheet before
 *     the atlas was re-composed, so the entry exists yet never got coordinates.
 *  2. PLACEMENT + ROTATION for a region that HAS geometry but whose cached `x/y/w/h/rotated`
 *     DRIFTED from the packer output. The manifest's `regions` carry a CACHE of the on-page
 *     rect, and a re-pack (or an FX-variant regenerate) can move/rotate a frame on the page
 *     while leaving that cache stale — e.g. `T_VFX_AnticipationLine_shine` cached as
 *     `rotated:false` at the WRONG (x,y) when the page (and the sibling `.atlas` + TP JSON) has
 *     it `rotate:90` at another slot. Trusting the stale rect makes the Rigger sample an
 *     un-rotated, over-tall page rect that bleeds into the neighbour below (a frame with a
 *     circle-burst tacked underneath). The TP JSON `frame` matches the actual page pixels, so it
 *     wins. TRIM (`offX/offY/origW/origH`) is deliberately NEVER overridden here — see the
 *     `RawRegion` landmine: introducing/altering trim re-bases the coordinate space every frozen
 *     `.irig` mesh (and every editor sprite) was authored against.
 *  3. TRIM (`offX/offY/origW/origH`) for a region that HAS geometry but no trim — the plist case.
 *     `build_manifest` writes only `x/y/w/h`, so a trimmed frame arrives with its tight packed
 *     size and no idea it sits inside a larger canvas, and every renderer contain-fits the tight
 *     rect independently → the art pulses in size. The trim DOES exist in the TP JSON
 *     (`spriteSourceSize`/`sourceSize`), so pull it in by name (plist imports only — the sole
 *     path that trims a frame).
 *
 * Mutates `regions` in place. One extra R2 read whenever the manifest references a TP JSON (the
 * reconcile in job 2 can't be detected without reading it); a manifest with no TP JSON fetches
 * nothing.
 */
async function backfillMissingGeometry(
	man: RawManifest,
	manifestKey: string,
	regions: EditorRegion[],
): Promise<void> {
	const tpKey = str(man.atlas?.texturepacker_json);
	if (!ownedByManifest(manifestKey, tpKey)) return;
	const stem = (n: string): string => n.replace(/\.[^.]+$/, '').toLowerCase();
	const have = new Set(regions.map((r) => stem(r.name)));
	const listed = Array.isArray(man.regions) ? (man.regions as RawRegion[]) : [];
	const missing = listed
		.map((r) => str(r.name))
		.filter((n): n is string => !!n && !have.has(stem(n)));
	// Trim backfill applies ONLY to a verbatim plist import — the sole path that trims a frame.
	// Every normal Sheet Maker sheet centres art in its cell (untrimmed). A region with geometry
	// but no `origW` never learned its untrimmed size.
	const isPlistImport = isRecord(man.import) && man.import.kind === 'plist';
	const needTrim = isPlistImport ? regions.filter((r) => r.origW === undefined) : [];

	const text = await getObjectText(tpKey);
	if (!text) return;
	let tp: unknown;
	try {
		tp = JSON.parse(text);
	} catch {
		return;
	}
	const conv = texturePackerToInvisible(tp);
	if (!conv) return;
	const tpByStem = new Map(parseRegions(conv.regions).map((r) => [stem(r.name), r]));

	// Job 2 — reconcile stale on-page placement + rotation against the packer output (which
	// matches the actual page pixels). Placement/rotation ONLY, never trim (RawRegion landmine).
	for (const r of regions) {
		const tpR = tpByStem.get(stem(r.name));
		if (!tpR) continue;
		const rot = tpR.rotated === true;
		if (
			r.x === tpR.x &&
			r.y === tpR.y &&
			r.w === tpR.w &&
			r.h === tpR.h &&
			(r.rotated === true) === rot
		) {
			continue;
		}
		r.x = tpR.x;
		r.y = tpR.y;
		r.w = tpR.w;
		r.h = tpR.h;
		if (rot) r.rotated = true;
		else delete r.rotated;
	}

	// Job 3 — copy trim onto plist-import regions that lack it. The TP JSON shares the manifest's
	// coordinate space, so its `offX/offY/origW/origH` apply as-is.
	for (const r of needTrim) {
		const tpR = tpByStem.get(stem(r.name));
		if (!tpR || tpR.origW === undefined) continue;
		r.offX = tpR.offX;
		r.offY = tpR.offY;
		r.origW = tpR.origW;
		r.origH = tpR.origH;
	}

	// Job 1 — add regions the manifest lists without coordinates (`w/h` upright, like every
	// other region here).
	for (const name of missing) {
		const found = tpByStem.get(stem(name));
		if (!found) continue;
		regions.push({ ...found, name }); // keep the manifest's (extensionless) name
	}
}

/**
 * Locate, parse and resolve a sheet/atlas into its region set. Returns an empty
 * set (never null/throws) when nothing usable is found, so the endpoint can
 * always answer `{ regions: [] }` with a clear shape instead of 500-ing.
 */
export async function loadRegionSet(sheet: string): Promise<EditorRegionSet> {
	const empty: EditorRegionSet = {
		assetKey: sheet,
		pageKey: '',
		pageWidth: 0,
		pageHeight: 0,
		regions: [],
	};

	const manifestKey = await resolveManifestKey(sheet);
	if (!manifestKey) return empty;

	// Fetch the manifest bytes + its mtime together: the mtime lets `resolvePageKey`
	// reject a deployed page that predates this (re-packed) manifest.
	const [text, head] = await Promise.all([getObjectText(manifestKey), headObject(manifestKey)]);
	if (!text) return { ...empty, assetKey: manifestKey };
	const manifestModified = head?.lastModified ?? 0;

	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch {
		return { ...empty, assetKey: manifestKey };
	}
	// A game's own TexturePacker atlas (json-hash/array) is read directly — no
	// conversion step. Falls through to the Invisible manifest shape otherwise.
	const man: RawManifest = texturePackerToInvisible(parsed) ?? (parsed as RawManifest);

	const regions = parseRegions(man.regions);
	await backfillMissingGeometry(man, manifestKey, regions);
	const pageKey = await resolvePageKey(man, manifestKey, manifestModified);
	const pageWidth = num(man.atlas?.width) ?? num(man.width) ?? 0;
	const pageHeight = num(man.atlas?.height) ?? num(man.height) ?? 0;

	return {
		assetKey: manifestKey,
		pageKey: pageKey ?? '',
		pageWidth,
		pageHeight,
		regions,
	};
}
