/**
 * A PROP's collider as the rules read it (`docs/design/arcade-prop-components.md` §2–§3): a
 * component's `prop` block compiled to a plain `PropShape`, with no art and no nodes. The game
 * server, the device and the launcher share this one function, so the def the author draws and
 * the shape the room plays cannot drift. The input is read structurally (a `ComponentDef` from
 * `engine-layout`, which this package does not import).
 *
 * A field equal to today's rule is DROPPED: a def that reproduces today's bridge compiles to
 * `{ from, zoneKind }` alone, which is what keeps a game's zones, zone rules and `levelHash`
 * byte-identical until an author changes the collision.
 */
import { BRIDGE_SLOPE } from './salmonsRules.js';

/** The zone kinds a prop compiles to: the ones with a rule that reads a shape. A `bridge` carries
 *  characters over its zone; a `tree` stands on one cell, solid only where a footprint says. */
export const PROP_ZONE_KINDS = Object.freeze(['bridge', 'tree']);
/** How the water under a prop opens to the characters it carries. */
export const PROP_HOLES = Object.freeze(['deckAndRamps', 'deck', 'none']);
/** How a prop's extra solid meets a character: `TileCollide`'s solid and one-way. */
export const PROP_SOLID_COLLIDES = Object.freeze(['solid', 'oneWay']);
/** The side a one-way solid stops a character coming from (a zone rule's `solid` sides). */
export const PROP_SOLID_SIDES = Object.freeze(['below', 'above', 'left', 'right']);
/** The widest snap to the deck's row, cells: beyond a cell it would take a body off the next row. */
export const PROP_MAX_SNAP = 1;
/**
 * The most extra solids a prop's collider holds, the most character ids a list of it names and the
 * longest id: what keeps a room's props, sent whole in its state (`onlineGenerators.js`
 * `roomLevelState`), far under `ROOM_LEVELS_MAX`, so a device always gets the collider its room
 * plays. `check:prop-shape` sizes a worst-case collider against it.
 */
export const PROP_MAX_SOLIDS = 8;
export const PROP_MAX_CHARACTERS = 8;
export const PROP_MAX_ID = 32;
/** The most footprints a prop's collider holds (each a solid per placed copy of its node). */
export const PROP_MAX_FOOTPRINTS = 4;
/** The most grass cells a tree prop keeps clear before the forest's wall. */
export const PROP_MAX_FOREST_CLEAR = 4;

/**
 * Today's rule per zone kind, which a compiled shape leaves out. A tree's: who its footprints stop
 * (`salmons.js` `LAND`), and the grass cells before the forest's wall no tree stands on
 * (`salmonsMap.js` `riverTrees`), so a trunk never stands in front of the forest. The bridge's ramps
 * (`salmonsRules.js` `BRIDGE_SLOPE`), its height (`salmonsMap.js` `BRIDGE_HEIGHT`), the half-cell
 * snap of `bridges.deckOf`, the hole `salmons.js` `originalBounds` cuts, and the characters of the
 * bridge zone rule `salmonsGeometry` writes (`check:prop-shape` pins that these are the rule's).
 * The height is written out, not read off `SALMONS_MAP`: a property read in this frozen object
 * keeps it in every runtime that reaches the package (the slot runtime too, +55 B gzip measured).
 */
export const PROP_SHAPE_DEFAULTS = Object.freeze({
	bridge: Object.freeze({
		characters: Object.freeze(['fisherman']),
		height: 6,
		snap: 0.5,
		ramp: Object.freeze({ near: BRIDGE_SLOPE, far: BRIDGE_SLOPE }),
		hole: 'deckAndRamps',
		sideExit: false,
	}),
	tree: Object.freeze({ characters: Object.freeze(['bear', 'fisherman']), forestClear: 1 }),
});

/** A prop the rules cannot play: every problem, in `errors`. */
export class PropShapeError extends Error {
	constructor(errors) {
		super(`Not a playable prop: ${errors.join(' ')}`);
		this.name = 'PropShapeError';
		this.errors = errors;
	}
}

const isRecord = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const names = (v) =>
	Array.isArray(v) &&
	v.length > 0 &&
	v.every((c) => typeof c === 'string' && c !== '' && c.length <= PROP_MAX_ID) &&
	new Set(v).size <= PROP_MAX_CHARACTERS;
const sameSet = (a, b) => a.length === b.length && a.every((c) => b.includes(c));

