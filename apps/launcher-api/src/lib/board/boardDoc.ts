/**
 * Invisible Concept Board's document (`/board`, `docs/design/invisible-concept-board.md`): the
 * pictures, notes and sections a project's team lays out on one endless canvas.
 *
 * Dependency-free on purpose. The page, the storage module and the Node gate
 * (`check:concept-board`) all run this one file, and this app's `build` strips types without
 * checking them, so every rule a stored board must meet is enforced here at run time.
 */

export const BOARD_VERSION = 1;
/** Items on one board. A cap, because the whole board is one document saved in one request. */
export const BOARD_ITEMS_MAX = 1500;
export const BOARD_TEXT_MAX = 2000;
export const BOARD_NAME_MAX = 80;
/** World units an item may sit from the origin, so one bad number cannot lose the board. */
export const BOARD_COORD_MAX = 200_000;
export const BOARD_SIZE_MIN = 24;
export const BOARD_SIZE_MAX = 8000;
/** The largest picture the board takes, in bytes. */
export const BOARD_IMAGE_BYTES_MAX = 25 * 1024 * 1024;

/** What a picture file may be. The extension decides the stored content type. */
export const BOARD_IMAGE_TYPES = {
	png: 'image/png',
	jpg: 'image/jpeg',
	webp: 'image/webp',
	gif: 'image/gif',
} as const;
export type BoardImageExt = keyof typeof BOARD_IMAGE_TYPES;

export const BOARD_COLORS = ['yellow', 'pink', 'blue', 'green', 'orange', 'grey'] as const;
export type BoardColor = (typeof BOARD_COLORS)[number];

export const BOARD_COLOR_HEX: Record<BoardColor, string> = {
	yellow: '#f5d76e',
	pink: '#f7a8cf',
	blue: '#6ea8ff',
	green: '#7ee787',
	orange: '#f5b95c',
	grey: '#9aa4b8',
};

interface BoardItemBase {
	id: string;
	x: number;
	y: number;
	w: number;
	h: number;
	/** Stacking order inside its kind; sections always sit under pictures and notes. */
	z: number;
}

export interface BoardImage extends BoardItemBase {
	type: 'image';
	/** The stored file, `<id>.<ext>`, under the project's `board/images/`. */
	file: string;
	name: string;
	/** The picture's own pixel size. */
	pw: number;
	ph: number;
	caption?: string;
	approved?: boolean;
	/** Set once the picture was sent to the Atlas Maker: its path under the project's `input/`. */
	ref?: string;
	addedBy?: string;
	addedAt?: string;
}

export interface BoardNote extends BoardItemBase {
	type: 'note';
	text: string;
	color: BoardColor;
}

/**
 * What a section's pictures are the guide for when the game is repainted (Director's Repaint tab,
 * `boardLooks`): the whole game, its interface pieces, or its cards.
 */
export const BOARD_LOOKS = ['main', 'ui', 'card'] as const;
export type BoardLook = (typeof BOARD_LOOKS)[number];

export const BOARD_LOOK_WORDS: Record<BoardLook, string> = {
	main: 'Overall look',
	ui: 'UI and buttons',
	card: 'Card look',
};

export interface BoardSection extends BoardItemBase {
	type: 'section';
	title: string;
	color: BoardColor;
	/** Set when the section's pictures guide a repaint. */
	look?: BoardLook;
}

export type BoardItem = BoardImage | BoardNote | BoardSection;

export interface BoardDoc {
	version: typeof BOARD_VERSION;
	items: BoardItem[];
	updatedAt?: string;
}

export const emptyBoard = (): BoardDoc => ({ version: BOARD_VERSION, items: [] });

const ID = /^[a-z0-9]{8,24}$/;
export const isBoardId = (v: unknown): v is string => typeof v === 'string' && ID.test(v);

/** A new item id: lowercase letters and digits, safe as a file stem and an R2 key part. */
export function newBoardId(random: () => number = Math.random): string {
	let id = '';
	while (id.length < 12) id += Math.floor(random() * 36).toString(36);
	return id;
}

const FILE = /^([a-z0-9]{8,24})\.(png|jpg|webp|gif)$/;

/** `<id>.<ext>` split, or `null` when it is not a board picture file. */
export function parseBoardFile(file: unknown): { id: string; ext: BoardImageExt } | null {
	const m = typeof file === 'string' ? FILE.exec(file) : null;
	return m ? { id: m[1], ext: m[2] as BoardImageExt } : null;
}

