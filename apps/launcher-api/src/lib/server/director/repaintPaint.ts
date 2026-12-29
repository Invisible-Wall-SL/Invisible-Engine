import { createHash, randomBytes } from 'node:crypto';
import { builtinSheetFromKey, type BuiltinSheet } from 'engine-layout';
import sharp from 'sharp';
import {
	builtinManifestPath,
	builtinRegionSet,
	type BuiltinManifest,
} from '$lib/editor/builtinRegions';
import {
	buildRepaintModel,
	pictureStyleOf,
	repaintElements,
	stateOf,
	tooThin,
	type RepaintElement,
	type RepaintModel,
	type RepaintPiece,
} from '$lib/repaint';
import { shownFonts, shownPictures } from '$lib/repaintApply';
import { cardArtOf, isCardRef, slotOf, takeOffCards } from '$lib/repaintCards';
import { dressComponent, dressScenes, dressedComponents, type DressInput } from '$lib/repaintDress';
import type { FontLook } from '$lib/repaintFonts';
import {
	MAX_PAID_PICTURES,
	MAX_PAINT_BATCH,
	TOO_THIN,
	TRIES_PER_PAINT,
	emptyRepaintPaint,
	paintingNow,
	recipeOf,
	triesOf,
	type RepaintBatch,
	type RepaintPaint,
	type RepaintRecipe,
	type RepaintRegion,
	type RepaintTry,
} from '$lib/repaintPaint';
import { keyComponentDefaultsById, listComponentDefaults } from '../componentDefaultsStorage';
import { loadComponentWithEtag, saveComponent } from '../componentStorage';
import { loadRegionSet, type EditorRegionSet } from '../editorRegions';
import { loadDocWithEtag, saveDoc } from '../editorStorage';
import { isProjectArtAllowed } from '../projectArtScope';
import { SUB, projectPrefix } from '../projectPaths';
import { projectGameType } from '../projects';
import {
	ConflictError,
	deleteObject,
	getObjectBytes,
	getObjectTextWithEtag,
	precondition,
	putObjectBytes,
	putObjectText,
} from '../r2';
import { AdapterError } from './adapter';
import { atlasFetch, manifestFile, type AtlasCaller } from './atlasClient';
import { JOB_REF, isTerminal, readJobView, type JobView } from './atlasJobs';
import { directorPrefix } from './mockups';
import {
	loadRepaintDoc,
	readRepaintStyle,
	removeRepaintStyle,
	type LoadedRepaint,
} from './repaint';
import { ensureFonts, matchLooks } from './repaintFonts';
import { readCardConfig, writeCardArt } from './repaintCards';
import { readLights } from './repaintLights';
import { readOriginal } from './repaintOriginal';
import {
	RENDER_FILL,
	RENDER_PX,
	cutPiece,
	onSquare,
	outlinePng,
	packPage,
	pictureOutline,
	shapeOutline,
	type Outline,
} from './repaintPixels';
import { resolvePack } from 'game-config';
import { SDXL_NEGATIVE, describeStyle, piecePrompt } from './repaintPrompt';
import { RunError } from './runs';

/**
 * Painting from the Repaint tab (ADR-0016 §3, §4), all of it on the game's repaint copy:
 *
 *   director/repaint-paint.json                 what was painted, what each piece shows; CAS-saved
 *   director/repaint/tries/<try>.png            one painted piece, cut out
 *   manifests/atlas_manifest_ui_repaint_<b>.json   one paint's job for the Atlas Maker, gone after it
 *   manifests/ui_repaint.json + atlas/ui_repaint_<hash>.png   the art the copy's nodes draw
 *
 * Every paint is an atlas of its own, so nothing here touches an atlas a person works in. The newest
 * try of a piece goes on the copy by itself; picking another, or the original, moves it back.
 */

type User = NonNullable<App.Locals['user']>;

export interface RepaintScope {
	user: User;
	/** The game, which is only read. */
	source: { clientKey: string; projectKey: string };
	copy: { clientKey: string; projectKey: string };
	/** A file the launcher serves itself: the engine's built-in art is not in R2. */
	readStatic: (path: string) => Promise<Uint8Array | null>;
}