/**
 * The problems that stop `def` compiling, `[]` when it compiles. The deck must span its zone (from
 * cell 0 to `{ param: <fromZone.length>, plus: -1 }`), as the rule's deck is the zone's; a ramp or
 * the height is a number or a param with a number default, never the per-zone length; the height,
 * the ramps and the snap are positive (the snap at most {@link PROP_MAX_SNAP}); a solid has a
 * positive size, a known `collide`, and a `side` exactly when it is one-way.
 */
export function propShapeErrors(def) {
	return compile(def).errors;
}

/**
 * `def.prop` as the rules read it: `{ from: { component, version }, zoneKind }` plus every field
 * that differs from today's rule ({@link PROP_SHAPE_DEFAULTS}). Throws a {@link PropShapeError}
 * listing every problem {@link propShapeErrors} finds.
 */
export function compilePropShape(def) {
	const { shape, errors } = compile(def);
	if (errors.length) throw new PropShapeError(errors);
	return shape;
}

function compile(def) {
	const errors = [];
	const fail = (message) => {
		errors.push(message);
		return undefined;
	};
	if (!isRecord(def)) return { errors: ['The component is not an object.'] };
	if (typeof def.id !== 'string' || !def.id) fail('The component has no id.');
	if (!Number.isInteger(def.version) || def.version < 1) fail('The component has no version.');
	const prop = def.prop;
	if (!isRecord(prop)) return { errors: [...errors, 'The component has no prop block.'] };
	const defaults = PROP_ZONE_KINDS.includes(prop.zoneKind)
		? PROP_SHAPE_DEFAULTS[prop.zoneKind]
		: undefined;
	if (!defaults) {
		fail(
			`A prop compiles to a zone of kind ${PROP_ZONE_KINDS.join(', ')}, not "${prop.zoneKind}".`,
		);
	}
	const collider = isRecord(prop.collider) ? prop.collider : fail('The prop has no collider.');
	const fromZone = isRecord(prop.fromZone) ? prop.fromZone : {};
	const params = new Map(
		(Array.isArray(def.params) ? def.params : []).filter(isRecord).map((p) => [p.key, p]),
	);
	const zoneParam = (field) => {
		const key = fromZone[field];
		if (key === undefined && field === 'height') return undefined;
		const param = typeof key === 'string' ? params.get(key) : undefined;
		if (!param || param.kind !== 'number' || param.engineProvided !== true) {
			return fail(`fromZone.${field} must name an engine-provided number param of the def.`);
		}
		return key;
	};
	const lengthParam = zoneParam('length');
	const heightParam = zoneParam('height');
	if (!collider) return { errors };

	/** A length in cells, resolved by its param's default; never the zone's length. */
	const cells = (value, what) => {
		if (finite(value)) return value;
		if (!isRecord(value) || typeof value.param !== 'string') {
			return fail(`${what} must be a number of cells or { param, plus }.`);
		}
		const plus = value.plus ?? 0;
		if (!finite(plus)) return fail(`${what}'s plus must be a number.`);
		if (value.param === lengthParam) return fail(`${what} cannot follow the zone's length.`);
		if (value.param === heightParam && plus !== 0) {
			return fail(`${what} follows the zone's height, so it takes no plus.`);
		}
		const param = params.get(value.param);
		if (!param || param.kind !== 'number' || !finite(param.default)) {
			return fail(`${what} names "${value.param}", not a number param with a default.`);
		}
		return param.default + plus;
	};
	const checkCharacters = () => {
		if (collider.characters !== undefined && !names(collider.characters)) {
			fail(
				`The characters are a list of at most ${PROP_MAX_CHARACTERS} character ids of at most ${PROP_MAX_ID} letters.`,
			);
		}
	};
	const bridge =
		prop.zoneKind === 'bridge'
			? bridgeFields(collider, lengthParam, cells, fail, checkCharacters)
			: (checkCharacters(), {});
	if (
		prop.zoneKind === 'tree' &&
		collider.forestClear !== undefined &&
		!clearCells(collider.forestClear)
	)
		fail(`The forest's clear edge is a whole number of cells from 0 to ${PROP_MAX_FOREST_CLEAR}.`);
	if (collider.footprints !== undefined && !Array.isArray(collider.footprints))
		fail('The footprints are a list.');
	if (Array.isArray(collider.footprints) && collider.footprints.length > PROP_MAX_FOOTPRINTS)
		fail(`A prop has at most ${PROP_MAX_FOOTPRINTS} footprints.`);
	const pieces = new Map(
		(isRecord(def.root) && Array.isArray(def.root.children) ? def.root.children : [])
			.filter(isRecord)
			.map((n) => [n.id, n]),
	);
	const footprints = (Array.isArray(collider.footprints) ? collider.footprints : []).map((f, i) =>
		footprint(f, `Footprint ${i + 1}`, pieces, { lengthParam, cells, bridge }, fail),
	);
	if (errors.length) return { errors };

	const shape = { from: { component: def.id, version: def.version }, zoneKind: prop.zoneKind };
	const characters = collider.characters ? [...new Set(collider.characters)] : undefined;
	if (characters && !sameSet(characters, defaults.characters)) shape.characters = characters;
	if (prop.zoneKind === 'bridge') {
		const { height, snap, near, far, solids } = bridge;
		if (height !== defaults.height) shape.height = height;
		if (snap !== defaults.snap) shape.snap = snap;
		if (near !== defaults.ramp.near || far !== defaults.ramp.far) shape.ramp = { near, far };
		if (collider.hole !== defaults.hole) shape.hole = collider.hole;
		if (solids.length) shape.solids = solids;
		if (collider.sideExit === true) shape.sideExit = true;
	}
	if (prop.zoneKind === 'tree' && clearCells(collider.forestClear)) {
		if (collider.forestClear !== defaults.forestClear) shape.forestClear = collider.forestClear;
	}
	if (footprints.length) shape.footprints = footprints;
	return { shape, errors };
}

