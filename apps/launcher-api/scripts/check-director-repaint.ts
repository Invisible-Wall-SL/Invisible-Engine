/**
 * Contract check for Director's Repaint tab (ADR-0016 §1, §2, §4, §7):
 *   pnpm --filter launcher-api check:director-repaint
 *
 * Runs the REAL `$lib/repaint.ts` over the pack and lines starters, and the REAL
 * `director/repaint.ts` (with sharp). Replaced at their boundaries: R2 (in memory, with
 * preconditions), the project list, `duplicateProject` and the Postgres rows (`repaintStore.ts`).
 *
 * Pinned:
 *  - the pieces a pack game and a slot can and can't have repainted, with a reason for each refusal;
 *  - look-alikes are one element; a placement's own picture can be taken out, keeps the group's
 *    choice, and goes back; a repaint copy's pieces make the same elements as the game's;
 *  - the doc: a style that was never uploaded is dropped, empty choices are not stored, limits hold;
 *  - a save loses to a newer one; an upload is refused without the ownership tick and stores nothing,
 *    is read by its bytes, and joins a doc saved meanwhile;
 *  - a game has ONE copy, made as a full duplicate; a failed copy frees the claim; a deleted copy is
 *    forgotten; a copy can't be repainted.
 */
import { readFileSync } from 'node:fs';
import { mock } from 'node:test';
import { BUILTIN_COMPONENTS, getFullSceneSet, type ComponentDef, type Scene } from 'engine-layout';
import { PACK_STARTER_COMPONENTS } from 'engine-layout/pack-starter';
import { resolvePack } from 'game-config';
import { CARD_PAGE } from '../src/lib/repaintCards.ts';
import {
	MAX_REPAINT_NOTE,
	buildRepaintModel,
	emptyRepaintDoc,
	normalizeRepaintDoc,
	pictureStyleOf,
	repaintElements,
	splitElement,
	stateOf,
	type RepaintDoc,
	type RepaintElement,
	type RepaintModel,
	type RepaintStyle,
} from '../src/lib/repaint.ts';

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

// ── The model ────────────────────────────────────────────────────────────────
const starter = (kind: string, extra: readonly ComponentDef[] = []) => {
	const doc = getFullSceneSet(kind);
	if (!doc) throw new Error(`fixture: no ${kind} starter`);
	const components = new Map([...BUILTIN_COMPONENTS, ...extra].map((c) => [c.id, c]));
	return { scenes: doc.scenes, components };
};
const paintable = (model: RepaintModel, words: boolean) =>
	[
		...new Set(
			[...model.pieces.values()]
				.filter((p) => !p.reason && (p.art?.kind === 'text') === words)
				.map((p) => p.label),
		),
	].sort();
const refusal = (model: RepaintModel, label: string) =>
	[...model.pieces.values()].find((p) => p.label === label)?.reason;

