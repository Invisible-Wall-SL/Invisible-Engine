/**
 * Frame to rig's launcher half (`$lib/server/rigFromFrame`, docs/design/frame-to-rig.md F1), offline:
 *   pnpm --filter launcher-api check:rig-from-frame
 *
 *  1. A clip frame resolves to its sheet page and region on the clip's canvas: the largest
 *     untrimmed frame of the clip, as `rigger-motion`'s `clipFrames` draws every frame, so the
 *     track's normalised points land where the cut reads them; a frame on another sheet of the
 *     clip (`<sheet>::<region>`) resolves against that sheet.
 *  2. A frame not in the clip, a region its sheet lacks, a page outside the project's art, a page
 *     shared from another project and a frame past 4096 px are refused, each saying why.
 *  3. A template is cut for only when it has the Half body parts; its slots go in draw order.
 *  4. The brushed label map is taken when it moves pixels between parts, and refused when it
 *     changes the outline, names a part the cut has not, or is not the frame's size or a PNG; it is
 *     stored as the 8-bit grey map the cut writes.
 *  5. A kept cut is found again when its clip is opened (F2b): by the clip and frame it names, or,
 *     cut before cuts named them, by the page and region it was cut from.
 *  6. The edits a page keeps with a cut (F2d): a prop's ✓ / ✗, motion and the bone it hangs from
 *     (a template bone, not a control); a prop added (prop_ named, over a part, drawn over it) and
 *     removed (only with its label map); the parts never moved; a part taken from another kept
 *     cut and back; each name's size counted off the label map.
 *  7. ✂ Edit cut / 🔄 Update rig (F2j): an update writes the rig's sheet its bundle is NOT drawn
 *     from; a save takes the rig's `frame-source.json` on its ETag and refuses a stale, malformed or
 *     other rig's one, or one drawn from a sheet not the rig's or made again since; once stored, the
 *     bundle is synced from the sheet it names, and left alone when it already is.
 *  8. 🎨 Redraw hidden areas (F3): the redraws a sheet is asked to take are a redraw for each part
 *     the cut places (one for a part no longer placed dropped, a bad id refused); the page is told no
 *     more than it shows: each part's CPU fill and what the model
 *     saw, its GPU redraw once done, under the cut's folder; a rig is drawn with the redraws its
 *     sheet's stamp names.
 *  9. 🧽 Background's settings (§4.3b): the launcher forwards only the fields the cut reads; the
 *     touch-ups kept with a cut keep its settings; and the page (its functions, read off view.html
 *     and run in a VM) opens a cut with the settings it was cut with and sends them again on a re-cut
 *     (✂ Edit cut, then 🔄 Update rig's cut), a frame not cut yet with the last ones but no click
 *     points, a part's other frame without them; a click adds a point, and on a point takes it off.
 * 10. Character sheets (§12 F2m): a sheet's cut has one folder per template and names the sheet as
 *     no clip's frame; a sheet resolves to its whole picture, and a bad name, a picture gone, one
 *     outside the project or past 4096 px is refused; a cut takes a part from its own clip's frames
 *     or any character sheet, never another clip's, and a sheet's cut takes none; a part from a sheet
 *     has no frame; and the page (its functions, run in a VM) puts the sheets after the clip's
 *     frames, cuts a sheet by its name, lets a sheet's kept cut lend in a new rig's dialog, and not
 *     once its picture is replaced.
 */
import { readFileSync } from 'node:fs';
import { mock } from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import sharp from 'sharp';

const PREFIX = 'acme/game1';
const SHEET_A = `${PREFIX}/manifests/atlas_manifest_Walk.json`;
const SHEET_B = `${PREFIX}/manifests/atlas_manifest_Walk2.json`;
const SHARED = '_shared/sheets/library/manifests/atlas_manifest_Lib.json';
const SETS: Record<string, { pageKey: string; regions: Record<string, unknown>[] }> = {
	[SHEET_A]: {
		pageKey: `${PREFIX}/sheets/Walk/Walk.png`,
		regions: [
			{ name: 'f0', x: 0, y: 0, w: 300, h: 500, offX: 10, offY: 20, origW: 400, origH: 600 },
			{
				name: 'f1',
				x: 300,
				y: 0,
				w: 320,
				h: 480,
				rotated: true,
				offX: 5,
				offY: 0,
				origW: 420,
				origH: 590,
			},
		],
	},
	[SHEET_B]: {
		pageKey: `${PREFIX}/sheets/Walk2/Walk2.png`,
		regions: [{ name: 'g0', x: 0, y: 0, w: 640, h: 610 }],
	},
	[SHARED]: {
		pageKey: '_shared/sheets/library/Lib.png',
		regions: [{ name: 's0', x: 0, y: 0, w: 10, h: 10 }],
	},
	big: {
		pageKey: `${PREFIX}/sheets/Big/Big.png`,
		regions: [{ name: 'b0', x: 0, y: 0, w: 5000, h: 10 }],
	},
};
const server = (path: string): string => new URL(`../src/lib/server/${path}`, import.meta.url).href;
mock.module(server('editorRegions.ts'), {
	namedExports: {
		loadRegionSet: async (key: string) => ({
			assetKey: key,
			pageWidth: 0,
			pageHeight: 0,
			...(SETS[key] ?? { pageKey: '', regions: [] }),
		}),
	},
});
mock.module(server('projectArtScope.ts'), {
	namedExports: {
		isProjectArtAllowed: async (key: string, prefixes: string[]) =>
			prefixes.some((p) => key.startsWith(p)),
	},
});
const HALF = [
	'hair_back',
	'torso',
	'neck',
	'head',
	'hair_front',
	'upper_arm_l',
	'lower_arm_l',
	'hand_l',
	'thumb_3_l',
	'upper_arm_r',
	'lower_arm_r',
	'hand_r',
	'thumb_3_r',
];
/** The bones the frame fit places (`rigFrameFit` NEEDS), the face's among them. */
const FIT_BONES = ['spine', 'chest', 'neck', 'head', 'face', 'eye_l', 'eye_r'];
const LEG_SLOTS = ['thigh_l', 'shin_l', 'foot_l', 'thigh_r', 'shin_r', 'foot_r', 'pelvis'];
const mockTemplate = (id: string, label: string, slots: string[], face: boolean) => ({
	id,
	label,
	slots: slots.map((name) => ({ name, bone: name })),
	bones: [
		...FIT_BONES.filter((b) => face || !['face', 'eye_l', 'eye_r'].includes(b)),
		...slots,
	].map((name) => ({ name })),
});
mock.module(server('rigTemplateStore.ts'), {
	namedExports: {
		rigTemplateForNewRig: async (id: string) =>
			id === 'half-body'
				? mockTemplate(id, 'Half body', HALF, true)
				: id === 'bust-face'
					? mockTemplate(id, 'Bust with face', ['body', 'head'], true)
					: id === 'full-body'
						? mockTemplate(id, 'Full body', [...LEG_SLOTS, ...HALF], false)
						: id === 'full-body-face'
							? mockTemplate(id, 'Full body with face', [...LEG_SLOTS, ...HALF], true)
							: null,
	},
});
// §7: R2 in memory, the bundle's atlas sync recorded, a sidecar's owner read as the save reads it.
const RIG_SHEET_A = `${PREFIX}/manifests/atlas_manifest_Nelly_parts.json`;
const RIG_SHEET_B = `${PREFIX}/manifests/atlas_manifest_Nelly_parts_b.json`;
for (const key of [RIG_SHEET_A, RIG_SHEET_B])
	SETS[key] = {
		pageKey: key.replace('.json', '.png'),
		regions: [{ name: 'torso', x: 0, y: 0, w: 9, h: 9 }],
	};