/** A bridge's own collider fields: its deck spans its zone, its height, ramps and snap. */
function bridgeFields(collider, lengthParam, cells, fail, checkCharacters) {
	const positiveCells = (value, what) => {
		const n = cells(value, what);
		return n === undefined || n > 0 ? n : fail(`${what} must be more than 0 cells.`);
	};
	const deck = isRecord(collider.deck) ? collider.deck : {};
	const spans =
		deck.from === 0 && isRecord(deck.to) && deck.to.param === lengthParam && deck.to.plus === -1;
	if (lengthParam && !spans) {
		fail(`The deck runs from 0 to { param: '${lengthParam}', plus: -1 }: the zone's own cells.`);
	}
	const height = positiveCells(deck.height, 'The deck height');
	const ramps = isRecord(collider.ramps) ? collider.ramps : {};
	const near = positiveCells(isRecord(ramps.near) ? ramps.near.length : undefined, 'The near ramp');
	const far = positiveCells(isRecord(ramps.far) ? ramps.far.length : undefined, 'The far ramp');
	const { snap } = collider;
	if (!finite(snap) || snap <= 0 || snap > PROP_MAX_SNAP) {
		fail(`The snap must be more than 0 and at most ${PROP_MAX_SNAP} cell.`);
	}
	if (!PROP_HOLES.includes(collider.hole)) fail(`The hole is one of ${PROP_HOLES.join(', ')}.`);
	checkCharacters();
	if (collider.solids !== undefined && !Array.isArray(collider.solids))
		fail('The solids are a list.');
	if (Array.isArray(collider.solids) && collider.solids.length > PROP_MAX_SOLIDS)
		fail(`A prop has at most ${PROP_MAX_SOLIDS} solids.`);
	if (collider.sideExit !== undefined && typeof collider.sideExit !== 'boolean')
		fail('The side exit is on or off.');
	const solids = (Array.isArray(collider.solids) ? collider.solids : []).map((s, i) =>
		solid(s, `Solid ${i + 1}`, fail),
	);
	return { height, snap, near, far, solids };
}

/**
 * A footprint as the rules read it: its box (cells from its node's foot, the cell middle on the
 * zone's row), its characters, and where its node stands (`at`): on every cell of the zone
 * (`'each'`, a count-mode repeater), on one cell from the zone's first (`{ cell }`) or from its
 * last (`{ end }`, a cell that follows the zone's length or the far ramp).
 */
