import {
	AnimatedSprite,
	Container,
	Graphics,
	Matrix,
	Mesh,
	MeshGeometry,
	Point,
	Rectangle,
	Sprite,
	Texture,
	TilingSprite,
	type Application,
	type Shader,
	type Ticker,
} from 'pixi.js';
import {
	SALMONS_BIOMES,
	SALMONS_BIOME_CYCLE,
	biomeAt,
	biomeStretches,
	salmonsBeachAt,
	type SalmonsBiome,
	type SalmonsBiomes,
} from 'engine-mechanics';
import { sceneryArtSourceFor, type ZoneArtSource, type ZoneStamp } from 'game-config';

import { spawnPropsOf } from '../arcadeProps.svelte';
import { hasDepth } from '../depthOrder';
import { projectedLayer } from '../worldDrawing.svelte';
import { ISO_DEPTH_SPREAD, ISO_PROJECTOR, isoDepth, type IsoProjector } from '../projection';
import { SALMONS_FIELD_LAYER, type SalmonsRiverDrawing } from '../referenceLayouts/salmonsRiver';
import { riverElevation } from '../referenceLayouts/salmonsElevation';
import type { ZoneRig } from '../zoneArtRig';
import type { BedAtlasLayout, BedRipple } from './bedRipple';
import type { SalmonsTextures } from './load';
import { compassTile } from './regions';
import { drawPropPiece, type DrawnPropNode } from './propDraw';
import { seededRandom } from './random';
import { CELL, K } from './scale';
import { TINT_ALPHA, tintOf, wetAt, type Wet } from './water';
import { zoneFrames, type RiverZoneArt, type ZoneFrames } from './zoneArt';

/**
 * SALMONS' RIVER IN ITS ORIGINAL ART: the river a room's seed made (`engine-mechanics`
 * `salmonsRiver`), drawn as the old client (`GuiltyForever/Salmon-` `client/game.js`) drew its
 * own, inside the same shapes the placeholder rectangles drew. The old client laid a 64 × 32
 * diamond grid; here a CELL of 48 world px is drawn as a 96 × 48 diamond, so every size of the old
 * client is scaled by {@link K}.
 *
 * Drawn by the screen's projector (`projection.ts`): Salmons' screen is `mirrored`, so the source
 * is top-left and the sea bottom-right as in the original, and every texture keeps the original's
 * orientation. Ground (painted diamonds: the grass and sand autotiles, the riverbed, the tint, the
 * sea) is drawn in the flat world under the projector's ground turn; upright things (rocks,
 * whirlpools, trees, the waterfalls' lips and splashes, the bridges' pillars and slopes) at their
 * projected places, in
 * the old client's z order. Per row, as the old client: grass only within 5 cells of the water,
 * then a forest wall of a tree on every cell 6 to 17 cells out on both sides (following the
 * meander), the forest floor beyond, 12 rows of forest past the source and the sea, and sandy
 * beaches in the last 80 columns (a river on the original's grid; P10.16's band river keeps its
 * grass world with a forest round it). The forest trees stand in front of a character at the same
 * depth (the old client's `+1001` over a player's `+1000`), so they are drawn among the players, in
 * the projected world's spawn layer. The bridges are prop components (`propDraw.ts`): their water
 * and behind pieces are drawn here from what the arcade runtime published, their deck cells among
 * the players by `<SpawnProps>`. Everything upstream of a
 * waterfall is raised by its step (`referenceLayouts/salmonsElevation.ts`): a raised piece of
 * ground is drawn at its world place less its lift on both axes, which the turn makes straight up,
 * and an upright thing that much higher. Under each waterfall's lip a cliff of `cliff.png` and the
 * falling water stand on its line, behind the ground at its foot. Animated parts tick on the app's
 * ticker, each only while the view holds it.
 *
 * DRAWN IN CHUNKS: each ground layer's tiles are kept in containers of {@link CHUNK} × CHUNK cells,
 * made the first time they near the view and shown or hidden whole when the view moves onto
 * another chunk. The ground is a render group, so a camera move is one transform for all of it and
 * its draw list is rebuilt only when a chunk comes or goes. (The upright pieces, the cliffs and the
 * reflections are not: they are few, and drawn relative to a group a world wide their see-through
 * layers round a level differently on the GPU.) A chunk keeps its tiles in the order they were
 * laid, and the chunks of a layer are ordered so that any two tiles that overlap in area are drawn
 * in that order too ({@link chunkFor}): the river draws as if every tile were laid loose. A riverbed
 * chunk is one mesh of its tiles' quads, read from one atlas of the bed's pictures, and drawn by
 * the ripple's own program (`bedRipple.ts`): the old client's moving displacement map is read
 * there, pixel by pixel, with no pass over the screen; with no such program the mesh is drawn
 * plain, batched as the tiles were. The upright pieces are
 * culled by a coarser box, their clocks by the view; the pieces among the players come and go
 * with the view exactly, as loose pieces did (their order among the players is by depth, ties by
 * arrival).
 *
 * ZONE ART (`zoneArt.ts`, Game Config `arcade.zoneArt`): a rock or a whirlpool whose zone has a
 * stamp is drawn with the stamp's picture in the built-in one's place, at its size times the
 * stamp's scale; any other stamp stands upright on its zone, fitted inside it. A rig picture is
 * one `RigView` per piece (`zoneArtRig.ts`, handed in by the runtime), its box standing for the
 * picture's, started at its zone's phase and moved on by this ticker while it is in view. With
 * the trees' art (`@trees`, never a rig), every scattered and forest tree draws one of its
 * pictures in place of `tree_N`, a tree's width times its scale, on its foot: by the seed and the
 * tree's cell, or, on a level with authored biomes, the picture of the variant its biome picked
 * (variant `v` draws picture `v` of the source and its variants, round again past the last), so a
 * biome's `trees` choose among the authored pictures as they choose among `tree_0`…`tree_5`.
 * Every other piece, and every seeded choice, is as without it.
 */

/** The families whose built-in piece a stamp replaces; any other family's stamp is drawn too, but
 *  a level's trees', whose pictures the `@trees` scenery picks. */
const REPLACED_FAMILIES = ['rock#', 'whirlpool#'];
const UNSTAMPED_FAMILIES = ['tree#'];
/** The probe's count of the trees drawn with the trees' art (`regions()`). */
const TREE_ART = 'zoneArt:@trees';

/**
 * BIOMES (`engine-mechanics` `salmonsBiomes.js`): each row of the river is drawn by the biome of its
 * column, with that biome's trees, lone-tree chance, grass strip (the old client's `bankMargin` 5),
 * forest wall past it (the old client's `FOREST_DEPTH` 12), grass tint, floor and riverbed. A river
 * whose level has no biomes block is drawn by the original's six, in turn every 35 columns.
 */
const ORIGINAL_BIOMES: SalmonsBiomes = {
	kinds: SALMONS_BIOMES,
	cycle: SALMONS_BIOME_CYCLE,
};
const UNTINTED = '#ffffff';
const colour = (hex: string) => parseInt(hex.slice(1), 16);
/** The last cell out of a biome's forest wall (17, the original's). */
const forestTo = (kind: SalmonsBiome) => kind.grass + kind.forest;
const TREE_W = 96 * K;
/** Rows of forest past the source and past the sea's margin (the old client's end caps). */
const FOREST_CAP = 12;
/** P10.16's band river (not the original's grid): cells of forest round its grass world. */
const EDGE_FOREST = 4;
/** How far the sea runs on past the world, cells: the view at the sea sees past its corners. */
const SEA_MARGIN = 14;
/** The old client's whirlpool, drawn 230 px wide, at K, for the engine's pool of r 90. */
const WHIRLPOOL_W = 230.4 * K;
const WHIRLPOOL_FPS = 9;
const LIP_FPS = 3.6;
const SPLASH_FPS = 4.8;
/** The old client's sizes, old px: a rock's width, a lip, a splash. */
const ROCK_W = 119.5;
const LIP = { w: 64, h: 24 };
const SPLASH = { w: 64, h: 32 };
const SPLASHES = 3;
/** The old client's z offsets over a piece's screen y (old px), in ground depth (`x + y` world
 *  px: an old px of screen y is 3 of them): a player's is `+1000`. */
const Z = {
	whirlpool: -50,
	lip: 50,
	splash: 100,
	rock: 300,
	tree: 500,
	forest: 1001,
	player: 1000,
};
const DEPTH_PER_OLD_PX = CELL / 16;

type Box = { x0: number; y0: number; x1: number; y1: number };
type Culled = { view: Container; box: Box };
/** A zone's stamp and what draws it: its loaded frames, or its rig. */
type Stamped = { stamp: ZoneStamp } & (
	{ frames: ZoneFrames; rig?: undefined } | { rig: ZoneRig; frames?: undefined }
);
/** An upright piece centred on its place (a sprite anchored at its middle, or a rig), and its own
 *  size, px. */
type Piece = { view: Container; w: number; h: number };

/** A ground texture drawn over the world rectangle (x, y, w, h), in the flat frame: its diamond
 *  turned back to the square the projection turns into it, mirrored back by `flip` (the ground
 *  turn's, so the texture keeps its own orientation on screen). */
function groundTile(
	texture: Texture,
	x: number,
	y: number,
	w: number,
	h: number,
	flip: 1 | -1,
): Container {
	const sprite = new Sprite(texture);
	sprite.anchor.set(0.5);
	sprite.rotation = -Math.PI / 4;
	if (w === h) {
		sprite.position.set(x + w / 2, y + h / 2);
		sprite.scale.set((flip * Math.SQRT2 * w) / texture.width, (Math.SQRT2 * h) / texture.height);
		return sprite;
	}
	const box = new Container();
	box.position.set(x + w / 2, y + h / 2);
	box.scale.set(w, h);
	sprite.scale.set((flip * Math.SQRT2) / texture.width, Math.SQRT2 / texture.height);
	box.addChild(sprite);
	return box;
}

