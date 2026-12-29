/**
 * Invisible Concept Board's document rules (`src/lib/board/boardDoc.ts`):
 *   pnpm --filter launcher-api check:concept-board
 *
 *  1. NORMALIZE: a stored board comes back valid or is refused by name; a picture's file must be
 *     its own id, and a reference path survives only when the board could have written it.
 *  2. MERGE: a save that lost its compare-and-swap keeps both people's work, item by item.
 *  3. FILES: only picture types are taken, and a sent picture's name is path-safe and unique.
 *  4. VIEW: zoom keeps the point under the pointer, and Fit shows the whole board.
 *  5. LOOKS: a section marked for a repaint gives its pictures, the agreed ones first.
 *
 * Runs the real module. What it cannot prove is the page: dragging, uploads and the autosave are
 * browser behaviour (`docs/status/concept-board.md`).
 */
import * as B from '../src/lib/board/boardDoc.ts';

let failures = 0;
const ok = (label: string, cond: boolean, detail = ''): void => {
	if (cond) console.log(`  ok  ${label}`);
	else {
		failures += 1;
		console.error(`  FAIL ${label}${detail ? `\n       ${detail}` : ''}`);
	}
};
const eq = (label: string, got: unknown, want: unknown): void =>
	ok(label, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}`);
const refused = (label: string, raw: unknown): void => {
	try {
		B.normalizeBoard(raw);
		ok(label, false, 'accepted');
	} catch (e) {
		ok(label, e instanceof B.BoardDocError, String(e));
	}
};

const ID = 'aaaaaaaa0001';
const image = (over: Record<string, unknown> = {}) => ({
	id: ID,
	type: 'image',
	x: 10,
	y: 20,
	w: 300,
	h: 200,
	z: 1,
	file: `${ID}.png`,
	name: 'Cherry High',
	pw: 1024,
	ph: 768,
	...over,
});
const note = (id: string, over: Record<string, unknown> = {}) => ({
	id,
	type: 'note',
	x: 0,
	y: 0,
	w: 200,
	h: 150,
	z: 2,
	text: 'hi',
	color: 'yellow',
	...over,
});
const board = (...items: unknown[]) => B.normalizeBoard({ items });

console.log('1. normalize');
eq('an empty board is version 1 with no items', B.normalizeBoard({ items: [] }), B.emptyBoard());
eq('a picture keeps its fields', board(image({ approved: true, caption: 'c' })).items[0], {
	id: ID,
	x: 10,
	y: 20,
	w: 300,
	h: 200,
	z: 1,
	type: 'image',
	file: `${ID}.png`,
	name: 'Cherry High',
	pw: 1024,
	ph: 768,
	caption: 'c',
	approved: true,
});
refused('a board with no item list', {});
refused('an unknown item type', { items: [note('bbbbbbbb0001', { type: 'video' })] });
refused('an id that could leave its folder', { items: [note('../../etc')] });
refused('two items with one id', { items: [note('bbbbbbbb0001'), note('bbbbbbbb0001')] });
refused("a picture naming another picture's file", {
	items: [image({ file: 'cccccccc0001.png' })],
});
refused('a picture naming a path', { items: [image({ file: `../${ID}.png` })] });
refused('a picture type the board does not take', { items: [image({ file: `${ID}.svg` })] });
refused('a position that is not a number', { items: [note('bbbbbbbb0001', { x: 'left' })] });
refused('more items than a board holds', {
	items: Array.from({ length: B.BOARD_ITEMS_MAX + 1 }, (_, i) =>
		note(`n${String(i).padStart(11, '0')}`),
	),
});
const clamped = board(
	note('bbbbbbbb0001', { x: 9e9, w: 1, color: 'mauve', text: 'x'.repeat(5000) }),
).items[0] as B.BoardNote;
eq(
	'a far position, a tiny size, an unknown colour and a long text are brought in range',
	[clamped.x, clamped.w, clamped.color, clamped.text.length],
	[B.BOARD_COORD_MAX, B.BOARD_SIZE_MIN, 'yellow', B.BOARD_TEXT_MAX],
);
const goodRef = `${B.BOARD_REF_FOLDER}/${B.boardRefFileName(image() as B.BoardImage)}`;
eq(
	'a reference the board wrote is kept',
	(board(image({ ref: goodRef })).items[0] as B.BoardImage).ref,
	goodRef,
);
eq(
	'...also after the picture was renamed',
	(board(image({ ref: goodRef, name: 'Other' })).items[0] as B.BoardImage).ref,
	goodRef,
);
for (const ref of [
	'refs/poses/walk.png',
	'../secrets.png',
	`${B.BOARD_REF_FOLDER}/x/../../a.png`,
	`${B.BOARD_REF_FOLDER}/cherry-zzzzzz.png`,
	`${B.BOARD_REF_FOLDER}/cherry-aaaaaa.jpg`,
]) {
	eq(
		`a reference the board could not have written is dropped: ${ref}`,
		(board(image({ ref })).items[0] as B.BoardImage).ref,
		undefined,
	);
}

console.log('2. merge');
const A = 'aaaaaaaa0001';
const N1 = 'bbbbbbbb0001';
const N2 = 'bbbbbbbb0002';
const N3 = 'bbbbbbbb0003';
const N4 = 'bbbbbbbb0004';
const base = board(image(), note(N1), note(N2));
const ids = (d: B.BoardDoc) => d.items.map((i) => i.id).sort();
const find = (d: B.BoardDoc, id: string) => d.items.find((i) => i.id === id);
{
	const mine = board(image({ x: 500 }), note(N1), note(N2), note(N3));
	const theirs = board(image(), note(N1, { text: 'theirs' }), note(N2), note(N4));
	const m = B.mergeBoards(base, mine, theirs);
	eq("both people's new items are kept", ids(m), [A, N1, N2, N3, N4].sort());
	eq('my move is kept', find(m, A)?.x, 500);
	eq('their text edit is kept', (find(m, N1) as B.BoardNote).text, 'theirs');
}
{
	const mine = board(image(), note(N2));
	const theirs = board(image(), note(N1), note(N2, { text: 'theirs' }));
	eq('my delete holds', ids(B.mergeBoards(base, mine, theirs)), [A, N2].sort());
	const theirsDel = board(image(), note(N1));
	eq(
		'their delete holds when I left the item alone',
		ids(B.mergeBoards(base, base, theirsDel)),
		[A, N1].sort(),
	);
	const mineEdit = board(image(), note(N1), note(N2, { text: 'still needed' }));
	eq(
		'an item they deleted and I changed stays',
		ids(B.mergeBoards(base, mineEdit, theirsDel)),
		[A, N1, N2].sort(),
	);
}
{
	const mine = board(note(N1, { text: 'mine' }));
	const theirs = board(note(N1, { text: 'theirs' }));
	eq(
		'on one item changed by both, mine wins that item',
		(find(B.mergeBoards(board(note(N1)), mine, theirs), N1) as B.BoardNote).text,
		'mine',
	);
	// The page's doc and the stored one spell an item's keys in different orders.
	const reordered = {
		version: 1,
		items: [
			{ color: 'yellow', text: 'hi', z: 2, h: 150, w: 200, y: 0, x: 0, type: 'note', id: N1 },
		],
	} as B.BoardDoc;
	eq(
		'an untouched item spelled in another key order still follows theirs',
		(find(B.mergeBoards(board(note(N1)), reordered, theirs), N1) as B.BoardNote).text,
		'theirs',
	);
}

console.log('3. files');
eq(
	'picture types by MIME and by name',
	[
		B.boardImageExt('image/png'),
		B.boardImageExt('image/jpeg'),
		B.boardImageExt('', 'a.JPEG'),
		B.boardImageExt('image/webp'),
		B.boardImageExt('image/gif'),
		B.boardImageExt('image/svg+xml', 'a.svg'),
		B.boardImageExt('application/pdf', 'a.pdf'),
		B.boardImageExt('text/html', 'a.png.html'),
	],
	['png', 'jpg', 'jpg', 'webp', 'gif', null, null, null],
);
eq('a board file splits into id and type', B.parseBoardFile(`${ID}.webp`), { id: ID, ext: 'webp' });
eq(
	'a path is not a board file',
	[B.parseBoardFile(`a/${ID}.png`), B.parseBoardFile(`${ID}.png/..`), B.parseBoardFile(null)],
	[null, null, null],
);
eq(
	'a sent picture is named after the picture, path-safe, with the start of its id',
	[
		B.boardRefFileName({ id: ID, file: `${ID}.jpg`, name: 'Cherry / High (final).PNG' }),
		B.boardRefFileName({ id: ID, file: `${ID}.png`, name: '../..' }),
	],
	['cherry-high-final-aaaaaa.jpg', 'picture-aaaaaa.png'],
);
ok(
	'new ids are valid and differ',
	B.isBoardId(B.newBoardId()) && B.newBoardId() !== B.newBoardId(),
);

console.log('4. view');
{
	const v = { zoom: 1, x: 40, y: 60 };
	const before = B.toWorld(v, 300, 200);
	const zoomed = B.zoomBoardAbout(v, 2.5, 300, 200);
	const after = B.toWorld(zoomed, 300, 200);
	ok(
		'zoom keeps the world point under the pointer',
		Math.abs(before.x - after.x) < 1e-9 && Math.abs(before.y - after.y) < 1e-9,
	);
	eq(
		'zoom is held to its range',
		[B.zoomBoardAbout(v, 99, 0, 0).zoom, B.zoomBoardAbout(v, 0, 0, 0).zoom],
		[B.BOARD_ZOOM_MAX, B.BOARD_ZOOM_MIN],
	);
	const bounds = B.boardBounds(base.items)!;
	eq('the bounds box holds every item', bounds, { x: 0, y: 0, w: 310, h: 220 });
	const fitted = B.fitBoardView(bounds, 1000, 600);
	const tl = { x: bounds.x * fitted.zoom + fitted.x, y: bounds.y * fitted.zoom + fitted.y };
	ok(
		'Fit puts the whole board inside the viewport, centred',
		tl.x >= 0 &&
			tl.y >= 0 &&
			Math.abs(tl.x * 2 + bounds.w * fitted.zoom - 1000) < 1e-6 &&
			Math.abs(tl.y * 2 + bounds.h * fitted.zoom - 600) < 1e-6 &&
			fitted.zoom <= 1,
	);
	eq(
		'a new picture is scaled into the placing box and keeps its shape',
		[B.placedSize(2000, 1000), B.placedSize(100, 50)],
		[
			{ w: 360, h: 180 },
			{ w: 100, h: 50 },
		],
	);
	const section = { id: 's', x: 0, y: 0, w: 100, h: 100, z: 0 };
	eq(
		'a section holds an item by its centre',
		[
			B.sectionHolds(section, { id: 'a', x: 60, y: 60, w: 60, h: 60, z: 0 }),
			B.sectionHolds(section, { id: 'b', x: 80, y: 80, w: 60, h: 60, z: 0 }),
		],
		[true, false],
	);
}

console.log('5. looks for a repaint');
{
	const sec = (id: string, over: Record<string, unknown> = {}) => ({
		id,
		type: 'section',
		x: 0,
		y: 0,
		w: 1000,
		h: 400,
		z: 0,
		title: id,
		color: 'blue',
		...over,
	});
	const pic = (n: number, over: Record<string, unknown> = {}) => {
		const id = `bbbbbbbb000${n}`;
		return image({ id, file: `${id}.png`, w: 100, h: 100, y: 50, x: n * 120, ...over });
	};
	const marked = board(sec('uuuuuuuu0001', { look: 'ui' }));
	eq('a section keeps the look it is marked with', (marked.items[0] as B.BoardSection).look, 'ui');
	eq(
		'an unknown look is dropped, and an unmarked section has no key for one',
		[sec('uuuuuuuu0001', { look: 'nope' }), sec('uuuuuuuu0001')].map((s) =>
			Object.hasOwn(board(s).items[0], 'look'),
		),
		[false, false],
	);
	const names = (doc: B.BoardDoc) =>
		B.boardLooks(doc).map((g) => [g.look, g.section.title, g.pictures.map((p) => p.id.slice(-1))]);
	eq(
		'marked sections come by look, each with the pictures on it, nearest the corner first',
		names(
			board(
				sec('cccccccc0001', { look: 'card', y: 2000 }),
				sec('uuuuuuuu0001', { look: 'ui' }),
				sec('nnnnnnnn0001', { y: 1000 }),
				sec('mmmmmmmm0001', { look: 'main', y: 3000 }),
				pic(3),
				pic(1),
				pic(2, { y: 1050 }),
				pic(4, { y: 3050 }),
				note('dddddddd0001', { x: 10, y: 10 }),
			),
		),
		[
			['main', 'mmmmmmmm0001', ['4']],
			['ui', 'uuuuuuuu0001', ['1', '3']],
			['card', 'cccccccc0001', []],
		],
	);
	eq(
		'where some are approved, only those are the look',
		names(board(sec('uuuuuuuu0001', { look: 'ui' }), pic(1), pic(2, { approved: true }), pic(3))),
		[['ui', 'uuuuuuuu0001', ['2']]],
	);
	eq(
		'a picture on two marked sections belongs to the first, and a section gives six at most',
		names(
			board(
				sec('mmmmmmmm0001', { look: 'main' }),
				sec('uuuuuuuu0001', { look: 'ui' }),
				...[1, 2, 3, 4, 5, 6, 7].map((n) => pic(n)),
			),
		),
		[
			['main', 'mmmmmmmm0001', ['1', '2', '3', '4', '5', '6']],
			['ui', 'uuuuuuuu0001', ['7']],
		],
	);
}

if (failures) {
	console.error(`\n${failures} check(s) failed.`);
	process.exit(1);
}
console.log('\nconcept board: all checks passed.');
