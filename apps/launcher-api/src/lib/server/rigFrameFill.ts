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
 * The redraws the author took (`{ part: fill }`) for the parts this cut places: `null` when it is no
 * such map (an id that is no redraw's). A pick for a part the cut no longer places (its module left
 * out: a hand drawn into its forearm) is dropped, not refused; nothing is `{}`.
 */
export function redrawPicks(
	value: unknown,
	placed: ReadonlySet<string>,
): Record<string, string> | null {
	if (value === undefined || value === null) return {};
	if (!isRecord(value)) return null;
	const out: Record<string, string> = {};
	for (const [part, fill] of Object.entries(value)) {
		if (typeof fill !== 'string' || !FILL_ID.test(fill)) return null;
		if (placed.has(part)) out[part] = fill;
	}
	return out;
}

/**
 * A redraw's quality (`rig_frame_fill.QUALITIES`): `standard`, one GPU pass per part; `detail` (High
 * detail), a GPU pass per crop round each hidden area, at the part's own resolution or more; `patch`
 * (🧵 Patch fill), no GPU: what each part hides filled on the CPU with patches of its own pixels.
 */
export const QUALITIES = ['standard', 'detail', 'patch'] as const;
export type Quality = (typeof QUALITIES)[number];

/** The quality a request asks for: `standard` when it names none, `null` for one that is no quality. */
export function fillQuality(value: unknown): Quality | null {
	if (value === undefined || value === null) return 'standard';
	return QUALITIES.find((q) => q === value) ?? null;
}

/**
 * Where a GPU redraw runs (`rig_frame_fill.RUN_ON`): `serverless`, RunPod's serverless endpoint (the
 * default: no pod to start or stop); `rndPod`, an R&D pod someone started on /comfyui; `local`, the
 * author's own ComfyUI through the tunnel; `openai`, OpenAI's GPT Image (atlas-tool's own key, billed
 * per pass). Not the project's ⚙ Run generation on, which is the Atlas Maker's.
 */
export const RUN_ONS = ['serverless', 'rndPod', 'local', 'openai'] as const;
export type RunOn = (typeof RUN_ONS)[number];

/** Where a request asks a redraw to run: `serverless` when it names nowhere, `null` for no such place. */
export function fillRunOn(value: unknown): RunOn | null {
	if (value === undefined || value === null) return 'serverless';
	return RUN_ONS.find((r) => r === value) ?? null;
}

/** A redraw as atlas-tool keeps it (`fill.json`): its parts' passes and their state. */
export interface FillDoc {
	fill: string;
	job: string;
	status: string;
	cutEtag: string | null;
	quality?: string;
	/** `rig_frame_fill.REDRAW_VERSION` when it was made; absent on one made before redraws had it. */
	redraw?: number;
	parts: Record<string, { status: string } & Record<string, unknown>>;
	skipped?: Record<string, string>;
	[k: string]: unknown;
}

/**
 * What the page is told of a part's passes: their state, how many (`passes`) and which is next
 * (`crop`), the GPU seconds they take, about (`estSeconds`, and `standardSeconds` for one
 * Standard pass), and the print of the canvas it was made on (`canvas`, which `fillCheck`'s
 * compares with); never where they ran (a job id, a prompt id, a worker) or the crops' geometry.
 */
const PART_FIELDS = [
	'status',
	'made_px',
	'error',
	'seconds',
	'passes',
	'crop',
	'estSeconds',
	'standardSeconds',
	'canvas',
] as const;

/** A redraw as the page reads it, with each part's pictures. */
export interface PublicFill {
	fill: string;
	job: string;
	status: string;
	cutEtag: string | null;
	quality: Quality;
	/** The redraw's version it was made at, 0 for one made before redraws recorded it. */
	redraw: number;
	made?: string;
	parts: Record<string, Partial<Record<(typeof PART_FIELDS)[number], unknown>>>;
	skipped: Record<string, string>;
	urls: Record<string, Record<string, string>>;
}