const pack = buildRepaintModel(starter('pack', PACK_STARTER_COMPONENTS));
const slot = buildRepaintModel(starter('lines'));
check('a pack game: its paintable pieces', paintable(pack, false), [
	'Back',
	'Balance · Face',
	'Bottom',
	'Button · Face',
	'Buy button · Cost chip',
	'Buy button · Face',
	'Buy button · Glow',
	'Buy button · Sheen',
	'Card mark · Empty',
	'Card mark · Full',
	'Card up close · Glow',
	'Collected card · Glow',
	'Collection button · Face',
	'Collection button · Icon',
	'Collection drawer · Card value',
	'Collection drawer · Packs opened',
	'Collection drawer · Panel',
	'Collection drawer · Spent',
	'Game name · Emblem',
	'Header button · Face',
	'Hint · Pill',
	'How many · Face',
	'Loading Bar · Progress bar',
	'Menu choice · Chosen',
	'Menu choice · Face',
	'Menu panel · Face',
	'Rip another button · Cost chip',
	'Rip another button · Face',
	'Rip another button · Glow',
	'Rip another button · Sheen',
	'Round',
	'Round button · Face',
	'Round button · Icon',
	'Skip button · Face',
	'Skip button · Icon',
	'Sound switch · Face',
	'Sound switch · Icon',
	'Sound switch · Off',
	'Sound switch · On',
	'Tier · Face',
	'Tier · Glow',
	'Tiers bar',
	'Top',
	'Turbo switch · Face',
	'Turbo switch · Icon',
	'Turbo switch · Off',
	'Turbo switch · On',
]);
const packWithConfig = buildRepaintModel({
	...starter('pack', PACK_STARTER_COMPONENTS),
	pack: resolvePack({ cardBack: 'https://cards.example/back.png' }),
});
const cardRefs = packWithConfig.pages.get(CARD_PAGE) ?? [];
check(
	'the pack starter with its config: every wrapper can be painted, and its screens reach them',
	[
		cardRefs.length,
		cardRefs.filter((ref) => !packWithConfig.pieces.get(ref)?.reason).length,
		[...packWithConfig.reach.values()].some((refs) => refs.includes('config:pack/tier:core')),
		[...packWithConfig.reach.values()].some((refs) => refs.includes('config:pack/back')),
	],
	[7, 6, true, true],
);
check(
	'a card back named by a web address says why it can’t be painted',
	packWithConfig.pieces.get('config:pack/back')?.reason,
	'Its picture is a web address in the game’s config, which can’t be read here.',
);
check(
	'the screens keep their pieces: cards are added to them, not put in their place',
	paintable(packWithConfig, false).filter((label) => !/ pack$| pack\)$/.test(label)),
	paintable(pack, false),
);

check('a slot: its paintable pieces', paintable(slot, false), [
	'Board frame background',
	'Board frame edge',
	'Confirm Dialog · Background',
	'Confirm Dialog · Panel',
	'Free-Spin Counter · Frame',
	'HUD Readout · Background',
	'Loading Bar · Progress bar',
]);
check('a slot: its words that can get a font', paintable(slot, true), [
	'Confirm Dialog · Label',
	'Confirm Dialog · Message',
	'Confirm Dialog · Title',
	'Editor smoke label',
	'Feature Card · Button label',
	'Feature Card · Description',
	'Feature Card · Price',
	'Feature Card · Title',
	'Free-Spin Counter · Caption',
	'HUD Readout · Caption',
	'HUD Readout · Value',
]);
check('a pack game: how many of its words can', paintable(pack, true).length, 57);
check(
	'every refusal says why',
	[...pack.pieces.values(), ...slot.pieces.values()].filter((p) => !p.look && !p.reason),
	[],
);
check(
	'words can get a font; a touch area, config art and coded parts are refused by their own reason',
	[
		refusal(pack, 'Buy button · RIP PACK'),
		refusal(pack, 'Buy button · Hit'),
		refusal(pack, 'Shop pack · Pack'),
		refusal(slot, 'Logo'),
	],
	[
		undefined,
		'An invisible touch area: it draws nothing.',
		'This picture is set in the game’s config, not on its screens.',
		'The game’s code draws this part.',
	],
);
const lit = buildRepaintModel({
	...starter('pack', PACK_STARTER_COMPONENTS),
	lights: new Set(['pack_ui::button_glow', 'pack_ui::vignette']),
});
check(
	'a soft light stays as it is, an icon of the same sheet is painted',
	['Buy button · Glow', 'Round', 'Skip button · Icon'].map((label) => refusal(lit, label)),
	[
		'A soft light or shadow: it stays as it is.',
		'A soft light or shadow: it stays as it is.',
		null,
	],
);
const artOf = (label: string) => [...pack.pieces.values()].find((p) => p.label === label)?.art;
check(
	'a shape the game colours is painted for its colour, one whose edge it colours is not painted',
	[
		(artOf('Buy button · Face') as { tinted?: true }).tinted,
		(artOf('Button · Face') as { tinted?: true }).tinted ?? null,
		refusal(pack, 'Collected card · Edge'),
	],
	[true, null, 'The game sets its colour while it plays.'],
);
const face = [...pack.pieces.values()].find((p) => p.label === 'Button · Face')!;
check('a shared part is one piece, however often it is placed', face.uses, 6);
check(
	'a click on a placed button reaches its face',
	[...pack.reach].some(([node, refs]) => node.startsWith('screen:') && refs.includes(face.ref)),
	true,
);

