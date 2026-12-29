/**
 * Contract check for painting from Director's Repaint tab (ADR-0016 §3, §4):
 *   pnpm --filter launcher-api check:director-repaint-paint
 *
 * Runs the REAL `director/repaintPaint.ts`, `repaintPixels.ts` (with sharp) and `$lib/repaintDress.ts`.
 * Replaced at their boundaries: R2 (in memory, with preconditions), the editor and component docs,
 * the region reader and the Atlas Maker (`atlasFetch`, `readJobView`).
 *
 * Pinned:
 *  - nothing goes to GPT Image until a person has said this game's art may be sent to OpenAI;
 *  - one paint at a time, paid pictures are counted, a refused render gives them back;
 *  - a collect is safe to repeat, survives an unreachable job, and gives up on a lost one;
 *  - the original game is never written; on the copy only a piece's ART changes, a shared part becomes
 *    the copy's own, and picking the original puts back exactly what was there;
 *  - Apply then Undo leaves every screen and shared part of the game as it was; a node somebody gave
 *    other art since is left and named, other work on the game stays, and a request that dies half
 *    way can be repeated;
 *  - words stay words: fonts are fetched once into the project that needs them, dressed, applied and
 *    undone with the art, and one the game can't get stops the Apply;
 *  - a pack game's wrappers and card back are painted in the card style, whole and in the tier's
 *    colour; a pick is named in the COPY's config, Apply names it in the game's and Undo takes it
 *    out again, a picture somebody set since is left, and it needs the Game Config grant;
 *  - the cutout keeps the inside solid and drops the background and a frame's opening, for a render
 *    with a plain background and one already cut out; a rotated region's outline is upright;
 *  - the pack starter's glows and shades are known for soft lights, its icons are not;
 *  - a shape the game colours is painted without a colour and keeps the game's, there and back;
 *  - GPT Image gets a style picture whole, and is told to match it, not to add ornament.
 */
import { readFileSync } from 'node:fs';
import { mock } from 'node:test';
import sharp from 'sharp';
import type { ComponentDef, LayoutDoc, Scene } from 'engine-layout';
import { MAX_PAID_PICTURES, type RepaintPaint } from '../src/lib/repaintPaint.ts';
import { styledWith, type FontLook } from '../src/lib/repaintFonts.ts';
import { dressComponent } from '../src/lib/repaintDress.ts';
import { buildRepaintModel, repaintElements, type RepaintDoc } from '../src/lib/repaint.ts';

const src = (rel: string) => new URL(`../src/${rel}`, import.meta.url).href;

let checks = 0;
let failures = 0;
function check(label: string, actual: unknown, expected: unknown): void {
	checks++;
	const a = JSON.stringify(actual);
	const e = JSON.stringify(expected);
	if (a === e) return;
	failures++;
	console.error(`FAIL  ${label}\n        expected ${e}\n        got      ${a}`);
}

// No key, no call: a style is then painted without its line of words.
delete process.env.ANTHROPIC_API_KEY;

// ── The boundaries ───────────────────────────────────────────────────────────
class ConflictError extends Error {}
type Cond = { ifMatch?: string; ifNoneMatch?: string } | undefined;
const R2 = new Map<string, { body: Uint8Array; etag: string }>();
let etags = 0;
const put = (key: string, body: Uint8Array, cond?: Cond): string => {
	const held = R2.get(key);
	if ((cond?.ifNoneMatch && held) || (cond?.ifMatch && held?.etag !== cond.ifMatch)) {
		throw new ConflictError(key);
	}
	const etag = `"e${++etags}"`;
	R2.set(key, { body, etag });
	return etag;
};

function fake(rel: string, impl: Record<string, unknown>): void {
	const text = readFileSync(new URL(`../src/${rel}`, import.meta.url), 'utf8');
	const names = [...text.matchAll(/^export (?:async )?(?:function\*?|class|const|let) (\w+)/gm)];
	const missing = Object.keys(impl).filter((k) => !names.some((n) => n[1] === k));
	if (missing.length) throw new Error(`fixture: ${rel} has no export ${missing.join(', ')}`);
	const namedExports = Object.fromEntries(
		names.map(([, name]) => [
			name,
			impl[name] ??
				(() => {
					throw new Error(`fixture: ${rel} ${name} is not faked`);
				}),
		]),
	);
	mock.module(src(rel), { namedExports });
}

class AdapterError extends Error {
	constructor(
		readonly status: number,
		readonly code: string,
		message: string,
	) {
		super(message);
	}
}
class RunError extends AdapterError {}

fake('lib/server/r2.ts', {
	ConflictError,
	precondition: (base: string | null | undefined): Cond =>
		base === undefined ? undefined : base === null ? { ifNoneMatch: '*' } : { ifMatch: base },
	getObjectBytes: async (key: string) => R2.get(key) ?? null,
	getObjectTextWithEtag: async (key: string) => {
		const o = R2.get(key);
		return o ? { text: new TextDecoder().decode(o.body), etag: o.etag } : null;
	},
	putObjectText: async (key: string, text: string, _type: string, cond?: Cond) =>
		put(key, new TextEncoder().encode(text), cond),
	putObjectBytes: async (key: string, body: Uint8Array, _type: string, cond?: Cond) =>
		put(key, body, cond),
	deleteObject: async (key: string) => void R2.delete(key),
});

// A doc save without its history: the backup is `docBackups.ts`'s own business.
fake('lib/server/docBackups.ts', {
	putDocWithBackup: async ({ docKey }: { docKey: string }, text: string, base?: string | null) =>
		put(
			docKey,
			new TextEncoder().encode(text),
			base === undefined ? undefined : base === null ? { ifNoneMatch: '*' } : { ifMatch: base },
		),
});

const placed = (id: string, params?: Record<string, unknown>) => ({
	id,
	kind: 'componentInstance',
	componentId: 'plate',
	x: 5,
	y: 6,
	...(params ? { params } : {}),
});
/** A project's screens; its art keys name its storage folder, where a dash is an underscore. */
const scenesOf = (project: string, folder = project.replace('-', '_')) =>
	[
		{
			id: 'shop',
			name: 'Shop',
			nodes: [
				{
					id: 'panel',
					kind: 'rect',
					x: 10,
					y: 20,
					width: 200,
					height: 100,
					borderRadius: 12,
					color: 0x112233,
					alpha: 0.95,
					listeners: [{ on: 'tap', action: 'buy' }],
				},
				{
					id: 'frame',
					kind: 'sprite',
					x: 0,
					y: 0,
					assetKey: `acme/${folder}/manifests/ui.json`,
					region: 'frame',
				},
				{
					id: 'title',
					kind: 'text',
					x: 0,
					y: 0,
					text: 'BIG <b>WIN</b>',
					style: { fontFamily: 'Inter', fontSize: 40, fill: 0xffffff, letterSpacing: 2 },
					overrides: { portrait: { x: 4, style: { fontSize: 30 } } },
				},
				{ id: 'edge', kind: 'sprite', x: 0, y: 0, width: 300, assetKey: 'frame_edge.png' },
				placed('b1'),
				placed('b2', { art: `acme/${folder}/manifests/ui.json::frame` }),
				placed('b3', { art: `acme/${folder}/manifests/ui.json::frame`, label: 'keep' }),
			],
		},
	] as unknown as Scene[];