export const CAS_ATTEMPTS = 6;
const KEPT_BATCHES = 20;
const KEPT_TRIES = 12;
/** Cut out and stored per request; the page asks again while a paint runs. */
const TRIES_PER_COLLECT = 6;
/** A batch the Atlas Maker does not know, or never took, is given up on after this. */
const LOST_AFTER_MS = 5 * 60_000;
const SHARPER = 2;
const MAX_TILE = 2048;
const GPT_PIPELINE = 'gpt_ui_piece';
const ART_ATLAS = 'ui_repaint';
const VARIANT_FILE = /_(\d+)_?\.png$/;
const TRY_ID = /^rp[a-z0-9_]{3,60}$/;

export const isTryId = (id: string) => TRY_ID.test(id);
const paintKey = (c: string, p: string) => `${directorPrefix(c, p)}/repaint-paint.json`;
const tryKey = (c: string, p: string, id: string) =>
	`${directorPrefix(c, p)}/repaint/tries/${id}.png`;
export const repaintArtKey = (c: string, p: string) => `${SUB.manifests(c, p)}/${ART_ATLAS}.json`;
const outlineRef = (region: string) => `refs/repaint/${region}.png`;
const styleRef = (id: string, ext: string) => `refs/repaint/style_${id}.${ext}`;
const batchAtlas = (id: string) => `ui_repaint_${id}`;
export const root = (s: RepaintScope['copy']) => `${projectPrefix(s.clientKey, s.projectKey)}/`;
/** An element's name on the art page: stable, so a new pick redraws the page and no node. */
export const artRegion = (element: string) =>
	`ui_${createHash('sha256').update(element).digest('hex').slice(0, 12)}`;

// ── The record ───────────────────────────────────────────────────────────────

export async function loadPaint(
	client: string,
	project: string,
): Promise<{ paint: RepaintPaint; etag: string | null }> {
	const found = await getObjectTextWithEtag(paintKey(client, project));
	if (!found) return { paint: emptyRepaintPaint(), etag: null };
	return {
		paint: { ...emptyRepaintPaint(), ...(JSON.parse(found.text) as Partial<RepaintPaint>) },
		etag: found.etag,
	};
}

/** Change the record over its latest version. `change` may run more than once. */
async function updatePaint(
	{ copy }: RepaintScope,
	change: (paint: RepaintPaint) => void,
): Promise<RepaintPaint> {
	for (let attempt = 1; ; attempt++) {
		const { paint, etag } = await loadPaint(copy.clientKey, copy.projectKey);
		change(paint);
		try {
			await putObjectText(
				paintKey(copy.clientKey, copy.projectKey),
				JSON.stringify(paint),
				'application/json',
				precondition(etag),
			);
			return paint;
		} catch (e) {
			if (!(e instanceof ConflictError) || attempt >= CAS_ATTEMPTS) throw e;
		}
	}
}

/** Choose the image model. GPT Image is a person's word that the game's art may go to OpenAI. */
export const setRecipe = (scope: RepaintScope, recipe: RepaintRecipe): Promise<RepaintPaint> =>
	updatePaint(scope, (paint) => {
		paint.openai =
			recipe === 'gpt'
				? {
						by: { uid: scope.user.id, name: scope.user.name ?? scope.user.email },
						at: new Date().toISOString(),
					}
				: null;
	});

/** Remove a style picture, with the copy of it that the Atlas Maker reads. */
export async function removeStyle(scope: RepaintScope, id: string): Promise<LoadedRepaint> {
	const { clientKey, projectKey } = scope.copy;
	const { paint } = await loadPaint(clientKey, projectKey);
	if (Object.values(paintingNow(paint)?.regions ?? {}).some((r) => r.style === id)) {
		throw new RunError(
			409,
			'painting',
			'A paint is using this picture. Remove it when the paint is done.',
		);
	}
	const left = await removeRepaintStyle(clientKey, projectKey, id);
	const input = SUB.input(clientKey, projectKey);
	await Promise.all(
		['png', 'jpg', 'square.png'].map((ext) =>
			deleteObject(`${input}/${styleRef(id, ext)}`).catch(() => undefined),
		),
	);
	return left;
}

/** Match fonts to a style picture. What was matched before is kept until this answers. */
export async function matchFonts(scope: RepaintScope, id: string): Promise<RepaintPaint> {
	const style = await readRepaintStyle(scope.copy.clientKey, scope.copy.projectKey, id);
	if (!style) throw new RunError(404, 'no_style', 'The style picture is gone. Add it again.');
	const looks = await matchLooks(style.bytes, style.mediaType as 'image/png' | 'image/jpeg');
	return updatePaint(scope, (paint) => void (paint.fonts[id] = looks));
}