// A button whose picture is a param, placed three times: two alike, one of its own.
const PLATE: ComponentDef = {
	id: 'plate',
	name: 'Plate',
	params: [{ key: 'art', label: 'Art', type: 'image' }],
	root: {
		id: 'root',
		kind: 'container',
		x: 0,
		y: 0,
		children: [{ id: 'pic', kind: 'sprite', x: 0, y: 0, paramBindings: { region: 'art' } }],
	},
} as unknown as ComponentDef;
const platesOf = (root: string): RepaintModel => {
	const place = (id: string, art: string) => ({
		id,
		kind: 'componentInstance',
		componentId: 'plate',
		x: 0,
		y: 0,
		params: { art: `${root}${art}` },
	});
	const scene = {
		id: 'shop',
		name: 'Shop',
		nodes: [place('a', 'ui.json::gold'), place('b', 'ui.json::gold'), place('c', 'ui.json::red')],
	} as unknown as Scene;
	return buildRepaintModel({
		scenes: [scene],
		components: new Map([['plate', PLATE]]),
		root,
	});
};
const plates = platesOf('acme/game/');
const elementsOf = (model: RepaintModel, alone: string[] = []) => [
	...repaintElements(model, alone).values(),
];
check(
	'same picture, one element; another picture, another',
	elementsOf(plates).map((e) => e.refs.length),
	[2, 1],
);
check(
	'the copy, whose keys name its own folder, holds the same elements',
	elementsOf(platesOf('acme/game-repaint/')).map((e) => e.id),
	elementsOf(plates).map((e) => e.id),
);
const [gold] = elementsOf(plates);
const styled: RepaintDoc = {
	...emptyRepaintDoc(),
	elements: { [gold.id]: { note: 'gold rim' } },
};
const out = splitElement(plates, styled, [gold.refs[0]], false);
const split = elementsOf(plates, out.alone);
check(
	'one taken out is its own element',
	split.map((e) => e.refs.length),
	[1, 1, 1],
);
check('...and keeps what the group had', out.elements[split[0].id], { note: 'gold rim' });
check('put back, the doc is as it was', splitElement(plates, out, [gold.refs[0]], true), styled);

const [element] = elementsOf(plates);
const state = (doc: Partial<RepaintDoc>) => stateOf(element, { ...emptyRepaintDoc(), ...doc });
check(
	'unset, then shared (a UI style alone is one), own and left',
	[
		state({}),
		state({ ui: 's' }),
		state({ main: 's', elements: { [element.id]: { style: 't' } } }),
		state({ main: 's', elements: { [element.id]: { style: 't', leave: true } } }),
	],
	['unset', 'main', 'own', 'leave'],
);

// ── The doc ──────────────────────────────────────────────────────────────────
const STYLE = { id: 'aaaaaaaaaaaaaaaa' } as RepaintStyle;
check(
	'a doc keeps what it may hold and nothing else',
	normalizeRepaintDoc(
		{
			main: 'bbbbbbbbbbbbbbbb',
			ui: STYLE.id,
			card: 'bbbbbbbbbbbbbbbb',
			led: { main: 'bbbbbbbbbbbbbbbb', ui: STYLE.id, other: 1 },
			styles: [{ id: 'bbbbbbbbbbbbbbbb' }],
			elements: {
				a: { style: STYLE.id, note: 'x'.repeat(MAX_REPAINT_NOTE + 9), extra: 1 },
				b: { style: 'bbbbbbbbbbbbbbbb' },
				c: { note: '  ' },
				d: { leave: true },
			},
			alone: ['p', 'p', 7],
			extra: true,
		},
		[STYLE],
	),
	{
		version: 1,
		main: null,
		ui: STYLE.id,
		card: null,
		led: { ui: STYLE.id },
		fonts: { big: null, small: null },
		styles: [STYLE],
		elements: { a: { style: STYLE.id, note: 'x'.repeat(MAX_REPAINT_NOTE) }, d: { leave: true } },
		alone: ['p'],
	},
);
check('no doc at all is an empty one', normalizeRepaintDoc(null, []), emptyRepaintDoc());