/** A 64 × 32 diamond (the old client's tile), drawn by `paint`, as a texture. */
function diamondTexture(app: Application, paint: (g: Graphics) => void): Texture {
	const g = new Graphics();
	paint(g);
	const texture = app.renderer.generateTexture({ target: g, resolution: 2 });
	g.destroy();
	return texture;
}

const diamond = (g: Graphics, w = 64, h = 32, x = 0, y = 0) =>
	g
		.moveTo(x + w / 2, y)
		.lineTo(x + w, y + h / 2)
		.lineTo(x + w / 2, y + h)
		.lineTo(x, y + h / 2)
		.closePath();

/** A riverbed tile's picture, px: the old client's 64 × 32 diamond. */
const BED_W = 64;
const BED_H = 32;

/** The old client's riverbed variant `seed` (0–8) in one of `sands`, painted into `g` with its
 *  top-left corner at (x, y): a sandy diamond with its pebbles, none further out of its middle than
 *  0.9 of the way to its rim (`bedRipple.ts` `RIPPLE_EDGE`). */
function paintRiverbed(g: Graphics, seed: number, sands: readonly string[], x: number, y: number) {
	const w = BED_W;
	const h = BED_H;
	diamond(g, w, h, x, y).fill(colour(sands[seed % sands.length]));
	let s = (seed * 9301 + 49297) % 233280;
	const rand = () => {
		s = (s * 9301 + 49297) % 233280;
		return s / 233280;
	};
	const pebbles = 8 + Math.floor(rand() * 6);
	for (let i = 0; i < pebbles; i++) {
		const px = w * 0.1 + rand() * w * 0.8;
		const py = h * 0.1 + rand() * h * 0.8;
		const out = Math.abs(px - w / 2) / (w / 2) + Math.abs(py - h / 2) / (h / 2) > 0.9;
		const r = 0.7 + rand() * 1.6;
		const tone = rand();
		if (out) continue;
		g.circle(x + px, y + py, r).fill(tone < 0.55 ? 0x6e5235 : tone < 0.85 ? 0xe0c89a : 0x4a6b4a);
	}
}

/** The room round each picture on the bed's atlas, px, and how many pictures a row of it holds. */
const BED_PAD = 2;
const BED_SLOT_W = BED_W + 2 * BED_PAD;
const BED_SLOT_H = BED_H + 2 * BED_PAD;
const BED_ATLAS_COLUMNS = 8;

/** Every riverbed picture of a river on one texture (so a chunk of the bed is one mesh), each in
 *  a slot of its own with {@link BED_PAD} of clear room round it, row by row. */
function riverbedAtlas(
	app: Application,
	pictures: readonly { seed: number; sands: readonly string[] }[],
): { texture: Texture; layout: BedAtlasLayout; columns: number; w: number; h: number } {
	const columns = Math.max(1, Math.min(BED_ATLAS_COLUMNS, pictures.length));
	const w = columns * BED_SLOT_W;
	const h = Math.max(1, Math.ceil(pictures.length / columns)) * BED_SLOT_H;
	const g = new Graphics();
	pictures.forEach(({ seed, sands }, i) =>
		paintRiverbed(
			g,
			seed,
			sands,
			(i % columns) * BED_SLOT_W + BED_PAD,
			Math.floor(i / columns) * BED_SLOT_H + BED_PAD,
		),
	);
	const texture = app.renderer.generateTexture({
		target: g,
		resolution: 2,
		frame: new Rectangle(0, 0, w, h),
	});
	g.destroy();
	return {
		texture,
		layout: {
			slot: { u: BED_SLOT_W / w, v: BED_SLOT_H / h },
			pad: { u: BED_PAD / w, v: BED_PAD / h },
			size: { u: BED_W / w, v: BED_H / h },
		},
		columns,
		w,
		h,
	};
}

/** The old client's sea tile: a deep diamond with a lighter swell. */
function seaTexture(app: Application): Texture {
	return diamondTexture(app, (g) => {
		const w = 64;
		const h = 32;
		diamond(g).fill(0x0369a1);
		g.moveTo(w * 0.3, h * 0.45)
			.lineTo(w * 0.5, h * 0.4)
			.lineTo(w * 0.7, h * 0.45)
			.lineTo(w * 0.5, h * 0.5)
			.closePath()
			.fill(0x0284c7);
	});
}

/** The displacement map's side, px: it repeats every {@link NOISE_SIZE} px of the river's
 *  container (`bedRipple.ts` `RIPPLE_REPEAT`). */
const NOISE_SIZE = 256;

/** The old client's displacement map: 256 × 256 smooth noise, red and green the x and y push. */
function displacementTexture(): Texture {
	const size = NOISE_SIZE;
	const canvas = document.createElement('canvas');
	canvas.width = size;
	canvas.height = size;
	const ctx = canvas.getContext('2d');
	if (ctx) {
		const image = ctx.createImageData(size, size);
		for (let y = 0; y < size; y++)
			for (let x = 0; x < size; x++) {
				const i = (y * size + x) * 4;
				const u = (x / size) * Math.PI * 2;
				const v = (y / size) * Math.PI * 2;
				const r =
					(Math.sin(u * 2 + v * 1.3) + Math.sin(u * 4.7 + v * 2.1) + Math.sin(u * 1.1 + v * 3.3)) /
					3;
				const gv =
					(Math.cos(u * 1.7 + v * 2.5) +
						Math.cos(u * 3.1 + v * 1.5) +
						Math.cos(u * 2.3 + v * 4.7)) /
					3;
				image.data[i] = ((r + 1) * 0.5 * 255) | 0;
				image.data[i + 1] = ((gv + 1) * 0.5 * 255) | 0;
				image.data[i + 2] = 128;
				image.data[i + 3] = 255;
			}
		ctx.putImageData(image, 0, 0);
	}
	const texture = Texture.from(canvas);
	texture.source.style.addressMode = 'repeat';
	return texture;
}

/** A river drawn: its teardown, the pieces drawn with a Salmons texture by region, and whether
 *  everything it made is destroyed (the probe's). */
export type RiverArt = {
	teardown: () => void;
	regions: () => Record<string, number>;
	destroyed: () => boolean;
	/** How many pieces stand among the players now (the forest trees), and whether they
	 *  found the spawn layer they stand in (the probe's). */
	among: () => { drawn: number; layer: boolean };
	/** Move what stands on the water (the bridges' reflections, the upright pieces) over whatever
	 *  was added to the river's container since (what is under the surface: the bloodstains). */
	aboveWater: () => void;
};

/** How far past the view a piece is still drawn, px: a tree's height, so nothing pops in at the
 *  view's edge (the view is read a frame behind the camera). */
const CULL_PAD = TREE_W * 1.5;

/** A piece that stands among the players: made the first time it is in view, then kept. `index` is
 *  its place in the river's list of them, the order they join the players in. */
type Among = {
	make: () => Container;
	view?: Container;
	box: Box;
	z: number;
	at: { x: number; y: number };
	index: number;
};

/** A ground chunk's side, cells, and px. */
const CHUNK = 8;
const CHUNK_PX = CHUNK * CELL;
/** The grid the upright pieces' view box is rounded out to, px, and the one the pieces among the
 *  players are indexed on. */
const UPRIGHT_GRID = 256;
const AMONG_GRID = 256;
/** Ground pieces made a frame ahead of the view (the ring of chunks just past it), at most. */
const AHEAD_PER_FRAME = 1500;
/** A ground chunk whose box meets more cells of the {@link CHUNK_PX} grid than this is not indexed
 *  by cell but looked at on every move of the view. */
const WIDE_CELLS = 64;

/**
 * Ground tiles kept together: made at once (`make`, in the order they were laid), drawn in place
 * of loose tiles. `at` orders the chunks of a group: by generation, then row, then column.
 */
type Chunk = {
	view: Container;
	box: Box;
	make: (() => Container)[];
	built: boolean;
	at: readonly [number, number, number];
	/** Its group's container, and its place in the group's order. */
	home: Container;
	rank: number;
	/** A riverbed chunk's tiles, in their order: drawn as one mesh. */
	quads?: BedQuad[];
};
/**
 * A run of a ground layer's tiles drawn as a loose layer drew them: the tiles raised by one lift
 * (moved back by it on both axes, as one container), or a stretch of unraised ones between two such
 * containers. `placed` is the chunk each cell's last tile went into; `from` the first generation a
 * tile may take (past every run of tiles off the cell grid); `gens` one past the highest taken.
 */
type Group = {
	view: Container;
	lift: number;
	chunks: Map<number, Chunk>;
	placed: Map<number, Chunk>;
	from: number;
	gens: number;
	run?: Chunk;
};
const cellKey = (c: number, r: number) => (r + 32768) * 65536 + (c + 32768);
const chunkKey = (gen: number, ky: number, kx: number) =>
	(gen * 4096 + (ky + 2048)) * 4096 + (kx + 2048);
/** A cell and the cells whose tiles overlap its own (a tile's picture reaches into its four
 *  neighbours; a diagonal one meets it only along an edge, transparent but at a corner). */
