import { scopedFrameRef } from 'engine-layout';
import { frameStem, type EditorRegion, type RegionSet } from '../editor/editorRegions.client';

/** Where one frame is: its sheet and its rect on the sheet's page. */
export type SpriteHit = { set: RegionSet; region: EditorRegion };

/**
 * Frame name → its region, over `sheets` in order (`sets[i]` is `sheets[i]`'s read) — what
 * `SymbolSpritePreview` looks a frame up in. The first sheet to pack a name wins, so list the
 * project's sheets before the engine's built-in ones: a project atlas packing the same name then
 * overrides the engine default, as it does in the game and in the Scene Editor's canvas.
 *
 * Each region is keyed by the resolved MANIFEST (`set.assetKey`, a `.json`), by the picker's
 * SOURCE key (`sheet.key` — a `.json` manifest or a Sheet Maker prefix `.../sheets/S_Lotus/`,
 * which is what a picked sprite cell stored) and by its bare name, so a ref resolves whether it is
 * manifest-scoped, prefix-scoped or bare. The last key is its extension- and case-insensitive
 * STEM, so a coded default (`w.png`, `H1`) resolves against a region synced under another
 * extension or casing (`w.webp`, `h1.png`) — only for a stem unique within its sheet: one shared
 * by two regions (`w.png` + `w.webp`) is ambiguous and is skipped.
 *
 * Invisible Symbols' page still builds this same index inline (`+page.svelte`, the `spriteIndex`
 * effect) and is to call this instead: moving its two `Map`s out lowers that file's count in the
 * root `eslint-suppressions.json`, which has to be pruned in the same change.
 */
export function spriteIndexOf(
	sheets: readonly { key: string }[],
	sets: readonly RegionSet[],
): Map<string, SpriteHit> {
	const idx = new Map<string, SpriteHit>();
	sheets.forEach((sheet, i) => {
		const set = sets[i];
		const stemCount = new Map<string, number>();
		for (const region of set.regions) {
			const st = frameStem(region.name);
			stemCount.set(st, (stemCount.get(st) ?? 0) + 1);
		}
		for (const region of set.regions) {
			const byManifest = scopedFrameRef(set.assetKey, region.name);
			const bySource = scopedFrameRef(sheet.key, region.name);
			if (!idx.has(byManifest)) idx.set(byManifest, { set, region });
			if (!idx.has(bySource)) idx.set(bySource, { set, region });
			if (!idx.has(region.name)) idx.set(region.name, { set, region });
			const st = frameStem(region.name);
			if (stemCount.get(st) === 1 && !idx.has(st)) idx.set(st, { set, region });
		}
	});
	return idx;
}