/** The board extension for a browser MIME type or a file name, or `null` when it takes neither. */
export function boardImageExt(mime: string, fileName = ''): BoardImageExt | null {
	const byMime = (Object.keys(BOARD_IMAGE_TYPES) as BoardImageExt[]).find(
		(ext) => BOARD_IMAGE_TYPES[ext] === mime.toLowerCase(),
	);
	if (byMime) return byMime;
	const ext = fileName.toLowerCase().split('.').pop() ?? '';
	if (ext === 'jpeg') return 'jpg';
	return ext in BOARD_IMAGE_TYPES ? (ext as BoardImageExt) : null;
}

/**
 * The file name a picture gets where the Atlas Maker reads references: the picture's own name,
 * made path-safe, plus the start of its id so two pictures called the same never collide.
 */
export function boardRefFileName(image: Pick<BoardImage, 'id' | 'name' | 'file'>): string {
	const ext = parseBoardFile(image.file)?.ext ?? 'png';
	const slug = image.name
		.toLowerCase()
		.replace(/\.[a-z0-9]+$/, '')
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, 40);
	return `${slug || 'picture'}-${image.id.slice(0, 6)}.${ext}`;
}

export class BoardDocError extends Error {}

const fail = (message: string): never => {
	throw new BoardDocError(message);
};

function num(v: unknown, min: number, max: number, label: string): number {
	if (typeof v !== 'number' || !Number.isFinite(v)) return fail(`${label} must be a number.`);
	return Math.round(Math.max(min, Math.min(max, v)) * 100) / 100;
}

function text(v: unknown, max: number): string {
	return typeof v === 'string' ? v.slice(0, max) : '';
}

const color = (v: unknown, fallback: BoardColor): BoardColor =>
	BOARD_COLORS.includes(v as BoardColor) ? (v as BoardColor) : fallback;

function normalizeItem(raw: unknown, i: number): BoardItem {
	if (!raw || typeof raw !== 'object') return fail(`Item ${i + 1} is not an object.`);
	const r = raw as Record<string, unknown>;
	const label = `Item ${i + 1}`;
	if (!isBoardId(r.id)) return fail(`${label} has no valid id.`);
	const base: BoardItemBase = {
		id: r.id,
		x: num(r.x, -BOARD_COORD_MAX, BOARD_COORD_MAX, `${label} x`),
		y: num(r.y, -BOARD_COORD_MAX, BOARD_COORD_MAX, `${label} y`),
		w: num(r.w, BOARD_SIZE_MIN, BOARD_SIZE_MAX, `${label} width`),
		h: num(r.h, BOARD_SIZE_MIN, BOARD_SIZE_MAX, `${label} height`),
		z: num(r.z ?? 0, 0, Number.MAX_SAFE_INTEGER, `${label} order`),
	};
	if (r.type === 'note') {
		return {
			...base,
			type: 'note',
			text: text(r.text, BOARD_TEXT_MAX),
			color: color(r.color, 'yellow'),
		};
	}
	if (r.type === 'section') {
		return {
			...base,
			type: 'section',
			title: text(r.title, BOARD_NAME_MAX),
			color: color(r.color, 'orange'),
			...(BOARD_LOOKS.includes(r.look as BoardLook) ? { look: r.look as BoardLook } : {}),
		};
	}
	if (r.type !== 'image') return fail(`${label} has an unknown type.`);
	const file = parseBoardFile(r.file);
	if (!file || file.id !== base.id) return fail(`${label} names a file that is not its own.`);
	const image: BoardImage = {
		...base,
		type: 'image',
		file: r.file as string,
		name: text(r.name, BOARD_NAME_MAX) || 'picture',
		pw: num(r.pw, 1, 100_000, `${label} picture width`),
		ph: num(r.ph, 1, 100_000, `${label} picture height`),
	};
	const caption = text(r.caption, BOARD_TEXT_MAX);
	if (caption) image.caption = caption;
	if (r.approved === true) image.approved = true;
	// Kept only when it is a path the board itself could have written for this picture, so a doc
	// cannot point at another file under the project's `input/`.
	if (isBoardRefOf(r.ref, image)) image.ref = r.ref;
	const addedBy = text(r.addedBy, BOARD_NAME_MAX);
	if (addedBy) image.addedBy = addedBy;
	if (typeof r.addedAt === 'string' && !Number.isNaN(Date.parse(r.addedAt))) {
		image.addedAt = r.addedAt;
	}
	return image;
}