// ── The server, over an in-memory bucket and project list ────────────────────
class ConflictError extends Error {}
type Cond = { ifMatch?: string; ifNoneMatch?: string } | undefined;
const R2 = new Map<string, { body: Uint8Array; etag: string }>();
let etags = 0;
let beforeNextPut: (() => void) | null = null;
const put = (key: string, body: Uint8Array, cond: Cond): string => {
	const hook = beforeNextPut;
	beforeNextPut = null;
	hook?.();
	const held = R2.get(key);
	if ((cond?.ifNoneMatch && held) || (cond?.ifMatch && held?.etag !== cond.ifMatch)) {
		throw new ConflictError(key);
	}
	const etag = `"e${++etags}"`;
	R2.set(key, { body, etag });
	return etag;
};
const PROJECTS = new Map([['game', 'acme']]);
const rows = new Map<string, { copyKey: string; ready: boolean }>();
const copies: { source: string; key: string; scope: string }[] = [];
let failCopy: { ok: false; status: number; error: string } | null = null;

/** Replace a module: what `impl` names is faked, every other export throws when it is called. */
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
fake('lib/server/projects.ts', {
	projectClientKey: async (key: string) => PROJECTS.get(key) ?? null,
	projectExists: async (key: string) => PROJECTS.has(key),
	projectKeyTaken: async (key: string) => PROJECTS.has(key),
	projectName: async () => 'Game',
});
fake('lib/server/duplicateProject.ts', {
	duplicateProject: async (
		_user: unknown,
		input: { source: string; key: string; scope: string },
	) => {
		if (failCopy) return failCopy;
		copies.push({ source: input.source, key: input.key, scope: input.scope });
		PROJECTS.set(input.key, 'acme');
		return { ok: true };
	},
});
fake('lib/server/director/repaintStore.ts', {
	getRepaint: async (source: string) => rows.get(source) ?? null,
	isRepaintCopy: async (key: string) => [...rows.values()].some((r) => r.copyKey === key),
	claimRepaint: async ({ source, copyKey }: { source: string; copyKey: string }) => {
		if (rows.has(source)) return false;
		rows.set(source, { copyKey, ready: false });
		return true;
	},
	finishRepaintCopy: async (source: string, copyKey: string) =>
		void rows.set(source, { copyKey, ready: true }),
	releaseRepaint: async (source: string) => void rows.delete(source),
});

const server = await import(src('lib/server/director/repaint.ts'));
const sharp = (await import('sharp')).default;
const refused = async (run: () => Promise<unknown>): Promise<unknown> => {
	try {
		await run();
		return 'done';
	} catch (e) {
		return e instanceof ConflictError ? 'conflict' : ((e as { code?: string }).code ?? String(e));
	}
};