const OVERLAPPING = [
	[0, 0],
	[-1, 0],
	[1, 0],
	[0, -1],
	[0, 1],
];
const byPlace = (a: Chunk, b: Chunk) => a.at[0] - b.at[0] || a.at[1] - b.at[1] || a.at[2] - b.at[2];
const emptyBox = (): Box => ({ x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
const grow = (box: Box, by: Box) => {
	box.x0 = Math.min(box.x0, by.x0);
	box.y0 = Math.min(box.y0, by.y0);
	box.x1 = Math.max(box.x1, by.x1);
	box.y1 = Math.max(box.y1, by.y1);
};
const copyBox = (to: Box, from: Box) => {
	to.x0 = from.x0;
	to.y0 = from.y0;
	to.x1 = from.x1;
	to.y1 = from.y1;
};
/** Two numbers the same as their printed forms are: equal, or both not a number. */
const same = (a: number, b: number) => a === b || (Number.isNaN(a) && Number.isNaN(b));

/**
 * The container the players' spawn layer draws its instances in: under the layer's own container
 * `<IsoWorld>` registers by its id (`worldDrawing.svelte.ts` `projectedLayer`, Salmons'
 * {@link SALMONS_FIELD_LAYER}), down `<LayoutNodeView>`'s wrappers (each a lone child placed by the
 * node, below ground depth) to the one whose children are the instances (zIndex in ground-depth
 * order, `isoDepthOrder`, from {@link ISO_DEPTH_SPREAD}) or that has none yet.
 */
export function spawnLayerOf(id: string): Container | undefined {
	let at = projectedLayer(id);
	while (at && at.children.length === 1) {
		const only = at.children[0];
		if (only.label === AMONG || only.zIndex >= ISO_DEPTH_SPREAD || hasDepth(only)) break;
		at = only;
	}
	return at;
}

const AMONG = 'salmons-art:among';

/**
 * What draws the riverbed's ripple (`bedRipple.ts`): made once the bed's pictures are on their
 * atlas (`layout`; `uvPerPx` the bed's px to the atlas's UVs, column by column), with the old
 * client's displacement map `noise`; none ⇒ the bed is drawn plain.
 */
export type RippleOf = (
	atlas: Texture,
	noise: Texture,
	layout: BedAtlasLayout,
	uvPerPx: readonly [number, number, number, number],
) => BedRipple | undefined;

/** A riverbed tile of a chunk: its cell's top-left corner, world px, and its picture's slot. */
type BedQuad = { x: number; y: number; slot: number };

/**
 * Draw `river` into `into` (at the projected origin of its world screen) with `art`, by
 * `projector` (the screen's); returns its teardown and its probes. `seed` keeps the trees, rocks
 * and bed the same on every device of a room. `ripple` draws the riverbed's ripple; none, the bed
 * is drawn still.
 */
export function mountSalmonsRiver(
	into: Container,
	app: Application,
	art: SalmonsTextures,
	river: SalmonsRiverDrawing,
	seed: number | string,
	projector: IsoProjector = ISO_PROJECTOR,
	zoneArt?: RiverZoneArt,
	ripple?: RippleOf,
): RiverArt {
	const { project, unproject } = projector;
	const flip = projector.ground.flip;
	const random = seededRandom(`salmons-art:${seed}`);
	const forestRandom = seededRandom(`salmons-forest:${seed}`);
	const made: Texture[] = [];
	const own = (texture: Texture) => (made.push(texture), texture);
	const biomes = river.biomes ?? ORIGINAL_BIOMES;
	const bedSets = new Map<string, number[]>();
	/** The riverbed's pictures, in the order of their slots on the bed's atlas. */
	const bedPictures: { seed: number; sands: readonly string[] }[] = [];
	/** A biome's riverbed pictures, one per sand, as slots of the atlas: one set per set of sands. */
	const bedsOf = (kind: SalmonsBiome) => {
		const key = kind.riverbed.join();
		let set = bedSets.get(key);
		if (!set) {
			set = kind.riverbed.map((_, i) => bedPictures.push({ seed: i, sands: kind.riverbed }) - 1);
			bedSets.set(key, set);
		}
		return set;
	};
	const sea = own(seaTexture(app));
	const noise = own(displacementTexture());
	const used = new Map<string, number>();
	const region = (name: string) => {
		used.set(name, (used.get(name) ?? 0) + 1);
		return art.region(name);
	};
	const stamps = zoneArt?.stamps ?? [];
	const byZone = new Map(stamps.map((s) => [s.zone, s]));
	const trees = zoneArt?.trees;
	const assets = stamps.length || trees ? zoneArt?.assets() : undefined;
	/** The rig pictures drawn: each moves on with the river's ticker while it is in view. */
	const rigs: ZoneRig[] = [];
	/** `source` drawn as a rig from `phase` of its animation; none for another kind, a rig not
	 *  loaded, or a river given no rig drawing. */
	const rigOf = (source: ZoneArtSource, phase: number) => {
		const rig = source.kind === 'rig' ? zoneArt?.rig?.(source, phase) : undefined;
		if (rig) rigs.push(rig);
		return rig;
	};
	/** A zone's stamp and what draws it, its loaded frames or its rig; none ⇒ the built-in piece. */
	const stampOf = (zone: string): Stamped | undefined => {
		const stamp = byZone.get(zone);
		if (!stamp) return undefined;
		const rig = rigOf(stamp.source, stamp.phase ?? 0);
		const frames = rig ? undefined : zoneFrames(stamp.source, assets);
		const own: Stamped | undefined = rig ? { stamp, rig } : frames && { stamp, frames };
		if (own) used.set(`zoneArt:${stamp.family}`, (used.get(`zoneArt:${stamp.family}`) ?? 0) + 1);
		return own;
	};
	const ticking: AnimatedSprite[] = [];
	const animate = (frames: Texture[], fps: number, frame = 0) => {
		const sprite = new AnimatedSprite({ textures: frames, autoUpdate: false });
		sprite.animationSpeed = fps / 60;
		sprite.gotoAndPlay(((Math.floor(frame) % frames.length) + frames.length) % frames.length);
		ticking.push(sprite);
		return sprite;
	};
	const clip = (prefix: string, fps: number, frame = 0) =>
		animate(
			[0, 1, 2, 3].map((i) => region(`${prefix}_${i}`)),
			fps,
			frame,
		);
	/** A stamp's picture: a sprite of a sheet's frame, a clip's frames played on the ticker. */
	const pictureOf = ({ textures, fps }: ZoneFrames, frame = 0): Sprite =>
		textures.length > 1 ? animate(textures, fps, frame) : new Sprite(textures[0]);
	/** A sprite as an upright piece centred on its place, its texture's size. */
	const centred = (sprite: Sprite): Piece => {
		sprite.anchor.set(0.5);
		return { view: sprite, w: sprite.texture.width, h: sprite.texture.height };
	};
	/** A stamp's picture as an upright piece centred on its place: its frames' sprite (a clip's
	 *  starting at `frame`), or its rig, measured as the rig's box. */
	const pieceOf = (own: Stamped, frame = 0): Piece =>
		own.rig
			? { view: own.rig.view, w: own.rig.w, h: own.rig.h }
			: centred(pictureOf(own.frames, frame));
	const treeFrames = new Map<ZoneArtSource, ZoneFrames | undefined>();
	const treePictures = trees ? [trees.source, ...(trees.variants ?? [])] : [];
	/** The trees' picture the tree of `variant` on cell (c, r) draws, its frames loaded; none ⇒
	 *  `tree_N`. Authored biomes pick it by the variant, else the seed and the cell do. */
	const treeArtOf = (c: number, r: number, variant: number) => {
		if (!trees) return undefined;
		const source = river.biomes
			? treePictures[variant % treePictures.length]
			: sceneryArtSourceFor(trees, c, r, seed);
		if (!treeFrames.has(source)) treeFrames.set(source, zoneFrames(source, assets));
		const frames = treeFrames.get(source);
		return frames && { frames, scale: trees.scale ?? 1 };
	};

	const cols = Math.ceil(river.world.w / CELL);
	const rows = Math.ceil(river.world.h / CELL);
	const seaRow = Math.floor(river.sea.y / CELL);
	const sourceRows = river.grid?.sourceRows ?? Math.round((river.source.y + river.source.h) / CELL);
	const gyMin = river.grid?.gyMin ?? 0;
	const wetCell = (c: number, r: number): Wet | undefined =>
		c < 0 || c >= cols || r < 0
			? r * CELL >= river.sea.y
				? 'sea'
				: undefined
			: wetAt(river, (c + 0.5) * CELL, (r + 0.5) * CELL);
	/** A row's water, cells (`lo` to `hi`): its band's, the source's for the rows above the river. */
	const spanOf = (r: number) => {
		const y = (r + 0.5) * CELL;
		const band =
			river.bands.find((b) => y >= b.y && y < b.y + b.h) ??
			(y < (river.bands[0]?.y ?? 0) ? river.bands[0] : river.bands[river.bands.length - 1]);
		return band
			? { lo: Math.round(band.left / CELL), hi: Math.round(band.right / CELL) - 1 }
			: { lo: 0, hi: cols - 1 };
	};
	/** How many cells of beach a row has past its water (the old client's `isBankAt`): 0 but in the
	 *  last 80 columns of a river on the original's grid (`engine-mechanics` `salmonsBeachAt`). */
	const riverRows = seaRow - sourceRows;
	const beachOf = (r: number) => (river.grid ? salmonsBeachAt(r - sourceRows, riverRows) : 0);

	// An autotile's art names its sides by the screen (`n` its up-right edge, `e` down-right, `s`
	// down-left, `w` up-left, as the old client drew them): each world neighbour is read on the side
	// the projector draws it.
	const sides = [
		[0, -1],
		[1, 0],
		[0, 1],
		[-1, 0],
	].map(([dc, dr]) => {
		const at = project(dc, dr);
		const side = at.x > 0 ? (at.y < 0 ? 0 : 1) : at.y > 0 ? 2 : 3;
		return { dc, dr, side };
	});
	const compass = (same: (dc: number, dr: number) => boolean) => {
		const by = [false, false, false, false];
		for (const { dc, dr, side } of sides) by[side] = same(dc, dr);
		return compassTile(by[0], by[1], by[2], by[3]);
	};

	/** The biome a row of the world is drawn by: its river column's (`gx` is the row less the rows
	 *  above the source). */
	const kindOf = (r: number) => biomeAt(biomes, r - sourceRows);
	const deepest = Math.max(...biomes.kinds.map(forestTo));
	const elevation = riverElevation(river.waterfalls);
	const floor = new Graphics();
	const out = SEA_MARGIN + FOREST_CAP + deepest;
	const corners = [
		project(-out * CELL, -out * CELL),
		project(river.world.w + out * CELL, river.world.h + out * CELL),
		project(river.world.w + out * CELL, -out * CELL),
		project(-out * CELL, river.world.h + out * CELL),
	];
	const fx0 = Math.min(...corners.map((p) => p.x));
	const fy0 = Math.min(...corners.map((p) => p.y)) - elevation.total;
	floor
		.rect(
			fx0,
			fy0,
			Math.max(...corners.map((p) => p.x)) - fx0,
			Math.max(...corners.map((p) => p.y)) - fy0,
		)
		.fill(colour(kindOf(0).forestFloor));

	// The ground: drawn flat (`flat`, the plane turned 45° and squashed by `turn`), the riverbed
	// apart in `rippled`, its chunks' meshes drawn by the ripple's program (none is drawn over it).
	const turn = new Container();
	turn.scale.set(1, 0.5);
	turn.isRenderGroup = true;
	turn.label = 'salmons-river:ground';
	const flatPlane = () => {
		const plane = new Container();
		plane.rotation = projector.ground.rotation;
		plane.scale.set(flip * Math.SQRT2, Math.SQRT2);
		return plane;
	};
	const flat = flatPlane();
	const rippled = new Container();
	const bedPlane = flatPlane();
	const overBed = flatPlane();
	rippled.addChild(bedPlane);
	turn.addChild(flat, rippled, overBed);
	const bed = new Container();
	bedPlane.addChild(bed);
	const seaLayer = new Container();
	const tint = new Container();
	const grass = new Container();
	const sand = new Container();
	// An authored river's floor, biome by biome, under everything else on the ground.
	const floors = river.biomes ? new Container() : undefined;
	if (floors) flat.addChild(floors);
	overBed.addChild(seaLayer, tint, grass, sand);
	const cliffs = new Container();
	const reflections = new Container();
	const upright = new Container();
	// Where the displacement map is, px in `into`: it moves on with the ticker (`tick`).
	const displacement = { x: 0, y: 0 };
	const roots = [floor, cliffs, turn, reflections, upright];
	into.addChild(...roots);

	const uprightCulled: Culled[] = [];
	const among: Among[] = [];
	const cellBox = (c: number, r: number): Box => ({
		x0: c * CELL,
		y0: r * CELL,
		x1: (c + 1) * CELL,
		y1: (r + 1) * CELL,
	});
	/** The authored floor's raised parts, by lift: a container moved back by it on both axes. */
	const raised = new Map<number, Container>();
	const liftedIn = (layer: Container, lift: number) => {
		if (!lift) return layer;
		let part = raised.get(lift);
		if (!part) {
			part = new Container();
			part.position.set(-lift, -lift);
			layer.addChild(part);
			raised.set(lift, part);
		}
		return part;
	};
	/** Each ground layer's groups, in its order, and its raised ones by lift. */
	const groups = new Map<Container, { byLift: Map<number, Group>; last?: Group }>();
	const allGroups: Group[] = [];
	const chunks: Chunk[] = [];
	const newGroup = (layer: Container, lift: number): Group => {
		const group: Group = {
			view: new Container(),
			lift,
			chunks: new Map(),
			placed: new Map(),
			from: 0,
			gens: 0,
		};
		if (lift) group.view.position.set(-lift, -lift);
		layer.addChild(group.view);
		allGroups.push(group);
		return group;
	};
	/** The group a tile raised by `lift` is laid in: as a loose tile was laid in the layer itself, or
	 *  in the layer's container for that lift (made on its first tile, where the layer then ends). */
	const groupOf = (layer: Container, lift: number): Group => {
		let own = groups.get(layer);
		if (!own) groups.set(layer, (own = { byLift: new Map() }));
		if (lift) {
			let group = own.byLift.get(lift);
			if (!group) {
				group = own.last = newGroup(layer, lift);
				own.byLift.set(lift, group);
			}
			return group;
		}
		if (own.last?.lift !== 0) own.last = newGroup(layer, 0);
		return own.last;
	};
	const chunkAt = (group: Group, gen: number, ky: number, kx: number): Chunk => {
		const key = chunkKey(gen, ky, kx);
		let chunk = group.chunks.get(key);
		if (!chunk) {
			chunk = {
				view: new Container(),
				box: emptyBox(),
				make: [],
				built: false,
				at: [gen, ky, kx],
				home: group.view,
				rank: 0,
			};
			group.chunks.set(key, chunk);
			chunks.push(chunk);
			group.gens = Math.max(group.gens, gen + 1);
		}
		return chunk;
	};
	/**
	 * The chunk a tile on cell (c, r) is laid in, so that it is drawn after every tile laid before it
	 * that it overlaps (the same cell's, its four neighbours'): its own chunk of the first
	 * generation that comes after each of theirs. Laid row by row, every tile is of generation 0.
	 * A tile off the cell grid (a patch of sand cut to its own size) is laid in a run of its own
	 * after everything laid before it, as is every grid tile after that.
	 */
	const chunkFor = (group: Group, cell: { c: number; r: number } | undefined): Chunk => {
		if (!cell) {
			if (!group.run || group.run.at[0] !== group.gens - 1)
				group.run = chunkAt(group, Math.max(group.gens, group.from), 0, 0);
			group.from = group.run.at[0] + 1;
			return group.run;
		}
		const { c, r } = cell;
		const kx = Math.floor(c / CHUNK);
		const ky = Math.floor(r / CHUNK);
		let gen = group.from;
		for (const [dc, dr] of OVERLAPPING) {
			const under = group.placed.get(cellKey(c + dc, r + dr));
			if (!under) continue;
			const [g, uy, ux] = under.at;
			gen = Math.max(gen, g + (uy > ky || (uy === ky && ux > kx) ? 1 : 0));
		}
		const chunk = chunkAt(group, gen, ky, kx);
		group.placed.set(cellKey(c, r), chunk);
		return chunk;
	};
	/** Lay a ground tile, made by `make` once its chunk nears the view; `cell` its cell, if it is
	 *  one cell of the grid. */
	const onGround = (
		layer: Container,
		make: (() => Container) | BedQuad,
		box: Box,
		cell?: { c: number; r: number },
	) => {
		const lift = elevation.at(box.y0);
		const chunk = chunkFor(groupOf(layer, lift), cell);
		const lifted = { x0: box.x0 - lift, y0: box.y0 - lift, x1: box.x1 - lift, y1: box.y1 - lift };
		if (typeof make === 'function') chunk.make.push(make);
		else (chunk.quads ??= []).push(make);
		grow(chunk.box, lifted);
	};
	const tile = (layer: Container, texture: Texture, c: number, r: number, tinted = UNTINTED) => {
		const box = cellBox(c, r);
		onGround(
			layer,
			() => {
				const view = groundTile(texture, box.x0, box.y0, CELL, CELL, flip);
				if (tinted !== UNTINTED) view.tint = colour(tinted);
				return view;
			},
			box,
			{ c, r },
		);
	};
	// An authored river's floor, biome by biome: a strip of each stretch's floor across the world
	// and the forest's reach past it, cut at each waterfall's line and raised with the ground.
	if (floors) {
		const first = -FOREST_CAP - sourceRows;
		const last = rows + SEA_MARGIN + FOREST_CAP - sourceRows;
		const stretches = biomeStretches(biomes, first, last);
		const lines = elevation.steps.map((s) => s.line);
		stretches.forEach(({ from, to, kind }, i) => {
			const y0 = i === 0 ? -out * CELL : (from + sourceRows) * CELL;
			const y1 = i === stretches.length - 1 ? river.world.h + out * CELL : (to + sourceRows) * CELL;
			const cuts = [y0, ...lines.filter((l) => l > y0 && l < y1).sort((a, b) => a - b), y1];
			for (let k = 1; k < cuts.length; k++) {
				const strip = new Graphics()
					.rect(-out * CELL, cuts[k - 1], river.world.w + 2 * out * CELL, cuts[k] - cuts[k - 1])
					.fill(colour(kind.forestFloor));
				liftedIn(floors, elevation.at(cuts[k - 1])).addChild(strip);
			}
		});
	}
	/** A world point's projected place, raised with the ground under it. */
	const placed = (x: number, y: number) => {
		const at = project(x, y);
		return { x: at.x, y: at.y - elevation.at(y) };
	};
	/** The old client's z of a piece at world (x, y), `offset` old px over its screen y. */
	const zOf = (x: number, y: number, offset: number) => isoDepth(x, y) + offset * DEPTH_PER_OLD_PX;
	const bedTile = (c: number, r: number) => {
		const beds = bedsOf(kindOf(r));
		const slot = beds[((Math.imul(c, 73856093) ^ Math.imul(r, 19349663)) >>> 0) % beds.length];
		onGround(bed, { x: c * CELL, y: r * CELL, slot }, cellBox(c, r), { c, r });
	};
	const tintTile = (c: number, r: number, color: number) =>
		onGround(
			tint,
			() => {
				const square = new Sprite(Texture.WHITE);
				square.position.set(c * CELL, r * CELL);
				square.width = CELL;
				square.height = CELL;
				square.tint = color;
				square.alpha = TINT_ALPHA;
				return square;
			},
			cellBox(c, r),
			{ c, r },
		);
	const water = (c: number, r: number, wet: Wet) => {
		if (wet === 'sea') return tile(seaLayer, sea, c, r);
		bedTile(c, r);
		tintTile(c, r, tintOf(wet));
	};
	/** One of a biome's trees, by a draw of `rng` (of two, below a half the first). */
	const treeOf = (r: number, rng: () => number) => {
		const { trees } = kindOf(r);
		return trees[Math.floor(rng() * trees.length)];
	};
	const treeSprite = (c: number, r: number, variant: number) => {
		const own = treeArtOf(c, r, variant);
		if (own) used.set(TREE_ART, (used.get(TREE_ART) ?? 0) + 1);
		const texture = own ? own.frames.textures[0] : region(`tree_${variant}`);
		// A clip's neighbouring trees start on different frames.
		const sprite = own ? pictureOf(own.frames, c * 3 + r * 5) : new Sprite(texture);
		const at = project((c + 0.5) * CELL, (r + 0.5) * CELL);
		sprite.anchor.set(0.5, 1);
		sprite.scale.set((TREE_W * (own?.scale ?? 1)) / texture.width);
		sprite.position.set(at.x, at.y + CELL / 4 - elevation.at(r * CELL));
		return sprite;
	};
	const scatteredTree = (c: number, r: number, variant: number) => {
		const sprite = treeSprite(c, r, variant);
		sprite.zIndex = zOf((c + 0.5) * CELL, (r + 0.5) * CELL, Z.tree);
		standUp(sprite, boxOf(sprite));
	};
	/** A tree among the players at its foot, a player's depth plus one (the forest's and a level's
	 *  riverside tree's: its trunk is solid, so a player stays on the side it came from). `raised`:
	 *  at the depth of its foot as the ground raises it (back its lift on both axes, as a player
	 *  standing there is drawn), so it sorts against a player upstream of a waterfall too. */
	const amongTree = (c: number, r: number, variant: number, raised = false) => {
		const x = (c + 0.5) * CELL;
		const y = (r + 0.5) * CELL;
		const at = project(x, y);
		const lift = elevation.at(r * CELL);
		const own = treeArtOf(c, r, variant);
		const w = TREE_W * (own?.scale ?? 1);
		const texture = own?.frames.textures[0];
		const h = texture ? (w * texture.height) / texture.width : TREE_W * 1.5;
		const half = w / 2;
		among.push({
			make: () => treeSprite(c, r, variant),
			box: {
				x0: at.x - half,
				y0: at.y + CELL / 4 - lift - h,
				x1: at.x + half,
				y1: at.y + CELL / 4 - lift,
			},
			z: raised ? amongZ(x - lift, y - lift, Z.forest) : amongZ(x, y, Z.forest),
			at: { x: at.x, y: at.y + CELL / 4 - lift },
			index: among.length,
		});
	};
	/** A forest tree: in front of a player at its depth, so it stands among the players. */
	const forestTree = (c: number, r: number) => amongTree(c, r, treeOf(r, forestRandom));
	/** A piece among the players drawn in ground-depth order (`isoDepthOrder`): over every player
	 *  whose depth is less than its old z (`offset`) less a player's. */
	const amongZ = (x: number, y: number, offset: number) =>
		(Math.floor(isoDepth(x, y)) + Math.ceil((offset - Z.player) * DEPTH_PER_OLD_PX)) *
		ISO_DEPTH_SPREAD;

	// The original's levels (on its grid) are walled by the meander-following forest; P10.16's band
	// river keeps its grass world, a forest of EDGE_FOREST cells round it.
	const walled = !!river.grid;
	/** How a dry cell of row `r` is drawn: by how far it is from the water (`out`, cells). */
	const dryKind = (c: number, r: number, lo: number, hi: number, beach: number) => {
		if (!walled)
			return c >= 0 && c < cols
				? 'grass'
				: c >= -EDGE_FOREST && c < cols + EDGE_FOREST
					? 'forest'
					: 'floor';
		const kind = kindOf(r);
		const out = c < lo ? lo - c : c > hi ? c - hi : 0;
		if (out > kind.grass) return out <= forestTo(kind) ? 'forest' : 'floor';
		if (beach && out <= beach) return 'beach';
		return out <= kind.grass ? 'grass' : 'floor';
	};
	for (let r = 0; r < seaRow; r++) {
		const { lo, hi } = spanOf(r);
		const beach = beachOf(r);
		const biome = kindOf(r);
		const from = walled ? lo - forestTo(biome) : -EDGE_FOREST;
		const to = walled ? hi + forestTo(biome) : cols - 1 + EDGE_FOREST;
		for (let c = from; c <= to; c++) {
			const wet = wetCell(c, r);
			if (wet) {
				water(c, r, wet);
				continue;
			}
			const kind = dryKind(c, r, lo, hi, beach);
			if (kind === 'forest') forestTree(c, r);
			if (kind !== 'grass' && kind !== 'beach') continue;
			const dry = (dc: number, dr: number) => !wetCell(c + dc, r + dr);
			const near = wetCell(c, r - 1) ?? wetCell(c + 1, r) ?? wetCell(c, r + 1) ?? wetCell(c - 1, r);
			if (kind === 'beach') {
				// A beach: the riverbed and the tint under a sand tile, as the old client's.
				water(c, r, near === 'sea' ? 'sea' : (near ?? 'water'));
				tile(sand, region(`sand_${compass(dry)}`), c, r);
				continue;
			}
			// Under the shore's cut-out water: the water it meets.
			if (near) water(c, r, near);
			tile(grass, region(`grass_${compass(dry)}`), c, r, biome.grassTint);
			// A level that grows its own trees draws them below; its art still makes these draws, so
			// every piece after them (the rocks) is the same.
			if (random() < biome.treeChance) {
				const variant = treeOf(r, random);
				if (!river.trees) scatteredTree(c, r, variant);
			}
		}
	}
	for (const tree of river.trees ?? [])
		amongTree(Math.round(tree.x / CELL), Math.round(tree.y / CELL), tree.variant, true);
	for (let r = seaRow; r < rows + SEA_MARGIN; r++)
		for (let c = -SEA_MARGIN; c < cols + SEA_MARGIN; c++) tile(seaLayer, sea, c, r);
	// The forest's end caps: past the source, and (walled) past the sea's margin.
	const top = spanOf(0);
	const cap = walled ? FOREST_CAP : EDGE_FOREST;
	for (let r = -cap; r < 0; r++) {
		const reach = forestTo(kindOf(r));
		for (
			let c = walled ? top.lo - reach : -EDGE_FOREST;
			c <= (walled ? top.hi + reach : cols - 1 + EDGE_FOREST);
			c++
		)
			forestTree(c, r);
	}
	if (walled)
		for (let r = rows + SEA_MARGIN; r < rows + SEA_MARGIN + FOREST_CAP; r++)
			for (let c = -SEA_MARGIN; c < cols + SEA_MARGIN; c++) forestTree(c, r);

	// Sand on the cell grid (the original's islands, one rect per run of a row) is tiled against its
	// neighbouring cells, so an island reads as one; any other sandbank is tiled as its own patch.
	const onGrid = !!river.grid;
	const sandCells = new Set<string>();
	for (const bank of river.sandbanks ?? [])
		if (onGrid)
			for (let y = bank.y; y < bank.y + bank.h; y += CELL)
				for (let x = bank.x; x < bank.x + bank.w; x += CELL) sandCells.add(`${x},${y}`);
	const sandAt = (x: number, y: number) => sandCells.has(`${x},${y}`);
	for (const cell of sandCells) {
		const [x, y] = cell.split(',').map(Number);
		const texture = region(`sand_${compass((dc, dr) => sandAt(x + dc * CELL, y + dr * CELL))}`);
		const c = x / CELL;
		const r = y / CELL;
		onGround(
			sand,
			() => groundTile(texture, x, y, CELL, CELL, flip),
			{ x0: x, y0: y, x1: x + CELL, y1: y + CELL },
			Number.isInteger(c) && Number.isInteger(r) ? { c, r } : undefined,
		);
	}
	for (const bank of river.sandbanks ?? []) {
		if (onGrid) continue;
		const across = Math.max(1, Math.round(bank.w / CELL));
		const down = Math.max(1, Math.round(bank.h / CELL));
		const w = bank.w / across;
		const h = bank.h / down;
		for (let j = 0; j < down; j++)
			for (let i = 0; i < across; i++) {
				const name = `sand_${compass((di, dj) => i + di >= 0 && i + di < across && j + dj >= 0 && j + dj < down)}`;
				const texture = region(name);
				const x = bank.x + i * w;
				const y = bank.y + j * h;
				onGround(sand, () => groundTile(texture, x, y, w, h, flip), {
					x0: x,
					y0: y,
					x1: x + w,
					y1: y + h,
				});
			}
	}

	function standUp(view: Container, box: Box) {
		upright.addChild(view);
		uprightCulled.push({ view, box });
	}
	function boxOf(view: Container): Box {
		const b = view.getLocalBounds();
		const sx = view.scale.x;
		const sy = view.scale.y;
		const xs = [view.x + b.minX * sx, view.x + b.maxX * sx];
		const ys = [view.y + b.minY * sy, view.y + b.maxY * sy];
		return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
	}

	// A waterfall's cliff and face stand on its line as the old client's (`SKEW_Y = −atan(1/2)`):
	// from the line's left end on screen, a local px one screen px along the line.
	const ALONG = Math.sqrt(5) / 2;
	const along = (x0: number, x1: number, line: number, top: number) => {
		const at = project(projector.mirrored ? x1 : x0, line);
		const view = new Container();
		const slope = projector.mirrored ? -1 : 1;
		view.setFromMatrix(new Matrix(1 / ALONG, slope / (2 * ALONG), 0, 1, at.x, at.y - top));
		return { view, length: (x1 - x0) * ALONG };
	};
	const alongBox = (x0: number, x1: number, line: number, top: number, h: number): Box => {
		const a = project(x0, line);
		const b = project(x1, line);
		return {
			x0: Math.min(a.x, b.x),
			y0: Math.min(a.y, b.y) - top,
			x1: Math.max(a.x, b.x),
			y1: Math.max(a.y, b.y) - top + h,
		};
	};
	const behind = (view: Container, box: Box) => {
		cliffs.addChild(view);
		uprightCulled.push({ view, box });
	};
	const faces: TilingSprite[] = [];
	(river.waterfalls ?? []).forEach((fall) => {
		const line = fall.y + fall.h / 2;
		const step = elevation.steps.find((s) => s.line === line);
		if (!step) return;
		const r = Math.round(line / CELL);
		const { lo, hi } = spanOf(r);
		const x0 = lo * CELL;
		const x1 = (hi + 1) * CELL;
		// The cliff: the face and the forest's reach each side (17 cells), one texture high.
		const reach = forestTo(kindOf(r));
		const c0 = x0 - (reach + 0.5) * CELL;
		const c1 = x1 + (reach + 0.5) * CELL;
		const cliff = along(c0, c1, line, step.top);
		const rock = new TilingSprite({ texture: art.cliff, width: cliff.length, height: step.cliff });
		rock.tileScale.set(step.cliff / art.cliff.height);
		cliff.view.addChild(rock);
		used.set('cliff', (used.get('cliff') ?? 0) + 1);
		behind(cliff.view, alongBox(c0, c1, line, step.top, step.cliff));

		// The falling water: one cell past each end of the water, two layers at the texture's size.
		const f0 = x0 - CELL / 2;
		const f1 = x1 + CELL / 2;
		const face = along(f0, f1, line, step.top);
		const sheet = new TilingSprite({ texture: art.face, width: face.length, height: step.cliff });
		sheet.tileScale.set(K);
		sheet.alpha = 0.9;
		const mirrored = new TilingSprite({
			texture: art.face,
			width: face.length,
			height: step.cliff,
		});
		mirrored.tileScale.set(-K, K);
		mirrored.tilePosition.x = art.face.width / 2;
		mirrored.alpha = 0.45;
		face.view.addChild(sheet, mirrored);
		behind(face.view, alongBox(f0, f1, line, step.top, step.cliff));
		faces.push(sheet, mirrored);
		used.set('waterfall_face', (used.get('waterfall_face') ?? 0) + 2);

		const gx = r - sourceRows;
		// The lips and the splashes, per cell as the old client's: a lip's frame by the cell, three
		// splashes at hashed offsets (two more past the up-river end on screen's right).
		const splashAt = (c: number, p: number, phase: number) => {
			const gy = c + gyMin;
			const h = ((gx * 73856093) ^ (gy * 19349663) ^ (p * 83492791)) >>> 0;
			const rx = ((h & 0xff) / 255 - 0.5) * 36 * K;
			const ry = (((h >> 8) & 0xff) / 255 - 0.5) * 16 * K;
			const x = (c + 0.5) * CELL;
			const splash = clip('waterfall_splash', SPLASH_FPS, (phase + p * 1.3) % 4);
			const foot = placed(x, fall.y + fall.h);
			splash.anchor.set(0.5);
			splash.scale.set(
				(-flip * SPLASH.w * K) / splash.texture.width,
				(SPLASH.h * K) / splash.texture.height,
			);
			splash.position.set(foot.x + rx, foot.y + ry);
			splash.zIndex = zOf(x, line, Z.splash + p);
			standUp(splash, boxOf(splash));
		};
		const phaseOf = (c: number) => (((gx - (c + gyMin)) % 4) + 4) % 4;
		for (let c = lo; c <= hi; c++) {
			const x = (c + 0.5) * CELL;
			const phase = phaseOf(c);
			const lip = clip('waterfall_lip', LIP_FPS, phase);
			const at = placed(x, fall.y);
			lip.anchor.set(0.5, 1);
			lip.scale.set((-flip * LIP.w * K) / lip.texture.width, (LIP.h * K) / lip.texture.height);
			lip.position.set(at.x, at.y + (LIP.h * K) / 2);
			lip.zIndex = zOf(x, line, Z.lip);
			standUp(lip, boxOf(lip));
			for (let p = 0; p < SPLASHES; p++) splashAt(c, p, phase);
		}
		const cap = projector.mirrored ? lo - 1 : hi + 1;
		for (let p = 0; p < 2; p++) splashAt(cap, p, phaseOf(cap));
	});

	// A whirlpool, a rock or another stamp drawn with a rig is the built-in piece's place and size
	// (or the zone's), the rig's box standing for the picture's.
	river.whirlpools.forEach((pool, i) => {
		const own = stampOf(`whirlpool${i}`);
		const { view, w } = own ? pieceOf(own, i) : centred(clip('whirlpool', WHIRLPOOL_FPS, i));
		const at = placed(pool.x, pool.y);
		const width = ((WHIRLPOOL_W * pool.r) / 90) * (own?.stamp.scale ?? 1);
		const scale = width / w;
		view.scale.set(scale * (pool.spin === -1 ? -1 : 1), scale * 0.5);
		view.position.set(at.x, at.y);
		view.zIndex = zOf(pool.x, pool.y, Z.whirlpool);
		standUp(view, boxOf(view));
	});

	(river.rocks ?? []).forEach((rock, i) => {
		// Both of a rock's seeded choices are drawn whatever draws it, so every piece after it is
		// the same with or without zone art.
		const variant = Math.floor(random() * 9);
		const flipped = random() < 0.5;
		const own = stampOf(`rock${i}`);
		const { view, w } = own ? pieceOf(own) : centred(new Sprite(region(`rock_${variant}`)));
		const x = rock.x + rock.w / 2;
		const y = rock.y + rock.h / 2;
		const at = placed(x, y);
		const scale = (ROCK_W * K * (own?.stamp.scale ?? 1)) / w;
		view.scale.set(flipped ? -scale : scale, scale);
		view.position.set(at.x, at.y);
		view.zIndex = zOf(x, y, Z.rock);
		standUp(view, boxOf(view));
	});

	// Every other stamp, upright on its zone's centre, fitted inside the zone's box.
	for (const { zone, family } of stamps) {
		if (REPLACED_FAMILIES.includes(family) || UNSTAMPED_FAMILIES.includes(family)) continue;
		const own = stampOf(zone);
		if (!own) continue;
		const { stamp } = own;
		const { view, w, h } = pieceOf(own);
		const x = stamp.x + stamp.w / 2;
		const y = stamp.y + stamp.h / 2;
		const at = placed(x, y);
		view.scale.set(Math.min(stamp.w / w, stamp.h / h));
		view.position.set(at.x, at.y);
		view.zIndex = zOf(x, y, Z.rock);
		standUp(view, boxOf(view));
	}

	// The bridges: the `water` and `behind` pieces of the props the arcade runtime published for
	// the field's layer (`arcadeProps.svelte.ts`; the seed `bridgeProp`, placed by
	// `propPlacement.ts`), drawn in the river's own layers. Their `sorted` pieces (the deck cells)
	// stand among the players, drawn by `<SpawnProps>`.
	// A piece's painted art (a sprite's region, a clip) is drawn as a zone's picture is.
	const propPictures = (source: ZoneArtSource) => {
		const frames = zoneFrames(source, zoneArt?.assets());
		return frames ? pictureOf(frames) : undefined;
	};
	const swaying: DrawnPropNode[] = [];
	for (const piece of spawnPropsOf(SALMONS_FIELD_LAYER)) {
		if (piece.band !== 'water' && piece.band !== 'behind') continue;
		for (const node of drawPropPiece(piece, project, propPictures)) {
			if (piece.band === 'water') {
				reflections.addChild(node.view);
				uprightCulled.push({ view: node.view, box: boxOf(node.view) });
				if (node.play) swaying.push(node);
			} else {
				node.view.zIndex = (piece as { zIndex?: number }).zIndex ?? 0;
				standUp(node.view, boxOf(node.view));
			}
		}
	}

	// Sorted once by the old client's z; nothing in it moves (a zIndex turns sorting on per frame).
	upright.sortChildren();
	upright.sortableChildren = false;

	// Each group's chunks in their order: a chunk joins its group's container the first time it is
	// shown, in its place among the ones already there.
	for (const group of allGroups)
		[...group.chunks.values()].sort(byPlace).forEach((chunk, i) => (chunk.rank = i));
	const chunkOf = new Map(chunks.map((chunk) => [chunk.view, chunk]));

	// The riverbed's pictures on one atlas; its ripple, drawn by the bed's own program, with it.
	const atlas = riverbedAtlas(app, bedPictures);
	own(atlas.texture);
	// A tile's picture is its cell turned back by the ground's turn, as `groundTile` draws it: a
	// corner (s, t) of the picture (0 to 1) at its cell's middle plus R(θ)·(w·(s − ½), h·(t − ½)).
	const TILE_TURN = -Math.PI / 4;
	const cos = Math.cos(TILE_TURN);
	const sin = Math.sin(TILE_TURN);
	const tileW = flip * Math.SQRT2 * CELL;
	const tileH = Math.SQRT2 * CELL;
	const { slot: slotUv, pad: padUv, size: sizeUv } = atlas.layout;
	// So the bed's px are turned to the atlas's UVs by diag(size / w, size / h) · R(−θ), column by
	// column.
	const uvPerPx = [
		(sizeUv.u / tileW) * cos,
		(-sizeUv.v / tileH) * sin,
		(sizeUv.u / tileW) * sin,
		(sizeUv.v / tileH) * cos,
	] as const;
	const ripples = ripple?.(atlas.texture, noise, atlas.layout, uvPerPx);
	ripples?.move(displacement.x, displacement.y);
	const geometries: MeshGeometry[] = [];
	const CORNERS = [
		[0, 0],
		[1, 0],
		[1, 1],
		[0, 1],
	] as const;
	/**
	 * A riverbed chunk's tiles as one mesh, in their order, each its picture's slot on the atlas
	 * where `groundTile` put the picture. Each corner carries its place in `into` (`aInto`), where
	 * the displacement map is read, less whole repeats of the map, so the program reads it with
	 * small numbers.
	 */
	const bedMesh = (quads: readonly BedQuad[], home: Container): Mesh<MeshGeometry, Shader> => {
		for (const node of [turn, rippled, bedPlane, bed, home]) node.updateLocalTransform();
		const toInto = new Matrix()
			.append(turn.localTransform)
			.append(rippled.localTransform)
			.append(bedPlane.localTransform)
			.append(bed.localTransform)
			.append(home.localTransform);
		const n = quads.length;
		const positions = new Float32Array(n * 8);
		const uvs = new Float32Array(n * 8);
		const at = new Float32Array(n * 8);
		const indices = new Uint32Array(n * 6);
		quads.forEach(({ x, y, slot }, q) => {
			const cx = x + CELL / 2;
			const cy = y + CELL / 2;
			const u0 = (slot % atlas.columns) * slotUv.u + padUv.u;
			const v0 = Math.floor(slot / atlas.columns) * slotUv.v + padUv.v;
			CORNERS.forEach(([s, t], k) => {
				const lx = tileW * (s - 0.5);
				const ly = tileH * (t - 0.5);
				const px = cx + cos * lx - sin * ly;
				const py = cy + sin * lx + cos * ly;
				const i = (q * 4 + k) * 2;
				positions[i] = px;
				positions[i + 1] = py;
				uvs[i] = u0 + s * sizeUv.u;
				uvs[i + 1] = v0 + t * sizeUv.v;
				at[i] = toInto.a * px + toInto.c * py + toInto.tx;
				at[i + 1] = toInto.b * px + toInto.d * py + toInto.ty;
			});
			const o = q * 4;
			indices.set([o, o + 1, o + 2, o, o + 2, o + 3], q * 6);
		});
		const wx = Math.floor(at[0] / NOISE_SIZE) * NOISE_SIZE;
		const wy = Math.floor(at[1] / NOISE_SIZE) * NOISE_SIZE;
		for (let i = 0; i < at.length; i += 2) {
			at[i] -= wx;
			at[i + 1] -= wy;
		}
		const geometry = new MeshGeometry({ positions, uvs, indices });
		// Drawn plain (no ripple), it is batched with the ground as the tiles were.
		geometry.batchMode = 'batch';
		geometry.addAttribute('aInto', { buffer: at, format: 'float32x2' });
		geometries.push(geometry);
		return new Mesh<MeshGeometry, Shader>({
			geometry,
			texture: atlas.texture,
			...(ripples ? { shader: ripples.shader } : {}),
		});
	};
	const build = (chunk: Chunk) => {
		if (chunk.quads) chunk.view.addChild(bedMesh(chunk.quads, chunk.home));
		if (chunk.make.length) chunk.view.addChild(...chunk.make.map((make) => make()));
		chunk.make = [];
		chunk.quads = undefined;
		chunk.built = true;
	};
	const attach = (chunk: Chunk) => {
		if (chunk.view.parent === chunk.home) return;
		const at = chunk.home.children.findIndex(
			(child) => (chunkOf.get(child)?.rank ?? 0) > chunk.rank,
		);
		if (at < 0) chunk.home.addChild(chunk.view);
		else chunk.home.addChildAt(chunk.view, at);
	};
	const ahead: Chunk[] = [];
	/**
	 * The chunks by the cells of a {@link CHUNK_PX} grid their boxes meet (by index in `chunks`), so
	 * a move of the view looks only at the chunks near the ground box it had and the ring it has.
	 * A chunk over more than {@link WIDE_CELLS} cells is looked at on every move; one with nothing
	 * in it (an empty box) only on the first, which hides it for good.
	 */
	const chunkGrid = new Map<number, number[]>();
	const wide: number[] = [];
	const cellSpan = (box: Box) => {
		const x0 = Math.floor(box.x0 / CHUNK_PX);
		const y0 = Math.floor(box.y0 / CHUNK_PX);
		const x1 = Math.floor(box.x1 / CHUNK_PX);
		const y1 = Math.floor(box.y1 / CHUNK_PX);
		const cells = (x1 - x0 + 1) * (y1 - y0 + 1);
		return Number.isFinite(cells) && cells > 0 ? { x0, y0, x1, y1, cells } : undefined;
	};
	chunks.forEach((chunk, i) => {
		const span = cellSpan(chunk.box);
		if (!span) {
			if (chunk.box.x0 <= chunk.box.x1 && chunk.box.y0 <= chunk.box.y1) wide.push(i);
			return;
		}
		if (span.cells > WIDE_CELLS) {
			wide.push(i);
			return;
		}
		for (let gy = span.y0; gy <= span.y1; gy++)
			for (let gx = span.x0; gx <= span.x1; gx++) {
				const key = cellKey(gx, gy);
				const list = chunkGrid.get(key);
				if (list) list.push(i);
				else chunkGrid.set(key, [i]);
			}
	});
	const looked = new Uint32Array(chunks.length);
	let look = 0;
	const nearChunks: number[] = [];
	/** Add the chunks indexed on the cells `box` meets to {@link nearChunks}; false when `box` is too big
	 *  (or not finite) to walk by cells. */
	const nearBox = (box: Box) => {
		const span = cellSpan(box);
		if (!span) return false;
		if (span.cells > chunks.length + WIDE_CELLS) return false;
		for (let gy = span.y0; gy <= span.y1; gy++)
			for (let gx = span.x0; gx <= span.x1; gx++) {
				const list = chunkGrid.get(cellKey(gx, gy));
				if (list)
					for (const i of list)
						if (looked[i] !== look) {
							looked[i] = look;
							nearChunks.push(i);
						}
			}
		return true;
	};
	const ring: Box = { x0: 0, y0: 0, x1: 0, y1: 0 };
	/** The ground box of the last cull, once there was one. */
	const lastGround: Box = { x0: 0, y0: 0, x1: 0, y1: 0 };
	let culledOnce = false;
	const cullChunk = (chunk: Chunk, ground: Box) => {
		const show = meets(chunk.box, ground);
		if (show) {
			if (!chunk.built) build(chunk);
			attach(chunk);
		} else if (!chunk.built && meets(chunk.box, ring)) ahead.push(chunk);
		chunk.view.visible = show;
	};
	/**
	 * The chunks that meet the view's ground box shown (made and put in place first), the rest
	 * hidden: a chunk's `visible` changes, and the ground's draw list is rebuilt, only when one
	 * comes or goes. The ring a chunk past them is queued to be made ahead. After the first cull
	 * only the chunks near the last ground box or the new ring are looked at, in their order: every
	 * other one was hidden and stays hidden, and is not near enough to be made ahead.
	 */
	const cullGround = (ground: Box) => {
		ring.x0 = ground.x0 - CHUNK_PX;
		ring.y0 = ground.y0 - CHUNK_PX;
		ring.x1 = ground.x1 + CHUNK_PX;
		ring.y1 = ground.y1 + CHUNK_PX;
		ahead.length = 0;
		look = (look + 1) >>> 0;
		if (look === 0) {
			looked.fill(0);
			look = 1;
		}
		nearChunks.length = 0;
		const walked = culledOnce && nearBox(lastGround) && nearBox(ring);
		culledOnce = true;
		lastGround.x0 = ground.x0;
		lastGround.y0 = ground.y0;
		lastGround.x1 = ground.x1;
		lastGround.y1 = ground.y1;
		if (!walked) {
			for (const chunk of chunks) cullChunk(chunk, ground);
			return;
		}
		for (const i of wide)
			if (looked[i] !== look) {
				looked[i] = look;
				nearChunks.push(i);
			}
		nearChunks.sort((a, b) => a - b);
		for (const i of nearChunks) cullChunk(chunks[i], ground);
	};
	const buildAhead = () => {
		let budget = AHEAD_PER_FRAME;
		while (budget > 0 && ahead.length) {
			const chunk = ahead.pop();
			if (!chunk || chunk.built) continue;
			budget -= chunk.make.length + (chunk.quads?.length ?? 0);
			build(chunk);
		}
	};

	// What animates in the upright pieces moves on only while the view holds it, as when each piece
	// was culled on its own; only their drawing is culled by a coarser box.
	const animated = new Set<Container>([...ticking, ...rigs.map((rig) => rig.view)]);
	const clocked = uprightCulled.filter(({ view }) => animated.has(view));
	const stopped = new Set<Container>();
	/** The view box rounded out to {@link UPRIGHT_GRID}, as the upright pieces were last culled by. */
	const uprightBy: Box = { x0: 0, y0: 0, x1: 0, y1: 0 };
	let uprightOnce = false;
	const cullUpright = (view: Box) => {
		for (const { view: v, box } of clocked)
			if (meets(box, view)) stopped.delete(v);
			else stopped.add(v);
		const x0 = Math.floor(view.x0 / UPRIGHT_GRID) * UPRIGHT_GRID;
		const y0 = Math.floor(view.y0 / UPRIGHT_GRID) * UPRIGHT_GRID;
		const x1 = Math.ceil(view.x1 / UPRIGHT_GRID) * UPRIGHT_GRID;
		const y1 = Math.ceil(view.y1 / UPRIGHT_GRID) * UPRIGHT_GRID;
		const near = uprightBy;
		if (
			uprightOnce &&
			same(near.x0, x0) &&
			same(near.y0, y0) &&
			same(near.x1, x1) &&
			same(near.y1, y1)
		)
			return;
		uprightOnce = true;
		near.x0 = x0;
		near.y0 = y0;
		near.x1 = x1;
		near.y1 = y1;
		for (const { view: v, box } of uprightCulled) v.visible = meets(box, near);
	};

	/** The pieces among the players by the cells of {@link AMONG_GRID} their boxes meet. */
	const amongAt = new Map<number, Among[]>();
	const cellsOf = (box: Box) => ({
		x0: Math.floor(box.x0 / AMONG_GRID),
		y0: Math.floor(box.y0 / AMONG_GRID),
		x1: Math.floor(box.x1 / AMONG_GRID),
		y1: Math.floor(box.y1 / AMONG_GRID),
	});
	for (const piece of among) {
		const { x0, y0, x1, y1 } = cellsOf(piece.box);
		for (let gy = y0; gy <= y1; gy++)
			for (let gx = x0; gx <= x1; gx++) {
				const key = cellKey(gx, gy);
				const list = amongAt.get(key);
				if (list) list.push(piece);
				else amongAt.set(key, [piece]);
			}
	}

	let layer: Container | undefined;
	let layerShift = { x: 0, y: 0 };
	let amongDrawn = 0;
	/** The view box the pieces among the players were last placed by. */
	const placedBy: Box = { x0: 0, y0: 0, x1: 0, y1: 0 };
	let placedOnce = false;
	const findLayer = () => {
		const now = spawnLayerOf(SALMONS_FIELD_LAYER);
		if (now === layer && (!now || !now.destroyed)) return layer;
		amongDrawn = 0;
		placedOnce = false;
		for (const piece of among) if (piece.view?.parent) piece.view.removeFromParent();
		layer = now && !now.destroyed ? now : undefined;
		if (layer) layerShift = layer.toLocal({ x: 0, y: 0 }, into);
		return layer;
	};

	/** What the view was last culled by: the river's world transform and the screen's size. */
	const seen = new Float64Array(8);
	let culled = false;
	const inverse = new Matrix();
	const viewBox: Box = { x0: 0, y0: 0, x1: 0, y1: 0 };
	const ground: Box = { x0: 0, y0: 0, x1: 0, y1: 0 };
	const viewCorners = [new Point(), new Point(), new Point(), new Point()];
	const screenCorner = new Point();
	const cull = () => {
		const m = into.worldTransform;
		const screen = app.renderer.screen;
		if (
			culled &&
			same(seen[0], m.a) &&
			same(seen[1], m.b) &&
			same(seen[2], m.c) &&
			same(seen[3], m.d) &&
			same(seen[4], m.tx) &&
			same(seen[5], m.ty) &&
			same(seen[6], screen.width) &&
			same(seen[7], screen.height)
		)
			return false;
		culled = true;
		seen[0] = m.a;
		seen[1] = m.b;
		seen[2] = m.c;
		seen[3] = m.d;
		seen[4] = m.tx;
		seen[5] = m.ty;
		seen[6] = screen.width;
		seen[7] = screen.height;
		inverse.copyFrom(m).invert();
		for (let i = 0; i < 4; i++) {
			screenCorner.set(i & 1 ? screen.width : 0, i & 2 ? screen.height : 0);
			inverse.apply(screenCorner, viewCorners[i]);
		}
		const [p0, p1, p2, p3] = viewCorners;
		viewBox.x0 = Math.min(p0.x, p1.x, p2.x, p3.x) - CULL_PAD;
		viewBox.y0 = Math.min(p0.y, p1.y, p2.y, p3.y) - CULL_PAD;
		viewBox.x1 = Math.max(p0.x, p1.x, p2.x, p3.x) + CULL_PAD;
		viewBox.y1 = Math.max(p0.y, p1.y, p2.y, p3.y) + CULL_PAD;
		// The world box under the view: the projected corners turned back.
		const w0 = unproject(p0.x, p0.y);
		const w1 = unproject(p1.x, p1.y);
		const w2 = unproject(p2.x, p2.y);
		const w3 = unproject(p3.x, p3.y);
		ground.x0 = Math.min(w0.x, w1.x, w2.x, w3.x) - CELL;
		ground.y0 = Math.min(w0.y, w1.y, w2.y, w3.y) - CELL;
		ground.x1 = Math.max(w0.x, w1.x, w2.x, w3.x) + CELL;
		ground.y1 = Math.max(w0.y, w1.y, w2.y, w3.y) + CELL;
		cullGround(ground);
		cullUpright(viewBox);
		return true;
	};
	/** The pieces near the edge of the view as {@link placeAmong} looks at them, and their order. */
	const nearAmong = new Set<Among>();
	const nearOrder: Among[] = [];
	const byIndex = (a: Among, b: Among) => a.index - b.index;
	/** A piece among the players put in the spawn layer if `show`, else taken out of it. */
	const place = (piece: Among, show: boolean, target: Container) => {
		const was = !!piece.view && piece.view.parent === target;
		if (show) {
			if (!piece.view) {
				piece.view = piece.make();
				piece.view.label = AMONG;
				piece.view.zIndex = piece.z;
			}
			piece.view.position.set(piece.at.x + layerShift.x, piece.at.y + layerShift.y);
			if (!was) target.addChild(piece.view);
		} else if (piece.view?.parent) piece.view.removeFromParent();
		amongDrawn += (show ? 1 : 0) - (was ? 1 : 0);
	};
	/**
	 * The pieces among the players in view, in the spawn layer; the rest out of it. Each joins the
	 * layer the frame the view first holds it, after the ones that were there, with the others that
	 * join that frame in the list's order; it leaves the frame the view lets it go. Only the pieces
	 * near the edge of the view, then or before, are looked at.
	 */
	const placeAmong = (moved: boolean) => {
		const had = layer;
		const target = findLayer();
		if (!target) return;
		if (!moved && had === target) return;
		const was = placedBy;
		const first = !placedOnce;
		placedOnce = true;
		if (first) {
			copyBox(placedBy, viewBox);
			for (const piece of among) place(piece, meets(piece.box, viewBox), target);
			return;
		}
		const inBoth: Box = {
			x0: Math.max(was.x0, viewBox.x0),
			y0: Math.max(was.y0, viewBox.y0),
			x1: Math.min(was.x1, viewBox.x1),
			y1: Math.min(was.y1, viewBox.y1),
		};
		const span = cellsOf({
			x0: Math.min(was.x0, viewBox.x0),
			y0: Math.min(was.y0, viewBox.y0),
			x1: Math.max(was.x1, viewBox.x1),
			y1: Math.max(was.y1, viewBox.y1),
		});
		copyBox(placedBy, viewBox);
		nearAmong.clear();
		nearOrder.length = 0;
		for (let gy = span.y0; gy <= span.y1; gy++)
			for (let gx = span.x0; gx <= span.x1; gx++) {
				const list = amongAt.get(cellKey(gx, gy));
				if (!list) continue;
				const x0 = gx * AMONG_GRID;
				const y0 = gy * AMONG_GRID;
				const inside =
					x0 >= inBoth.x0 &&
					y0 >= inBoth.y0 &&
					x0 + AMONG_GRID <= inBoth.x1 &&
					y0 + AMONG_GRID <= inBoth.y1;
				if (inside) continue;
				for (const piece of list)
					if (!nearAmong.has(piece)) {
						nearAmong.add(piece);
						nearOrder.push(piece);
					}
			}
		nearOrder.sort(byIndex);
		for (const piece of nearOrder) place(piece, meets(piece.box, viewBox), target);
	};

	let frame = 0;
	const tick = (ticker: Ticker) => {
		const frames = ticker.deltaMS / (1000 / 60);
		frame += frames;
		displacement.x += 0.35 * frames;
		displacement.y += 0.18 * frames;
		ripples?.move(displacement.x, displacement.y);
		for (let i = 0; i < faces.length; i += 2) {
			faces[i].tilePosition.y += 0.8 * frames;
			faces[i + 1].tilePosition.y += 0.45 * frames;
		}
		for (const sprite of ticking)
			if (sprite.visible && sprite.parent && !stopped.has(sprite)) sprite.update(ticker);
		for (const rig of rigs)
			if (rig.view.visible && rig.view.parent && !stopped.has(rig.view)) rig.update(ticker.deltaMS);
		for (const node of swaying) if (node.view.visible) node.play?.(frame / 60);
		placeAmong(cull());
		buildAhead();
	};
	app.ticker.add(tick);
	placeAmong(cull());

	return {
		teardown: () => {
			app.ticker.remove(tick);
			ripples?.destroy();
			for (const rig of rigs) rig.destroy();
			for (const piece of among) piece.view?.destroy();
			for (const chunk of chunks) if (!chunk.view.parent) chunk.view.destroy({ children: true });
			for (const root of roots) root.destroy({ children: true });
			for (const geometry of geometries) geometry.destroy(true);
			for (const texture of made) texture.destroy(true);
		},
		regions: () => Object.fromEntries(used),
		destroyed: () => roots.every((root) => root.destroyed),
		among: () => ({ drawn: amongDrawn, layer: !!layer }),
		aboveWater: () => {
			into.addChild(reflections, upright);
		},
	};
}

const meets = (a: Box, b: Box) => a.x1 >= b.x0 && a.x0 <= b.x1 && a.y1 >= b.y0 && a.y0 <= b.y1;
