// SALMONS' RIVERSIDE TREES AS PROPS (docs/design/arcade-prop-components.md §10; owner,
// 2026-11-29: "the character [is] sorted in front or in the back, depending if [it] starts walking
// in front or in the back … and also collision on the tree"; "all of this needs to be optional"):
// - opt-in: a game with no tree prop (`arcade.online.props['tree#']`) grows no trees in its levels
//   and plays today's geometry; one with the seed `treeProp` grows them on every seed;
// - each tree stands on a grass cell of its row's biome strip, off the water, the beach and the
//   world's edge, and never in the way of a bear's or fisherman's start or of a bridge's ramps: no
//   land character starting at any start overlaps a trunk;
// - a trunk is solid to the prop's characters: a bear or a fisherman walking at one never stands in
//   it, whether stopped or carried round it by the slide; a salmon (not one of them) passes it; a
//   character id added to the shape's `characters` (or a footprint's) makes it stop that one too;
// - the room and the device play the same trunks (the device's level from the room's state has
//   the room's fingerprint and solids);
// - the land bots of a room with trees never stand in a trunk and keep moving: the longest a bot
//   holds in one place is about what it is with no trees.
//
// Run: pnpm check:salmons-trees

import assert from 'node:assert/strict';

import {
	MOVE_SCALE,
	clampInput,
	moveAgainstSolids,
	onlineLevel,
} from '../packages/engine-mechanics/src/online.js';
import {
	generatedOnlineGame,
	roomLevelGame,
	roomLevelState,
} from '../packages/engine-mechanics/src/onlineGenerators.js';
import { compilePropShape } from '../packages/engine-mechanics/src/propShape.js';
import { SALMONS_LEVELS, salmonsConfig } from '../packages/engine-mechanics/src/salmons.js';
import {
	SALMONS_BIOMES,
	SALMONS_BIOME_CYCLE,
	biomeAt,
} from '../packages/engine-mechanics/src/salmonsBiomes.js';
import {
	CELL,
	SALMONS_MAP_SEED,
	levelShape,
	salmonsBeachAt,
	salmonsMapRiver,
} from '../packages/engine-mechanics/src/salmonsMap.js';
import { playedOnlineGame, shapedOnlineGame } from '../packages/game-config/index.ts';
import { TREE_PROP_DEF } from '../packages/engine-layout/src/lib/propComponents.ts';
import { createRoomSim } from '../services/game-server/src/roomSim.ts';

let passed = 0;
const check = (name, fn) => {
	try {
		fn();
		passed += 1;
	} catch (e) {
		console.error(`FAIL  ${name}\n      ${e.message}`);
		process.exitCode = 1;
	}
};

const TREE = compilePropShape(TREE_PROP_DEF);
const TREES = { 'tree#': TREE };
/** The land characters' boxes, half sizes (`salmons.js` `BODIES`: a bear's circle as its square). */
const HALF = { bear: { x: 46, y: 46 }, fisherman: { x: 28, y: 44 } };

/** Salmons on the level of `seed` (with `levels`), its config carrying `props`. */
const gameOf = (seed, props, levels) => {
	const raw = salmonsConfig(salmonsMapRiver(seed, undefined, levelShape(levels, seed)), { levels });
	delete raw.arcade.online.bots;
	if (props) raw.arcade.online.props = props;
	return shapedOnlineGame(playedOnlineGame(raw), raw);
};
const SEEDS = [1, 2, 3, 7, 11];
const LEVELS = [undefined, SALMONS_LEVELS];
const trunksOf = (game) => {
	const ids = new Set(
		game.online.rules.zones.filter((r) => /^tree\d+Foot\d+$/.test(r.zone)).map((r) => r.zone),
	);
	return game.zones.filter((z) => ids.has(z.id));
};
/** Whether two boxes share more than a millionth of a px each way (the solid step's own slack). */
const EPS = 1e-6;
const overlaps = (a, b) =>
	a.x < b.x + b.w - EPS && b.x < a.x + a.w - EPS && a.y < b.y + b.h - EPS && b.y < a.y + a.h - EPS;
const boxAt = (at, half) => ({ x: at.x - half.x, y: at.y - half.y, w: 2 * half.x, h: 2 * half.y });