export async function readTry(scope: RepaintScope['copy'], id: string): Promise<Uint8Array | null> {
	if (!isTryId(id)) return null;
	return (await getObjectBytes(tryKey(scope.clientKey, scope.projectKey, id)))?.body ?? null;
}

// ── The game's pieces ────────────────────────────────────────────────────────

/** The original game's screens, components and pieces, as the tab shows them: a repaint already
 *  applied to it is read past, so its pieces stay the ones that were painted. */
export async function readGame({ source }: Pick<RepaintScope, 'source'>) {
	const { clientKey, projectKey } = source;
	const kind = await projectGameType(projectKey);
	const [original, defaults, config] = await Promise.all([
		readOriginal(clientKey, projectKey, kind),
		listComponentDefaults(projectKey),
		readCardConfig(clientKey, projectKey, kind),
	]);
	// A pack game's wrappers and card back, as its config had them before a repaint was applied.
	const own = takeOffCards(config.doc?.pack, original.applied?.cards);
	const theirs = new Set([...original.theirs, ...own.theirs]);
	const components = new Map(original.components.map((c) => [c.def.id, c.def]));
	const { scenes } = original.doc;
	const pieces = {
		scenes,
		components,
		componentDefaults: keyComponentDefaultsById(defaults, [...components.keys()]),
		root: root(source),
		pack: config.doc ? resolvePack(own.block) : null,
	};
	const model = buildRepaintModel({ ...pieces, lights: await readLights(pieces) });
	return {
		...original,
		theirs,
		kind,
		scenes,
		parts: original.components,
		components,
		model,
		/** The config as it is stored, and its pack block with the repaint taken off. */
		cards: { config, block: own.block },
	};
}

const biggest = (model: RepaintModel, element: RepaintElement): RepaintPiece =>
	element.refs
		.map((ref) => model.pieces.get(ref)!)
		.reduce((a, b) => (b.width * b.height > a.width * a.height ? b : a));

interface ArtReads {
	sets: Map<string, Promise<EditorRegionSet>>;
	pages: Map<string, Promise<Uint8Array | null>>;
}
const cached = <T>(map: Map<string, Promise<T>>, key: string, read: () => Promise<T>) => {
	if (!map.has(key)) map.set(key, read());
	return map.get(key)!;
};

async function readBuiltin(scope: RepaintScope, sheet: BuiltinSheet, key: string) {
	const json = await scope.readStatic(builtinManifestPath(sheet));
	const body = json ? (JSON.parse(new TextDecoder().decode(json)) as BuiltinManifest) : {};
	return builtinRegionSet(sheet, key, body);
}

/** The outline an element is painted on, and how big its picture is kept; or why there is none. */
async function outlineOf(
	scope: RepaintScope,
	piece: RepaintPiece,
	reads: ArtReads,
): Promise<{ outline: Outline; scale: number } | string> {
	const { art } = piece;
	if (art?.kind === 'shape' || art?.kind === 'print') {
		if (tooThin(piece.width, piece.height)) return TOO_THIN;
		// A wrapper or a card is painted whole: the game rounds a card's corners itself.
		const radius = art.kind === 'shape' ? art.radius : 0;
		const outline = await shapeOutline(piece.width, piece.height, radius);
		// Drawn at the node's own box whatever its size, so it can be kept sharper than the screen.
		const scale = Math.min(SHARPER, RENDER_PX / Math.max(piece.width, piece.height));
		return { outline, scale };
	}
	if (art?.kind !== 'picture') return 'Its picture could not be read.';
	const { user, source } = scope;
	const builtin = builtinSheetFromKey(art.assetKey);
	const allowed = (key: string) =>
		isProjectArtAllowed(
			key,
			[root(source), '_shared/sheets/'],
			source.clientKey,
			source.projectKey,
			{ id: user.id, role: user.role },
		);
	if (!builtin && !(await allowed(art.assetKey)))
		return 'You can’t open the atlas its picture is in.';
	const set = await cached(reads.sets, art.assetKey, () =>
		builtin ? readBuiltin(scope, builtin, art.assetKey) : loadRegionSet(art.assetKey),
	);
	const region = set.regions.find((r) => r.name === art.region);
	const page =
		region && set.pageKey && (builtin || (await allowed(set.pageKey)))
			? await cached(reads.pages, set.pageKey, async () =>
					builtin
						? scope.readStatic(set.pageKey)
						: ((await getObjectBytes(set.pageKey))?.body ?? null),
				)
			: null;
	if (!region || !page) return 'Its picture could not be read.';
	const width = region.origW ?? region.w;
	const height = region.origH ?? region.h;
	if (Math.max(width, height) > MAX_TILE) return 'Its picture is too big to paint in one piece.';
	const outline = await pictureOutline(page, region);
	if (!outline) return 'Its picture is empty.';
	if (tooThin(outline.frame.box.w, outline.frame.box.h)) return TOO_THIN;
	// A picture may be drawn at its own size, so the new one is exactly as big.
	return { outline, scale: 1 };
}