const user = { id: 'art' };
failCopy = { ok: false, status: 500, error: 'The copy failed.' };
check(
	'a failed copy says so',
	await refused(() => server.startRepaint(user, 'game')),
	'copy_failed',
);
check('...and frees the claim', rows.size, 0);
failCopy = null;
rows.set('game', { copyKey: 'game-repaint', ready: false });
check(
	'while one copy is made, a second is refused',
	await refused(() => server.startRepaint(user, 'game')),
	'copying',
);
rows.clear();
PROJECTS.set('game-repaint', 'other');
check('a taken key moves on to the next', await server.startRepaint(user, 'game'), {
	copyKey: 'game-repaint-2',
});
check('the second ask gets the same copy', await server.startRepaint(user, 'game'), {
	copyKey: 'game-repaint-2',
});
check('one full copy was made', copies, [{ source: 'game', key: 'game-repaint-2', scope: 'full' }]);
check(
	'a copy is not repainted',
	await refused(() => server.startRepaint(user, 'game-repaint-2')),
	'is_copy',
);
PROJECTS.delete('game-repaint-2');
check('a deleted copy is forgotten', [await server.currentRepaint('game'), rows.size], [null, 0]);
check(
	'the longest key still fits',
	[1, 2].map((n) => server.repaintCopyKey('g'.repeat(64), n).length),
	[64, 64],
);

const at = { client: 'acme', project: 'game-repaint' };
const png = new Uint8Array(
	await sharp({ create: { width: 30, height: 20, channels: 3, background: '#a0f' } })
		.png()
		.toBuffer(),
);
const by = { uid: 'art', name: 'Art' };
const upload = (over: Record<string, unknown> = {}) =>
	server.addRepaintStyle({ ...at, bytes: png, owned: true, by, ...over });
check(
	'an upload needs the ownership tick and a real picture',
	[
		await refused(() => upload({ owned: false })),
		await refused(() => upload({ bytes: new Uint8Array() })),
		await refused(() => upload({ bytes: new TextEncoder().encode('<svg/>') })),
	],
	['ownership_required', 'empty_file', 'not_an_image'],
);
check('...and a refused one stores nothing', R2.size, 0);

const first = await upload();
check(
	'an upload lists its size and who confirmed it',
	[
		first.doc.styles.map((s: RepaintStyle) => [s.w, s.h, s.mediaType, s.confirmedBy]),
		first.previousEtag,
	],
	[[[30, 20, 'image/png', by]], null],
);
check(
	'its bytes read back',
	(await server.readRepaintStyle(at.client, at.project, first.id))?.bytes.length,
	png.length,
);
check(
	'a style the doc does not list is not served',
	await server.readRepaintStyle(at.client, at.project, 'ffffffffffffffff'),
	null,
);

const saved = await server.saveRepaintDoc(
	at.client,
	at.project,
	{ main: first.id, styles: [], elements: { x: { note: 'n' } }, alone: [] },
	first.etag,
);
check(
	'a save keeps the uploaded styles, whatever the page sent',
	[saved.doc.main, saved.doc.styles.length],
	[first.id, 1],
);
check(
	'a save over an older version loses',
	await refused(() => server.saveRepaintDoc(at.client, at.project, {}, first.etag)),
	'conflict',
);

// Somebody saves between the upload's read of the doc and its write.
const docKey = server.repaintDocKey(at.client, at.project);
let puts = 0;
beforeNextPut = () => {
	beforeNextPut = () => {
		puts++;
		R2.set(docKey, { body: R2.get(docKey)!.body, etag: `"e${++etags}"` });
	};
};
const second = await upload();
check(
	'an upload that loses the race joins the newer doc',
	[puts, second.doc.main, second.doc.styles.length],
	[1, first.id, 2],
);

await server.saveRepaintDoc(
	at.client,
	at.project,
	{ ...second.doc, elements: { x: { style: first.id, note: 'n' }, y: { style: first.id } } },
	second.etag,
);
beforeNextPut = () => {
	R2.set(docKey, { body: R2.get(docKey)!.body, etag: `"e${++etags}"` });
};
const gone = await server.removeRepaintStyle(at.client, at.project, first.id);
check(
	'a removed style is off the list, the main style and every element; notes and others stay',
	[gone.doc.main, gone.doc.styles.map((s: RepaintStyle) => s.id), gone.doc.elements],
	[null, [second.id], { x: { note: 'n' } }],
);
check(
	'...and its file is deleted, the other one’s is not',
	[first, second].map(({ id, doc }: { id: string; doc: { styles: RepaintStyle[] } }) =>
		R2.has(
			server.repaintStyleKey(at.client, at.project, doc.styles.find((s) => s.id === id)!.file),
		),
	),
	[false, true],
);
check(
	'removing it twice changes nothing',
	(await server.removeRepaintStyle(at.client, at.project, first.id)).etag,
	gone.etag,
);