const PLATE = {
	id: 'plate',
	name: 'Plate',
	params: [{ key: 'art', label: 'Art', type: 'image' }],
	root: {
		id: 'root',
		kind: 'container',
		x: 0,
		y: 0,
		children: [
			{ id: 'back', kind: 'rect', x: 0, y: 0, width: 120, height: 60, color: 0x445566 },
			{
				id: 'words',
				kind: 'text',
				x: 0,
				y: 0,
				text: 'Total',
				style: { fontFamily: 'Inter', fontSize: 14, fill: 0xaaaaaa },
			},
			{ id: 'pic', kind: 'sprite', x: 0, y: 0, paramBindings: { region: 'art' } },
		],
	},
} as unknown as ComponentDef;

const docs = new Map<string, { doc: LayoutDoc; etag: string }>();
for (const project of ['game', 'game-repaint']) {
	docs.set(project, {
		doc: { scenes: scenesOf(project) } as unknown as LayoutDoc,
		etag: 'd0',
	});
}
// A pack game: its wrappers and its card back are drawn by coded parts, from its config.
const foil = (id: string, component: string) => ({
	id,
	kind: 'container',
	x: 0,
	y: 0,
	bind: { component },
	children: [],
});
for (const project of ['packs', 'packs-repaint']) {
	const nodes = [foil('wrap', 'FoilPackPart'), foil('card', 'FoilCardPart')];
	docs.set(project, {
		doc: { scenes: [{ id: 'shop', name: 'Shop', nodes }] } as unknown as LayoutDoc,
		etag: 'd0',
	});
}
const untouched = JSON.stringify(docs.get('game'));
const copyBefore = JSON.stringify(docs.get('game-repaint')!.doc);
const own = new Map<string, { def: ComponentDef; etag: string }>();
const writes: string[] = [];
/** Somebody else's save, or a crash, just before the next one lands. */
let beforeSave: (() => void) | null = null;
fake('lib/server/editorStorage.ts', {
	loadDocWithEtag: async (_c: string, project: string) => structuredClone(docs.get(project)!),
	saveDoc: async (_c: string, project: string, doc: LayoutDoc, etag: string) => {
		beforeSave?.();
		beforeSave = null;
		if (docs.get(project)!.etag !== etag) throw new ConflictError(project);
		writes.push(`doc:${project}`);
		docs.set(project, { doc, etag: `d${++etags}` });
	},
});
fake('lib/server/componentStorage.ts', {
	listComponentsWithEtags: async ({ projectKey }: { projectKey: string }) => [
		own.get(`${projectKey}/plate`) ?? { def: PLATE, etag: null },
	],
	deleteComponent: async (id: string, _scope: string, project: string, etag: string) => {
		const key = `${project}/${id}`;
		if (own.get(key)?.etag !== etag) throw new ConflictError(key);
		writes.push(`gone:${key}`);
		own.delete(key);
	},
	loadComponentWithEtag: async (id: string, project: string) =>
		own.get(`${project}/${id}`) ?? { def: PLATE, etag: 'shared' },
	saveComponent: async (def: ComponentDef, project: string, etag: string | null) => {
		const key = `${project}/${def.id}`;
		if ((own.get(key)?.etag ?? null) !== etag) throw new ConflictError(key);
		writes.push(`component:${key}`);
		const saved = `c${++etags}`;
		own.set(key, { def, etag: saved });
		return { version: 1, etag: saved };
	},
});
fake('lib/server/componentDefaultsStorage.ts', {
	listComponentDefaults: async () => [],
	keyComponentDefaultsById: () => ({}),
});
fake('lib/server/projects.ts', {
	projectGameType: async (key: string) => (key.startsWith('packs') ? 'pack' : 'lines'),
});
let artAllowed = true;
fake('lib/server/projectArtScope.ts', { isProjectArtAllowed: async () => artAllowed });

/** What each project's font catalog holds, and what the free fonts' home answers. */
const fonts = new Map<string, string[]>();
fake('lib/server/fonts.ts', {
	loadRenderableFonts: async (_c: string, project: string) =>
		(fonts.get(project) ?? []).map((id) => ({ font: { id } })),
});
fake('lib/server/fontCatalog.ts', {
	commitFontEntry: async ({ catalogKey }: { catalogKey: string }, entry: { id: string }) => {
		const project = catalogKey.includes('game_repaint') ? 'game-repaint' : 'game';
		fonts.set(project, [...(fonts.get(project) ?? []), entry.id]);
	},
});
const TRUETYPE = new Uint8Array([0, 1, 0, 0, 9]);
let fontFile = TRUETYPE;
const fetched: string[] = [];
globalThis.fetch = (async (url: string) => {
	fetched.push(url);
	return new Response(fontFile);
}) as unknown as typeof fetch;

