// @ts-nocheck — a Node script inside a browser package's `include: ["."]`; its tsconfig has no Node
// types or top-level await, so checking it only adds noise to the package's svelte-check.
// Verify the Hold and Win coin board's Scene Editor pieces (Phase 13e,
// docs/design/hold-and-win-coin-board.md): the Line Overlay component (a coded part on the Phase 12c
// pattern: counts in as the Line Overlay, stands for its part, skinnable params with the coded look as
// defaults), the coin-board template (the board is a base screen holding the cell tiles and a placed
// Line Overlay; no pots, no locked rows; the counter and Total Win stay feature screens; a Lines
// selector screen at the coded spot), the coded selector's placement for a project with the HUD bar's
// `hud-lines` anchor, and that a plain Hold and Win set is untouched.
//
//   node scripts/test-coin-board-template.mjs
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
			BUILTIN_COMPONENTS,
			HOLD_AND_WIN_COMPONENTS,
			HUD_LINES_NODE,
			LINES_SELECTOR_COMPONENT,
			LINES_SELECTOR_DEF,
			LINES_SELECTOR_PANEL,
			LINES_SELECTOR_SHOW,
			LINES_STEP_DEF,
			LINE_OVERLAY_DEF,
			LINE_OVERLAY_MOUNT,
			STANDARD_MAIN_SIZES_MAP,
			codedLinesSelectorSpot,
			componentOfferedForKind,
			engineOwnedOnly,
			getFullSceneSet,
			linesSelectorSpot,
			mergeBuiltinCodedParams,
			partStandIn,
			resolveComponentParams,
			resolveTransform,
			UI_TEXT,
		} from '../src/lib/index.ts';`,
		resolveDir: HERE,
		loader: 'ts',
		sourcefile: 'test-coin-board-template.entry.ts',
	},
	bundle: true,
	platform: 'node',
	format: 'esm',
	write: false,
	logLevel: 'silent',
});

const tmp = join(tmpdir(), `coin-board-template-test-${process.pid}.mjs`);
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
const nodesOf = (scene) => {
	const out = [];
	const walk = (nodes) =>
		nodes.forEach((n) => {
			out.push(n);
			if (n.kind === 'container') walk(n.children);
		});
	walk(scene?.nodes ?? []);
	return out;
};

console.info('the Line Overlay');
const def = mod.LINE_OVERLAY_DEF;
const [part, ...rest] = def.root.children;
assert(rest.length === 0, 'the root holds only the Lines part');
assert(part.bind?.component === 'LineOverlayPart' && part.children.length === 0, 'a coded part');
assert(def.id === mod.LINE_OVERLAY_MOUNT, 'its id is what it counts in under');
assert(def.standsFor === 'LineOverlayPart', 'it stands for its part');
assert(mod.partStandIn(def) === undefined, '…and needs no stand-in while it binds it');
assert(
	mod.partStandIn({ ...def, root: { ...def.root, children: [] } }) === 'LineOverlayPart',
	'a copy without the part still counts in through a stand-in',
);
const params = mod.resolveComponentParams(def, {});
assert(
	params.lineWidth === 4.2 && params.lineAlpha === 0.8 && params.showTabs === true,
	'the line defaults are the coded look (4.2 px at 0.8, tabs on)',
);
assert(
	params.tabScale === 1 && params.tabTextFill === 0x111111,
	'the tab defaults are the coded look',
);
assert(params.lineColor === undefined, 'no single colour by default: each line keeps its own');
assert(
	mod.HOLD_AND_WIN_COMPONENTS.includes(def) && mod.BUILTIN_COMPONENTS.includes(def),
	'a built-in Hold and Win component',
);
assert(
	mod.componentOfferedForKind(def, 'holdAndWin') && !mod.componentOfferedForKind(def, 'lines'),
	'offered to a Hold and Win project, not a lines one',
);
const saved = { ...def, params: def.params.filter((p) => p.key !== 'tabScale') };
delete saved.standsFor;
const merged = mod.mergeBuiltinCodedParams(saved);
assert(
	merged.params.some((p) => p.key === 'tabScale') && merged.standsFor === 'LineOverlayPart',
	'a copy saved without a param or standsFor gets both back by id',
);

console.info('the coin-board template');
const plain = mod.getFullSceneSet('holdAndWin', { potIds: [] });
const coin = mod.getFullSceneSet('holdAndWin', { coinBoard: true });
const scene = (doc, id) => doc.scenes.find((s) => s.id === id);
const board = scene(coin, 'respinBoard');
assert(
	board && board.role === undefined && board.modeId === undefined,
	'the board is a base screen',
);
assert(board.name === 'Coin board', '…named the Coin board');
assert(
	same(
		board.nodes.map((n) => n.componentId),
		['respinCells', 'lineOverlay'],
	),
	'it holds the cell tiles and a placed Line Overlay (no locked rows)',
);
for (const id of ['respinBackground', 'respinCounter', 'totalWinBar', 'letters']) {
	assert(scene(coin, id)?.modeId === 'holdAndWin', `${id} stays a feature screen`);
}
assert(
	scene(coin, 'jackpotBar') && !scene(coin, 'jackpotBar').role,
	'the jackpot bar is always up',
);
assert(!scene(coin, 'pots'), 'no pots screen, whatever pots are asked for');
assert(
	!scene(mod.getFullSceneSet('holdAndWin', { coinBoard: true, potIds: ['red'] }), 'pots'),
	'…even when pots are named',
);
const base = scene(coin, 'basegame');
assert(
	same(
		base.nodes.map((n) => n.kind),
		['reelGrid', 'componentInstance'],
	),
	'the base game keeps the board position and the message host, nothing else',
);
assert(
	!nodesOf(scene(plain, 'respinBoard')).some((n) => n.componentId === 'lineOverlay'),
	'a plain Hold and Win set places no Line Overlay',
);
assert(
	scene(plain, 'respinBoard').modeId === 'holdAndWin',
	'…and keeps its board a feature screen',
);
assert(
	same(
		coin.scenes.map((s) => s.id),
		plain.scenes
			.map((s) => s.id)
			.flatMap((id) =>
				id === 'lockedRows'
					? ['inactiveCells', 'lineMultiples']
					: id === 'hudBar'
						? [id, 'linesSelector']
						: [id],
			),
	),
	'the same screens, in the same order, as a plain set without pots, but the Locked rows (a coin board never grows) give way to its Inactive cells and Line multiples, and a Lines selector follows the HUD bar',
);
const scaffolded = mod.engineOwnedOnly(coin);
assert(
	nodesOf(scene(scaffolded, 'respinBoard')).some((n) => n.componentId === 'lineOverlay'),
	'the scaffold projection keeps the Line Overlay',
);

console.info('the Lines selector screen');
const close = (a, b) => Math.abs(a - b) < 1e-6;
const plainBar = scene(plain, 'hudBar');
assert(same(scene(coin, 'hudBar'), plainBar), "the HUD bar is a plain set's (no `hud-lines`)");
const selectorScreen = scene(coin, 'linesSelector');
assert(
	selectorScreen?.space === 'standard' &&
		selectorScreen.align?.vertical === 'bottom' &&
		selectorScreen.modeId === undefined,
	'a base screen, bottom-framed in the standard box like the HUD bar',
);
assert(
	selectorScreen.visibleSource === mod.LINES_SELECTOR_SHOW &&
		mod.LINES_SELECTOR_SHOW === 'linesSelectorShow',
	'…shown on `linesSelectorShow`',
);
const [selector, ...others] = selectorScreen.nodes;
assert(
	others.length === 0 && selector.componentId === mod.LINES_SELECTOR_COMPONENT,
	'it holds one Lines Selector',
);
for (const layoutType of Object.keys(mod.STANDARD_MAIN_SIZES_MAP)) {
	const coded = mod.codedLinesSelectorSpot(plainBar, layoutType);
	const t = mod.resolveTransform(selector, layoutType);
	assert(
		t.visible && close(t.x, coded.x) && close(t.y, coded.y) && close(t.scale?.x ?? 1, coded.scale),
		`${layoutType}: placed where the coded selector draws`,
	);
}
assert(
	nodesOf(scene(mod.engineOwnedOnly(coin), 'linesSelector')).some(
		(n) => n.componentId === mod.LINES_SELECTOR_COMPONENT,
	),
	'the scaffold projection keeps it',
);
assert(!scene(plain, 'linesSelector'), 'a plain set has none');

console.info('the Lines Selector, the coded look as plain nodes');
const lines = mod.LINES_SELECTOR_DEF;
const step = mod.LINES_STEP_DEF;
assert(lines.id === mod.LINES_SELECTOR_COMPONENT, 'its id is what it counts in under');
for (const d of [lines, step]) {
	assert(
		mod.HOLD_AND_WIN_COMPONENTS.includes(d) &&
			mod.componentOfferedForKind(d, 'holdAndWin') &&
			!mod.componentOfferedForKind(d, 'lines'),
		`${d.name}: a built-in offered to a Hold and Win project only`,
	);
}
const byId = Object.fromEntries(lines.root.children.map((n) => [n.id, n]));
const { width, height, top } = mod.LINES_SELECTOR_PANEL;
const panel = byId['linesSelector-panel'];
assert(
	width === 200 && height === 135 && top === -20,
	'the panel is the coded 200 × 135, its top 20 above the origin',
);
assert(
	panel.kind === 'rect' &&
		panel.width === width &&
		panel.height === height &&
		panel.borderRadius === 35 &&
		panel.color === 0 &&
		close(panel.y - height / 2, top) &&
		panel.x === 0,
	'…drawn black, rounded 35, centred on its box',
);
const caption = byId['linesSelector-caption'];
assert(
	caption.text === mod.UI_TEXT.lines &&
		same(caption.anchor, { x: 0.5, y: 0 }) &&
		same(caption.style, { fontFamily: 'proxima-nova', fontSize: 45, fill: 0xffffff }),
	'the caption is the coded "Lines", hung from its top centre',
);
const count = byId['linesSelector-count'];
assert(
	count.componentId === 'textBox' &&
		count.params.source === 'coinBoardLines' &&
		count.params.fontSize === 45 &&
		count.y === 67.5,
	'the count is a Text Box on `coinBoardLines`, 1.5 lines down',
);
const fewer = byId['linesSelector-fewer'];
const more = byId['linesSelector-more'];
assert(
	fewer.componentId === step.id &&
		more.componentId === step.id &&
		fewer.x === -63 &&
		more.x === 63 &&
		fewer.y === 67.5 &&
		more.y === 67.5,
	'the − and + sit where the coded buttons do',
);
assert(
	same(fewer.params, { action: 'linesFewer', label: '−' }) &&
		same(more.params, { action: 'linesMore', label: '+' }),
	'…pressing `linesFewer` / `linesMore`',
);
const [on, off] = step.root.children;
const look = (n) => {
	const [fill, border, sign] = n.children;
	return {
		fill: fill.color,
		size: [fill.width, fill.height, fill.borderRadius],
		border: [border.alpha, border.borderWidth, border.borderColor, border.fillAlpha],
		sign: [sign.alpha ?? 1, sign.style.fontWeight, sign.style.fontSize],
		shows: n.valueBindings,
	};
};
assert(
	same(look(on), {
		fill: 0x333333,
		size: [50, 50, 15],
		border: [0.8, 3, 0xffffff, 0],
		sign: [1, '600', 45],
		shows: [{ target: 'visible', param: 'disabled', below: true }],
	}),
	'On: the coded enabled step',
);
assert(
	same(look(off), {
		fill: 0x555555,
		size: [50, 50, 15],
		border: [0.3, 3, 0xffffff, 0],
		sign: [0.4, '600', 45],
		shows: [{ target: 'visible', param: 'disabled' }],
	}),
	'Off: the coded greyed-out step, shown while `disabled`',
);

console.info("the coded selector's placement (a project with the `hud-lines` anchor)");
const coded = mod.codedLinesSelectorSpot(plainBar, 'desktop');
const anchor = {
	id: mod.HUD_LINES_NODE,
	kind: 'container',
	x: coded.x,
	y: coded.y,
	scale: { x: coded.scale, y: coded.scale },
	children: [],
};
const bar = { ...plainBar, nodes: [...plainBar.nodes, anchor] };
assert(same(mod.linesSelectorSpot(bar, 'desktop'), coded), 'at the anchor');
assert(same(mod.linesSelectorSpot(plainBar, 'desktop'), coded), 'no anchor: the coded spot');
const moved = {
	...bar,
	nodes: bar.nodes.map((n) => (n.id === mod.HUD_LINES_NODE ? { ...n, x: 100, y: 50 } : n)),
};
assert(
	same(mod.linesSelectorSpot(moved, 'desktop'), { x: 100, y: 50, scale: coded.scale }),
	'a moved anchor moves the selector',
);
const hidden = {
	...bar,
	nodes: bar.nodes.map((n) =>
		n.id === mod.HUD_LINES_NODE ? { ...n, overrides: { desktop: { visible: false } } } : n,
	),
};
assert(
	same(mod.linesSelectorSpot(hidden, 'desktop'), coded),
	'a hidden anchor falls back to the coded spot (the selector is never lost)',
);

if (failures) {
	console.error(`\n${failures} failure(s).`);
	process.exit(1);
}
console.log('coin-board template: OK');
