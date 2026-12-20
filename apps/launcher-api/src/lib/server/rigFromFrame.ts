/**
 * Frame to rig, the cut's launcher half (docs/design/frame-to-rig.md §5, phase F1).
 *
 * The Rigger names a Flipbook clip, a frame of it and the joints it tracked there; this resolves
 * the frame to the sheet page and region the clip draws it from, on the clip's canvas (every
 * frame at its untrimmed size, as `rigger-motion`'s `clipFrames` draws it, so the track's
 * normalised points land on the same pixels), and the template to the slots the cut reads. The
 * cut itself is atlas-tool's (`rig_from_frame.py`), which writes the job's files under
 * `<client>/<project>/rig-from-frame/<job>/` — authoring scratch, never baked (rule 8).
 */
import { clipFrameRefs, type FlipbookClip } from 'engine-flipbook';
import sharp, { type Metadata } from 'sharp';
import { loadRegionSet, type EditorRegion, type EditorRegionSet } from './editorRegions';
import { isProjectArtAllowed, type ArtReader } from './projectArtScope';
import { projectPrefix } from './projectPaths';
import { getObjectBytesBounded, getObjectText, headObject } from './r2';
import {
	CHARACTER_SHEET_NAME,
	SHEET_PICTURE_FILE,
	bareEtag,
	characterSheetOf,
	characterSheetsRoot,
} from './rigFrameKeys';
import { frameFitMissing } from './rigFrameFit';
import { rigTemplateForNewRig } from './rigTemplateStore';

/** The parts the cut makes and needs: a template without them is not one it can cut for. */
export const CUT_REQUIRED_PARTS = [
	'torso',
	'head',
	'upper_arm_l',
	'lower_arm_l',
	'upper_arm_r',
	'lower_arm_r',
] as const;
export { JOB_ID, applyCutEdits, labelCounts } from './rigCutEdits';
export {
	CHARACTER_SHEET_NAME,
	SHEET_PICTURE_FILE,
	bareEtag,
	characterSheetClip,
	characterSheetJob,
	characterSheetOf,
	characterSheetsRoot,
	jobRoot,
	partsSheetName,
} from './rigFrameKeys';
export const BACKGROUND = 255;
const MAX_SIDE = 4096;
/** A character sheet is read at most this big: a 4096 px RGBA PNG with no compression at all. */
const MAX_SHEET_BYTES = 4096 * 4096 * 4;

export interface CutFrame {
	pageKey: string;
	region: Pick<EditorRegion, 'x' | 'y' | 'w' | 'h' | 'rotated' | 'offX' | 'offY'>;
	canvas: [number, number];
}

export type Resolved<T> = { ok: true; value: T } | { ok: false; status: number; message: string };

/** The clip's frame `index` as the cut reads it, or why it cannot be read. */
export async function resolveClipFrame(
	clip: Pick<FlipbookClip, 'assetKey' | 'frames'>,
	index: number,
	scope: { prefixes: string[]; clientKey: string; projectKey: string },
	reader: ArtReader,
): Promise<Resolved<CutFrame>> {
	const refs = clipFrameRefs(clip);
	if (!Number.isInteger(index) || index < 0 || index >= refs.length)
		return { ok: false, status: 400, message: 'That frame is not in the clip.' };
	const sets = new Map<string, Promise<EditorRegionSet>>();
	const set = (key: string) => {
		let p = sets.get(key);
		if (!p) sets.set(key, (p = loadRegionSet(key)));
		return p;
	};
	let fullW = 0;
	let fullH = 0;
	let chosen: { region: EditorRegion; pageKey: string } | null = null;
	for (const [i, ref] of refs.entries()) {
		const s = await set(ref.assetKey);
		const region = s.regions.find((r) => r.name === ref.region);
		if (!region)
			return {
				ok: false,
				status: 422,
				message: `The clip's frame "${ref.region}" is not in its sheet.`,
			};
		fullW = Math.max(fullW, region.origW ?? region.w);
		fullH = Math.max(fullH, region.origH ?? region.h);
		if (i === index) chosen = { region, pageKey: s.pageKey };
	}
	if (!chosen?.pageKey)
		return { ok: false, status: 422, message: "The frame's sheet has no page image." };
	if (
		!(await isProjectArtAllowed(
			chosen.pageKey,
			scope.prefixes,
			scope.clientKey,
			scope.projectKey,
			reader,
		))
	)
		return { ok: false, status: 403, message: "The frame's sheet is not in this project." };
	// The cut writes under this project and reads only its art: a frame drawn from a shared sheet
	// is cut from its own project's copy once it has one.
	if (!chosen.pageKey.startsWith(`${projectPrefix(scope.clientKey, scope.projectKey)}/`))
		return {
			ok: false,
			status: 422,
			message:
				'The frame comes from a sheet shared from another project; cut a clip of this project.',
		};
	if (fullW > MAX_SIDE || fullH > MAX_SIDE)
		return { ok: false, status: 422, message: `The clip's frames are larger than ${MAX_SIDE} px.` };
	const { x, y, w, h, rotated, offX, offY } = chosen.region;
	return {
		ok: true,
		value: {
			pageKey: chosen.pageKey,
			region: { x, y, w, h, rotated, offX, offY },
			canvas: [fullW, fullH],
		},
	};
}