/** Where a sent picture lands inside the Atlas Maker's `input/` mirror. */
export const BOARD_REF_FOLDER = 'refs/board';

const REF_NAME = /^[a-z0-9-]{1,48}\.(png|jpg|webp|gif)$/;

/** Whether `ref` is a reference path the board writes for this picture, whatever its name was. */
export function isBoardRefOf(ref: unknown, image: Pick<BoardImage, 'id' | 'file'>): ref is string {
	if (typeof ref !== 'string' || !ref.startsWith(`${BOARD_REF_FOLDER}/`)) return false;
	const name = ref.slice(BOARD_REF_FOLDER.length + 1);
	const ext = parseBoardFile(image.file)?.ext;
	return REF_NAME.test(name) && name.endsWith(`-${image.id.slice(0, 6)}.${ext}`);
}

/** A stored or submitted board made valid, or a {@link BoardDocError} naming what is wrong. */
export function normalizeBoard(raw: unknown): BoardDoc {
	if (!raw || typeof raw !== 'object') return fail('The board is not an object.');
	const items = (raw as { items?: unknown }).items;
	if (!Array.isArray(items)) return fail('The board has no item list.');
	if (items.length > BOARD_ITEMS_MAX) {
		return fail(`A board holds at most ${BOARD_ITEMS_MAX} items.`);
	}
	const seen = new Set<string>();
	const out = items.map((raw, i) => {
		const item = normalizeItem(raw, i);
		if (seen.has(item.id)) return fail(`Two items share the id ${item.id}.`);
		seen.add(item.id);
		return item;
	});
	return { version: BOARD_VERSION, items: out };
}

