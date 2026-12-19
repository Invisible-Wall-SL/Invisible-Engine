/**
 * THE WRITES OF INVISIBLE FLIPBOOK'S `.plist` IMPORT: many clips saved at once through
 * `/api/flipbook/save`, each one conditional (`docs/design/multi-user-concurrency.md`). Nothing
 * here sends `force`.
 *
 *  1. `planImport` reads every incoming clip's stored version NOW, by the id the save will store
 *     it under. The page's list is as old as the page load, so it cannot say what an import
 *     replaces: the confirm is built from this plan instead.
 *  2. `runImport` saves each clip against what the plan read: `baseEtag: null` for an id that was
 *     free (asserts it still is), the ETag read for one that was stored (asserts it has not moved
 *     since the author was shown it). A clip that lost that race is not imported and is reported
 *     by name.
 *
 * The transport is injected ({@link fetchClipWrites}), so the gate runs these in Node.
 */
import type { FlipbookClip } from 'engine-flipbook';

import { clipIdOf } from './characterSet';
import type { ClipWrites } from './characterWrites';

export interface ImportTarget {
	clip: FlipbookClip;
	/** `null`: no clip was stored under this id. Otherwise the ETag of the one this replaces. */
	baseEtag: string | null;
}

export interface ImportResult {
	id: string;
	name: string;
	frames: number;
	/**
	 * `taken`: the id was free when planned and someone created it since. `changed`: the clip this
	 * was to replace was saved or deleted since. Neither is written.
	 */
	outcome: 'created' | 'replaced' | 'taken' | 'changed' | 'failed';
	/** Why, for `failed`. */
	note?: string;
}

export interface ImportPlan {
	targets: ImportTarget[];
	/** Clips whose stored version could not be established; never written. */
	skipped: ImportResult[];
}

const row = (clip: FlipbookClip): Pick<ImportResult, 'id' | 'name' | 'frames'> => ({
	id: clip.id,
	name: clip.name,
	frames: clip.frames.length,
});

/** Read what each incoming clip would replace. A later animation of the same id wins, as the
 *  file's own order would have had it. */
export async function planImport(
	incoming: readonly FlipbookClip[],
	writes: Pick<ClipWrites, 'read'>,
): Promise<ImportPlan> {
	const byId = new Map<string, FlipbookClip>();
	for (const clip of incoming) {
		const id = clipIdOf(clip.id);
		byId.set(id, { ...clip, id });
	}
	const plan: ImportPlan = { targets: [], skipped: [] };
	for (const clip of byId.values()) {
		const read = await writes.read(clip.id);
		if (!('status' in read)) {
			if (read.etag === null) {
				plan.skipped.push({
					...row(clip),
					outcome: 'failed',
					note: 'its stored version could not be read',
				});
			} else plan.targets.push({ clip, baseEtag: read.etag });
		} else if (read.status === 404) plan.targets.push({ clip, baseEtag: null });
		else plan.skipped.push({ ...row(clip), outcome: 'failed', note: read.message });
	}
	return plan;
}

/** The clips of a plan that replace a stored one: what the confirm names. */
export const replacedBy = (plan: ImportPlan): FlipbookClip[] =>
	plan.targets.filter((t) => t.baseEtag !== null).map((t) => t.clip);

/** Save each planned clip against the version the plan read. One result per clip, in order. */
export async function runImport(
	targets: readonly ImportTarget[],
	writes: Pick<ClipWrites, 'save'>,
): Promise<ImportResult[]> {
	const out: ImportResult[] = [];
	for (const { clip, baseEtag } of targets) {
		const saved = await writes.save(clip, baseEtag);
		if (!('status' in saved)) {
			out.push({ ...row(clip), id: saved.id, outcome: baseEtag === null ? 'created' : 'replaced' });
		} else if (saved.status === 409 && saved.error !== 'scope-mismatch') {
			out.push({ ...row(clip), outcome: baseEtag === null ? 'taken' : 'changed' });
		} else out.push({ ...row(clip), outcome: 'failed', note: saved.message });
	}
	return out;
}

const names = (results: readonly ImportResult[], outcome: ImportResult['outcome']): string =>
	results
		.filter((r) => r.outcome === outcome)
		.map((r) => r.name)
		.join(', ');

/** The import box's two lines: what landed, and each clip that did not, by name and reason. */
export function importSummary(results: readonly ImportResult[]): { note: string; error: string } {
	const landed = results.filter((r) => r.outcome === 'created' || r.outcome === 'replaced');
	const taken = names(results, 'taken');
	const changed = names(results, 'changed');
	const failed = results
		.filter((r) => r.outcome === 'failed')
		.map((r) => (r.note ? `${r.name} (${r.note})` : r.name))
		.join(', ');
	const lost = [
		taken && `created by someone else just now: ${taken}`,
		changed && `changed by someone else just now: ${changed}`,
	].filter(Boolean);
	const error = [
		lost.length ? `Not imported — ${lost.join('; ')}. Import again to see what it replaces.` : '',
		failed && `Could not be saved: ${failed}.`,
	]
		.filter(Boolean)
		.join(' ');
	return { note: `Imported ${landed.length} of ${results.length} animation(s).`, error };
}
