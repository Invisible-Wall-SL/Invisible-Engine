import { error } from '@sveltejs/kit';
import { refuseOnThrow } from '$lib/server/refuseOnThrow';
import { getObjectBytes, getObjectText, getObjectTextWithEtag } from '$lib/server/r2';
import {
	framePartsRequest,
	propPivots,
	type PartSource,
	type PartsRequest,
	type TrackFrame,
} from '$lib/server/rigFrameFit';
import { characterSheetOf, jobRoot, rawLabels, type StoredCut } from '$lib/server/rigFromFrame';
import { bundlePrefixOf } from '$lib/server/rigFrameSourceStore';
import type { IrigTarget } from '$lib/server/riggerIrigWrite';
import { requestModules } from '$lib/server/riggerNewRig';
import {
	drawnInto,
	moduleChoiceProblem,
	templateWithModules,
} from '$lib/server/rigTemplateModules';
import { bundleModules, rigTemplateForNewRig } from '$lib/server/rigTemplateStore';

export interface PlannedCut {
	cut: StoredCut;
	/** The template as the cut names it, before and after the module set is applied. */
	whole: NonNullable<Awaited<ReturnType<typeof rigTemplateForNewRig>>>;
	template: ReturnType<typeof templateWithModules>;
	modules: Awaited<ReturnType<typeof bundleModules>>;
	planned: PartsRequest;
	/** The frame each part taken from another kept cut came from. */
	frames: Record<string, number | null>;
}

/**
 * A kept cut's parts placed as the rig fitted to it draws them (docs/design/frame-to-rig.md §4.6,
 * F2b): what `rig_frame_parts.py` is asked for, shared by 🦴 Create rig's sheet and the GPU redraw
 * (F3), so a redraw is made on the very canvases the sheet packs. `etag` must be the `cut.json` the
 * page shows (409 otherwise); the module set is the page's, else the updated rig's own. Throws the
 * route's answer for anything the author can fix.
 */
export async function planCutParts(o: {
	clientKey: string;
	projectKey: string;
	job: string;
	etag: unknown;
	modules: unknown;
	rig: IrigTarget | null;
}): Promise<PlannedCut> {
	const root = jobRoot(o.clientKey, o.projectKey, o.job);
	const read = await getObjectTextWithEtag(`${root}/cut.json`);
	if (!read) throw error(404, 'That cut is gone: cut the frame again.');
	if (typeof o.etag !== 'string' || o.etag !== read.etag)
		throw error(409, 'The cut changed since it was opened (re-cut or saved elsewhere).');
	const cut = JSON.parse(read.text) as StoredCut;
	if (characterSheetOf(cut))
		throw error(
			400,
			"A character sheet lends parts to a clip's cut; a rig is made from a clip's frame.",
		);
	const trackText = await getObjectText(`${root}/track.json`);
	if (!trackText) throw error(404, "That cut's joints are gone: cut the frame again.");
	const whole = await rigTemplateForNewRig(cut.template);
	if (!whole) throw error(404, `The cut's template "${cut.template}" is gone.`);
	// The module set (docs/design/rig-modules.md §5): the page's (＋ New rig's, or ✂ Edit cut's for an
	// update), else an updated rig's own. A part it leaves out is drawn into another (a hand: its forearm).
	const modules =
		requestModules(o.modules) ?? (o.rig ? await bundleModules(bundlePrefixOf(o.rig)) : {});
	const unchosen = moduleChoiceProblem(whole, modules);
	if (unchosen) throw error(400, unchosen);
	const template = templateWithModules(whole, modules);
	// Each taken prop hangs from a bone of its own at its pivot, read off the label map.
	const labelsPng = await getObjectBytes(`${root}/labels.png`);
	if (!labelsPng) throw error(404, "That cut's label map is gone: cut the frame again.");
	const labels = await rawLabels(labelsPng.body);
	// Per-part frames: each part the author took from another frame, from that frame's kept cut, or
	// from a character sheet's (§12 F2m), which has no frame.
	const sources: Record<string, PartSource> = {};
	const frames: Record<string, number | null> = {};
	for (const [part, other] of Object.entries(cut.sources ?? {})) {
		const at = jobRoot(o.clientKey, o.projectKey, other);
		const [theirCut, theirTrack] = await Promise.all([
			getObjectText(`${at}/cut.json`),
			getObjectText(`${at}/track.json`),
		]);
		if (!theirCut || !theirTrack)
			throw error(404, `The frame ${part} is taken from has no kept cut any more: pick it again.`);
		const them = JSON.parse(theirCut) as StoredCut;
		if (them.template !== cut.template)
			throw error(422, `The frame ${part} is taken from was cut for another template.`);
		const sheet = characterSheetOf(them);
		sources[part] = {
			job: other,
			cut: sheet ? { ...them, clip: null, characterSheet: sheet } : them,
			track: JSON.parse(theirTrack) as TrackFrame,
		};
		frames[part] = sheet ? null : (them.clip?.frame ?? null);
	}
	const planned = refuseOnThrow('The rig cannot be fitted to this cut', () =>
		framePartsRequest(
			template,
			cut,
			JSON.parse(trackText) as TrackFrame,
			propPivots(labels.data, labels.width, cut),
			sources,
			drawnInto(whole, template),
		),
	);
	if (!planned.ok) throw error(422, `The rig cannot be fitted to this cut: ${planned.problem}.`);
	return { cut, whole, template, modules, planned: planned.value, frames };
}
