// @ts-nocheck — a Node script inside a browser package's `include: ["."]`; its tsconfig has no Node
// types or top-level await, so checking it only adds noise to the package's svelte-check.
// Verify the Wheel's skin (Hold and Win Phase 12c): the def carries the art params beside an
// unchanged `radius`; unset, they read as the coded wheel (no art, labels and the landed outline on,
// plain size); a cleared or nonsense value falls back instead of hiding the coded drawing; the def
// stands for its part and counts in under one name; the editor previews the face and rim at the
// wheel's size, the rim over the part's nodes as the game draws it; and a wheel saved before all
// this gets the params and the stand-in back by id.
//
//   node scripts/test-wheel-skin.mjs
//
// Same esbuild-bundle trick as test-pot-skin.mjs: bundle the real modules and assert against them.
import { rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as esbuild from 'esbuild';

const HERE = dirname(fileURLToPath(import.meta.url));

const bundled = await esbuild.build({
	stdin: {
		contents: `export {
			WHEEL_DEF,
			WHEEL_MOUNT,
			WHEEL_SKIN_PARAMS,
			boundComponentSkin,
			fontParamKeysOf,
			mergeBuiltinCodedParams,
			partStandIn,
			readWheelSkin,
			wheelPrizeLook,
			PRIZE_WHEEL_DEF,
			WHEEL_SEGMENT_DEF,
			WHEEL_LABEL_DEF,
			WHEEL_LANDED_DEF,
			repeaterCountOffsets,
			repeaterSegmentSize,
			wedgeGeometry,
			trianglePoints,
			HOLD_AND_WIN_PIECE_SCREENS,
			resolveComponentParams,
		} from '../src/lib/index.ts';`,
		resolveDir: HERE,
		loader: 'ts',
		sourcefile: 'test-wheel-skin.entry.ts',
	},
	bundle: true,
	platform: 'node',
	format: 'esm',
	write: false,
	logLevel: 'silent',
});

const tmp = join(tmpdir(), `wheel-skin-test-${process.pid}.mjs`);
await writeFile(tmp, bundled.outputFiles[0].text, 'utf8');
let mod;
try {
	mod = await import(pathToFileURL(tmp).href);
} finally {
	await rm(tmp, { force: true });
}

let failures = 0;
const assert = (cond, msg) => {
	if (cond) {
		console.info(`  ✓ ${msg}`);
	} else {
		console.error(`  ✗ ${msg}`);
		failures += 1;
	}
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const def = mod.WHEEL_DEF;
const SKIN_KEYS = mod.WHEEL_SKIN_PARAMS.map((p) => p.key);

console.info('the def');
assert(
	same(
		def.params.map((p) => p.key),
		['radius', ...SKIN_KEYS],
	),
	'radius, then the skin params',
);
const params = mod.resolveComponentParams(def, {});
assert(params.radius === 220, 'the radius default is unchanged');
assert(
	same(
		def.root.children.map((n) => n.bind?.component),
		['HoldAndWinWheelPart'],
	),
	'still the one coded part',
);
assert(def.standsFor === 'HoldAndWinWheelPart', 'it stands for its part');
assert(mod.partStandIn(def) === undefined, 'the built-in binds it: no stand-in');
assert(mod.WHEEL_MOUNT === def.id, 'the part counts in under the built-in id');
assert(
	['faceImage', 'rimImage', 'pointerImage'].every(
		(key) => def.params.find((p) => p.key === key)?.kind === 'image',
	),
	'face, rim and pointer are image params (they ride the image-param art export)',
);
assert(mod.fontParamKeysOf(def).has('labelFontFamily'), 'the label font gets the font picker');

console.info('reading the skin');
const coded = mod.readWheelSkin((key) => params[key]);
assert(
	same(coded, {
		face: undefined,
		rim: undefined,
		pointer: undefined,
		artSize: undefined,
		showLabels: true,
		labelFontFamily: undefined,
		labelFill: undefined,
		labelScale: 1,
		showLanded: true,
		showPointer: true,
	}),
	'unset: the coded wheel (parity)',
);
const read = (values) => mod.readWheelSkin((key) => values[key]);
assert(read({ faceImage: '' }).face === undefined, 'a cleared image reads as unset');
assert(
	read({ labelScale: 0 }).labelScale === 1 && read({ labelScale: -2 }).labelScale === 1,
	'a non-positive label scale falls back to 1',
);
assert(read({ artSize: 0 }).artSize === undefined, 'a zero art size means the wheel’s own');
assert(
	read({ showLabels: false, showLanded: false }).showLabels === false &&
		read({ showLabels: false, showLanded: false }).showLanded === false,
	'labels and the landed outline switch off',
);
assert(read({ showPointer: false }).showPointer === false, 'the coded pointer switches off');
const look = (prize, index) => mod.wheelPrizeLook(prize, index);
assert(
	same(
		[
			look({ type: 'extraCollect' }, 0),
			look({ type: 'extraCollect' }, 1),
			look({ type: 'coinBoost' }, 2),
			look({ type: 'coinBoost' }, 5),
			look({ type: 'jackpot', jackpot: 'MINI' }, 0),
			look({ type: 'jackpot', jackpot: 'MINOR' }, 1),
			look({ type: 'jackpot', jackpot: 'MAJOR' }, 0),
			look({ type: 'jackpot', jackpot: 'GRAND' }, 1),
			look({ type: 'jackpot', jackpot: 'MEGA' }, 0),
		],
		[0, 1, 2, 3, 4, 5, 6, 7, 8],
	),
	'a prize picks its segment look: by type and side, a jackpot by tier',
);
assert(read({ labelFill: 0 }).labelFill === 0, 'black is a colour');
const skinned = read({
	faceImage: 'a::face',
	rimImage: 'a::rim',
	pointerImage: 'a::ptr',
	artSize: 500,
});
assert(
	skinned.face === 'a::face' &&
		skinned.rim === 'a::rim' &&
		skinned.pointer === 'a::ptr' &&
		skinned.artSize === 500,
	'the art and its size',
);

console.info('the editor');
const skin = mod.boundComponentSkin('HoldAndWinWheelPart');
assert(
	same(
		skin?.layers.map((l) => l.imageParam),
		['faceImage', 'rimImage'],
	),
	'previews the face under the rim',
);
assert(
	same(
		skin?.layers.map((l) => !!l.overNodes),
		[false, true],
	),
	'the rim draws over the nodes inside the part, as in the game',
);
assert(
	skin?.widthParam === 'artSize' &&
		skin?.heightParam === 'artSize' &&
		skin?.radiusParam === 'radius',
	'at artSize, else twice the radius — the box the game draws them in',
);

console.info('a wheel saved before the skin');
const saved = { ...def, params: [{ key: 'radius', kind: 'number', default: 220 }] };
delete saved.standsFor;
const merged = mod.mergeBuiltinCodedParams(saved);
assert(
	SKIN_KEYS.every((key) => merged.params.some((p) => p.key === key)),
	'gets every skin param back by id',
);
assert(merged.standsFor === 'HoldAndWinWheelPart', 'gets standsFor back by id');
const flat = { ...merged, root: { ...merged.root, children: [] } };
assert(
	mod.partStandIn(flat) === 'HoldAndWinWheelPart',
	'with its part deleted, the part stands in',
);

console.info('the Prize Wheel: the coded wheel (HoldAndWinWheelArt at radius 220) as plain nodes');
{
	const R = 220;
	const near = (a, b) => Math.abs(a - b) < 1e-9;
	const wheel = mod.PRIZE_WHEEL_DEF;
	const [part, pointer] = wheel.root.children;
	assert(
		part.bind?.component === 'HoldAndWinWheelPart' &&
			part.bind.props.radius === R &&
			part.bind.props.showLabels === false &&
			part.bind.props.showLanded === false &&
			part.bind.props.showPointer === false,
		'its part spins the nodes and draws none of the coded pieces itself',
	);
	assert(
		wheel.standsFor === 'HoldAndWinWheelPart' && wheel.capability === 'holdAndWin',
		'it counts in as the wheel, for Hold and Win only',
	);
	const [segments, rim, hub, labels, landed] = part.children;
	assert(
		same(
			[segments, labels, landed].map((ring) => [
				ring.kind,
				ring.componentId,
				ring.layout.direction,
				ring.count.source,
				ring.anchor,
			]),
			[
				['repeater', 'wheelSegment', 'radial', 'wheelPrizes', { x: 0.5, y: 0.5 }],
				['repeater', 'wheelLabel', 'radial', 'wheelPrizes', { x: 0.5, y: 0.5 }],
				['repeater', 'wheelLanded', 'radial', 'wheelPrizes', { x: 0.5, y: 0.5 }],
			],
		),
		'segments, then labels, then the landed outline, one per prize, in the coded order',
	);
	assert(
		rim.width === 2 * R &&
			rim.borderRadius === R &&
			rim.fillAlpha === 0 &&
			rim.borderWidth === 10 &&
			rim.borderColor === 0xffd24a &&
			near(hub.width, 2 * R * 0.16) &&
			near(hub.borderRadius, R * 0.16) &&
			hub.color === 0xffd24a &&
			hub.borderWidth === 6 &&
			hub.borderColor === 0x7a3d00,
		'the rim and hub circles, as coded, over the segments and under the labels',
	);
	// The coded pointer: (-0.7s, -R-0.9s), (0.7s, -R-0.9s), (0, -R+0.5s), s = 0.14R.
	const sz = R * 0.14;
	const box = { w: pointer.width, h: pointer.height };
	const corners = mod
		.trianglePoints(box.w, box.h)
		.map(([x, y]) => [
			pointer.x + x - (pointer.anchor?.x ?? 0.5) * box.w,
			pointer.y + y - (pointer.anchor?.y ?? 0.5) * box.h,
		]);
	const coded = [
		[-0.7 * sz, -R - 0.9 * sz],
		[0.7 * sz, -R - 0.9 * sz],
		[0, -R + 0.5 * sz],
	];
	assert(
		pointer.shape === 'triangle' &&
			corners.every(([x, y], i) => near(x, coded[i][0]) && near(y, coded[i][1])) &&
			pointer.color === 0xffffff &&
			pointer.borderWidth === 4 &&
			pointer.borderColor === 0x1a1a1a &&
			same(pointer.valueBindings, [{ target: 'visible', source: 'wheelPrizes' }]),
		'the pointer: the coded triangle, fixed beside the part, shown while a wheel is up',
	);

	// Each ring's item, turned about the wheel's centre, lands where the coded wheel draws it.
	const sizeOf = (id) =>
		repeaterDef(id) ? mod.repeaterSegmentSize(repeaterDef(id), 'desktop') : null;
	function repeaterDef(id) {
		return [mod.WHEEL_SEGMENT_DEF, mod.WHEEL_LABEL_DEF, mod.WHEEL_LANDED_DEF].find(
			(d) => d.id === id,
		);
	}
	const placed = (ring, n) => {
		const layout = mod.repeaterCountOffsets(ring, n, sizeOf);
		return layout.offsets.map((o) => {
			const ox = o.x - layout.width / 2;
			const oy = o.y - layout.height / 2;
			const cos = Math.cos(o.rotation);
			const sin = Math.sin(o.rotation);
			return {
				rotation: o.rotation,
				at: (x, y) => [ox + x * cos - y * sin, oy + x * sin + y * cos],
			};
		});
	};
	let geometry = true;
	for (const n of [1, 3, 8, 12]) {
		const half = Math.PI / n;
		const mid = (i) => -Math.PI / 2 + (i * 2 * Math.PI) / n;
		for (const [ring, item] of [
			[segments, mod.WHEEL_SEGMENT_DEF],
			[landed, mod.WHEEL_LANDED_DEF],
		]) {
			placed(ring, n).forEach((seg, i) => {
				for (const wedge of item.root.children) {
					const g = mod.wedgeGeometry(wedge.width, wedge.height, n);
					// A rect is centred on its position unless it says otherwise.
					const left = wedge.x - (wedge.anchor?.x ?? 0.5) * wedge.width;
					const top = wedge.y - (wedge.anchor?.y ?? 0.5) * wedge.height;
					const [cx, cy] = seg.at(left + g.cx, top + g.cy);
					geometry &&=
						near(cx, 0) &&
						near(cy, 0) &&
						near(g.radius, R) &&
						near(g.start + seg.rotation, mid(i) - half) &&
						near(g.end + seg.rotation, mid(i) + half) &&
						wedge.paramBindings?.slices === 'count';
				}
			});
		}
		placed(labels, n).forEach((seg, i) => {
			const text = mod.WHEEL_LABEL_DEF.root.children[0];
			const [x, y] = seg.at(text.x, text.y);
			geometry &&=
				near(x, Math.cos(mid(i)) * R * 0.58) &&
				near(y, Math.sin(mid(i)) * R * 0.58) &&
				near(seg.rotation, mid(i) + Math.PI / 2);
		});
	}
	assert(geometry, 'every segment, label and outline sits where the coded wheel draws it');

	const colours = mod.WHEEL_SEGMENT_DEF.root.children.map((n) => n.color);
	const codedColour = (prize, index) => {
		const jackpots = { MINI: 0x3fbf5a, MINOR: 0x2f7be0, MAJOR: 0xe0452f, GRAND: 0xe0b030 };
		if (prize.type === 'jackpot') return jackpots[prize.jackpot] ?? 0xb06030;
		if (prize.type === 'coinBoost') return index % 2 ? 0x7a3fd0 : 0x9a5fe8;
		return index % 2 ? 0x1f6fb0 : 0x2f8fd0;
	};
	const prizes = [
		{ type: 'extraCollect', count: 1 },
		{ type: 'coinBoost', multiplier: 2 },
		{ type: 'jackpot', jackpot: 'MINI' },
		{ type: 'jackpot', jackpot: 'MINOR' },
		{ type: 'jackpot', jackpot: 'MAJOR' },
		{ type: 'jackpot', jackpot: 'GRAND' },
		{ type: 'jackpot', jackpot: 'MEGA' },
	];
	const shownLook = (look) =>
		mod.WHEEL_SEGMENT_DEF.root.children.filter((node) =>
			node.valueBindings.every((b) => look >= b.threshold !== (b.below === true)),
		);
	assert(
		prizes.every((prize) =>
			[0, 1, 2, 3].every((index) => {
				const shown = shownLook(mod.wheelPrizeLook(prize, index));
				return shown.length === 1 && shown[0].color === codedColour(prize, index);
			}),
		) && colours.length === 9,
		'each prize shows exactly one look, in its coded colour',
	);
	assert(
		mod.WHEEL_SEGMENT_DEF.root.children.every(
			(n) => n.shape === 'wedge' && n.borderWidth === 4 && n.borderColor === 0x1a1a1a,
		),
		'every segment look is a slice outlined as coded',
	);
	const [outline] = mod.WHEEL_LANDED_DEF.root.children;
	assert(
		outline.color === 0xffffff &&
			outline.fillAlpha === 0.18 &&
			outline.borderWidth === 8 &&
			outline.borderColor === 0xffffff &&
			same(outline.valueBindings, [{ target: 'visible', source: 'wheel.prize.{index}.landed' }]),
		'the landed outline, as coded, on its own segment only',
	);
	const label = mod.WHEEL_LABEL_DEF.root.children[0];
	assert(
		same(label.style, {
			align: 'center',
			fontFamily: 'Arial',
			fontWeight: 'bold',
			fontSize: R * 0.09,
			fill: 0xffffff,
			stroke: { color: 0x000000, width: 4 },
		}) &&
			same(label.anchor, { x: 0.5, y: 0.5 }) &&
			mod.WHEEL_LABEL_DEF.params.find((p) => p.key === 'source')?.default ===
				'wheel.prize.{index}.label',
		'the label: the coded text style, reading its own prize',
	);
	assert(
		mod.HOLD_AND_WIN_PIECE_SCREENS.wheel === 'wheel',
		'deleting the Wheel screen keeps the coded wheel off',
	);
}

if (failures > 0) {
	console.error(`\n${failures} assertion(s) failed`);
	process.exit(1);
}
console.info('\nall wheel-skin assertions passed');