/**
 * The redraw as the page reads it, under the cut's folder `root`: what it needs and no more (not who
 * queued it, where it ran or the GPU's job ids), with each part's pictures: its CPU fill (`before`),
 * what the model was shown (`input`) and, once its pass is done, the GPU redraw (`after`).
 */
export function fillUrls(root: string, doc: FillDoc): PublicFill {
	const url = (name: string) =>
		`/api/editor/asset?key=${encodeURIComponent(`${root}/fill/${doc.fill}/${name}`)}`;
	const urls: Record<string, Record<string, string>> = {};
	const parts: PublicFill['parts'] = {};
	for (const [part, rec] of Object.entries(doc.parts ?? {})) {
		parts[part] = Object.fromEntries(
			PART_FIELDS.filter((k) => rec[k] !== undefined).map((k) => [k, rec[k]]),
		);
		urls[part] = {
			before: url(`${part}.cpu.png`),
			input: url(`${part}.in.png`),
			...(rec.status === 'done' ? { after: url(`${part}.gpu.png`) } : {}),
		};
	}
	return {
		fill: doc.fill,
		job: doc.job,
		status: doc.status,
		cutEtag: doc.cutEtag ?? null,
		quality: fillQuality(doc.quality) ?? 'standard',
		redraw: Number.isSafeInteger(doc.redraw) ? (doc.redraw as number) : 0,
		...(typeof doc.made === 'string' ? { made: doc.made } : {}),
		parts,
		skipped: { ...(doc.skipped ?? {}) },
		urls,
	};
}

/** One part of the open cut as a redraw would be made on it now (`rig_frame_fill.check`). */
export interface CheckedPart {
	/** Its canvas's print: a redraw recording another was made on an earlier cut. */
	canvas: string;
	made_px: number;
	/** Why 🎨 would leave it on its CPU fill. */
	skipped?: string;
	/** Its canvas, CPU fill and all, as a PNG data URL (not a prop's). */
	cpu?: string;
}

/** The open cut's parts now, and the redraw's version (`redraw`) a redraw made today records. */
export interface FillCheck {
	redraw: number;
	parts: Record<string, CheckedPart>;
}

const CANVAS_PRINT = /^[0-9a-f]{16}$/;
const PART_NAME = /^[A-Za-z0-9_]{1,64}$/;
const PNG_DATA_URL = /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/;

/** atlas-tool's check as the page reads it: `null` for an answer that is no such thing. */
export function fillCheck(value: unknown): FillCheck | null {
	if (!isRecord(value) || !Number.isSafeInteger(value.redraw) || !isRecord(value.parts))
		return null;
	const parts: Record<string, CheckedPart> = {};
	for (const [name, rec] of Object.entries(value.parts)) {
		if (!PART_NAME.test(name) || !isRecord(rec)) return null;
		if (typeof rec.canvas !== 'string' || !CANVAS_PRINT.test(rec.canvas)) return null;
		if (!Number.isSafeInteger(rec.made_px)) return null;
		parts[name] = {
			canvas: rec.canvas,
			made_px: rec.made_px as number,
			...(typeof rec.skipped === 'string' ? { skipped: rec.skipped } : {}),
			...(typeof rec.cpu === 'string' && PNG_DATA_URL.test(rec.cpu) ? { cpu: rec.cpu } : {}),
		};
	}
	return { redraw: value.redraw as number, parts };
}

/**
 * Why atlas-tool queued nothing (`rig_frame_fill.start`'s `skipped` when no part it was asked for
 * hides enough to redraw): `{ part: why }`, anything else dropped.
 */
export function fillSkipped(value: unknown): Record<string, string> {
	if (!isRecord(value)) return {};
	return Object.fromEntries(
		Object.entries(value).filter(
			(e): e is [string, string] => PART_NAME.test(e[0]) && typeof e[1] === 'string',
		),
	);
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