const store = new Map<string, { text: string; etag: string }>();
const bytes = new Map<string, Uint8Array>();
const remade = new Map<string, number>();
const synced: { bundle: string; atlas: string; manifestKey?: string }[] = [];
let syncFails = false;
mock.module(server('r2.ts'), {
	namedExports: {
		getObjectText: async (k: string) => store.get(k)?.text ?? null,
		getObjectTextWithEtag: async (k: string) => store.get(k) ?? null,
		getObjectBytes: async (k: string) => (bytes.has(k) ? { body: bytes.get(k), etag: null } : null),
		getObjectBytesBounded: async (k: string, max: number, ifMatch?: string) => {
			const b = bytes.get(k);
			if (!b) return null;
			if (ifMatch !== undefined && ifMatch !== `"${k}@${b.length}"`) return 'changed';
			return b.length > max ? 'large' : b;
		},
		headObject: async (k: string) =>
			bytes.has(k)
				? { etag: `"${k}@${bytes.get(k)!.length}"`, size: bytes.get(k)!.length, lastModified: 0 }
				: store.has(k)
					? { etag: store.get(k)!.etag, size: 1, lastModified: 0 }
					: null,
		listAllKeys: async (p: string) => [...store.keys()].filter((k) => k.startsWith(p)),
	},
});
mock.module(server('rigBundleSync.ts'), {
	namedExports: {
		bundleRevision: async (rs: { assetKey: string }) =>
			`rev:${rs.assetKey}:${remade.get(rs.assetKey) ?? 0}`,
		ensureBundleAtlasFresh: async (
			_c: string,
			_p: string,
			bundle: string,
			atlas: string,
			opts: { manifestKey?: string },
		) => {
			if (syncFails) throw new Error('R2 is down');
			synced.push({ bundle, atlas, manifestKey: opts.manifestKey });
			return { changed: true };
		},
	},
});
mock.module(server('riggerIrigWrite.ts'), {
	namedExports: {
		sidecarOwner: (text: string) => {
			try {
				return (JSON.parse(text) as { rig?: string }).rig;
			} catch {
				return undefined;
			}
		},
	},
});
const {
	resolveClipFrame,
	cutTemplateSlots,
	checkedLabels,
	cutBackgroundOf,
	cutMatteOf,
	newJobId,
	jobRoot,
	JOB_ID,
	clipFrameKeys,
	cutFrameOf,
	partsSheetName,
	applyCutEdits,
	labelCounts,
	CHARACTER_SHEET_NAME,
	characterSheetClip,
	characterSheetJob,
	characterSheetOf,
	partSourceProblem,
	resolveCharacterSheet,
	characterSheetCutStale,
	bareEtag,
} = await import('../src/lib/server/rigFromFrame');
type StoredCut = import('../src/lib/server/rigFromFrame').StoredCut;