// ── Painting ─────────────────────────────────────────────────────────────────

const callerOf = ({ user, copy }: RepaintScope): AtlasCaller => ({
	run: {
		id: `repaint-${createHash('sha256').update(copy.projectKey).digest('hex').slice(0, 12)}`,
	},
	owner: user,
	agent: 'atlas-artist',
	scope: copy,
});

/** The atlas settings a recipe renders with; everything else is the project's own. */
const recipeSettings = (recipe: RepaintRecipe) => ({
	pipeline: recipe === 'gpt' ? GPT_PIPELINE : 'sdxl',
	gen_width: RENDER_PX,
	gen_height: RENDER_PX,
	shape_ref_fill_pct: RENDER_FILL,
	// No style LoRA and an open background remover: the usual ones may not ship in a paid game.
	...(recipe === 'gpt'
		? { bpParams: { [GPT_PIPELINE]: { quality: 'medium', size: `${RENDER_PX}x${RENDER_PX}` } } }
		: { lora_strength: 0, rembg: true, rmbg_model: 'BEN2' }),
});

/** Start painting `elements`. Answers once the Atlas Maker has the job; {@link collectPaint}
 *  brings the pictures in. */
export async function startPaint(
	scope: RepaintScope,
	elements: readonly string[],
): Promise<RepaintPaint> {
	const ids = [...new Set(elements)];
	if (!ids.length) throw new RunError(400, 'nothing_picked', 'Pick something to paint.');
	if (ids.length > MAX_PAINT_BATCH) {
		throw new RunError(400, 'too_many', `Paint at most ${MAX_PAINT_BATCH} elements at a time.`);
	}
	const { copy, user } = scope;
	const { clientKey, projectKey } = copy;
	const [{ doc }, game] = await Promise.all([
		loadRepaintDoc(clientKey, projectKey),
		readGame(scope),
	]);
	const known = repaintElements(game.model, doc.alone);
	const wanted = ids.map((id) => {
		const element = known.get(id);
		if (element?.text) {
			throw new RunError(400, 'words', `“${element.label}” is live text: give it a font instead.`);
		}
		const state = element && stateOf(element, doc);
		const style = element ? pictureStyleOf(doc, element) : null;
		if (!element || !style || (state !== 'own' && state !== 'main')) {
			throw new RunError(
				409,
				'no_style',
				`${element ? `“${element.label}”` : 'A piece'} has no style to be painted in.`,
			);
		}
		return { element, style, note: doc.elements[id]?.note?.trim() ?? '' };
	});

	const id = randomBytes(5).toString('hex');
	const reads: ArtReads = { sets: new Map(), pages: new Map() };
	const refused: Record<string, string> = {};
	const jobs: {
		region: string;
		outline: Outline;
		spec: RepaintRegion;
		print: RepaintPiece['print'];
	}[] = [];
	for (const [i, { element, style, note }] of wanted.entries()) {
		const piece = biggest(game.model, element);
		const found = await outlineOf(scope, piece, reads);
		if (typeof found === 'string') {
			refused[element.id] = found;
			continue;
		}
		const { outline, scale } = found;
		jobs.push({
			region: `rp${id}_${i}`,
			outline,
			spec: {
				element: element.id,
				style,
				note,
				frame: outline.frame,
				scale,
				...(piece.art?.kind === 'shape' && piece.art.tinted ? { tinted: true } : {}),
			},
			print: piece.print,
		});
	}
	if (!jobs.length) {
		return updatePaint(scope, (paint) => Object.assign(paint.failed, refused));
	}

	// Claimed before anything is sent, so two clicks never pay twice.
	const claimed = await updatePaint(scope, (paint) => {
		if (paintingNow(paint)) {
			throw new RunError(
				409,
				'painting',
				'This game is being painted already. Wait for it to finish.',
			);
		}
		const recipe = recipeOf(paint);
		if (recipe === 'gpt' && paint.paid + jobs.length > MAX_PAID_PICTURES) {
			throw new RunError(
				409,
				'paid_limit',
				`This game has used ${paint.paid} of its ${MAX_PAID_PICTURES} paid pictures.`,
			);
		}
		if (recipe === 'gpt') paint.paid += jobs.length;
		for (const { spec } of jobs) delete paint.failed[spec.element];
		Object.assign(paint.failed, refused);
		paint.batches = [
			...paint.batches.slice(1 - KEPT_BATCHES),
			{
				id,
				recipe,
				status: 'painting',
				at: new Date().toISOString(),
				by: user.name ?? user.email,
				jobRef: '',
				regions: Object.fromEntries(jobs.map((j) => [j.region, j.spec])),
			},
		];
	});
	const { recipe } = claimed.batches.find((b) => b.id === id)!;

	try {
		const styles = await sendStyles(
			scope,
			recipe,
			jobs.map((j) => j.spec.style),
		);
		const input = SUB.input(clientKey, projectKey);
		await Promise.all(
			jobs.map(async ({ region, outline }) =>
				putObjectBytes(`${input}/${outlineRef(region)}`, await outlinePng(outline), 'image/png'),
			),
		);
		const manifest = {
			atlas: { layout: 'pack' },
			style: { positive_prefix: '', positive_suffix: '', negative: '' },
			settings: recipeSettings(recipe),
			regions: jobs.map(({ region, outline, spec, print }) => ({
				name: region,
				prompt: piecePrompt(
					recipe,
					outline,
					spec.note,
					styles.get(spec.style)!.words,
					spec.tinted,
					print,
				),
				negative: recipe === 'sdxl' ? SDXL_NEGATIVE : '',
				shape_ref: outlineRef(region),
				style_ref: styles.get(spec.style)!.ref,
			})),
		};
		await putObjectText(
			`${SUB.manifests(clientKey, projectKey)}/${manifestFile(batchAtlas(id))}`,
			JSON.stringify(manifest, null, 2),
			'application/json',
			precondition(null),
		);
		const answer = await atlasFetch(callerOf(scope), {
			method: 'POST',
			path: '/render',
			atlas: batchAtlas(id),
			body: { names: jobs.map((j) => j.region), variants: TRIES_PER_PAINT[recipe] },
		});
		const started = answer.json<{ started: boolean; message: string; jobRef: string | null }>();
		if (!started.started || !started.jobRef || !new RegExp(JOB_REF).test(started.jobRef)) {
			throw new RunError(
				409,
				'busy',
				'The Atlas Maker is busy with another render. Try again when it is done.',
			);
		}
		const { jobRef } = started;
		return await updatePaint(scope, (paint) => {
			const batch = paint.batches.find((b) => b.id === id);
			if (batch) batch.jobRef = jobRef;
		});
	} catch (e) {
		await updatePaint(scope, (paint) => {
			paint.batches = paint.batches.filter((b) => b.id !== id);
			if (recipe === 'gpt') paint.paid = Math.max(0, paint.paid - jobs.length);
		}).catch(() => undefined);
		await clearBatch(
			scope,
			id,
			jobs.map((j) => j.region),
		);
		throw e;
	}
}