/** An item as text with its keys in order, so two spellings of one item compare equal. */
const canonical = (item: BoardItem): string =>
	JSON.stringify(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
const same = (a: BoardItem, b: BoardItem): boolean => canonical(a) === canonical(b);

/**
 * Three-way merge by item, for a save that lost its compare-and-swap: `base` is the board both
 * sides started from, `mine` the board on screen, `theirs` the one now stored.
 *
 * An item I changed, added or deleted keeps my version; everything else follows theirs. So two
 * people working on different pictures both keep their work, and on the same picture the later
 * save wins that one picture, not the board.
 */
export function mergeBoards(base: BoardDoc, mine: BoardDoc, theirs: BoardDoc): BoardDoc {
	const baseById = new Map(base.items.map((i) => [i.id, i]));
	const mineById = new Map(mine.items.map((i) => [i.id, i]));
	const theirsIds = new Set(theirs.items.map((i) => i.id));
	const items: BoardItem[] = [];
	for (const their of theirs.items) {
		const was = baseById.get(their.id);
		const my = mineById.get(their.id);
		if (!my) {
			// Gone from mine: my delete if I had it, their new item if I never did.
			if (!was) items.push(their);
			continue;
		}
		items.push(was && same(was, my) ? their : my);
	}
	for (const my of mine.items) {
		if (theirsIds.has(my.id)) continue;
		const was = baseById.get(my.id);
		// Not in theirs: my new item, or one they deleted that I have since changed.
		if (!was || !same(was, my)) items.push(my);
	}
	return { version: BOARD_VERSION, items: items.slice(0, BOARD_ITEMS_MAX) };
}

/** The files of the pictures on a board. */
export function boardFiles(doc: BoardDoc): string[] {
	return doc.items.flatMap((i) => (i.type === 'image' ? [i.file] : []));
}

export interface BoardBounds {
	x: number;
	y: number;
	w: number;
	h: number;
}

/** The box around every item, or `null` for an empty board. */
export function boardBounds(items: readonly BoardItemBase[]): BoardBounds | null {
	if (!items.length) return null;
	const x = Math.min(...items.map((i) => i.x));
	const y = Math.min(...items.map((i) => i.y));
	return {
		x,
		y,
		w: Math.max(...items.map((i) => i.x + i.w)) - x,
		h: Math.max(...items.map((i) => i.y + i.h)) - y,
	};
}

export interface BoardView {
	/** Screen pixels per world unit. */
	zoom: number;
	/** The world origin's place in the viewport, in screen pixels. */
	x: number;
	y: number;
}

export const BOARD_ZOOM_MIN = 0.05;
export const BOARD_ZOOM_MAX = 4;
export const clampBoardZoom = (z: number): number =>
	Math.max(BOARD_ZOOM_MIN, Math.min(BOARD_ZOOM_MAX, z));

/** Zoom about a viewport point: the world point under `(cx, cy)` stays under it. */
export function zoomBoardAbout(view: BoardView, next: number, cx: number, cy: number): BoardView {
	const zoom = clampBoardZoom(next);
	const k = zoom / view.zoom;
	return { zoom, x: cx - (cx - view.x) * k, y: cy - (cy - view.y) * k };
}

/** The view that shows `bounds` whole and centred in a viewport, with a margin. */
export function fitBoardView(
	bounds: BoardBounds | null,
	vw: number,
	vh: number,
	margin = 60,
): BoardView {
	if (!bounds || vw <= 0 || vh <= 0) return { zoom: 1, x: vw / 2, y: vh / 2 };
	const zoom = clampBoardZoom(
		Math.min((vw - margin * 2) / bounds.w, (vh - margin * 2) / bounds.h, 1),
	);
	return {
		zoom,
		x: (vw - bounds.w * zoom) / 2 - bounds.x * zoom,
		y: (vh - bounds.h * zoom) / 2 - bounds.y * zoom,
	};
}

export const toWorld = (view: BoardView, sx: number, sy: number): { x: number; y: number } => ({
	x: (sx - view.x) / view.zoom,
	y: (sy - view.y) / view.zoom,
});

/** The size a new picture gets on the board: its own, scaled down to fit a `max` box. */
export function placedSize(pw: number, ph: number, max = 360): { w: number; h: number } {
	const k = Math.min(1, max / Math.max(pw, ph));
	return {
		w: Math.max(BOARD_SIZE_MIN, Math.round(pw * k)),
		h: Math.max(BOARD_SIZE_MIN, Math.round(ph * k)),
	};
}

/** Whether a section holds an item: the item's centre is inside it. */
export function sectionHolds(section: BoardItemBase, item: BoardItemBase): boolean {
	const cx = item.x + item.w / 2;
	const cy = item.y + item.h / 2;
	return (
		cx >= section.x && cx <= section.x + section.w && cy >= section.y && cy <= section.y + section.h
	);
}

/** Pictures one marked section gives a repaint. More than this stops being a guide. */
export const BOARD_LOOK_PICTURES_MAX = 6;

export interface BoardLookGroup {
	look: BoardLook;
	section: Pick<BoardSection, 'id' | 'title'>;
	/** The guide's pictures, the leading one first. */
	pictures: BoardImage[];
}

/**
 * The pictures a repaint takes from the board: for each section marked with a look, the pictures on
 * it. Where some are Approved only those count, as the agreed look. The one nearest the section's
 * top-left corner leads. A picture on two marked sections belongs to the first.
 *
 * Ordered by look, then down and across the board, so the first group of a look is the one a
 * repaint follows.
 */
export function boardLooks(doc: BoardDoc): BoardLookGroup[] {
	const images = doc.items.filter((i): i is BoardImage => i.type === 'image');
	const sections = doc.items
		.filter((i): i is BoardSection & { look: BoardLook } => i.type === 'section' && !!i.look)
		.toSorted(
			(a, b) => BOARD_LOOKS.indexOf(a.look) - BOARD_LOOKS.indexOf(b.look) || a.y - b.y || a.x - b.x,
		);
	const taken = new Set<string>();
	return sections.map((section) => {
		const held = images.filter((i) => !taken.has(i.id) && sectionHolds(section, i));
		const agreed = held.some((i) => i.approved) ? held.filter((i) => i.approved) : held;
		const fromCorner = (i: BoardImage) => i.x - section.x + (i.y - section.y);
		const pictures = agreed
			.toSorted((a, b) => fromCorner(a) - fromCorner(b) || (a.id < b.id ? -1 : 1))
			.slice(0, BOARD_LOOK_PICTURES_MAX);
		for (const picture of pictures) taken.add(picture.id);
		return { look: section.look, section: { id: section.id, title: section.title }, pictures };
	});
}