check('opt-in: no tree prop, no trees and the same level; the seed tree grows them', () => {
	for (const seed of SEEDS) {
		assert.equal(salmonsMapRiver(seed).trees, undefined, `seed ${seed}`);
		const plain = generatedOnlineGame(gameOf(seed), seed).game;
		assert.ok(!plain.zones.some((z) => /^tree\d/.test(z.id)), `seed ${seed}: no tree zone`);
		const treed = generatedOnlineGame(gameOf(seed, TREES), seed);
		assert.ok(treed.made.trees.length > 100, `seed ${seed}: ${treed.made.trees.length} trees`);
		assert.equal(trunksOf(treed.game).length, treed.made.trees.length, 'a trunk each');
		const others = (g) => g.zones.filter((z) => !/^tree\d/.test(z.id));
		assert.deepEqual(others(treed.game), others(plain), 'every other zone as without');
	}
});

check('every tree on a grass cell of its biome, off the water, the beach and the edge', () => {
	const biomes = { kinds: SALMONS_BIOMES, cycle: SALMONS_BIOME_CYCLE };
	for (const levels of LEVELS)
		for (const seed of SEEDS) {
			const made = generatedOnlineGame(gameOf(seed, TREES, levels), seed).made;
			const { sourceRows } = made.grid;
			const riverRows = Math.round(made.sea.y / CELL) - sourceRows;
			for (const t of made.trees) {
				const c = t.x / CELL;
				const r = t.y / CELL;
				const y = t.y + CELL / 2;
				const band =
					made.bands.find((b) => y >= b.y && y < b.y + b.h) ??
					(y < made.bands[0].y ? made.bands[0] : made.bands.at(-1));
				const lo = band.left / CELL;
				const hi = band.right / CELL - 1;
				const out = c < lo ? lo - c : c > hi ? c - hi : 0;
				const kind = biomeAt(made.biomes ?? biomes, r - sourceRows);
				const beach = salmonsBeachAt(r - sourceRows, riverRows);
				assert.ok(out >= 1 && out <= kind.grass, `seed ${seed}: tree at ${c},${r} is ${out} out`);
				assert.ok(!(beach && out <= beach), `seed ${seed}: tree at ${c},${r} on the beach`);
				assert.ok(kind.trees.includes(t.variant), `its biome's tree (${t.variant})`);
				assert.ok(t.x >= 0 && t.x + t.w <= made.world.w && r < riverRows + sourceRows);
				assert.ok(!(made.sandbanks ?? []).some((s) => overlaps(s, t)), 'not on sand');
			}
		}
});

check("no start in a trunk, and no trunk on a bridge's ramps or beside them", () => {
	for (const levels of LEVELS)
		for (const seed of SEEDS) {
			const { game, made } = generatedOnlineGame(gameOf(seed, TREES, levels), seed);
			const trunks = trunksOf(game);
			const starts = [
				...game.online.bots.spawns,
				...game.online.characters.flatMap((c) => (c.id === 'salmon' ? [] : (c.spawns ?? []))),
			];
			assert.ok(starts.length > 0);
			for (const at of starts)
				for (const [who, half] of Object.entries(HALF))
					for (const t of trunks)
						assert.ok(
							!overlaps(boxAt(at, half), t),
							`seed ${seed}: a ${who} at ${at.x},${at.y} in ${t.id}`,
						);
			for (const b of made.bridges) {
				const way = { x: b.x - 3 * CELL, y: b.y - CELL, w: b.w + 6 * CELL, h: 3 * CELL };
				for (const t of made.trees)
					assert.ok(!overlaps(way, t), `seed ${seed}: a tree by a bridge`);
			}
		}
});

/** A room of the treed level of seed 1, one `character` put beside a trunk with space round it. */
const SEED = SALMONS_MAP_SEED;
const roomBy = (props, character) => {
	const sim = createRoomSim(gameOf(SEED, props), { seed: SEED });
	const p = sim.join('p', { character });
	const trunks = trunksOf(sim.game);
	let seq = 0;
	const run = (n, move) => {
		const at = [];
		for (let i = 0; i < n; i++) {
			seq += 1;
			sim.step(() => [clampInput({ seq, view: sim.steps, ...move, buttons: 0 }, sim.game.field)]);
			at.push({ x: p.body.x, y: p.body.y });
		}
		return at;
	};
	return { sim, p, trunks, run };
};
/** A trunk with no other solid of `character` within three cells of it. */
const lonelyTrunk = (sim, trunks, character) => {
	const level = onlineLevel(sim.game.zones, sim.game.online.rules.zones, character, sim.game.field);
	return trunks.find((t) => {
		const round = { x: t.x - 3 * CELL, y: t.y - 3 * CELL, w: t.w + 6 * CELL, h: t.h + 6 * CELL };
		return level.solids.shapes.every((s) => s.id === t.id || !overlaps(s, round));
	});
};