/** The style pictures where the Atlas Maker reads references, and in words for SDXL. */
async function sendStyles(scope: RepaintScope, recipe: RepaintRecipe, ids: readonly string[]) {
	const { clientKey, projectKey } = scope.copy;
	const { paint } = await loadPaint(clientKey, projectKey);
	const out = new Map<string, { ref: string; words: string }>();
	for (const id of new Set(ids)) {
		const style = await readRepaintStyle(clientKey, projectKey, id);
		if (!style) throw new RunError(404, 'no_style', 'The style picture is gone. Add it again.');
		// GPT Image's graph puts the picture beside the square outline, and cuts it to that shape.
		const [ref, bytes, type] =
			recipe === 'gpt'
				? [styleRef(id, 'square.png'), await onSquare(style.bytes), 'image/png']
				: [
						styleRef(id, style.mediaType === 'image/png' ? 'png' : 'jpg'),
						style.bytes,
						style.mediaType,
					];
		await putObjectBytes(`${SUB.input(clientKey, projectKey)}/${ref}`, bytes, type);
		let words = paint.words[id] ?? '';
		if (recipe === 'sdxl' && !words) {
			words = await describeStyle(style.bytes, style.mediaType as 'image/png' | 'image/jpeg');
			if (words) await updatePaint(scope, (p) => void (p.words[id] = words));
		}
		out.set(id, { ref, words });
	}
	return out;
}

