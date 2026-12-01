import { getObjectText } from './r2';
import { liveArtKey } from './rigFrameSourceStore';

/**
 * Frame to rig F3, the GPU redraw of what a cut's parts hide (docs/design/frame-to-rig.md §12 F3):
 * what the launcher checks of the author's picks and adds to atlas-tool's answers. atlas-tool runs
 * the job (`rig_frame_fill.py`); the sheet takes the picks (`rig_frame_parts.py`'s `gpu`).
 */

/** A GPU redraw's id, as atlas-tool names it (`rig_frame_parts.FILL_ID`). */
export const FILL_ID = /^fill-[a-z0-9]{6,40}$/;

const isRecord = (v: unknown): v is Record<string, unknown> =>
	typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * The redraws the author took (`{ part: fill }`), each a part this cut places and a redraw's id:
 * `null` when it is not such a map; nothing is `{}`.
 */
export function redrawPicks(
	value: unknown,
	placed: ReadonlySet<string>,
): Record<string, string> | null {
	if (value === undefined || value === null) return {};
	if (!isRecord(value)) return null;
	const out: Record<string, string> = {};
	for (const [part, fill] of Object.entries(value)) {
		if (typeof fill !== 'string' || !FILL_ID.test(fill) || !placed.has(part)) return null;
		out[part] = fill;
	}
	return out;
}

/** A redraw as atlas-tool keeps it (`fill.json`): its parts' passes and their state. */
export interface FillDoc {
	fill: string;
	job: string;
	status: string;
	cutEtag: string | null;
	parts: Record<string, { status: string } & Record<string, unknown>>;
	skipped?: Record<string, string>;
	[k: string]: unknown;
}

/**
 * The redraw with each part's pictures, under the cut's folder `root`: its CPU fill (`before`), what
 * the model was shown (`input`) and, once its pass is done, the GPU redraw (`after`).
 */
export function fillUrls(
	root: string,
	doc: FillDoc,
): FillDoc & { urls: Record<string, Record<string, string>> } {
	const url = (name: string) =>
		`/api/editor/asset?key=${encodeURIComponent(`${root}/fill/${doc.fill}/${name}`)}`;
	const urls: Record<string, Record<string, string>> = {};
	for (const [part, rec] of Object.entries(doc.parts ?? {}))
		urls[part] = {
			before: url(`${part}.cpu.png`),
			input: url(`${part}.in.png`),
			...(rec.status === 'done' ? { after: url(`${part}.gpu.png`) } : {}),
		};
	return { ...doc, urls };
}

/**
 * The redraw each part of a rig is drawn with now: the stamp (`rig_from_frame.gpu`) of the sheet its
 * bundle is synced from, an id that is no redraw's left out; `{}` with no such sheet or stamp.
 */
export async function currentRedraws(bundlePrefix: string): Promise<Record<string, string>> {
	const key = await liveArtKey(bundlePrefix);
	const text = key ? await getObjectText(key) : null;
	if (!text) return {};
	try {
		const gpu = (JSON.parse(text) as { rig_from_frame?: { gpu?: unknown } }).rig_from_frame?.gpu;
		if (!isRecord(gpu)) return {};
		return Object.fromEntries(
			Object.entries(gpu).filter(
				(e): e is [string, string] => typeof e[1] === 'string' && FILL_ID.test(e[1]),
			),
		);
	} catch {
		return {};
	}
}