check('a bear or a fisherman walking at a trunk never stands in it', () => {
	for (const character of ['bear', 'fisherman']) {
		const room = roomBy(TREES, character);
		const half = HALF[character];
		const trunk = lonelyTrunk(room.sim, room.trunks, character);
		assert.ok(trunk, 'a trunk in the open');
		const cx = trunk.x + trunk.w / 2;
		const cy = trunk.y + trunk.h / 2;
		const ways = [
			{ from: { x: cx - 2 * CELL, y: cy }, move: { moveX: MOVE_SCALE, moveY: 0 } },
			{ from: { x: cx + 2 * CELL, y: cy }, move: { moveX: -MOVE_SCALE, moveY: 0 } },
			{ from: { x: cx, y: cy - 2 * CELL }, move: { moveX: 0, moveY: MOVE_SCALE } },
			{ from: { x: cx, y: cy + 2 * CELL }, move: { moveX: 0, moveY: -MOVE_SCALE } },
			{ from: { x: cx - 2 * CELL, y: cy + 10 }, move: { moveX: MOVE_SCALE, moveY: 0 } },
		];
		for (const { from, move } of ways) {
			Object.assign(room.p.body, { ...from, vx: 0, vy: 0 });
			const path = room.run(40, move);
			for (const at of path)
				assert.ok(
					!overlaps(boxAt(at, half), trunk),
					`${character} in ${trunk.id} at ${at.x},${at.y}`,
				);
		}
		// Head on, a step short of it, held: it is stopped there, short of the trunk.
		Object.assign(room.p.body, { x: cx - half.x - trunk.w / 2 - 2, y: cy, vx: 0, vy: 0 });
		room.run(1, { moveX: MOVE_SCALE, moveY: 0 });
		assert.ok(room.p.body.x + half.x <= trunk.x + 1e-6, `${character} stopped at the trunk`);
	}
});

check('a salmon passes a trunk; named in the characters, it is stopped too', () => {
	const field = { w: 20 * CELL, h: 20 * CELL };
	const props = (shape) => ({ 'tree#': shape });
	const made = generatedOnlineGame(gameOf(SEED, props(TREE)), SEED).game;
	const level = (game, who) => onlineLevel(game.zones, game.online.rules.zones, who, game.field);
	const ids = (game, who) =>
		level(game, who).solids.shapes.filter((s) => /^tree\d+Foot/.test(s.id));
	assert.equal(ids(made, 'salmon').length, 0, 'no trunk for a salmon');
	assert.ok(ids(made, 'bear').length > 0 && ids(made, 'fisherman').length > 0);
	const withSalmon = generatedOnlineGame(
		gameOf(SEED, props({ ...TREE, characters: ['bear', 'fisherman', 'salmon'] })),
		SEED,
	).game;
	assert.equal(ids(withSalmon, 'salmon').length, ids(withSalmon, 'bear').length, 'one each');
	const footOnly = generatedOnlineGame(
		gameOf(
			SEED,
			props({ ...TREE, footprints: [{ ...TREE.footprints[0], characters: ['salmon'] }] }),
		),
		SEED,
	).game;
	assert.ok(
		ids(footOnly, 'salmon').length > 0 && ids(footOnly, 'bear').length === 0,
		"a footprint's own",
	);
	// The same walk, a salmon's body at a trunk of each level's solids.
	const trunk = { id: 't', x: 5 * CELL, y: 5 * CELL, w: 24, h: 24 };
	const walk = (solids) => {
		const body = {
			id: 's',
			shape: 'box',
			x: 4 * CELL,
			y: trunk.y + 12,
			w: 90,
			h: 44,
			vx: 240,
			vy: 0,
		};
		const level = onlineLevel([trunk], solids, 'salmon', field);
		for (let i = 0; i < 30; i++) moveAgainstSolids(body, 1 / 30, level.solids, field);
		return body;
	};
	const free = walk([{ zone: 't', solid: true, characters: ['bear', 'fisherman'] }]);
	assert.ok(free.x > trunk.x + trunk.w + 45, `the salmon swims through (${free.x})`);
	const stopped = walk([{ zone: 't', solid: true, characters: ['bear', 'fisherman', 'salmon'] }]);
	assert.ok(stopped.x + 45 <= trunk.x + 1e-6, `named, it is stopped (${stopped.x})`);
});