/** A finished paint's job atlas and outlines: its results are kept as tries. */
async function clearBatch({ copy }: RepaintScope, id: string, regions: readonly string[]) {
	const { clientKey, projectKey } = copy;
	const keys = [
		`${SUB.manifests(clientKey, projectKey)}/${manifestFile(batchAtlas(id))}`,
		...regions.map((r) => `${SUB.input(clientKey, projectKey)}/${outlineRef(r)}`),
	];
	await Promise.all(keys.map((key) => deleteObject(key).catch(() => undefined)));
}

/** The outline a region was painted on, back from the picture the model was given. */
async function storedOutline(
	{ copy }: RepaintScope,
	region: string,
	{ frame }: RepaintRegion,
): Promise<Outline | null> {
	const key = `${SUB.input(copy.clientKey, copy.projectKey)}/${outlineRef(region)}`;
	const png = (await getObjectBytes(key))?.body;
	if (!png) return null;
	const read = await pictureMask(png);
	return { mask: read, frame };
}

/** The page an art manifest names. */
function pageOf(manifest: string | undefined): string | undefined {
	const read = manifest ? (JSON.parse(manifest) as { atlas?: { source_image_path?: string } }) : {};
	return read.atlas?.source_image_path;
}

async function pictureMask(png: Uint8Array): Promise<Uint8Array> {
	return new Uint8Array(await sharp(png).extractChannel(0).raw().toBuffer());
}

/**
 * Bring in what the running paint has finished: cut each picture out, keep it as a try, put it on
 * the copy. Safe to call again at any time, from any tab.
 */
export async function collectPaint(scope: RepaintScope): Promise<RepaintPaint> {
	const { clientKey, projectKey } = scope.copy;
	const { paint } = await loadPaint(clientKey, projectKey);
	const batch = paintingNow(paint);
	if (!batch) return paint;
	const age = Date.now() - Date.parse(batch.at);
	let view: JobView | null = null;
	if (batch.jobRef) {
		try {
			view = await readJobView(callerOf(scope), batch.jobRef);
		} catch (e) {
			const gone = e instanceof AdapterError && e.status === 404;
			// Not reachable for a moment: the next call asks again.
			if (!gone || age < LOST_AFTER_MS) return paint;
		}
	}
	if (!view) {
		if (age < LOST_AFTER_MS) return paint;
		return closeBatch(scope, batch, 'The Atlas Maker lost this paint. Paint it again.');
	}

	const have = new Set(Object.values(paint.tries).flatMap((list) => list.map((t) => t.id)));
	const ready = (view.variants ?? [])
		.map((v) => {
			// The job names the file, `<region>_00001_.png`; `/vfull` wants its number.
			const number = VARIANT_FILE.exec(v.variant)?.[1] ?? '';
			return { ...v, number, id: `${v.region}_${number}`, spec: batch.regions[v.region] };
		})
		.filter((v) => v.spec && v.number && isTryId(v.id) && !have.has(v.id));
	const made: { element: string; entry: RepaintTry }[] = [];
	for (const v of ready.slice(0, TRIES_PER_COLLECT)) {
		const outline = await storedOutline(scope, v.region, v.spec);
		if (!outline) continue;
		const answer = await atlasFetch(callerOf(scope), {
			method: 'GET',
			path: `/vfull/${encodeURIComponent(v.region)}`,
			atlas: batchAtlas(batch.id),
			query: { id: v.number },
		});
		if (!/^image\/png/.test(answer.contentType)) continue;
		const { png } = await cutPiece(answer.bytes, outline, v.spec.scale, v.spec.tinted);
		await putObjectBytes(tryKey(clientKey, projectKey, v.id), png, 'image/png');
		made.push({
			element: v.spec.element,
			entry: {
				id: v.id,
				recipe: batch.recipe,
				style: v.spec.style,
				note: v.spec.note,
				at: new Date().toISOString(),
			},
		});
	}

	let next = paint;
	if (made.length) {
		next = await updatePaint(scope, (p) => {
			for (const { element, entry } of made) {
				const list = p.tries[element] ?? [];
				if (list.some((t) => t.id === entry.id)) continue;
				p.tries[element] = [...list, entry].slice(-KEPT_TRIES);
				p.picks[element] = entry.id;
			}
		});
	}
	// Not fetched yet, or not to be had for a moment: a finished picture is not given up on at once.
	const more = ready.length > made.length && (made.length > 0 || age < LOST_AFTER_MS);
	if (made.length && (more || !isTerminal(view.status))) return dressCopy(scope);
	if (more || !isTerminal(view.status)) return next;
	const closed = await closeBatch(
		scope,
		batch,
		view.status === 'finished' ? undefined : (view.error ?? 'The render stopped.'),
	);
	return made.length ? dressCopy(scope) : closed;
}