// ── The concept board as the guide ───────────────────────────────────────────
{
	const { followBoard, newBoardPictures } = await import(src('lib/repaintBoard.ts'));
	const boardServer = await import(src('lib/server/director/repaintBoard.ts'));
	const { boardImageKey } = await import(src('lib/server/boardStorage.ts'));
	const { boardDocKey } = await import(src('lib/server/projectPaths.ts'));
	const webp = new Uint8Array(
		await sharp({ create: { width: 8, height: 8, channels: 3, background: '#0af' } })
			.webp()
			.toBuffer(),
	);
	const ids = {
		main: 'mmmmmmmm0001',
		ui: 'uuuuuuuu0001',
		ui2: 'uuuuuuuu0002',
		gone: 'gggggggg0001',
	};
	const pic = (id: string, ext: string, x: number, y: number) => ({
		id,
		type: 'image',
		x,
		y,
		w: 100,
		h: 100,
		z: 1,
		file: `${id}.${ext}`,
		name: id,
		pw: 8,
		ph: 8,
	});
	const sec = (id: string, look: string, y: number) => ({
		id,
		type: 'section',
		x: 0,
		y,
		w: 1000,
		h: 400,
		z: 0,
		title: `${look} section`,
		color: 'blue',
		look,
	});
	const setBoard = (...items: unknown[]) =>
		R2.set(boardDocKey('acme', 'game'), {
			body: new TextEncoder().encode(JSON.stringify({ version: 1, items })),
			etag: `"b${++etags}"`,
		});
	R2.set(boardImageKey('acme', 'game', ids.main, 'png'), { body: png, etag: '"p"' });
	R2.set(boardImageKey('acme', 'game', ids.ui, 'webp'), { body: webp, etag: '"p"' });
	R2.set(boardImageKey('acme', 'game', ids.ui2, 'png'), { body: png, etag: '"p"' });
	setBoard(
		sec('ssssssss0001', 'main', 0),
		sec('ssssssss0002', 'ui', 1000),
		pic(ids.main, 'png', 10, 10),
		pic(ids.ui, 'webp', 10, 1010),
		pic(ids.gone, 'png', 200, 1010),
	);
	const copyAt = { client: 'acme', project: 'board-repaint' };
	const scope = {
		user: { id: 'art', name: 'Art', email: 'a@b.c' },
		source: { clientKey: 'acme', projectKey: 'game' },
		copy: { clientKey: copyAt.client, projectKey: copyAt.project },
	};
	check(
		'the board is not brought in without the ownership tick',
		await refused(() => boardServer.useBoard(scope, false)),
		'ownership_required',
	);
	const used = await boardServer.useBoard(scope, true);
	const styleOf = (doc: RepaintDoc, image: string) =>
		doc.styles.find((s: RepaintStyle) => s.board?.image === image);
	check(
		'its pictures come in as style pictures, a WebP as a PNG, and a lost file is left out',
		[
			used.added,
			used.left,
			used.doc.styles.map((s: RepaintStyle) => [s.board, s.mediaType, s.confirmedBy]),
		],
		[
			2,
			1,
			[
				[{ image: ids.main, look: 'main', section: 'main section' }, 'image/png', by],
				[{ image: ids.ui, look: 'ui', section: 'ui section' }, 'image/png', by],
			],
		],
	);
	check(
		'the main and UI styles follow the board, which is noted',
		[used.doc.main, used.doc.ui, used.doc.led],
		[
			styleOf(used.doc, ids.main)!.id,
			styleOf(used.doc, ids.ui)!.id,
			{ main: styleOf(used.doc, ids.main)!.id, ui: styleOf(used.doc, ids.ui)!.id },
		],
	);
	check(
		'the stored doc reads back the same, board marks included',
		(await server.loadRepaintDoc(copyAt.client, copyAt.project)).doc,
		used.doc,
	);
	const offer = await boardServer.readBoardOffer('acme', 'game');
	check(
		'only the lost picture is still new',
		newBoardPictures(offer, used.doc.styles).map((p: { id: string }) => p.id),
		[ids.gone],
	);
	const again = await boardServer.useBoard(scope, true);
	check(
		'bringing it in twice adds nothing and writes nothing',
		[again.added, again.doc.styles.length, again.etag],
		[0, 2, used.etag],
	);
	const twice = await server.addRepaintStyle({
		...copyAt,
		bytes: png,
		owned: true,
		by,
		board: used.doc.styles[0].board,
	});
	check(
		'a board picture the repaint holds is not stored again, whoever asks',
		[twice.id, twice.doc.styles.length, twice.etag],
		['', 2, used.etag],
	);

	// A picture is approved on the board later: it leads its section from then on.
	setBoard(
		sec('ssssssss0001', 'main', 0),
		sec('ssssssss0002', 'ui', 1000),
		pic(ids.main, 'png', 10, 10),
		pic(ids.ui, 'webp', 10, 1010),
		{ ...pic(ids.ui2, 'png', 400, 1010), approved: true },
	);
	const own = await upload({ ...copyAt });
	const byHand = await server.saveRepaintDoc(
		copyAt.client,
		copyAt.project,
		{ ...own.doc, main: own.id },
		own.etag,
	);
	const later = await boardServer.useBoard(scope, true);
	check(
		'an approved picture takes the lead, and a main style chosen by hand stays',
		[later.added, later.doc.ui, later.doc.main],
		[1, styleOf(later.doc, ids.ui2)!.id, byHand.doc.main],
	);
	const picked = { ...later.doc, ui: styleOf(later.doc, ids.ui)!.id };
	check(
		'...and so does another picture of the same section, picked by hand',
		followBoard(picked, await boardServer.readBoardOffer('acme', 'game')).ui,
		picked.ui,
	);
	check(
		'a doc with nothing from the board is left as it is',
		followBoard(emptyRepaintDoc(), offer),
		emptyRepaintDoc(),
	);
	const follows = {
		...emptyRepaintDoc(),
		main: 'm',
		ui: 'u',
		card: 'c',
		elements: { a: { style: 'o' } },
	};
	const piece = (id: string, card = false) =>
		({ id, label: id, refs: [], reason: null, ...(card ? { card: true } : {}) }) as RepaintElement;
	check(
		'a piece follows its own style, then the UI style, then the main one',
		[
			pictureStyleOf(follows, piece('a')),
			pictureStyleOf(follows, piece('b')),
			pictureStyleOf({ ...follows, ui: null }, piece('b')),
			pictureStyleOf(emptyRepaintDoc(), piece('b')),
		],
		['o', 'u', 'm', null],
	);
	check(
		'a card or a pack follows its own style, then the card style, then the main one, never the UI one',
		[
			pictureStyleOf(follows, piece('a', true)),
			pictureStyleOf(follows, piece('b', true)),
			pictureStyleOf({ ...follows, card: null }, piece('b', true)),
		],
		['o', 'c', 'm'],
	);
	const held = { ...emptyRepaintDoc(), styles: [{ id: 's1', board: { image: 'pic1' } }] };
	check(
		'the card style follows the board’s Card look section',
		followBoard(held as unknown as RepaintDoc, [
			{ look: 'card', section: 'Cards', pictures: [{ id: 'pic1', file: 'f', name: 'n' }] },
		]).card,
		's1',
	);
}

if (failures) {
	console.error(`\n${failures} of ${checks} checks failed`);
	process.exit(1);
}
console.log(`check:director-repaint — ${checks} checks passed`);
