import type { FontCatalog, FontEntry } from 'engine-layout';
import type { ResolvedFontTarget } from './fonts';
import { ConflictError, getObjectTextWithEtag, precondition, putObjectText } from './r2';

/** Writing a font into a `fonts.json` catalog, for every tool that adds one. */

/** Bounded CAS retries when two people save into the same catalog at once. */
const MAX_ATTEMPTS = 6;

/** The catalog already lists this id. */
export class FontExistsError extends Error {
	constructor(readonly id: string) {
		super(`The font catalog already lists "${id}".`);
	}
}

interface LoadedCatalog {
	catalog: FontCatalog;
	/** ETag of the loaded object; null when the catalog does not exist yet. */
	etag: string | null;
	/** True when an object was present (even if corrupt): it decides create or replace. */
	existed: boolean;
}

async function loadCatalog(catalogKey: string, prefix: string): Promise<LoadedCatalog> {
	const catalog: FontCatalog = { prefix, fonts: [] };
	const existing = await getObjectTextWithEtag(catalogKey);
	if (existing) {
		try {
			const parsed = JSON.parse(existing.text) as Partial<FontCatalog>;
			if (parsed && Array.isArray(parsed.fonts)) catalog.fonts = parsed.fonts;
		} catch {
			// A corrupt catalog starts clean; its etag still drives an `ifMatch`, so it is replaced
			// deliberately.
		}
	}
	return { catalog, etag: existing?.etag ?? null, existed: !!existing };
}

/**
 * Upsert `entry` by id. The collision guard runs on every attempt against a FRESH read: two people
 * could each read a catalog without the id, so the one who loses the conditional write reads again
 * and sees the winner's entry (docs/design/multi-user-concurrency.md, Phase 0).
 *
 * Throws {@link FontExistsError} for an id that is taken without `overwrite`, and `ConflictError`
 * when the catalog keeps changing.
 */
export async function commitFontEntry(
	dest: Pick<ResolvedFontTarget, 'catalogKey' | 'prefix'>,
	entry: FontEntry,
	overwrite: boolean,
): Promise<void> {
	for (let attempt = 1; ; attempt++) {
		const { catalog, etag, existed } = await loadCatalog(dest.catalogKey, dest.prefix);
		const at = catalog.fonts.findIndex((f) => f.id === entry.id);
		if (at >= 0 && !overwrite) throw new FontExistsError(entry.id);
		if (at >= 0) catalog.fonts[at] = entry;
		else catalog.fonts.push(entry);
		try {
			await putObjectText(
				dest.catalogKey,
				JSON.stringify(catalog),
				'application/json',
				precondition(existed ? (etag ?? undefined) : null),
			);
			return;
		} catch (e) {
			if (!(e instanceof ConflictError) || attempt >= MAX_ATTEMPTS) throw e;
		}
	}
}