check('the device plays the room’s trunks: its level from the room’s state is the room’s', () => {
	const game = gameOf(SEED, TREES);
	const sim = createRoomSim(game, { seed: SEED });
	const said = roomLevelState(sim.game, SEED, generatedOnlineGame(game, SEED).made);
	assert.ok(said.props.includes('"tree#"'), 'the room says its tree prop');
	const device = roomLevelGame(game, SEED, said);
	assert.ok(!('refused' in device), 'not refused');
	assert.equal(device.levelHash, said.levelHash);
	assert.deepEqual(trunksOf(device.game), trunksOf(sim.game));
	// A device whose config draws no trees plays the room's trees all the same.
	const bare = roomLevelGame(gameOf(SEED), SEED, said);
	assert.ok(!('refused' in bare) && bare.differs.includes('trees'), JSON.stringify(bare.differs));
	assert.deepEqual(trunksOf(bare.game), trunksOf(sim.game));
	assert.deepEqual(bare.made.trees, device.made.trees, 'and draws them');
	const plain = roomLevelState(
		generatedOnlineGame(gameOf(SEED), SEED).game,
		SEED,
		salmonsMapRiver(SEED),
	);
	assert.notEqual(plain.levelHash, said.levelHash, 'the trees move the fingerprint');
});

/**
 * A room of bots on the level of seed 1 for 90 s, `props` its config's: how long the land bot held
 * longest stood within half a cell of one place, s, and (with trees) asserting none ever stands in
 * a trunk. A brain is told of no wall, so a bot pushing at one stays until it turns: that the
 * trees add little to the longest such hold is what shows they do not catch the bots.
 */
const longestHold = (props) => {
	const raw = salmonsConfig(salmonsMapRiver(SEED));
	if (props) raw.arcade.online.props = props;
	const sim = createRoomSim(shapedOnlineGame(playedOnlineGame(raw), raw), { seed: SEED });
	sim.join('me', { character: 'salmon' });
	const trunks = trunksOf(sim.game);
	const tickHz = sim.game.online.tickHz;
	const land = () => [...sim.players.values()].filter((p) => p.bot && p.character.id !== 'salmon');
	assert.ok(land().length >= 4, `${land().length} bears and fishermen`);
	const anchor = new Map();
	let longest = 0;
	for (let i = 0; i < 90 * tickHz; i++) {
		sim.step(() => [clampInput({ seq: sim.steps + 1 }, sim.game.field)]);
		for (const bot of land()) {
			const half = HALF[bot.character.id];
			for (const t of trunks)
				assert.ok(
					!overlaps(boxAt(bot.body, half), t),
					`${bot.id} in ${t.id} at ${bot.body.x},${bot.body.y}`,
				);
			const was = anchor.get(bot.id);
			if (!was || Math.hypot(bot.body.x - was.x, bot.body.y - was.y) > CELL / 2)
				anchor.set(bot.id, { x: bot.body.x, y: bot.body.y, n: 0 });
			else longest = Math.max(longest, ++was.n);
		}
	}
	return longest / tickHz;
};

check('the land bots of a room with trees keep moving: the trees do not catch them', () => {
	const plain = longestHold(undefined);
	const treed = longestHold(TREES);
	assert.ok(
		treed <= plain + 2,
		`held ${treed.toFixed(2)} s with trees, ${plain.toFixed(2)} s without`,
	);
	console.log(
		`      90 s of bots: the longest hold in place ${treed.toFixed(2)} s with trees, ${plain.toFixed(2)} s without`,
	);
});

console.log(
	process.exitCode
		? 'check:salmons-trees FAILED'
		: `check:salmons-trees: all ${passed} checks pass`,
);