/** The paint is over: what gave no picture says so on its element. */
async function closeBatch(
	scope: RepaintScope,
	batch: RepaintBatch,
	error?: string,
): Promise<RepaintPaint> {
	const next = await updatePaint(scope, (paint) => {
		const open = paint.batches.find((b) => b.id === batch.id);
		if (!open || open.status !== 'painting') return;
		const missing = Object.entries(open.regions).filter(
			([region, { element }]) => !paint.tries[element]?.some((t) => t.id.startsWith(`${region}_`)),
		);
		for (const [, { element }] of missing) {
			paint.failed[element] = 'The last paint gave no picture. Try again.';
		}
		open.status = missing.length === Object.keys(open.regions).length ? 'failed' : 'done';
		if (error) open.error = error;
	});
	await clearBatch(scope, batch.id, Object.keys(batch.regions));
	return next;
}

/** Show `tryId` for `element` on the copy, or, with null, what the game draws there itself. */
export async function pickTry(
	scope: RepaintScope,
	element: string,
	tryId: string | null,
): Promise<RepaintPaint> {
	const { clientKey, projectKey } = scope.copy;
	const [game, { doc }] = await Promise.all([
		readGame(scope),
		loadRepaintDoc(clientKey, projectKey),
	]);
	const known = repaintElements(game.model, doc.alone).get(element);
	if (!known) throw new RunError(404, 'no_element', 'That element is not in the game any more.');
	await updatePaint(scope, (paint) => {
		if (tryId && !triesOf(paint, game.model, known).some((t) => t.id === tryId)) {
			throw new RunError(404, 'no_try', 'That picture is not one of this element’s.');
		}
		paint.picks[element] = tryId;
	});
	return dressCopy(scope, game);
}

// ── Putting it on the copy ───────────────────────────────────────────────────

/** The picks on one page, as an atlas of `project`. Nothing is stored. */
export async function artPage(
	scope: RepaintScope,
	project: RepaintScope['copy'],
	shown: readonly [string, string][],
): Promise<{ png: Uint8Array; pageKey: string; manifest: string; hash: string }> {
	const pieces = await Promise.all(
		shown.map(async ([element, id]) => {
			const png = await readTry(scope.copy, id);
			if (!png) throw new RunError(404, 'no_try', 'A painted picture is gone. Paint it again.');
			const { width, height } = await sharp(png).metadata();
			return { name: artRegion(element), png, width, height };
		}),
	);
	const page = await packPage(pieces);
	if (!page) {
		throw new RunError(
			409,
			'page_full',
			'The new art does not fit on one page. Put some pieces back to the original.',
		);
	}
	const hash = createHash('sha256').update(page.png).digest('hex').slice(0, 12);
	const file = `${ART_ATLAS}_${hash}.png`;
	const pageKey = `${SUB.atlas(project.clientKey, project.projectKey)}/${file}`;
	const manifest = JSON.stringify(
		{
			atlas: {
				source_image: file,
				source_image_path: pageKey,
				width: page.width,
				height: page.height,
			},
			regions: page.regions,
		},
		null,
		2,
	);
	return { png: page.png, pageKey, manifest, hash };
}