function footprint(f, what, pieces, { lengthParam, cells, bridge }, fail) {
	if (!isRecord(f)) return fail(`${what} is not an object.`);
	const node = typeof f.node === 'string' ? pieces.get(f.node) : undefined;
	const isPiece =
		node && ((node.kind === 'repeater' && node.count) || node.kind === 'componentInstance');
	if (!isPiece) return fail(`${what} names no piece of the prop (a root child it places).`);
	if (![f.x, f.y, f.w, f.h].every(finite) || !(f.w > 0 && f.h > 0)) {
		return fail(`${what} needs a finite x and y and a positive w and h, in cells.`);
	}
	if (f.characters !== undefined && !names(f.characters)) {
		return fail(`${what}'s characters are a list of character ids.`);
	}
	let at;
	if (node.kind === 'repeater') at = 'each';
	else if (node.propRamp === 'near') at = { cell: -(bridge.near ?? 0) };
	else if (node.propRamp === 'far') at = { end: bridge.far ?? 0 };
	else if (isRecord(node.propCell) && node.propCell.param === lengthParam) {
		const plus = node.propCell.plus ?? 0;
		if (!finite(plus)) return fail(`${what}'s node stands at a cell whose plus is no number.`);
		at = { end: plus + 1 };
	} else {
		const cell = node.propCell === undefined ? 0 : cells(node.propCell, `${what}'s node cell`);
		if (cell === undefined) return undefined;
		at = { cell };
	}
	const out = { x: f.x, y: f.y, w: f.w, h: f.h, at };
	if (f.characters) out.characters = [...new Set(f.characters)];
	return out;
}

function solid(s, what, fail) {
	if (!isRecord(s)) return fail(`${what} is not an object.`);
	if (![s.x, s.y, s.w, s.h].every(finite) || !(s.w > 0 && s.h > 0)) {
		return fail(`${what} needs a finite x and y and a positive w and h, in cells.`);
	}
	if (!PROP_SOLID_COLLIDES.includes(s.collide)) {
		return fail(`${what} collides as ${PROP_SOLID_COLLIDES.join(' or ')}.`);
	}
	if (s.collide === 'oneWay' ? !PROP_SOLID_SIDES.includes(s.side) : s.side !== undefined) {
		return fail(
			`${what}: a one-way solid names its side (${PROP_SOLID_SIDES.join(', ')}); a solid none.`,
		);
	}
	if (s.characters !== undefined && !names(s.characters)) {
		return fail(`${what}'s characters are a list of character ids.`);
	}
	const out = { x: s.x, y: s.y, w: s.w, h: s.h, collide: s.collide };
	if (s.side) out.side = s.side;
	if (s.characters) out.characters = [...new Set(s.characters)];
	return out;
}

/** A zone family: a zone id with its numbers as `#` (no digit), and no key of `Object`'s. */
const isFamily = (key) => key !== '' && !/\d/.test(key) && key !== '__proto__';
const positive = (v) => (finite(v) && v > 0 ? v : undefined);
/** A tree's clear edge: a whole number of cells, 0 to {@link PROP_MAX_FOREST_CLEAR}. */
function clearCells(v) {
	return Number.isInteger(v) && v >= 0 && v <= PROP_MAX_FOREST_CLEAR;
}
const oneOf = (list, v) => list.find((item) => item === v);
const idsOf = (v) => (names(v) ? [...new Set(v)] : undefined);

function readSolid(raw) {
	if (!isRecord(raw)) return undefined;
	const { x, y } = raw;
	const w = positive(raw.w);
	const h = positive(raw.h);
	const collide = oneOf(PROP_SOLID_COLLIDES, raw.collide);
	if (!finite(x) || !finite(y) || !w || !h || !collide) return undefined;
	const side = oneOf(PROP_SOLID_SIDES, raw.side);
	if (collide === 'oneWay' ? !side : raw.side !== undefined) return undefined;
	const out = { x, y, w, h, collide };
	if (side) out.side = side;
	const characters = idsOf(raw.characters);
	if (characters) out.characters = characters;
	return out;
}

function readFootprint(raw) {
	if (!isRecord(raw)) return undefined;
	const { x, y } = raw;
	const w = positive(raw.w);
	const h = positive(raw.h);
	if (!finite(x) || !finite(y) || !w || !h) return undefined;
	const at =
		raw.at === 'each'
			? 'each'
			: isRecord(raw.at) && finite(raw.at.cell)
				? { cell: raw.at.cell }
				: isRecord(raw.at) && finite(raw.at.end)
					? { end: raw.at.end }
					: undefined;
	if (!at) return undefined;
	const out = { x, y, w, h, at };
	const characters = idsOf(raw.characters);
	if (characters) out.characters = characters;
	return out;
}