/**
 * A character sheet as the cut reads it (§12 F2m): the whole picture, on a canvas its own size, and
 * the picture's version (its ETag, bare). Its key must be in the project's scope; a picture gone, past
 * the cut's size, or replaced since the page read `version` (when given) is refused.
 */
export async function resolveCharacterSheet(
	name: string,
	scope: { prefixes: string[]; clientKey: string; projectKey: string },
	version?: string,
): Promise<Resolved<CutFrame & { version: string }>> {
	if (!CHARACTER_SHEET_NAME.test(name))
		return { ok: false, status: 400, message: 'That is no character sheet name.' };
	const pageKey = `${characterSheetsRoot(scope.clientKey, scope.projectKey)}/${name}`;
	if (!scope.prefixes.some((p) => pageKey.startsWith(p)))
		return { ok: false, status: 403, message: 'The character sheet is not in this project.' };
	const head = await headObject(pageKey);
	if (!head) return { ok: false, status: 404, message: 'That character sheet is gone.' };
	const replaced = {
		ok: false as const,
		status: 409,
		message:
			"The character sheet's picture was replaced since this page read it: it is read again.",
	};
	if (version !== undefined && version !== bareEtag(head.etag)) return replaced;
	const got = await getObjectBytesBounded(pageKey, MAX_SHEET_BYTES, head.etag ?? undefined);
	if (got === null) return { ok: false, status: 404, message: 'That character sheet is gone.' };
	if (got === 'changed') return replaced;
	if (got === 'large')
		return { ok: false, status: 413, message: 'The character sheet is too large a file.' };
	let meta: Metadata;
	try {
		meta = await sharp(got).metadata();
	} catch {
		return { ok: false, status: 422, message: 'The character sheet is not a readable picture.' };
	}
	const { width: w = 0, height: h = 0 } = meta;
	if (!w || !h) return { ok: false, status: 422, message: 'The character sheet has no size.' };
	if (w > MAX_SIDE || h > MAX_SIDE)
		return {
			ok: false,
			status: 422,
			message: `The character sheet is larger than ${MAX_SIDE} px.`,
		};
	return {
		ok: true,
		value: {
			pageKey,
			region: { x: 0, y: 0, w, h, rotated: false, offX: 0, offY: 0 },
			canvas: [w, h],
			version: bareEtag(head.etag),
		},
	};
}

/**
 * Whether a character sheet's cut is of a picture since replaced: the picture it records it was cut
 * from is not `now` (the picture's ETag; undefined, it is read). A cut from before that record, or of
 * a picture removed since, is not.
 */
export async function characterSheetCutStale(
	cutRoot: string,
	pictureKey: string,
	now?: string,
): Promise<boolean> {
	const text = await getObjectText(`${cutRoot}/${SHEET_PICTURE_FILE}`);
	if (!text) return false;
	let cutFrom: string;
	try {
		cutFrom = bareEtag((JSON.parse(text) as { etag?: string }).etag);
	} catch {
		return false;
	}
	const current = now ?? bareEtag((await headObject(pictureKey))?.etag);
	return !!current && cutFrom !== current;
}

/** The URLs the page draws a cut from, cache-busted. */
export function cutUrls(
	root: string,
): Record<'frame' | 'labels' | 'overlay' | 'track' | 'source', string> {
	const v = Date.now().toString(36);
	const url = (name: string) =>
		`/api/editor/asset?key=${encodeURIComponent(`${root}/${name}`)}&v=${v}`;
	return {
		frame: url('frame.png'),
		labels: url('labels.png'),
		overlay: url('overlay.png'),
		track: url('track.json'),
		// The frame as drawn, kept by a cut that took its background off (`matte`).
		source: url('source.png'),
	};
}

/** Where a frame's pixels are: its page and region. */
export function frameKey(pageKey: string, r: Pick<EditorRegion, 'x' | 'y' | 'w' | 'h'>): string {
	return `${pageKey}|${r.x}|${r.y}|${r.w}|${r.h}`;
}