/** Make the copy show the picks: the art page first, then the components and screens that draw it. */
export async function dressCopy(
	scope: RepaintScope,
	read?: Awaited<ReturnType<typeof readGame>>,
): Promise<RepaintPaint> {
	const { clientKey, projectKey } = scope.copy;
	const game = read ?? (await readGame(scope));
	for (let attempt = 1; ; attempt++) {
		try {
			return await dressOnce();
		} catch (e) {
			if (!(e instanceof ConflictError) || attempt >= CAS_ATTEMPTS) throw e;
		}
	}

	async function dressOnce(): Promise<RepaintPaint> {
		const artKey = repaintArtKey(clientKey, projectKey);
		// Read before the picks, so a page written from older picks loses to one from newer.
		const art = await getObjectTextWithEtag(artKey);
		const [{ paint }, { doc }] = await Promise.all([
			loadPaint(clientKey, projectKey),
			loadRepaintDoc(clientKey, projectKey),
		]);
		const elements = repaintElements(game.model, doc.alone);
		const shown = shownPictures(paint, game.model, doc);
		const tiles = new Map<string, string>();
		if (shown.length) {
			await writeArt(shown, artKey, art?.etag ?? null, art?.text);
			for (const [id] of shown) {
				for (const ref of elements.get(id)!.refs) tiles.set(ref, `${artKey}::${artRegion(id)}`);
			}
		}
		const fonts = new Map<string, FontLook>();
		const words = shownFonts(game.model, doc);
		const missing = await ensureFonts(
			scope.copy,
			words.map(([, look]) => look),
		);
		for (const [id, look] of words) {
			if (missing.has(look.font)) continue;
			for (const ref of elements.get(id)!.refs) fonts.set(ref, look);
		}
		// Written down first: a piece that was dressed can always be found and put back.
		const known = [...new Set([...paint.dressed, ...tiles.keys(), ...fonts.keys()])];
		// A copy made after an Apply starts out with the applied art on it.
		const dressed = [...new Set([...known, ...(game.applied?.refs ?? [])])];
		const next =
			known.length === paint.dressed.length
				? paint
				: await updatePaint(scope, (p) => {
						p.dressed = [...new Set([...p.dressed, ...tiles.keys(), ...fonts.keys()])];
					});
		await dressDocs({
			model: game.model,
			tiles,
			fonts,
			dressed,
			from: root(scope.source),
			to: root(scope.copy),
		});
		await dressCards(tiles, dressed);
		return next;
	}

	async function writeArt(
		shown: [string, string][],
		artKey: string,
		etag: string | null,
		current: string | undefined,
	): Promise<void> {
		const { png, pageKey, manifest } = await artPage(scope, scope.copy, shown);
		if (manifest === current) return;
		await putObjectBytes(pageKey, png, 'image/png');
		await putObjectText(artKey, manifest, 'application/json', precondition(etag));
		const old = pageOf(current);
		if (old && old !== pageKey && old.startsWith(`${SUB.atlas(clientKey, projectKey)}/`)) {
			await deleteObject(old).catch(() => undefined);
		}
	}

	/** The copy's config names the picked wrappers and card back; one put back names the game's own,
	 *  which the copy holds under its own folder. */
	async function dressCards(tiles: ReadonlyMap<string, string>, dressed: readonly string[]) {
		const refs = [...new Set([...tiles.keys(), ...dressed])].filter(isCardRef);
		if (!refs.length) return;
		const [from, to] = [root(scope.source), root(scope.copy)];
		const art = new Map(
			refs.map((ref) => {
				const slot = slotOf(ref);
				const was = slot ? cardArtOf(game.cards.block, slot) : undefined;
				const own = was?.startsWith(from) ? to + was.slice(from.length) : was;
				return [ref, tiles.get(ref) ?? own] as const;
			}),
		);
		const config = await readCardConfig(clientKey, projectKey, game.kind);
		await writeCardArt(clientKey, projectKey, config, art);
	}

	async function dressDocs(input: DressInput): Promise<void> {
		const refs = [...input.tiles.keys(), ...input.fonts.keys(), ...input.dressed];
		for (const id of dressedComponents(input.model, refs)) {
			const original = game.components.get(id);
			const found = await loadComponentWithEtag(id, projectKey);
			if (!original || !found) continue;
			const next = dressComponent(found.def, original, input);
			if (next === found.def) continue;
			// A shared part is saved as the copy's own, as the Component Editor does.
			const own = found.def.scope === 'project' && found.etag !== null;
			await saveComponent({ ...next, scope: 'project' }, projectKey, own ? found.etag : null);
		}
		const { doc, etag } = await loadDocWithEtag(clientKey, projectKey, game.kind);
		const scenes = dressScenes(doc.scenes, game.scenes, input);
		if (scenes !== doc.scenes) {
			await saveDoc(clientKey, projectKey, { ...doc, scenes }, etag, 'auto');
		}
	}
}