let failed = 0;
function check(label: string, ok: boolean, detail = ''): void {
	console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : '  ' + detail}`);
	if (!ok) failed++;
}
const scope = {
	prefixes: [`${PREFIX}/`, '_shared/sheets/'],
	clientKey: 'acme',
	projectKey: 'game1',
};
const reader = { id: 'u1', role: 'artist' as const };
const clip = { assetKey: SHEET_A, frames: ['f0', 'f1', `${SHEET_B}::g0`, 'f0'] };

// 1. Where a frame is.
const r1 = await resolveClipFrame(clip, 1, scope, reader);
check(
	'1. the frame resolves to its page and region, turned and trimmed as packed',
	r1.ok &&
		r1.value.pageKey === SETS[SHEET_A].pageKey &&
		JSON.stringify(r1.value.region) ===
			JSON.stringify({ x: 300, y: 0, w: 320, h: 480, rotated: true, offX: 5, offY: 0 }),
	JSON.stringify(r1),
);
check(
	"1. on the clip's canvas: the largest untrimmed frame of the whole clip",
	r1.ok && r1.value.canvas[0] === 640 && r1.value.canvas[1] === 610,
	JSON.stringify(r1.ok && r1.value.canvas),
);
const r2 = await resolveClipFrame(clip, 2, scope, reader);
check(
	'1. a frame on another sheet of the clip resolves against that sheet',
	r2.ok && r2.value.pageKey === SETS[SHEET_B].pageKey && r2.value.region.w === 640,
	JSON.stringify(r2),
);

// 2. Refusals.
const refused = async (c: typeof clip, i: number, s = scope) => {
	const r = await resolveClipFrame(c, i, s, reader);
	return r.ok ? 0 : r.status;
};
check(
	'2. a frame not in the clip',
	(await refused(clip, 4)) === 400 && (await refused(clip, -1)) === 400,
);
check(
	'2. a region its sheet lacks',
	(await refused({ assetKey: SHEET_A, frames: ['nope'] }, 0)) === 422,
);
check(
	"2. a page outside the project's art",
	(await refused({ assetKey: SHARED, frames: ['s0'] }, 0, {
		...scope,
		prefixes: [`${PREFIX}/`],
	})) === 403,
);
check(
	'2. a page shared from another project',
	(await refused({ assetKey: SHARED, frames: ['s0'] }, 0)) === 422,
);
check('2. a frame past 4096 px', (await refused({ assetKey: 'big', frames: ['b0'] }, 0)) === 422);

// 3. Templates.
const half = await cutTemplateSlots('half-body');
check(
	'3. Half body is cut for, its slots in draw order',
	half.ok && half.value.slots.join() === HALF.join(),
	JSON.stringify(half),
);
const bust = await cutTemplateSlots('bust-face');
check(
	'3. a template without the Half body parts is refused, naming them',
	!bust.ok && bust.status === 422 && bust.message.includes('upper_arm_l'),
	JSON.stringify(bust),
);
const full = await cutTemplateSlots('full-body');
check(
	'3. a template with no face to fit (Full body) is refused before the cut, naming the one to pick',
	!full.ok && full.status === 422 && full.message.includes('Full body with face'),
	JSON.stringify(full),
);
const whole = await cutTemplateSlots('full-body-face');
check(
	'3. Full body with face is cut for, its legs and pelvis among its slots',
	whole.ok && ['pelvis', 'thigh_l', 'shin_r', 'foot_l'].every((n) => whole.value.slots.includes(n)),
	JSON.stringify(whole),
);
const gone = await cutTemplateSlots('nope');
check('3. a template that is gone', !gone.ok && gone.status === 404);
const id = newJobId();
check(
	'3. a new job id is one the cut takes, under the project',
	JOB_ID.test(id) && jobRoot('acme', 'game1', id) === `${PREFIX}/rig-from-frame/${id}`,
	id,
);

// 4. The brushed label map: 6 × 4, background 255 round a character of parts 0..2.
const W = 6;
const H = 4;
const before = Uint8Array.from([
	255, 0, 0, 1, 1, 255, 255, 0, 0, 1, 1, 255, 255, 2, 2, 2, 2, 255, 255, 255, 255, 255, 255, 255,
]);
const grey = (px: Uint8Array) =>
	sharp(Buffer.from(px), { raw: { width: W, height: H, channels: 1 } })
		.toColourspace('b-w')
		.png()
		.toBuffer();
const rgba = (px: Uint8Array, w = W, h = H) => {
	const out = Buffer.alloc(w * h * 4);
	px.forEach((v, i) => out.set([v, v, v, 255], i * 4));
	return sharp(out, { raw: { width: w, height: h, channels: 4 } })
		.png()
		.toBuffer();
};
const stored = await grey(before);
const moved = before.slice();
moved[1] = 1;
moved[7] = 2;
const okMap = await checkedLabels(await rgba(moved), stored, 3);
// sharp decodes to sRGB whatever the file holds: the file's own channels are its metadata's.
const meta = okMap.ok ? await sharp(okMap.value).metadata() : null;
const back = okMap.ok ? await sharp(okMap.value).extractChannel(0).raw().toBuffer() : null;
check(
	'4. pixels moved between parts are kept, as an 8-bit grey map',
	!!back &&
		meta?.channels === 1 &&
		meta.depth === 'uchar' &&
		Buffer.compare(back, Buffer.from(moved)) === 0,
	JSON.stringify(meta && { channels: meta.channels, space: meta.space, depth: meta.depth }),
);
const grown = before.slice();
grown[0] = 0;
const outline = await checkedLabels(await rgba(grown), stored, 3);
check(
	'4. a map that paints outside the character is refused',
	!outline.ok && outline.status === 400 && /outline/.test(outline.message),
);
const shrunk = before.slice();
shrunk[1] = 255;
check(
	'4. a map that erases part of the character is refused',
	!(await checkedLabels(await rgba(shrunk), stored, 3)).ok,
);
const unknown = before.slice();
unknown[2] = 7;
const named = await checkedLabels(await rgba(unknown), stored, 3);
check(
	'4. a map naming a part the cut has not is refused',
	!named.ok && /names a part/.test(named.message),
);
check(
	'4. a map of another size is refused',
	!(await checkedLabels(await rgba(new Uint8Array(4).fill(255), 2, 2), stored, 3)).ok,
);
check(
	'4. bytes that are not a PNG are refused',
	!(await checkedLabels(new Uint8Array([1, 2, 3]), stored, 3)).ok,
);
// A cut that took the frame's background off (§4.3b): the brush fixes its outline.
const repainted = before.slice();
repainted[0] = 2;
repainted[1] = 255;
const free = await checkedLabels(await rgba(repainted), stored, 3, true);
const freeBack = free.ok ? await sharp(free.value).extractChannel(0).raw().toBuffer() : null;
check(
	'4. on a matted cut the brush may paint the background onto a part and a part to the background',
	!!freeBack && Buffer.compare(freeBack, Buffer.from(repainted)) === 0,
);
check(
	"4. …but still names only the cut's parts",
	!(await checkedLabels(await rgba(unknown), stored, 3, true)).ok,
);
check(
	'4. a cut asks the GPU only when told to; anything else is the CPU',
	cutBackgroundOf('gpu') === 'gpu' &&
		cutBackgroundOf(undefined) === 'cpu' &&
		cutBackgroundOf('magic') === 'cpu',
);

// 5. A kept cut found again when its clip is opened (F2b).
const keys = await clipFrameKeys(clip);
const cutOf = (extra: Partial<StoredCut>): StoredCut => ({
	job: 'f2r-test-01',
	template: 'half-body',
	size: [640, 610],
	names: [],
	parts: [],
	props: [],
	...extra,
});
const at = (frame: number) => {
	const r = clip.frames[frame].includes('::')
		? SETS[SHEET_B].regions[0]
		: SETS[SHEET_A].regions.find((x) => x.name === clip.frames[frame])!;
	const page = clip.frames[frame].includes('::') ? SETS[SHEET_B].pageKey : SETS[SHEET_A].pageKey;
	return { pageKey: page, region: r as { x: number; y: number; w: number; h: number } };
};
check(
	'5. a cut naming its clip is that clip frame',
	cutFrameOf(cutOf({ clip: { id: 'walk', frame: 2 }, source: at(1) }), 'walk', keys) === 2 &&
		cutFrameOf(cutOf({ clip: { id: 'run', frame: 2 }, source: at(1) }), 'walk', keys) === null,
);
check(
	'5. a cut from before cuts named their clip is found by the pixels it was cut from',
	cutFrameOf(cutOf({ source: at(1) }), 'walk', keys) === 1 &&
		cutFrameOf(cutOf({ source: at(2) }), 'walk', keys) === 2,
);
check(
	'5. … the first frame drawing those pixels, and none for pixels the clip does not draw',
	cutFrameOf(cutOf({ source: at(3) }), 'walk', keys) === 0 &&
		cutFrameOf(
			cutOf({ source: { pageKey: SETS[SHEET_A].pageKey, region: { x: 9, y: 9, w: 9, h: 9 } } }),
			'walk',
			keys,
		) === null,
);
check("5. a rig's images go to the sheet <name>_parts", partsSheetName('Nelly') === 'Nelly_parts');

// 6. The prop editor and per-part frames (F2d): the edits a page keeps with a cut.
const TPL = {
	slots: HALF.map((name) => ({ name, bone: name === 'torso' ? 'torso_image' : name })),
	bones: [
		...HALF.map((name) => ({ name })),
		{ name: 'chest' },
		{ name: 'torso_image', parent: 'chest' },
		{ name: 'hand_ik_l' },
	],
};
const base = cutOf({
	job: 'f2r-main-0001',
	names: ['head', 'torso', 'hand_l', 'prop_chain', 'prop_ring_l'],
	parts: ['head', 'torso', 'hand_l'].map((name) => ({ name, px: 10 })),
	props: [
		{
			name: 'prop_chain',
			bone: 'chest',
			after: 'neck',
			host: 'torso',
			take: true,
			motion: 'rides',
		},
		{ name: 'prop_ring_l', bone: 'hand_l', after: 'thumb_3_l', host: 'hand_l', take: true },
	],
});
const edit = (e: Parameters<typeof applyCutEdits>[1], relabelled = false) =>
	applyCutEdits(base, e, TPL, relabelled);
const set = edit({
	props: [{ name: 'prop_chain', take: false, motion: 'swings', bone: 'torso_image' }],
});
const chain = set.ok ? set.value.cut.props.find((p) => p.name === 'prop_chain') : null;
check(
	"6. a prop's ✓ / ✗, motion and the bone it hangs from are kept, the bone as the author's",
	!!chain &&
		chain.take === false &&
		chain.motion === 'swings' &&
		chain.bone === 'torso_image' &&
		chain.boneSet === true &&
		base.props[0].bone === 'chest',
	JSON.stringify(chain),
);
const lensed = edit({
	props: [
		{ name: 'prop_chain', lens: 0.6 },
		{ name: 'prop_ring_l', lens: 'off' },
	],
});
const seen = lensed.ok ? lensed.value.cut.props : [];
check(
	"6. a prop's lens (an opacity, auto or off) is kept with it",
	seen.find((p) => p.name === 'prop_chain')?.lens === 0.6 &&
		seen.find((p) => p.name === 'prop_ring_l')?.lens === 'off' &&
		edit({ props: [{ name: 'prop_chain', lens: 'auto' }] }).ok &&
		!edit({ props: [{ name: 'prop_chain', lens: 1.5 }] }).ok &&
		!edit({ props: [{ name: 'prop_chain', lens: 'clear' }] }).ok &&
		!edit({ props: [{ name: 'prop_chain', lens: 0 }] }).ok,
	JSON.stringify(seen),
);
check(
	'6. … not a control, nor a bone the template has not, nor another prop',
	!edit({ props: [{ name: 'prop_chain', bone: 'hand_ik_l' }] }).ok &&
		!edit({ props: [{ name: 'prop_chain', bone: 'tail' }] }).ok &&
		!edit({ props: [{ name: 'prop_chain', bone: 'prop_ring_l' }] }).ok &&
		!edit({ props: [{ name: 'prop_chain', motion: 'flies' }] }).ok,
);
const added = edit({
	names: [...base.names, 'prop_watch', 'prop_hat'],
	props: [
		{ name: 'prop_watch', host: 'hand_l' },
		{ name: 'prop_hat', host: 'head' },
	],
});
const watch = added.ok ? added.value.cut.props.find((p) => p.name === 'prop_watch') : null;
const hat = added.ok ? added.value.cut.props.find((p) => p.name === 'prop_hat') : null;
check(
	'6. a prop added is drawn just over the part it is painted on, after the last finger on an arm, riding that part’s bone',
	added.ok &&
		added.value.cut.names.length === 7 &&
		watch?.after === 'thumb_3_l' &&
		watch.bone === 'hand_l' &&
		watch.take === true &&
		hat?.after === 'head' &&
		hat.host === 'head',
	JSON.stringify(added),
);
check(
	'6. a prop added needs a prop_ name, a part under it and a place in the names',
	!edit({ names: [...base.names, 'watch'], props: [{ name: 'watch', host: 'hand_l' }] }).ok &&
		!edit({ names: [...base.names, 'prop_w'], props: [{ name: 'prop_w', host: 'prop_chain' }] })
			.ok &&
		!edit({ props: [{ name: 'prop_w', host: 'hand_l' }] }).ok,
);
const dropped = { names: ['head', 'torso', 'hand_l', 'prop_ring_l'] };
const gone2 = edit(dropped, true);
check(
	'6. a prop removed goes with its label map (its pixels given back), never without',
	!edit(dropped).ok &&
		gone2.ok &&
		gone2.value.cut.props.map((p) => p.name).join() === 'prop_ring_l',
);
check(
	"6. the cut's parts stay as they are, first and in order; a prop is named once",
	!edit({ names: ['torso', 'head', 'hand_l', 'prop_chain', 'prop_ring_l'] }, true).ok &&
		!edit({ names: [...base.names, 'prop_chain'] }, true).ok,
);
const src = edit({ sources: { torso: 'f2r-other-0002', head: null } });
const undone = src.ok
	? applyCutEdits(src.value.cut, { sources: { torso: null } }, TPL, false)
	: null;
check(
	'6. a part is taken from another kept cut and back; the cut checks that cut exists',
	src.ok &&
		src.value.cut.sources?.torso === 'f2r-other-0002' &&
		src.value.jobs.join() === 'f2r-other-0002' &&
		!!undone?.ok &&
		undone.value.cut.sources === undefined,
	JSON.stringify(src),
);
check(
	'6. … a part, not a prop, from another cut, not its own',
	!edit({ sources: { prop_chain: 'f2r-other-0002' } }).ok &&
		!edit({ sources: { torso: 'f2r-main-0001' } }).ok &&
		!edit({ sources: { torso: '../x' } }).ok,
);
check(
	"6. each name's size is counted off the label map",
	labelCounts(Uint8Array.from([0, 0, 1, 255, 2, 2, 2]), 3).join() === '2,1,3',
);

// 7. ✂ Edit cut / 🔄 Update rig (F2j): the sheet an update writes, and what a save does with the
//    rig's frame-source.json. The bundle re-syncs from its source sheet on every read, so an update
//    writes the rig's OTHER sheet and the save points the bundle at it once the `.irig` is stored.
const F = await import('../src/lib/server/rigFrameSourceStore');
check(
	"7. an update writes the rig's sheet its bundle is not drawn from, the two in turn",
	F.updateSheet('acme', 'game1', 'Nelly', RIG_SHEET_A) === 'Nelly_parts_b' &&
		F.updateSheet('acme', 'game1', 'Nelly', RIG_SHEET_B) === 'Nelly_parts' &&
		F.updateSheet('acme', 'game1', 'Nelly', '') === 'Nelly_parts' &&
		F.updateSheet('acme', 'game1', 'Nelly', SHEET_A) === 'Nelly_parts',
);
const bundle = `${PREFIX}/spines/Nelly`;
const target = {
	dir: 'Nelly',
	stem: 'Nelly',
	key: `${bundle}/Nelly.irig`,
	rigsPrefix: `${PREFIX}/spines`,
	backupsPrefix: '',
	sidecarKeys: {
		rig3d: `${bundle}/rig3d.json`,
		controls: `${bundle}/controls.json`,
		frame: `${bundle}/frame-source.json`,
	},
};
const source = {
	frameSource: 1,
	rig: 'Nelly',
	template: { id: 'half-body', version: 1 },
	clip: { id: 'nelly', frame: 1 },
	job: 'f2r-main-0001',
	cutEtag: '"c1"',
	sources: {},
	frames: {},
	props: [],
	parts: { torso: { slot: 'torso', hash: 'abc' } },
	art: RIG_SHEET_B,
	artRevision: `rev:${RIG_SHEET_B}:0`,
	made: '2026-11-24T00:00:00Z',
};
store.set(`${bundle}/source.json`, {
	text: JSON.stringify({ manifestKey: RIG_SHEET_A }),
	etag: '"s1"',
});
store.set(target.sidecarKeys.frame, {
	text: JSON.stringify({ ...source, art: RIG_SHEET_A }),
	etag: '"f1"',
});
store.set(`${bundle}/Nelly.atlas`, { text: 'Nelly_parts.png', etag: '"a1"' });
const planOf = async (doc: unknown, baseEtag: string | null | undefined) => {
	const p = await F.framePlan('acme', 'game1', target as never, '"r1"', { doc, baseEtag });
	if (p.ok) return { ok: true as const, p };
	return {
		ok: false as const,
		status: p.response.status,
		body: (await p.response.json()) as { error?: string; frameEtag?: string; message?: string },
	};
};
const good = await planOf(source, '"f1"');
check(
	"7. a save takes an update's frame source on its ETag, marked as the rig's",
	good.ok &&
		good.p.ok &&
		good.p.doc?.art === RIG_SHEET_B &&
		JSON.parse(good.p.plan?.next ?? '{}').rig === 'Nelly' &&
		good.p.plan?.ours === true,
	JSON.stringify(good),
);
const kept = await F.framePlan('acme', 'game1', target as never, '"r1"');
check(
	'7. a save that sends none keeps the stored one',
	kept.ok && kept.doc === null && kept.plan === undefined,
);
const stale = await planOf(source, '"f0"');
check(
	'7. … refuses one sent on an older ETag (a 409 naming the stored one)',
	!stale.ok &&
		stale.status === 409 &&
		stale.body.error === 'conflict' &&
		stale.body.frameEtag === '"f1"',
	JSON.stringify(stale),
);
const bad = await planOf({ ...source, job: '../x', extra: 1 }, '"f1"');
check(
	'7. … a malformed one (422)',
	!bad.ok && bad.status === 422 && bad.body.error === 'frame-invalid',
	JSON.stringify(bad),
);
const foreign = await planOf({ ...source, art: SHEET_A, artRevision: `rev:${SHEET_A}:0` }, '"f1"');
check(
	"7. … one drawn from a sheet that is not the rig's",
	!foreign.ok &&
		foreign.status === 409 &&
		foreign.body.error === 'frame-art' &&
		/not this rig's/.test(foreign.body.message ?? ''),
	JSON.stringify(foreign),
);
remade.set(RIG_SHEET_B, 1);
const again = await planOf(source, '"f1"');
check(
	'7. … one whose sheet a later update made again (its meshes are for other art)',
	!again.ok && again.status === 409 && /made again/.test(again.body.message ?? ''),
	JSON.stringify(again),
);
remade.delete(RIG_SHEET_B);
// An undo across two updates: the source names the sheet the bundle is drawn from, made again since.
const onLive = { ...source, art: RIG_SHEET_A, artRevision: `rev:${RIG_SHEET_A}:0` };
const liveOk = await planOf(onLive, '"f1"');
remade.set(RIG_SHEET_A, 1);
const liveRemade = await planOf(onLive, '"f1"');
remade.delete(RIG_SHEET_A);
check(
	'7. … one drawn from the sheet the bundle already draws, when that sheet was made again since',
	liveOk.ok &&
		!liveRemade.ok &&
		liveRemade.status === 409 &&
		/made again/.test(liveRemade.body.message ?? ''),
	JSON.stringify({ liveOk, liveRemade }),
);
store.set(`${PREFIX}/spines/Villain/source.json`, {
	text: JSON.stringify({ manifestKey: RIG_SHEET_B }),
	etag: '"v1"',
});
const drawnBy = await F.rigsDrawnFrom('acme', 'game1', RIG_SHEET_B, bundle);
const notOwn = await F.rigsDrawnFrom('acme', 'game1', RIG_SHEET_A, bundle);
store.delete(`${PREFIX}/spines/Villain/source.json`);
check(
	"7. an update refuses a sheet another rig draws from (⟳ source…), never counting the rig's own",
	drawnBy.join() === 'Villain' && notOwn.length === 0,
	JSON.stringify({ drawnBy, notOwn }),
);
store.set(target.sidecarKeys.frame, {
	text: JSON.stringify({ ...source, rig: 'Other' }),
	etag: '"f1"',
});
const theirs = await planOf(source, '"f1"');
check(
	"7. … and another rig's source in the folder",
	!theirs.ok && theirs.body.error === 'frame-other-rig',
	JSON.stringify(theirs),
);
const switched = await F.switchFrameArt('acme', 'game1', target as never, source as never);
const same = await F.switchFrameArt(
	'acme',
	'game1',
	target as never,
	{ ...source, art: RIG_SHEET_A } as never,
);
check(
	'7. once stored, the bundle is synced from the sheet the source names, and left alone when it is drawn from it',
	switched &&
		same &&
		synced.length === 1 &&
		synced[0].manifestKey === RIG_SHEET_B &&
		synced[0].atlas === 'Nelly.atlas' &&
		synced[0].bundle === bundle,
	JSON.stringify(synced),
);
remade.set(RIG_SHEET_B, 1);
const lateRemade = await F.switchFrameArt('acme', 'game1', target as never, source as never);
remade.delete(RIG_SHEET_B);
syncFails = true;
const failing = await F.switchFrameArt('acme', 'game1', target as never, source as never);
syncFails = false;
check(
	'7. … not synced from a sheet made again since the save checked it, and a failing sync answers false, never throws',
	!lateRemade && !failing && synced.length === 1,
	JSON.stringify({ lateRemade, failing, synced: synced.length }),
);

// 8. 🎨 Redraw hidden areas (F3): the picks a sheet takes, the pictures a redraw shows, and the
//    redraws a rig is drawn with now (its sheet's stamp).
const G = await import('../src/lib/server/rigFrameFill');
const placedParts = new Set(['torso', 'upper_arm_l']);
const alike = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
check(
	'8. the picks are a redraw for parts the cut places; none sent is none taken',
	alike(G.redrawPicks({ torso: 'fill-abc123' }, placedParts), { torso: 'fill-abc123' }) &&
		alike(G.redrawPicks(undefined, placedParts), {}) &&
		alike(G.redrawPicks(null, placedParts), {}),
);
check(
	'8. a pick for a part the cut no longer places (its module left out) is dropped, not refused',
	alike(G.redrawPicks({ hand_l: 'fill-abc123', torso: 'fill-abc123' }, placedParts), {
		torso: 'fill-abc123',
	}),
);
check(
	"8. … refused: an id that is no redraw's, a list, a number",
	G.redrawPicks({ torso: '../fill-abc123' }, placedParts) === null &&
		G.redrawPicks({ torso: 'FILL-ABC123' }, placedParts) === null &&
		G.redrawPicks([['torso', 'fill-abc123']], placedParts) === null &&
		G.redrawPicks({ torso: 7 }, placedParts) === null,
);
const cutRoot = `${PREFIX}/rig-from-frame/f2r-redraw-1`;
const shown = G.fillUrls(cutRoot, {
	fill: 'fill-abc123',
	job: 'f2r-redraw-1',
	status: 'running',
	cutEtag: '"c1"',
	by: 'u-author',
	target: { transport: 'http', runOn: 'local', user: 'u-author' },
	parts: {
		torso: { status: 'done', made_px: 900, seconds: 41.5, seed: 7, usage: { workerId: 'w1' } },
		upper_arm_l: {
			status: 'submitted',
			ref: { promptId: 'p1', endpoint: 'ep', prefix: 'x' },
			submittedAt: 1,
		},
	},
});
const keyOf = (u: string | undefined) =>
	u ? decodeURIComponent(u.replace('/api/editor/asset?key=', '')) : '';
const under = `${cutRoot}/fill/fill-abc123/`;
check(
	'8. the page is told what it shows and no more: not who queued it, where it ran or the GPU job ids',
	alike(Object.keys(shown).sort(), [
		'cutEtag',
		'fill',
		'job',
		'parts',
		'quality',
		'redraw',
		'skipped',
		'status',
		'urls',
	]) &&
		alike(shown.parts.torso, { status: 'done', made_px: 900, seconds: 41.5 }) &&
		alike(shown.parts.upper_arm_l, { status: 'submitted' }),
	JSON.stringify(shown.parts),
);
check(
	"8. each part shows its CPU fill and what the model saw, its GPU redraw only once done, under the cut's redraw",
	keyOf(shown.urls.torso.before) === `${under}torso.cpu.png` &&
		keyOf(shown.urls.torso.input) === `${under}torso.in.png` &&
		keyOf(shown.urls.torso.after) === `${under}torso.gpu.png` &&
		keyOf(shown.urls.upper_arm_l.before) === `${under}upper_arm_l.cpu.png` &&
		!('after' in shown.urls.upper_arm_l),
	JSON.stringify(shown.urls),
);
const detailed = G.fillUrls(cutRoot, {
	fill: 'fill-abc124',
	job: 'f2r-redraw-1',
	status: 'running',
	cutEtag: '"c1"',
	quality: 'detail',
	parts: {
		torso: {
			status: 'queued',
			made_px: 900,
			passes: 3,
			crop: 1,
			estSeconds: 160,
			standardSeconds: 50,
			crops: [{ take: [0, 0, 9, 9], box: [0, 0, 16, 16], size: [96, 96] }],
			seconds: 40.2,
		},
	},
});
check(
	'8b. a GPU redraw runs on RunPod serverless when the request names nowhere, on an R&D pod, the author\'s own ComfyUI or OpenAI when it says so, nowhere else (the Atlas Maker\'s "pod" is not a place here)',
	G.fillRunOn(undefined) === 'serverless' &&
		G.fillRunOn(null) === 'serverless' &&
		G.fillRunOn('serverless') === 'serverless' &&
		G.fillRunOn('rndPod') === 'rndPod' &&
		G.fillRunOn('local') === 'local' &&
		G.fillRunOn('openai') === 'openai' &&
		G.fillRunOn('pod') === null &&
		G.fillRunOn(1) === null,
);
check(
	'8. the quality round-trips (a patch fill stays a patch fill; a redraw that names none is Standard, one that names no quality too); a High detail part shows its passes and their GPU seconds, never its crops',
	G.fillQuality(undefined) === 'standard' &&
		G.fillQuality('detail') === 'detail' &&
		G.fillQuality('patch') === 'patch' &&
		G.fillUrls(cutRoot, { ...shownDoc(), quality: 'patch' }).quality === 'patch' &&
		G.fillQuality('ultra') === null &&
		G.fillQuality(2) === null &&
		shown.quality === 'standard' &&
		detailed.quality === 'detail' &&
		alike(detailed.parts.torso, {
			status: 'queued',
			made_px: 900,
			seconds: 40.2,
			passes: 3,
			crop: 1,
			estSeconds: 160,
			standardSeconds: 50,
		}) &&
		G.fillUrls(cutRoot, { ...shownDoc(), quality: 'ultra' }).quality === 'standard',
	JSON.stringify({ q: detailed.quality, part: detailed.parts.torso }),
);
function shownDoc() {
	return { fill: 'fill-abc125', job: 'f2r-redraw-1', status: 'done', cutEtag: null, parts: {} };
}
const stamped = G.fillUrls(cutRoot, {
	...shownDoc(),
	redraw: 3,
	parts: { torso: { status: 'done', made_px: 900, canvas: '0123456789abcdef' } },
});
check(
	"8. a redraw says the redraw's version it was made at (0 for one made before redraws recorded it) and each part the print of the canvas it was made on",
	stamped.redraw === 3 &&
		stamped.parts.torso.canvas === '0123456789abcdef' &&
		shown.redraw === 0 &&
		G.fillUrls(cutRoot, { ...shownDoc(), redraw: '2' as unknown as number }).redraw === 0,
	JSON.stringify({ stamped: stamped.redraw, part: stamped.parts.torso, shown: shown.redraw }),
);
const png = 'data:image/png;base64,iVBORw0KGgo=';
const checked = G.fillCheck({
	redraw: 1,
	parts: {
		torso: { canvas: '0123456789abcdef', made_px: 900, cpu: png },
		prop_glasses: {
			canvas: 'fedcba9876543210',
			made_px: 0,
			skipped: 'a prop: nothing behind it is made',
		},
		head: { canvas: 'aaaaaaaaaaaaaaaa', made_px: 40, cpu: 'https://elsewhere.example/x.png' },
	},
});
check(
	"8. the cut's check answers each part's canvas print, what it makes, why 🎨 skips it and its CPU fill as a PNG data URL, nothing else (a picture from anywhere else is dropped)",
	alike(checked, {
		redraw: 1,
		parts: {
			torso: { canvas: '0123456789abcdef', made_px: 900, cpu: png },
			prop_glasses: {
				canvas: 'fedcba9876543210',
				made_px: 0,
				skipped: 'a prop: nothing behind it is made',
			},
			head: { canvas: 'aaaaaaaaaaaaaaaa', made_px: 40 },
		},
	}),
	JSON.stringify(checked),
);
check(
	'8. a check that is no such answer is refused (no version, a print that is no print, a part named as no part is)',
	G.fillCheck(null) === null &&
		G.fillCheck({ parts: {} }) === null &&
		G.fillCheck({ redraw: 1, parts: { torso: { canvas: '../x', made_px: 1 } } }) === null &&
		G.fillCheck({ redraw: 1, parts: { torso: { canvas: '0123456789abcdef' } } }) === null &&
		G.fillCheck({ redraw: 1, parts: { 'a/b': { canvas: '0123456789abcdef', made_px: 1 } } }) ===
			null,
);
check(
	'8. when atlas-tool queues nothing (no part it was asked for hides enough), the page is told why per part, nothing else',
	alike(
		G.fillSkipped({
			hand_l: 'hides 12 px: the CPU fill paints a seam that thin',
			pelvis: 'hides nothing',
			'a/b': 'x',
			torso: 3,
		}),
		{ hand_l: 'hides 12 px: the CPU fill paints a seam that thin', pelvis: 'hides nothing' },
	) &&
		alike(G.fillSkipped(null), {}) &&
		alike(G.fillSkipped(['hand_l']), {}),
);
const painted = `${PREFIX}/spines/Painted`;
const paintedSheet = `${PREFIX}/manifests/atlas_manifest_Painted_parts.json`;
store.set(`${painted}/source.json`, {
	text: JSON.stringify({ manifestKey: paintedSheet }),
	etag: '"s"',
});
store.set(paintedSheet, {
	text: JSON.stringify({
		rig_from_frame: { job: 'f2r-redraw-1', gpu: { torso: 'fill-abc123', head: '../x' } },
	}),
	etag: '"m"',
});
const now = await G.currentRedraws(painted);
store.set(paintedSheet, {
	text: JSON.stringify({ rig_from_frame: { job: 'f2r-redraw-1' } }),
	etag: '"m2"',
});
const unstamped = await G.currentRedraws(painted);
const noSheet = await G.currentRedraws(`${PREFIX}/spines/Plain`);
check(
	"8. a rig is drawn with the redraws its sheet's stamp names, an id that is no redraw's left out; with no stamp or no sheet, none",
	alike(now, { torso: 'fill-abc123' }) && alike(unstamped, {}) && alike(noSheet, {}),
	JSON.stringify({ now, unstamped, noSheet }),
);

// 9. 🧽 Background's settings (§4.3b).
const keySorted = (v: unknown): unknown =>
	Array.isArray(v)
		? v.map(keySorted)
		: v && typeof v === 'object'
			? Object.fromEntries(
					Object.keys(v)
						.sort()
						.map((k) => [k, keySorted((v as Record<string, unknown>)[k])]),
				)
			: v;
const sameKeys = (a: unknown, b: unknown) => alike(keySorted(a), keySorted(b));
const settings = {
	remover: 'key' as const,
	tolerance: 0.7,
	threshold: 1.3,
	refine: false,
	grow: -2,
	feather: 1.5,
	add: [[402.9, 808.5]] as [number, number][],
	remove: [
		[706.7, 594.5],
		[290, 800],
	] as [number, number][],
};
const forwarded = cutMatteOf({
	...settings,
	remover: 'magic',
	tolerance: 'loose',
	evil: 1,
	add: [[1, 2], [3], [-1, 4], 'x', ...Array.from({ length: 30 }, () => [5, 6])],
});
check(
	'9. the launcher forwards only the settings the cut reads: an unknown remover, a word, a bad point and a 25th click dropped',
	sameKeys(cutMatteOf(settings), settings) &&
		forwarded !== undefined &&
		!('remover' in forwarded) &&
		!('tolerance' in forwarded) &&
		!('evil' in forwarded) &&
		forwarded.add?.length === 24 &&
		alike(forwarded.add?.[0], [1, 2]) &&
		cutMatteOf(undefined) === undefined &&
		cutMatteOf([1]) === undefined,
	JSON.stringify(forwarded),
);
const matted = cutOf({
	job: 'f2r-main-0001',
	names: ['head', 'torso', 'hand_l'],
	parts: ['head', 'torso', 'hand_l'].map((name) => ({ name, px: 10 })),
	matte: { asked: 'key', by: 'cpu', settings },
});
const kept9 = applyCutEdits(matted, { props: [] }, TPL, true);
check(
	'9. the touch-ups kept with a cut keep the settings it was cut with (✂ Edit cut opens them)',
	kept9.ok && alike(kept9.value.cut.matte, matted.matte),
	JSON.stringify(kept9.ok ? kept9.value.cut.matte : kept9),
);
{
	const html = readFileSync(
		fileURLToPath(new URL('../static/rigger/view.html', import.meta.url)),
		'utf8',
	);
	const src = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)]
		.map((m) => m[1])
		.join('\n');
	const pull = (head: RegExp): string => {
		const m = head.exec(src);
		if (!m) throw new Error(`view.html has no ${head.source}`);
		if (m[0].trimStart().startsWith('const'))
			return src.slice(m.index, src.indexOf(';\n', m.index) + 1);
		let depth = 0;
		let j = src.indexOf('{', m.index);
		for (; j < src.length; j++) {
			if (src[j] === '{') depth++;
			else if (src[j] === '}' && --depth === 0) break;
		}
		return src.slice(m.index, j + 1);
	};
	const pulled = [
		/\nconst F2R_MATTE = /,
		/\nconst F2R_MATTE_KNOBS = /,
		/\nconst F2R_MAX_POINTS = /,
		/\nfunction f2rMatteOf\(/,
		/\nfunction f2rMatteBody\(/,
		/\nfunction f2rMatteClick\(/,
	].map(pull);
	type Points = { add: number[][]; remove: number[][] };
	const last = { ...settings, remover: 'gpu', tolerance: 2 };
	/** Each of the page's guards over `code` (the pulled functions, maybe broken): true when it holds. */
	const pageGuards = (code: string): Record<string, boolean> => {
		const box = vm.createContext({ input: null });
		vm.runInContext(code, box, { filename: 'view.html' });
		const run = (expr: string, input: unknown): unknown => {
			box.input = JSON.parse(JSON.stringify(input));
			return JSON.parse(
				vm.runInContext(`JSON.stringify(${expr})`, box, { timeout: 1000 }) as string,
			);
		};
		const clicked = run(
			`(() => { let m = f2rMatteOf(null, null);
			m = f2rMatteClick(m, "add", 10, 10, 4); m = f2rMatteClick(m, "remove", 50, 50, 4);
			const both = m; m = f2rMatteClick(m, "add", 12, 11, 4);
			let full = f2rMatteOf(null, null); for (let i = 0; i < 30; i++) full = f2rMatteClick(full, "add", i * 10, 0, 4);
			return { both, off: m, full: full.add.length }; })()`,
			null,
		) as { both: Points; off: Points; full: number };
		const before = cutOf({ matte: { asked: 'cpu', by: 'cpu' } });
		return {
			'9. the page opens a cut with the settings it was cut with, and a re-cut sends them again':
				sameKeys(run('f2rMatteBody(f2rMatteOf(input, null), true)', matted), settings),
			'9. …a frame not cut yet (or a cut from before settings were kept) takes the last ones, but not their click points':
				alike(run('f2rMatteOf(null, input)', last), { ...last, add: [], remove: [] }) &&
				alike(run('f2rMatteOf(input[0], input[1])', [before, last]), {
					...last,
					add: [],
					remove: [],
				}),
			"9. …a part's other frame is cut with the settings but without the click points": alike(
				run('f2rMatteBody(input, false)', settings),
				{ ...settings, add: [], remove: [] },
			),
			'9. …and nothing kept is the defaults: the CPU key, its own tolerance, the refine on': alike(
				run('f2rMatteOf(null, null)', null),
				{
					remover: 'key',
					tolerance: 1,
					threshold: 0,
					refine: true,
					grow: 0,
					feather: 0,
					add: [],
					remove: [],
				},
			),
			'9. a click adds a point of its kind; one on a point takes it off; no more points than the cut reads':
				alike(clicked.both.add, [[10, 10]]) &&
				alike(clicked.both.remove, [[50, 50]]) &&
				alike(clicked.off.add, []) &&
				alike(clicked.off.remove, [[50, 50]]) &&
				clicked.full === 24,
		};
	};
	const code = pulled.join('\n');
	for (const [label, ok] of Object.entries(pageGuards(code))) check(label, ok);
	// Each guard proven live: the step it guards broken in the page's own code, and the guard fails.
	const mutants: [string, string, string, string][] = [
		[
			"a cut's kept settings ignored",
			'const kept = cut && cut.matte && cut.matte.settings;',
			'const kept = null;',
			'opens a cut with the settings it was cut with',
		],
		[
			'the click points sent to every frame',
			'out.add = points ?',
			'out.add = true ?',
			"a part's other frame is cut with the settings but without",
		],
		[
			'a click on a point adds another',
			'if (add.length + remove.length < m.add.length + m.remove.length) return { ...m, add, remove };',
			'',
			'one on a point takes it off',
		],
		[
			"another frame's click points kept",
			'(kept && Array.isArray(list) ? list : [])',
			'(Array.isArray(list) ? list : [])',
			'takes the last ones, but not their click points',
		],
	];
	for (const [label, from, to, fails] of mutants) {
		if (!code.includes(from)) {
			check(`9. mutant: ${label} (its code is in view.html)`, false, from);
			continue;
		}
		const broken = Object.entries(pageGuards(code.replace(from, to)))
			.filter(([, ok]) => !ok)
			.map(([k]) => k);
		check(
			`9. mutant: ${label} fails '${fails}'`,
			broken.some((k) => k.includes(fails)),
			broken.join(' | '),
		);
	}
}

// 10. Character sheets (§12 F2m).
const sheetJob = characterSheetJob('nelly.png', 'full-body-face');
check(
	'10. a sheet is cut into one folder per template, a job the cut takes, under the project',
	JOB_ID.test(sheetJob) &&
		sheetJob === characterSheetJob('nelly.png', 'full-body-face') &&
		sheetJob !== characterSheetJob('nelly.png', 'half-body') &&
		sheetJob !== characterSheetJob('nelly-b.png', 'full-body-face') &&
		jobRoot('acme', 'game1', sheetJob).startsWith(`${PREFIX}/rig-from-frame/`),
	sheetJob,
);
check(
	"10. a sheet's cut names the sheet as no clip's frame; a clip's cut names no sheet",
	characterSheetOf({ clip: characterSheetClip('nelly.png') }) === 'nelly.png' &&
		characterSheetOf({ clip: { id: 'walk', frame: 3 } }) === null &&
		characterSheetOf({}) === null,
);
check(
	'10. a sheet is a PNG named in lower case',
	['nelly.png', 'nelly-sheet_2.png'].every((n) => CHARACTER_SHEET_NAME.test(n)) &&
		!['Nelly.png', '../x.png', 'a/b.png', 'a.jpg', '.png', '-a.png'].some((n) =>
			CHARACTER_SHEET_NAME.test(n),
		),
);
const sheetKey = `${PREFIX}/rig-character-sheets/nelly.png`;
const blankPng = (width: number, height: number) =>
	sharp({ create: { width, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
		.png()
		.toBuffer();
bytes.set(sheetKey, new Uint8Array(await blankPng(30, 40)));
bytes.set(`${PREFIX}/rig-character-sheets/huge.png`, new Uint8Array(await blankPng(5000, 2)));
const sheetAt = await resolveCharacterSheet('nelly.png', scope);
check(
	'10. a sheet resolves to its whole picture, on a canvas its own size',
	sheetAt.ok &&
		sheetAt.value.pageKey === sheetKey &&
		JSON.stringify(sheetAt.value.region) ===
			JSON.stringify({ x: 0, y: 0, w: 30, h: 40, rotated: false, offX: 0, offY: 0 }) &&
		sheetAt.value.canvas.join() === '30,40',
	JSON.stringify(sheetAt),
);
const sheetRefused = async (name: string, s = scope) => {
	const r = await resolveCharacterSheet(name, s);
	return r.ok ? 0 : r.status;
};
check(
	"10. a bad name, a picture gone, one outside the project's scope, one past 4096 px",
	(await sheetRefused('../nelly.png')) === 400 &&
		(await sheetRefused('gone.png')) === 404 &&
		(await sheetRefused('nelly.png', { ...scope, prefixes: ['other/'] })) === 403 &&
		(await sheetRefused('huge.png')) === 422,
);
const sheetVersion = sheetAt.ok ? sheetAt.value.version : '';
const replacedSince = await resolveCharacterSheet('nelly.png', scope, 'an-older-picture');
check(
	"10. a sheet's version is its picture's ETag, bare; a cut of a picture replaced since the page read it is a 409",
	sheetVersion === bareEtag(`"${sheetKey}@${bytes.get(sheetKey)!.length}"`) &&
		!sheetVersion.includes('"') &&
		(await resolveCharacterSheet('nelly.png', scope, sheetVersion)).ok &&
		!replacedSince.ok &&
		replacedSince.status === 409,
	JSON.stringify({ sheetVersion, replacedSince }),
);
const staleRoot = `${PREFIX}/rig-from-frame/cs-stale-1`;
const staleBefore = await characterSheetCutStale(staleRoot, sheetKey, sheetVersion);
store.set(`${staleRoot}/picture.json`, {
	text: JSON.stringify({ etag: `"${sheetVersion}"` }),
	etag: '"p1"',
});
const staleSame = await characterSheetCutStale(staleRoot, sheetKey, sheetVersion);
const staleRead = await characterSheetCutStale(staleRoot, sheetKey);
const staleAfter = await characterSheetCutStale(staleRoot, sheetKey, 'a-new-picture');
const staleGone = await characterSheetCutStale(
	staleRoot,
	`${PREFIX}/rig-character-sheets/gone.png`,
);
check(
	"10. a sheet's cut is stale once its picture is replaced: not before the record, nor of a picture removed",
	!staleBefore && !staleSame && !staleRead && staleAfter && !staleGone,
	JSON.stringify({ staleBefore, staleSame, staleRead, staleAfter, staleGone }),
);
const walk = { template: 'full-body-face', clip: { id: 'walk', frame: 0 } };
const lender = (clip: { id: string; frame: number }, names = ['torso']) => ({
	template: 'full-body-face',
	names,
	clip,
});
check(
	"10. a part from a frame of the cut's own clip, or from any character sheet",
	partSourceProblem(walk, lender({ id: 'walk', frame: 46 }), 'torso') === null &&
		partSourceProblem(walk, lender(characterSheetClip('nelly.png')), 'torso') === null &&
		partSourceProblem(
			{ ...walk, clip: { id: 'run', frame: 2 } },
			lender(characterSheetClip('nelly.png')),
			'torso',
		) === null,
);
check(
	"10. never from another clip's frame, another template's cut, one without the part or one gone",
	partSourceProblem(walk, lender({ id: 'run', frame: 3 }), 'torso') !== null &&
		partSourceProblem(
			walk,
			{ ...lender(characterSheetClip('nelly.png')), template: 'half-body' },
			'torso',
		) !== null &&
		partSourceProblem(walk, lender(characterSheetClip('nelly.png'), ['head']), 'torso') !== null &&
		partSourceProblem(walk, null, 'torso') !== null,
);
check(
	"10. a sheet's cut takes no part, not even from another sheet",
	partSourceProblem(
		{ template: 'full-body-face', clip: characterSheetClip('nelly.png') },
		lender(characterSheetClip('nelly-b.png')),
		'torso',
	) !== null,
);
store.set(`${PREFIX}/rig-from-frame/${sheetJob}/cut.json`, {
	text: JSON.stringify({
		job: sheetJob,
		template: 'full-body-face',
		clip: characterSheetClip('nelly.png'),
	}),
	etag: '"s1"',
});
store.set(`${PREFIX}/rig-from-frame/f2r-frame-46/cut.json`, {
	text: JSON.stringify({
		job: 'f2r-frame-46',
		template: 'full-body-face',
		clip: { id: 'walk', frame: 46 },
	}),
	etag: '"f46"',
});
const sheetFrames = await F.cutFrames('acme', 'game1', {
	sources: { torso: sheetJob, thigh_r: 'f2r-frame-46' },
});
check(
	'10. a part from a sheet has no frame; one from a frame keeps its number',
	sheetFrames.torso === null && sheetFrames.thigh_r === 46,
	JSON.stringify(sheetFrames),
);
{
	const html = readFileSync(
		fileURLToPath(new URL('../static/rigger/view.html', import.meta.url)),
		'utf8',
	);
	const src = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)]
		.map((m) => m[1])
		.join('\n');
	const pull = (name: string): string => {
		const m = new RegExp(`\\nfunction ${name}\\(`).exec(src);
		if (!m) throw new Error(`view.html has no function ${name}`);
		let depth = 0;
		let j = src.indexOf('{', m.index);
		for (; j < src.length; j++) {
			if (src[j] === '{') depth++;
			else if (src[j] === '}' && --depth === 0) break;
		}
		return src.slice(m.index, j + 1);
	};
	const code = [
		'f2rClipCount',
		'f2rSheetAt',
		'f2rSheetFrame',
		'f2rSheetLabel',
		'f2rFrameName',
		'f2rFrameBody',
		'f2rSheetEtag',
		'f2rUsable',
	]
		.map(pull)
		.join('\n');
	const sheetGuards = (code: string): Record<string, boolean> => {
		const box = vm.createContext({
			f2r: {
				track: { frames: [{}, {}, {}] },
				sheets: [
					{ name: 'nelly.png', version: 'v1' },
					{ name: 'pose-b.png', version: 'v2' },
				],
				clip: { id: 'walk' },
				tpl: { id: 'full-body-face' },
				cut: null,
				saved: [
					{ characterSheet: 'nelly.png', template: 'half-body', etag: '"other-template"' },
					{ characterSheet: 'nelly.png', template: 'full-body-face', etag: '"e1"' },
				],
				fresh: true,
				cutHere: new Set(['f2r-here']),
			},
		});
		vm.runInContext(code, box, { filename: 'view.html' });
		const run = (expr: string): unknown =>
			JSON.parse(vm.runInContext(`JSON.stringify(${expr})`, box, { timeout: 1000 }) as string);
		return {
			'10. the page puts the sheets after the clip’s frames':
				run('f2rSheetFrame("pose-b.png")') === 4 &&
				run('f2rSheetAt(2)') === null &&
				run('f2rFrameName(3)') === 'the character sheet nelly',
			'10. …cuts a sheet by its name, and a clip’s frame by its clip and number':
				alike(run('f2rFrameBody(3)'), {
					characterSheet: 'nelly.png',
					expect: '"e1"',
					picture: 'v1',
				}) && alike(run('f2rFrameBody(1)'), { clipId: 'walk', frame: 1 }),
			"10. …saying which of the sheet's cuts it holds, this template's (none: null), and its picture":
				alike(run('f2rFrameBody(4)'), {
					characterSheet: 'pose-b.png',
					expect: null,
					picture: 'v2',
				}) && run('f2rSheetEtag("nelly.png")') === '"e1"',
			"10. …a sheet's kept cut lends in a new rig's dialog, as a cut made there does, and no other":
				run('f2rUsable({ job: "cs-1", characterSheet: "nelly.png" })') === true &&
				run('f2rUsable({ job: "f2r-here" })') === true &&
				run('f2rUsable({ job: "f2r-old" })') === false,
			"10. …but not once the sheet's picture is replaced":
				run('f2rUsable({ job: "cs-1", characterSheet: "nelly.png", stale: true })') === false,
		};
	};
	for (const [label, ok] of Object.entries(sheetGuards(code))) check(label, ok);
	const mutants: [string, string, string, string][] = [
		[
			'the sheets placed over the clip’s frames',
			': f2rClipCount() + k;',
			': k;',
			'after the clip’s frames',
		],
		[
			'a sheet cut as a frame of the clip',
			's ? { characterSheet: s.name, expect: f2rSheetEtag(s.name), picture: s.version } : ',
			'',
			'cuts a sheet by its name',
		],
		[
			"a sheet's kept cut not lent in a new rig's dialog",
			' || !!c.characterSheet',
			'',
			"a sheet's kept cut lends",
		],
		["a replaced sheet's cut still lent", '!c.stale && ', '', 'once the sheet'],
		[
			"another template's sheet cut taken as the one replaced",
			' && x.template === f2r.tpl.id);',
			');',
			'this template',
		],
	];
	for (const [label, from, to, fails] of mutants) {
		if (!code.includes(from)) {
			check(`10. mutant: ${label} (its code is in view.html)`, false, from);
			continue;
		}
		const broken = Object.entries(sheetGuards(code.replace(from, to)))
			.filter(([, ok]) => !ok)
			.map(([k]) => k);
		check(
			`10. mutant: ${label} fails '${fails}'`,
			broken.some((k) => k.includes(fails)),
			broken.join(' | '),
		);
	}
}

if (failed) {
	console.error(`\n${failed} failed`);
	process.exit(1);
}
console.log('\nall passed');