/** Each frame of the clip by where its pixels are ({@link frameKey}), so a cut made before cuts
 * named their clip is still found by the frame it was cut from. */
export async function clipFrameKeys(
	clip: Pick<FlipbookClip, 'assetKey' | 'frames'>,
): Promise<Map<string, number>> {
	const sets = new Map<string, Promise<EditorRegionSet>>();
	const out = new Map<string, number>();
	for (const [i, ref] of clipFrameRefs(clip).entries()) {
		let p = sets.get(ref.assetKey);
		if (!p) sets.set(ref.assetKey, (p = loadRegionSet(ref.assetKey)));
		const s = await p;
		const r = s.regions.find((x) => x.name === ref.region);
		if (r && s.pageKey && !out.has(frameKey(s.pageKey, r))) out.set(frameKey(s.pageKey, r), i);
	}
	return out;
}

/** The fields of a stored `cut.json` the launcher reads. */
export interface StoredCut {
	job: string;
	template: string;
	size: [number, number];
	names: string[];
	parts: { name: string; px: number }[];
	props: {
		name: string;
		bone: string;
		before?: string;
		after?: string;
		host: string;
		take?: boolean;
		motion?: string;
		/** How it is seen through (`rigCutEdits.PropLens`); none: glasses are, anything else is not. */
		lens?: 'auto' | 'off' | number;
		boneSet?: boolean;
		px?: number;
	}[];
	source?: { pageKey: string; region: Pick<EditorRegion, 'x' | 'y' | 'w' | 'h'> };
	/** Per-part frames: a part taken from another kept cut of the clip, by its job. */
	sources?: Record<string, string>;
	clip?: { id: string; frame: number };
	edited?: string;
	/** The frame was drawn on an opaque background, which the cut took off (frame-to-rig §4.3b):
	 * how (`by`: cpu, gpu or sam), why not as asked, and the author's settings it ran. Its outline
	 * is the author's to brush. */
	matte?: { asked: string; by: string; note?: string; settings?: CutMatte };
}

/** How a cut takes an opaque frame's background off: the CPU's key, or BiRefNet on the GPU. */
export const CUT_BACKGROUNDS = ['cpu', 'gpu'] as const;
export type CutBackground = (typeof CUT_BACKGROUNDS)[number];

export function cutBackgroundOf(v: unknown): CutBackground {
	return CUT_BACKGROUNDS.find((b) => b === v) ?? 'cpu';
}

/** The author's settings for taking an opaque frame's background off (§4.3b; atlas-tool's
 * `rig_frame_matte.settings_of` is the authority, and clamps each to its range). */
export const CUT_REMOVERS = ['key', 'sam', 'gpu'] as const;
export interface CutMatte {
	remover?: (typeof CUT_REMOVERS)[number];
	tolerance?: number;
	threshold?: number;
	refine?: boolean;
	grow?: number;
	feather?: number;
	add?: [number, number][];
	remove?: [number, number][];
}
const MATTE_NUMBERS = ['tolerance', 'threshold', 'grow', 'feather'] as const;
const MAX_CLICKS = 24;

function clicksOf(v: unknown): [number, number][] | undefined {
	if (!Array.isArray(v)) return undefined;
	return v
		.filter(
			(p): p is [number, number] =>
				Array.isArray(p) &&
				p.length === 2 &&
				p.every((c) => typeof c === 'number' && Number.isFinite(c) && c >= 0),
		)
		.slice(0, MAX_CLICKS)
		.map(([x, y]) => [x, y]);
}

/** The settings a page sent, with only the fields the cut reads (undefined when none were sent). */
export function cutMatteOf(v: unknown): CutMatte | undefined {
	if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
	const raw = v as Record<string, unknown>;
	const out: CutMatte = {};
	const remover = CUT_REMOVERS.find((r) => r === raw.remover);
	if (remover) out.remover = remover;
	for (const k of MATTE_NUMBERS) {
		const n = raw[k];
		if (typeof n === 'number' && Number.isFinite(n)) out[k] = n;
	}
	if (typeof raw.refine === 'boolean') out.refine = raw.refine;
	const add = clicksOf(raw.add);
	const remove = clicksOf(raw.remove);
	if (add) out.add = add;
	if (remove) out.remove = remove;
	return out;
}

/**
 * Why a cut may not take `part` from the kept cut `them` (null when it may): one gone, of another
 * template or without the part, a frame of another clip, or any part at all for a character sheet's
 * cut, which lends parts and takes none (§12 F2m). A character sheet's cut lends to every clip.
 */