function readShape(raw) {
	if (!isRecord(raw)) return undefined;
	const zoneKind = oneOf(PROP_ZONE_KINDS, raw.zoneKind);
	const from = isRecord(raw.from) ? raw.from : undefined;
	const component = typeof from?.component === 'string' ? from.component : '';
	if (!zoneKind || !component || !Number.isInteger(from.version) || from.version < 1)
		return undefined;
	const d = PROP_SHAPE_DEFAULTS[zoneKind];
	const shape = { from: { component, version: from.version }, zoneKind };
	const characters = idsOf(raw.characters);
	if (characters && !sameSet(characters, d.characters)) shape.characters = characters;
	if (zoneKind === 'bridge') {
		const height = positive(raw.height);
		if (height !== undefined && height !== d.height) shape.height = height;
		const snap = positive(raw.snap);
		if (snap !== undefined && snap <= PROP_MAX_SNAP && snap !== d.snap) shape.snap = snap;
		const ramp = isRecord(raw.ramp) ? raw.ramp : undefined;
		const near = positive(ramp?.near);
		const far = positive(ramp?.far);
		if (near && far && (near !== d.ramp.near || far !== d.ramp.far)) shape.ramp = { near, far };
		const hole = oneOf(PROP_HOLES, raw.hole);
		if (hole && hole !== d.hole) shape.hole = hole;
		const solids = (Array.isArray(raw.solids) ? raw.solids : []).flatMap((s) => {
			const solid = readSolid(s);
			return solid ? [solid] : [];
		});
		if (solids.length) shape.solids = solids.slice(0, PROP_MAX_SOLIDS);
		if (raw.sideExit === true) shape.sideExit = true;
	}
	if (zoneKind === 'tree' && clearCells(raw.forestClear) && raw.forestClear !== d.forestClear)
		shape.forestClear = raw.forestClear;
	const footprints = (Array.isArray(raw.footprints) ? raw.footprints : []).flatMap((f) => {
		const footprint = readFootprint(f);
		return footprint ? [footprint] : [];
	});
	if (footprints.length) shape.footprints = footprints.slice(0, PROP_MAX_FOOTPRINTS);
	return shape;
}

/**
 * Compiled shapes by zone family (`arcade.online.props`) as the rules read them, from anything: a
 * room's state, a config. A field equal to today's rule, or one that cannot be played, is dropped;
 * an entry with no known zone kind or no `from` stamp, and a key that is no zone family, is none.
 * `undefined` for none at all. The same reading as `game-config` `normalizeOnlineProps`, which
 * mirrors it (`check:prop-shape` holds the two equal), so what a room played and sends is, read
 * again on a device, itself.
 */
export function readPropShapes(raw) {
	if (!isRecord(raw)) return undefined;
	const props = {};
	for (const [family, value] of Object.entries(raw)) {
		const shape = isFamily(family) ? readShape(value) : undefined;
		if (shape) props[family] = shape;
	}
	return Object.keys(props).length ? props : undefined;
}

/**
 * The solid boxes a shape's footprints stand on `zone` (world px, a row of cells `cell` px wide
 * along `x`), one per placed copy of each footprint's node, in order: `{ id, x, y, w, h,
 * characters }`, `characters` the footprint's (absent ⇒ the caller's, the prop's). A copy stands
 * at its cell's middle on the zone's row, its box that many cells from there; the corners are
 * whole px. The id is `<zone>Foot<k>`, or `<zone>Foot<k>At<cell>` for a node on every cell.
 * `[]` with no footprints, so a prop without them adds nothing to a level.
 */
export function propFootprintBoxes(shape, zone, cell) {
	const footprints = shape?.footprints;
	if (!footprints?.length) return [];
	const length = Math.max(1, Math.round(zone.w / cell));
	const row = zone.y + zone.h / 2;
	return footprints.flatMap((f, k) => {
		const each = f.at === 'each';
		const at = each
			? Array.from({ length }, (_, c) => c)
			: ['cell' in f.at ? f.at.cell : length - 1 + f.at.end];
		return at.map((c) => {
			const x0 = Math.round(zone.x + (c + 0.5 + f.x) * cell);
			const y0 = Math.round(row + f.y * cell);
			const x1 = Math.round(zone.x + (c + 0.5 + f.x + f.w) * cell);
			const y1 = Math.round(row + (f.y + f.h) * cell);
			return {
				id: each ? `${zone.id}Foot${k}At${c}` : `${zone.id}Foot${k}`,
				x: x0,
				y: y0,
				w: x1 - x0,
				h: y1 - y0,
				characters: f.characters,
			};
		});
	});
}