// An atlas page with one frame-shaped picture, 160×80 with an opening, stored on its side.
const FRAME_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="80"><path fill="#fff" fill-rule="evenodd" d="M0 0H160V80H0Z M30 20H130V60H30Z"/></svg>`;
const sideways = await sharp(Buffer.from(FRAME_SVG)).rotate(90).png().toBuffer();
const uiPage = await sharp({
	create: { width: 128, height: 256, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
})
	.composite([{ input: sideways, left: 7, top: 9 }])
	.png()
	.toBuffer();
put('acme/game/atlas/ui.png', new Uint8Array(uiPage));
const FRAME = { name: 'frame', x: 7, y: 9, w: 160, h: 80, rotated: true };
fake('lib/server/editorRegions.ts', {
	loadRegionSet: async (assetKey: string) => ({
		assetKey,
		pageKey: 'acme/game/atlas/ui.png',
		pageWidth: 128,
		pageHeight: 256,
		regions: [FRAME],
	}),
});

fake('lib/server/director/adapter.ts', { AdapterError });
fake('lib/server/director/runs.ts', { RunError });
interface Call {
	path: string;
	atlas?: string;
	query?: Record<string, string>;
	body?: { names: string[]; variants: number };
}
const calls: Call[] = [];
let accept = true;
let unreachable = false;
let job: (() => unknown) | null = null;
let render: (region: string) => Promise<Buffer> = async () => Buffer.alloc(0);
fake('lib/server/director/atlasClient.ts', {
	manifestFile: (atlas: string) => `atlas_manifest_${atlas}.json`,
	atlasFetch: async (_ctx: unknown, call: Call) => {
		calls.push(call);
		if (call.path === '/render') {
			return {
				json: () => ({
					started: accept,
					message: '',
					jobRef: accept ? 'st_0123456789abcdef' : null,
				}),
			};
		}
		// As atlas-tool: anything but a number it has is answered with a placeholder, not a PNG.
		if (unreachable || !/^\d+$/.test(call.query?.id ?? '')) {
			return { contentType: 'image/svg+xml', bytes: new Uint8Array() };
		}
		const bytes = await render(decodeURIComponent(call.path.split('/').pop()!));
		return { contentType: 'image/png', bytes: new Uint8Array(bytes) };
	},
});
fake('lib/server/director/atlasJobs.ts', {
	JOB_REF: '^st_[0-9a-f]{16}$',
	isTerminal: (s: unknown) => ['finished', 'failed', 'cancelled'].includes(String(s)),
	readJobView: async () => job!(),
});

const server = await import(src('lib/server/director/repaintPaint.ts'));
const repaint = await import(src('lib/server/director/repaint.ts'));
const onGame = await import(src('lib/server/director/repaintApply.ts'));
const { readLooks } = await import(src('lib/server/director/repaintFonts.ts'));
const pixels = await import(src('lib/server/director/repaintPixels.ts'));
const { piecePrompt } = await import(src('lib/server/director/repaintPrompt.ts'));

const refused = async (run: () => Promise<unknown>): Promise<unknown> => {
	try {
		await run();
		return 'done';
	} catch (e) {
		return (e as { code?: string }).code ?? String(e);
	}
};
const scope = {
	user: { id: 'art', name: 'Art', email: 'a@b.c', role: 'admin' },
	source: { clientKey: 'acme', projectKey: 'game' },
	copy: { clientKey: 'acme', projectKey: 'game-repaint' },
	readStatic: async (path: string) =>
		new Uint8Array(readFileSync(new URL(`../static${path}`, import.meta.url))),
};

// ── The cutout ───────────────────────────────────────────────────────────────
const alphaAt = async (png: Uint8Array, x: number, y: number) => {
	const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
	return data[(y * info.width + x) * 4 + 3];
};
/** A render of `mask`: colour where the piece is, on a plain grey or see-through background. */
async function paintOf(outline: { mask: Uint8Array }, background: 'plain' | 'clear', glass = 255) {
	const raw = Buffer.alloc(1024 * 1024 * 4);
	outline.mask.forEach((v, i) => {
		const ink = v
			? [150, 40, 200, glass]
			: background === 'plain'
				? [128, 128, 128, 255]
				: [0, 0, 0, 0];
		raw.set(ink, i * 4);
	});
	return sharp(raw, { raw: { width: 1024, height: 1024, channels: 4 } })
		.png()
		.toBuffer();
}
const upright = await pixels.pictureOutline(new Uint8Array(uiPage), FRAME);
check('a rotated picture’s outline is upright', upright.frame, {
	width: 160,
	height: 80,
	box: { x: 0, y: 0, w: 160, h: 80 },
});
for (const background of ['plain', 'clear'] as const) {
	const { png, width, height } = await pixels.cutPiece(await paintOf(upright, background), upright);
	check(
		`${background} background: same size, solid border, empty opening`,
		[width, height, await alphaAt(png, 15, 40), await alphaAt(png, 80, 40)],
		[160, 80, 255, 0],
	);
}
const box = await pixels.shapeOutline(200, 100, 30);
const glass = await pixels.cutPiece(await paintOf(box, 'clear', 120), box, 2);
check(
	'glass is solid in the middle, corners are empty, and it is kept twice as sharp',
	[glass.width, glass.height, await alphaAt(glass.png, 200, 100), await alphaAt(glass.png, 0, 0)],
	[400, 200, 255, 0],
);
const told: string = piecePrompt(
	'sdxl',
	box,
	'gold rim',
	'glossy dark glass, embossed gold lettering with bevel, neon green glow',
);
check(
	'SDXL is told of no lettering and no theme, which it would write on the piece',
	[/casino|letter/i.test(told), told.includes('glossy dark glass, neon green glow, gold rim')],
	[false, true],
);

// ── Soft lights, whole pictures, the game's own colours ──────────────────────
interface StarterSheet {
	name: string;
	data: string;
	regions: { name: string; x: number; y: number; w: number; h: number }[];
}
const starterFiles = JSON.parse(
	readFileSync(new URL('../src/lib/server/packStarterFiles.json', import.meta.url), 'utf8'),
) as { sheets: StarterSheet[] };
const packUi = starterFiles.sheets.find((s) => s.name === 'pack_ui')!;
const packPageBytes = new Uint8Array(Buffer.from(packUi.data, 'base64'));
const soft: string[] = [];
for (const region of packUi.regions) {
	if (await pixels.isSoftLight(packPageBytes, region)) soft.push(region.name);
}
check('the starter’s lights and shades are soft, its icons are not', soft.sort(), [
	'button_glow',
	'fade',
	'sheen',
	'vignette',
]);
const svgPage = async (inside: string) =>
	new Uint8Array(
		await sharp(
			Buffer.from(
				`<svg xmlns="http://www.w3.org/2000/svg" width="240" height="120"><defs><filter id="b"><feGaussianBlur stdDeviation="8"/></filter></defs>${inside}</svg>`,
			),
		)
			.png()
			.toBuffer(),
	);
const WHOLE = { name: 'a', x: 0, y: 0, w: 240, h: 120 };
const PLATE_SVG = '<rect x="30" y="25" width="180" height="60" rx="14" fill="#2a6"/>';
check(
	'a button with its shadow, one with a halo and a pane of glass are pieces',
	[
		await pixels.isSoftLight(
			await svgPage(
				`<rect x="30" y="35" width="180" height="60" rx="14" opacity=".5" filter="url(#b)"/>${PLATE_SVG}`,
			),
			WHOLE,
		),
		await pixels.isSoftLight(
			await svgPage(
				`<rect x="26" y="21" width="188" height="68" rx="14" fill="#fff" filter="url(#b)"/>${PLATE_SVG}`,
			),
			WHOLE,
		),
		await pixels.isSoftLight(
			await svgPage('<rect x="20" y="20" width="200" height="80" opacity=".4"/>'),
			WHOLE,
		),
	],
	[false, false, false],
);
const colourOf = async (png: Uint8Array, x: number, y: number) => {
	const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
	return [...data.subarray((y * info.width + x) * 4, (y * info.width + x) * 4 + 3)];
};
const colourless = await pixels.cutPiece(await paintOf(box, 'plain'), box, 1, true);
check(
	'a piece the game colours comes out light and without a colour of its own',
	await colourOf(colourless.png, 100, 50).then(([r, g, b]) => [r === g && g === b, r > 220]),
	[true, true],
);
const tall = await sharp({ create: { width: 100, height: 300, channels: 3, background: '#111' } })
	.composite([
		{
			input: { create: { width: 100, height: 40, channels: 3, background: '#f00' } },
			left: 0,
			top: 0,
		},
	])
	.png()
	.toBuffer();
const whole = await pixels.onSquare(new Uint8Array(tall));
check(
	'a tall style picture is sent whole: its top is still there',
	[(await sharp(whole).metadata()).width, (await colourOf(whole, 512, 20))[0] > 200],
	[1024, true],
);
const gptTold: string = piecePrompt('gpt', box, '', '');
check(
	'GPT Image is told to match how plain the picture is, and of no colour only for a coloured piece',
	[
		/put the ornament/i.test(gptTold),
		/Match how plain/.test(gptTold),
		/light grey only/.test(gptTold),
		/light grey only/.test(piecePrompt('gpt', box, '', '', true)),
	],
	[false, true, false, true],
);
const HUED = {
	id: 'hued',
	name: 'Hued',
	params: [{ key: 'light', kind: 'color', default: 0xff88aa }],
	root: {
		id: 'root',
		kind: 'container',
		x: 0,
		y: 0,
		children: [
			{
				id: 'face',
				kind: 'rect',
				x: 0,
				y: 0,
				width: 120,
				height: 60,
				color: 0xffffff,
				borderRadius: 20,
				paramBindings: { color: 'light', alpha: 'shown' },
			},
		],
	},
} as unknown as ComponentDef;
const huedModel = buildRepaintModel({
	scenes: [
		{
			id: 's',
			name: 'S',
			nodes: [{ id: 'h', kind: 'componentInstance', componentId: 'hued', x: 0, y: 0 }],
		},
	] as unknown as Scene[],
	components: new Map([['hued', HUED]]),
});
const [huedRef] = [...huedModel.pieces.keys()];
const dressHued = (def: ComponentDef, art: [string, string][]) =>
	dressComponent(def, HUED, {
		model: huedModel,
		tiles: new Map(art),
		fonts: new Map(),
		dressed: [huedRef],
		from: 'a/',
		to: 'b/',
	});
const hued = dressHued(HUED, [[huedRef, 'x.json::ui_1']]);
const huedNode = hued.root.children[0] as unknown as Record<string, unknown>;
check(
	'its picture takes the colour the game gave the shape, and its other bindings stay',
	[huedNode.kind, huedNode.paramBindings],
	['sprite', { alpha: 'shown', tint: 'light' }],
);
check(
	'...and the shape gets it back',
	sorted(dressHued(hued, []).root.children),
	sorted(HUED.root.children),
);
check(
	'an accent takes the one weight its font has, and keeps its colour',
	styledWith(
		{ fontSize: 20, accent: { fill: 1, fontWeight: '700' } },
		{ font: 'google-russo-one', weight: 'normal', colours: false, fill: 0 },
	).accent,
	{ fill: 1, fontWeight: 'normal' },
);
const tile = (name: string, width: number, height: number) => ({
	name,
	width,
	height,
	png: new Uint8Array(),
});
check(
	'pieces that do not fit on one page are refused, not cut off',
	await pixels.packPage([tile('a', 4000, 3000), tile('b', 4000, 3000)]),
	null,
);

// ── Who may be painted with what ─────────────────────────────────────────────
const model = buildRepaintModel({
	scenes: scenesOf('game'),
	components: new Map([['plate', PLATE]]),
	root: 'acme/game/',
});
const elements = [...repaintElements(model, []).values()].filter((e) => !e.reason && !e.text);
const idOf = (node: string) =>
	elements.find((e) => e.refs.some((r) => r.includes(`/${node}`)))?.id ?? `none:${node}`;
const [panel, frame, back, edge] = ['panel', 'frame', 'back', 'edge'].map(idOf);
check('the fixture has four elements', elements.length, 4);

check(
	'nothing picked is refused',
	await refused(() => server.startPaint(scope, [])),
	'nothing_picked',
);
check(
	'a piece with no style is refused',
	await refused(() => server.startPaint(scope, [panel])),
	'no_style',
);
const stylePng = new Uint8Array(
	await sharp({ create: { width: 30, height: 20, channels: 3, background: '#a0f' } })
		.png()
		.toBuffer(),
);
const addStyle = (colour: number) =>
	repaint.addRepaintStyle({
		client: 'acme',
		project: 'game-repaint',
		bytes: colour ? stylePng.slice() : stylePng,
		owned: true,
		by: { uid: 'art', name: 'Art' },
	});
const style = await addStyle(0);
const loaded = await repaint.loadRepaintDoc('acme', 'game-repaint');
const choices: RepaintDoc = { ...loaded.doc, main: style.id };
await repaint.saveRepaintDoc('acme', 'game-repaint', choices, loaded.etag);

const loadPaint = async (): Promise<RepaintPaint> =>
	(await server.loadPaint('acme', 'game-repaint')).paint;
const manifestOf = (id: string) => {
	const key = [...R2.keys()].find((k) => k.endsWith(`atlas_manifest_ui_repaint_${id}.json`));
	return key ? JSON.parse(new TextDecoder().decode(R2.get(key)!.body)) : null;
};
const inks = async (region: string) => {
	const ref = R2.get(
		[...R2.keys()].find((k) => k.endsWith(`input/refs/repaint/${region}.png`)) ?? '',
	)!;
	const mask = await sharp(ref.body).extractChannel(0).raw().toBuffer();
	return paintOf({ mask }, 'plain');
};
render = inks;
const view =
	(status: string, regions: string[], variants = ['00001']) =>
	() => ({
		jobRef: 'st_0123456789abcdef',
		status,
		variants: regions.flatMap((region) =>
			variants.map((n) => ({ region, variant: `${region}_${n}_.png`, slot: 0 })),
		),
	});

let paint: RepaintPaint = await server.startPaint(scope, [panel, frame, back]);
let batch = paint.batches[0];
let regions = Object.keys(batch.regions);
let manifest = manifestOf(batch.id);
check(
	'nobody chose a model: SDXL, without the LoRA, with the open cutout, and nothing paid',
	[
		batch.recipe,
		manifest.settings.pipeline,
		manifest.settings.lora_strength,
		manifest.settings.rmbg_model,
		paint.paid,
		calls.at(-1)!.body!.variants,
	],
	['sdxl', 'sdxl', 0, 'BEN2', 0, 2],
);
check(
	'a second paint waits for the first',
	await refused(() => server.startPaint(scope, [panel])),
	'painting',
);

check(
	'a style picture a paint is using can’t be removed',
	await refused(() => server.removeStyle(scope, style.id)),
	'painting',
);

// ── Collecting ───────────────────────────────────────────────────────────────
job = () => {
	throw new AdapterError(502, 'down', 'down');
};
check(
	'an Atlas Maker that is down for a moment changes nothing',
	(await server.collectPaint(scope)).batches[0].status,
	'painting',
);
job = view('running', [regions[0]]);
paint = await server.collectPaint(scope);
check(
	'the first picture goes on the copy while the rest paint',
	[Object.keys(paint.picks), paint.batches[0].status],
	[[panel], 'painting'],
);
const nodeOf = (project: string, id: string) =>
	docs.get(project)!.doc.scenes[0].nodes.find((n) => n.id === id) as unknown as Record<
		string,
		unknown
	>;
const dressedPanel = nodeOf('game-repaint', 'panel');
check(
	'the panel draws a picture and keeps its place, size, opacity and tap',
	[
		dressedPanel.kind,
		dressedPanel.assetKey,
		['x', 'y', 'width', 'height', 'alpha'].map((k) => dressedPanel[k]),
		dressedPanel.listeners,
		dressedPanel.anchor,
		'color' in dressedPanel,
	],
	[
		'sprite',
		'acme/game_repaint/manifests/ui_repaint.json',
		[10, 20, 200, 100, 0.95],
		[{ on: 'tap', action: 'buy' }],
		{ x: 0.5, y: 0.5 },
		false,
	],
);
job = view('finished', regions);
unreachable = true;
check(
	'a finished picture that can’t be fetched for a moment is not given up on',
	(await server.collectPaint(scope)).batches[0].status,
	'painting',
);
unreachable = false;
await Promise.all([server.collectPaint(scope), server.collectPaint(scope).catch(() => null)]);
paint = await server.collectPaint(scope);
check(
	'collected twice at once, each picture is one try',
	[Object.values(paint.tries).map((t) => t.length), paint.batches[0].status, paint.failed],
	[[1, 1, 1], 'done', {}],
);
check(
	'the paint’s own atlas and outlines are gone, its pictures are kept',
	[
		manifestOf(batch.id),
		[...R2.keys()].filter((k) => k.includes('refs/repaint/rp')).length,
		[...R2.keys()].filter((k) => k.includes('/repaint/tries/')).length,
	],
	[null, 0, 3],
);
check(
	'one art page is kept, whatever was drawn before it',
	[...R2.keys()].filter((k) => k.includes('/atlas/ui_repaint_')).length,
	1,
);
await server.dressCopy(scope);
const b2 = nodeOf('game-repaint', 'b2').params as Record<string, unknown>;
const b3 = nodeOf('game-repaint', 'b3').params as Record<string, unknown>;
check(
	'a picture set on a placement is swapped there, its other params stay',
	[
		String(b2.art).split('::')[0],
		b2.art === b3.art,
		b3.label,
		'params' in nodeOf('game-repaint', 'b1'),
	],
	['acme/game_repaint/manifests/ui_repaint.json', true, 'keep', false],
);
const ownPlate = own.get('game-repaint/plate')!.def;
check(
	'a shared part is repainted as the copy’s own',
	[ownPlate.scope, ownPlate.root.children[0].kind, [...own.keys()]],
	['project', 'sprite', ['game-repaint/plate']],
);
const written = writes.length;
await server.dressCopy(scope);
check('dressing again writes nothing', writes.length, written);
check(
	'the original game was never written',
	[JSON.stringify(docs.get('game')), writes.filter((w) => !w.includes('game-repaint'))],
	[untouched, []],
);

// ── Picking ──────────────────────────────────────────────────────────────────
const firstPanel = paint.tries[panel][0].id;
check(
	'another element’s picture can’t be picked',
	await refused(() => server.pickTry(scope, frame, firstPanel)),
	'no_try',
);
check(
	'a try is read by its own name only',
	[
		await server.readTry(scope.copy, '../../doc'),
		(await server.readTry(scope.copy, firstPanel)) !== null,
	],
	[null, true],
);
for (const id of [panel, frame, back]) await server.pickTry(scope, id, null);
check(
	'back to the original, the copy’s screens are as they were',
	sorted(docs.get('game-repaint')!.doc),
	sorted(JSON.parse(copyBefore)),
);
check('...and so is its part', sorted(own.get('game-repaint/plate')!.def.root), sorted(PLATE.root));
await server.pickTry(scope, panel, firstPanel);
check('a pick puts it on again', nodeOf('game-repaint', 'panel').kind, 'sprite');
const latest = await repaint.loadRepaintDoc('acme', 'game-repaint');
await repaint.saveRepaintDoc(
	'acme',
	'game-repaint',
	{ ...latest.doc, elements: { [panel]: { leave: true } } },
	latest.etag,
);
await server.dressCopy(scope);
check('left as it is, it shows the original', nodeOf('game-repaint', 'panel').kind, 'rect');
const again = await repaint.loadRepaintDoc('acme', 'game-repaint');
await repaint.saveRepaintDoc('acme', 'game-repaint', { ...again.doc, elements: {} }, again.etag);

// ── GPT Image ────────────────────────────────────────────────────────────
await server.setRecipe(scope, 'gpt');
check('GPT Image keeps who allowed it', (await loadPaint()).openai?.by, {
	uid: 'art',
	name: 'Art',
});
paint = await server.startPaint(scope, [panel]);
batch = paint.batches.at(-1)!;
manifest = manifestOf(batch.id);
check(
	'a person chose GPT Image: it paints, and it is counted',
	[batch.recipe, manifest.settings.pipeline, paint.paid, calls.at(-1)!.body!.variants],
	['gpt', 'gpt_ui_piece', 1, 1],
);
job = view('failed', []);
paint = await server.collectPaint(scope);
check(
	'a failed paint says so on its element and leaves the picture there is',
	[paint.batches.at(-1)!.status, Object.keys(paint.failed), paint.picks[panel]],
	['failed', [panel], firstPanel],
);

accept = false;
check('a busy Atlas Maker is said', await refused(() => server.startPaint(scope, [panel])), 'busy');
paint = await loadPaint();
check(
	'...with nothing left painting and nothing paid',
	[paint.batches.some((b) => b.status === 'painting'), paint.paid],
	[false, 1],
);
accept = true;

const other = await addStyle(1);
const mixed = await repaint.loadRepaintDoc('acme', 'game-repaint');
await repaint.saveRepaintDoc(
	'acme',
	'game-repaint',
	{ ...mixed.doc, elements: { [panel]: { style: other.id } } },
	mixed.etag,
);
await server.setRecipe(scope, 'sdxl');
paint = await server.startPaint(scope, [panel]);
check('back to SDXL, the next paint stays on our own GPU', paint.batches.at(-1)!.recipe, 'sdxl');
const paintKey = [...R2.keys()].find((k) => k.endsWith('repaint-paint.json'))!;
const rewrite = async (change: (p: RepaintPaint) => void) => {
	const now = await loadPaint();
	change(now);
	put(paintKey, new TextEncoder().encode(JSON.stringify(now)));
};
await rewrite((p) => (p.batches.at(-1)!.at = new Date(Date.now() - 6 * 60_000).toISOString()));
job = () => {
	throw new AdapterError(404, 'gone', 'gone');
};
paint = await server.collectPaint(scope);
check(
	'a paint the Atlas Maker lost is given up on',
	[paint.batches.at(-1)!.status, paint.batches.at(-1)!.error],
	['failed', 'The Atlas Maker lost this paint. Paint it again.'],
);
await server.setRecipe(scope, 'gpt');
await rewrite((p) => (p.paid = MAX_PAID_PICTURES));
check(
	'the paid limit stops a paint before anything is sent',
	[await refused(() => server.startPaint(scope, [panel])), (await loadPaint()).paid],
	['paid_limit', MAX_PAID_PICTURES],
);

await rewrite((p) => (p.paid = 0));
paint = await server.startPaint(scope, [edge]);
const { frame: edgeFrame } = Object.values(paint.batches.at(-1)!.regions)[0];
check(
	'the engine’s own art is read from the launcher, not from storage',
	[paint.failed[edge] ?? null, edgeFrame.width > 0, edgeFrame.height > 0],
	[null, true, true],
);
regions = Object.keys(paint.batches.at(-1)!.regions);
job = view('finished', regions);
await server.collectPaint(scope);
check(
	'...and its node draws the new picture',
	nodeOf('game-repaint', 'edge').region !== undefined,
	true,
);

// ── On the original game ─────────────────────────────────────────────────────
const { source } = scope;
const gameNow = () =>
	sorted([docs.get('game')!.doc.scenes, own.get('game/plate')?.def.root ?? PLATE.root]);
const gameBefore = gameNow();
const record = async () =>
	JSON.parse(new TextDecoder().decode(R2.get('acme/game/director/repaint-applied.json')!.body));
const edit = (id: string, change: Record<string, unknown>) => {
	const held = docs.get('game')!;
	const doc = structuredClone(held.doc);
	Object.assign(
		doc.scenes[0].nodes.find((n) => n.id === id)!,
		change,
	);
	docs.set('game', { doc, etag: `d${++etags}` });
};

check(
	'nothing to undo before an Apply',
	await refused(() => onGame.undoRepaint(scope.user, source)),
	'not_applied',
);
for (const id of [frame, back]) await server.pickTry(scope, id, paint.tries[id][0].id);
let result = await onGame.applyRepaint(scope);
const applied = nodeOf('game', 'panel');
check(
	'Apply puts the picks on the game, from an atlas of its own, and makes a shared part its own',
	[
		result.left,
		result.applied.shown.length,
		applied.kind,
		/^acme\/game\/manifests\/ui_repaint_[0-9a-f]{12}\.json$/.test(String(applied.assetKey)),
		R2.has(String(applied.assetKey)),
		applied.listeners,
		own.get('game/plate')?.def.root.children[0].kind,
	],
	[[], 4, 'sprite', true, true, [{ on: 'tap', action: 'buy' }], 'sprite'],
);
let before = writes.length;
await onGame.applyRepaint(scope);
check('applying again writes no screen and no part', writes.length, before);
await server.pickTry(scope, frame, null);
await server.pickTry(scope, frame, paint.tries[frame][0].id);
check(
	'the tab still knows the pieces of an applied game',
	[
		(await loadPaint()).picks[frame],
		String((nodeOf('game-repaint', 'b2').params as Record<string, unknown>).art).split('::')[0],
	],
	[paint.tries[frame][0].id, 'acme/game_repaint/manifests/ui_repaint.json'],
);
await onGame.undoRepaint(scope.user, source);
check('Apply then Undo leaves the game as it was', gameNow(), gameBefore);
check('...the shared part included', own.has('game/plate'), false);

await server.pickTry(scope, frame, null);
await onGame.applyRepaint(scope);
check(
	'a piece put back on the copy keeps the game’s own art',
	nodeOf('game', 'frame').region,
	'frame',
);
await server.pickTry(scope, frame, paint.tries[frame][0].id);
await onGame.applyRepaint(scope);
check(
	'a later Apply brings the game up to date',
	nodeOf('game', 'frame').region === 'frame',
	false,
);

edit('panel', { x: 77 });
edit('frame', { region: 'mine' });
result = await onGame.undoRepaint(scope.user, source);
check(
	'Undo keeps a move, leaves art somebody chose since, and names it',
	[
		nodeOf('game', 'panel').kind,
		nodeOf('game', 'panel').x,
		nodeOf('game', 'frame').region,
		result.left.length,
		(await record()).owners,
	],
	['rect', 77, 'mine', 1, {}],
);
edit('panel', { x: 10 });
edit('frame', { region: 'frame', assetKey: 'acme/game/manifests/ui.json' });
check('...so only that differs', gameNow(), gameBefore);

beforeSave = () => edit('panel', { y: 99 });
await onGame.applyRepaint(scope);
check(
	'a save that lands in between is kept, and the art goes on over it',
	[nodeOf('game', 'panel').y, nodeOf('game', 'panel').kind],
	[99, 'sprite'],
);
edit('panel', { y: 20 });
await onGame.undoRepaint(scope.user, source);
check('...and Undo is still exact', gameNow(), gameBefore);

beforeSave = () => {
	throw new Error('the server stopped');
};
await refused(() => onGame.applyRepaint(scope));
beforeSave = null;
check(
	'an Apply that died half way can be undone',
	[
		await refused(() => onGame.undoRepaint(scope.user, source)),
		sorted(docs.get('game')!.doc.scenes),
	],
	['done', sorted(JSON.parse(untouched).doc.scenes)],
);

// ── Fonts ────────────────────────────────────────────────────────────────────
const words = [...repaintElements(model, []).values()].filter((e) => e.text);
check(
	'a title follows the big font, a label the small one',
	words.map((e) => e.text),
	['big', 'small'],
);
const [title] = words;
check(
	'words are never sent to be painted',
	await refused(() => server.startPaint(scope, [title.id])),
	'words',
);
check(
	'a match without a key says so',
	await refused(() => server.matchFonts(scope, style.id)),
	'no_match',
);
const setDoc = async (change: Partial<RepaintDoc>) => {
	const { doc, etag } = await repaint.loadRepaintDoc('acme', 'game-repaint');
	await repaint.saveRepaintDoc('acme', 'game-repaint', { ...doc, ...change }, etag);
	return server.dressCopy(scope);
};
const styleIn = (project: string) =>
	nodeOf(project, 'title').style as Record<string, unknown> & { stroke?: { color: number } };
const labelIn = (project: string) =>
	(own.get(`${project}/plate`)?.def ?? PLATE).root.children[1] as unknown as {
		style: Record<string, unknown>;
	};
const BIG: FontLook = {
	font: 'google-lilita-one',
	weight: 'normal',
	colours: true,
	fill: 0xffd84a,
	stroke: { color: 0x4a1480, width: 0.1 },
};
const SMALL: FontLook = { font: 'google-kanit', colours: false, fill: 0xffffff };
await setDoc({ fonts: { big: BIG, small: SMALL } });
const dressedTitle = nodeOf('game-repaint', 'title');
check(
	'the words stay words and take the font; the small ones keep their colour',
	[
		dressedTitle.text,
		styleIn('game-repaint').fontFamily,
		styleIn('game-repaint').fill,
		styleIn('game-repaint').stroke?.color,
		styleIn('game-repaint').letterSpacing,
		labelIn('game-repaint').style.fontFamily,
		labelIn('game-repaint').style.fill,
	],
	['BIG <b>WIN</b>', BIG.font, BIG.fill, 0x4a1480, 2, SMALL.font, 0xaaaaaa],
);
check(
	'the copy got both fonts, from the fixed version of their files',
	[fonts.get('game-repaint'), fetched.every((u) => /\/[0-9a-f]{40}\//.test(u))],
	[[BIG.font, SMALL.font], true],
);
const downloads = fetched.length;
await server.dressCopy(scope);
check('a font it has is not downloaded again', fetched.length, downloads);

for (const id of [panel, frame, back, edge]) await server.pickTry(scope, id, null);
result = await onGame.applyRepaint(scope);
check(
	'Apply with fonts alone puts them on the game, which gets the files too',
	[result.left, styleIn('game').fontFamily, labelIn('game').style.fontFamily, fonts.get('game')],
	[[], BIG.font, SMALL.font, [BIG.font, SMALL.font]],
);
before = writes.length;
await onGame.applyRepaint(scope);
check('...and again writes nothing', writes.length, before);
await onGame.undoRepaint(scope.user, source);
check('Undo gives the words back what they had', gameNow(), gameBefore);

await setDoc({
	elements: { [title.id]: { font: { ...BIG, font: 'gone' } } },
	fonts: { big: null, small: null },
});
check(
	'a font the copy can’t get is left out there, and stops an Apply',
	[styleIn('game-repaint').fontFamily, await refused(() => onGame.applyRepaint(scope))],
	['Inter', 'no_font'],
);
fontFile = new TextEncoder().encode('<html>');
await setDoc({ elements: {} });
check(
	'a download that is no font is refused and kept nowhere',
	[
		await refused(() =>
			setDoc({ fonts: { big: { ...BIG, font: 'google-bangers' }, small: null } }),
		),
		fonts.get('game-repaint')!.includes('google-bangers'),
	],
	['font_not_read', false],
);
fontFile = TRUETYPE;
await setDoc({ fonts: { big: null, small: null } });
check(
	'no font any more, the copy’s words are as they were',
	sorted(docs.get('game-repaint')!.doc),
	sorted(JSON.parse(copyBefore)),
);
const read = readLooks({
	big: [
		{ font: 'Lilita One', fill: '#FFD84A', outline: '#4a1480', outline_width: 9, shadow: 'x' },
		{ font: 'Lilita One', fill: '#ffffff' },
		{ font: 'Comic Sans', fill: '#ffffff' },
		{ font: 'Bangers', fill: 'gold' },
	],
});
check(
	'a match keeps fonts from the list, each once, within bounds',
	[read.big[0].font, read.big[0].fill, read.big[0].stroke.width <= 0.25, read.small],
	['google-lilita-one', 0xffd84a, true, []],
);
check('...and only with a colour that is one', read.big.length <= 2, true);

artAllowed = false;
paint = await server.startPaint(scope, [frame]);
check(
	'a picture that can’t be read is refused on its element, and nothing is sent',
	[paint.failed[frame], paint.batches.some((b) => b.status === 'painting')],
	['You can’t open the atlas its picture is in.', false],
);

// ── Cards and packs ──────────────────────────────────────────────────────────
artAllowed = true;
const packScope = {
	...scope,
	source: { clientKey: 'acme', projectKey: 'packs' },
	copy: { clientKey: 'acme', projectKey: 'packs-repaint' },
};
const packGame = await server.readGame(packScope);
const cardElements = [...repaintElements(packGame.model, []).values()].filter((e) => e.card);
check(
	'a pack game lists its five wrappers, the mystery pack and the card back',
	cardElements.map((e) => [e.label, e.reason]),
	[
		['Core pack', null],
		['Rare pack', null],
		['Epic pack', null],
		['Mythic pack', null],
		['Apex pack', null],
		['Mystery pack (won pack)', null],
		['Card back', null],
	],
);
check(
	'a click on the pack reaches the wrappers, one on the card its back',
	[
		packGame.model.reach.get('screen:shop/wrap')?.length,
		packGame.model.reach.get('screen:shop/card'),
	],
	[6, ['config:pack/back']],
);
check('a game of another kind has none', (await server.readGame(scope)).cards.config.doc, null);
const apex = cardElements[4].id;
const cardBack = cardElements[6].id;
const packStyle = async () =>
	(
		await repaint.addRepaintStyle({
			client: 'acme',
			project: 'packs-repaint',
			bytes: stylePng.slice(),
			owned: true,
			by: { uid: 'art', name: 'Art' },
		})
	).id;
const [overall, cardLook] = [await packStyle(), await packStyle()];
const packDoc = await repaint.loadRepaintDoc('acme', 'packs-repaint');
await repaint.saveRepaintDoc(
	'acme',
	'packs-repaint',
	{ ...packDoc.doc, main: overall, card: cardLook },
	packDoc.etag,
);
const packManifest = () => {
	const key = [...R2.keys()].find((k) => /packs_repaint.*atlas_manifest_ui_repaint_/.test(k));
	return JSON.parse(new TextDecoder().decode(R2.get(key!)!.body));
};
paint = await server.startPaint(packScope, [apex, cardBack]);
const packRegions = packManifest().regions as { name: string; prompt: string; style_ref: string }[];
check(
	'cards are painted in the card style, a wrapper in its tier’s colour, and no interface piece',
	[
		packRegions.every((r) => r.style_ref.includes(cardLook)),
		/booster pack/.test(packRegions[0].prompt),
		/orange colour scheme|gold yellow colour scheme/.test(packRegions[0].prompt),
		/back of a collectible trading card/.test(packRegions[1].prompt),
		packRegions.some((r) => /interface/.test(r.prompt)),
	],
	[true, true, true, true, false],
);
const asked: string = piecePrompt('gpt', box, 'the word APEX in gold', '', false, {
	kind: 'tier',
	color: '#ffd382',
	title: 'Apex',
});
check(
	'GPT Image paints the whole wrapper, and only the lettering a note asks for',
	[
		/Fill the whole silhouette/.test(asked),
		/the word APEX in gold\. Paint no other text/.test(asked),
		/No text, no letters/.test(
			piecePrompt('gpt', box, '', '', false, { kind: 'back', color: '#fff', title: '' }),
		),
	],
	[true, true, true],
);
render = async (region) => {
	const key = [...R2.keys()].find((k) => k.endsWith(`input/refs/repaint/${region}.png`));
	const mask = await sharp(R2.get(key!)!.body).extractChannel(0).raw().toBuffer();
	return paintOf({ mask }, 'plain');
};
job = view('finished', Object.keys(paint.batches.at(-1)!.regions));
paint = await server.collectPaint(packScope);
const configOf = (folder: string) => {
	const held = R2.get(`acme/${folder}/config/config.json`);
	return held ? JSON.parse(new TextDecoder().decode(held.body)).pack : null;
};
const tierArt = (folder: string, id: string) =>
	configOf(folder)?.tiers?.find((t: { id: string }) => t.id === id)?.art ?? null;
const apexTry = paint.picks[apex]!;
const { width: wrapW, height: wrapH } = await sharp(
	(await server.readTry(packScope.copy, apexTry))!,
).metadata();
check(
	'a wrapper is kept whole at its own proportions, 300:528',
	[wrapH, Math.abs(wrapW! / wrapH! - 300 / 528) < 0.005],
	[1024, true],
);
check(
	'a picked wrapper and card back are named in the copy’s config, and the game’s is not written',
	[
		/^acme\/packs_repaint\/manifests\/ui_repaint\.json::ui_[a-f0-9]{12}$/.test(
			tierArt('packs_repaint', 'apex') ?? '',
		),
		/ui_repaint\.json::ui_/.test(configOf('packs_repaint').cardBack ?? ''),
		tierArt('packs_repaint', 'core'),
		configOf('packs'),
	],
	[true, true, null, null],
);
check(
	'applying cards needs the Game Config grant',
	await refused(() => onGame.applyRepaint(packScope, false)),
	'needs_config',
);
let onPacks = await onGame.applyRepaint(packScope);
const appliedApex = tierArt('packs', 'apex') as string;
check(
	'Apply names the art in the game’s config, in an atlas of the game’s own, and keeps the rest',
	[
		/^acme\/packs\/manifests\/ui_repaint_[a-f0-9]{12}\.json::ui_/.test(appliedApex),
		Object.keys(onPacks.applied!.cards ?? {}).sort(),
		configOf('packs').tiers.map((t: { id: string; price: number }) => [t.id, t.price]),
	],
	[
		true,
		['config:pack/back', 'config:pack/tier:apex'],
		[
			['core', 5],
			['rare', 10],
			['epic', 20],
			['mythic', 50],
			['apex', 100],
		],
	],
);
check(
	'the tab still lists the game’s own wrappers under an applied repaint',
	(await server.readGame(packScope)).model.pieces.get('config:pack/tier:apex')?.art?.kind,
	'print',
);
// Somebody sets a card back of their own in Game Config.
const packKey = 'acme/packs/config/config.json';
const edited = JSON.parse(new TextDecoder().decode(R2.get(packKey)!.body));
edited.pack.cardBack = 'acme/packs/manifests/mine.json::back';
put(packKey, new TextEncoder().encode(JSON.stringify(edited)));
onPacks = await onGame.undoRepaint(packScope.user, packScope.source);
check(
	'Undo takes the wrapper out again, and leaves and names the card back somebody set since',
	[tierArt('packs', 'apex'), configOf('packs').cardBack, onPacks.left, onPacks.applied],
	[null, 'acme/packs/manifests/mine.json::back', ['Card back'], null],
);
await server.pickTry(packScope, apex, null);
check(
	'picking the original on the copy takes the wrapper out of its config, and keeps the card back',
	[tierArt('packs_repaint', 'apex'), /ui_repaint/.test(configOf('packs_repaint').cardBack)],
	[null, true],
);

/** Every key in `value`, for a key-order-free JSON.stringify. */
function flat(value: unknown, out: Record<string, true> = {}): Record<string, true> {
	if (value && typeof value === 'object') {
		for (const [k, v] of Object.entries(value)) {
			out[k] = true;
			flat(v, out);
		}
	}
	return out;
}
function sorted(value: unknown): string {
	return JSON.stringify(value, Object.keys(flat(value)).sort());
}

if (failures) {
	console.error(`\n${failures} of ${checks} checks failed`);
	process.exit(1);
}
console.log(`check:director-repaint-paint — ${checks} checks passed`);