export function partSourceProblem(
	cut: Pick<StoredCut, 'template' | 'clip'>,
	them: Pick<StoredCut, 'template' | 'names' | 'clip'> | null,
	part: string,
): string | null {
	if (characterSheetOf(cut)) return "A character sheet's cut lends parts; it takes none.";
	if (!them || them.template !== cut.template || !them.names.includes(part))
		return `The cut ${part} is taken from is gone, or has no ${part}.`;
	if (cut.clip && them.clip && them.clip.id !== cut.clip.id && !characterSheetOf(them))
		return 'A part is taken from a frame of the same clip, or from a character sheet.';
	return null;
}

/** The frame of clip `clipId` a stored cut was made from, or null when it is another clip's: the
 * clip it names, or (a cut from before cuts named it) the frame whose pixels it was cut from. */
export function cutFrameOf(
	cut: StoredCut,
	clipId: string,
	keys: Map<string, number>,
): number | null {
	if (cut.clip) return cut.clip.id === clipId ? cut.clip.frame : null;
	const src = cut.source;
	return src?.region ? (keys.get(frameKey(src.pageKey, src.region)) ?? null) : null;
}

/** The template's slot names in draw order, if it has the parts the cut makes. */
export async function cutTemplateSlots(
	templateId: string,
): Promise<Resolved<{ id: string; slots: string[] }>> {
	const t = await rigTemplateForNewRig(templateId);
	if (!t) return { ok: false, status: 404, message: 'That template is gone.' };
	const slots = t.slots.map((s) => s.name);
	const missing = CUT_REQUIRED_PARTS.filter((p) => !slots.includes(p));
	if (missing.length)
		return {
			ok: false,
			status: 422,
			message: `A frame is cut into Half body parts; ${t.label} has no ${missing.join(', ')}.`,
		};
	// The fit places the face's bones on the frame's: a template without a face is refused before the
	// cut, not after it.
	const unfit = frameFitMissing(t);
	if (unfit.length)
		return {
			ok: false,
			status: 422,
			message: `${t.label} has no ${unfit.join(', ')} bone to fit to the frame: pick Full body with face (a whole body) or Half body.`,
		};
	return { ok: true, value: { id: t.id, slots } };
}

export function newJobId(): string {
	const rand = Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) =>
		b.toString(16).padStart(2, '0'),
	).join('');
	return `f2r-${Date.now().toString(36)}-${rand}`;
}

/** A cut's 8-bit label map (`labels.png`) as raw indices, row by row, and its width. */
export async function rawLabels(png: Uint8Array): Promise<{ data: Uint8Array; width: number }> {
	const { data, info } = await sharp(png)
		.extractChannel(0)
		.raw()
		.toBuffer({ resolveWithObject: true });
	return { data: new Uint8Array(data), width: info.width };
}

/**
 * The author's brushed label map, checked against the cut's: the same size, every value a part
 * or prop of the cut, and the character's outline unchanged (the brush moves a patch between
 * parts, never in or out of the character) — unless `outlineFree`: a cut whose background the cut
 * itself took off (`matte`), whose outline is the author's to fix. Read from the red channel of the
 * page's PNG; answered as the 8-bit grey PNG the cut writes.
 */
export async function checkedLabels(
	png: Uint8Array,
	before: Uint8Array,
	names: number,
	outlineFree = false,
): Promise<Resolved<Uint8Array>> {
	const decode = async () => ({
		mine: await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true }),
		theirs: await sharp(before).extractChannel(0).raw().toBuffer({ resolveWithObject: true }),
	});
	let decoded: Awaited<ReturnType<typeof decode>>;
	try {
		decoded = await decode();
	} catch {
		return { ok: false, status: 400, message: 'The label map is not a readable PNG.' };
	}
	const { mine, theirs } = decoded;
	const { width, height } = theirs.info;
	if (mine.info.width !== width || mine.info.height !== height)
		return { ok: false, status: 400, message: "The label map is not the frame's size." };
	const out = new Uint8Array(width * height);
	const step = mine.info.channels;
	for (let i = 0; i < out.length; i++) {
		const v = mine.data[i * step];
		if (!outlineFree && (v === BACKGROUND) !== (theirs.data[i] === BACKGROUND))
			return {
				ok: false,
				status: 400,
				message: 'The brush may move a patch between parts, not the outline.',
			};
		if (v !== BACKGROUND && v >= names)
			return { ok: false, status: 400, message: 'The label map names a part the cut has not.' };
		out[i] = v;
	}
	// sharp writes one raw channel as RGB unless told the colourspace; the cut reads 8-bit grey.
	const encoded = await sharp(Buffer.from(out), { raw: { width, height, channels: 1 } })
		.toColourspace('b-w')
		.png({ compressionLevel: 9 })
		.toBuffer();
	return { ok: true, value: new Uint8Array(encoded) };
}
