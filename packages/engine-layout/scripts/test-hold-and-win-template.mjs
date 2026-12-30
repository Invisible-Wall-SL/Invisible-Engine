// @ts-nocheck — a Node script inside a browser package's `include: ["."]`; its tsconfig has no Node
// types or top-level await, so checking it only adds noise to the package's svelte-check.
// Pin the Hold and Win Scene Editor template (Phase 6, docs/design/hold-and-win.md §6) and prove it
// left every other kind untouched.
//
//   node scripts/test-hold-and-win-template.mjs           # assert
//   node scripts/test-hold-and-win-template.mjs --print   # print the parity hashes (to re-pin)
//
// PARITY: the full scene set, the template and every builtin component def that existed before
// Phase 6 hash to the values pinned below, taken on `main` before the change. A diff here means an
// existing kind's screens or components changed — which the template must never do.
//
// Same esbuild-bundle trick as gen-scene-sets.mjs: the packages are raw TS, so bundle the pure-data
// graph into one ESM file Node can execute.
import { createHash } from 'node:crypto';
import { rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as esbuild from 'esbuild';

const HERE = dirname(fileURLToPath(import.meta.url));

const bundled = await esbuild.build({
	stdin: {
		contents: [
			`export { getFullSceneSet, holdAndWinReferenceLayout, HOLD_AND_WIN_BOARD, HOLD_AND_WIN_HOTFIRE_BOARD, addOnSceneIds, mergeMissingScreens } from '../src/lib/referenceLayouts/index.ts';`,
			`export { getTemplate } from '../src/lib/templates/index.ts';`,
			`export { BUILTIN_COMPONENTS, CELL_TILE_SIZE, COLLECTOR_ROLL_DEFAULTS, DIAL_ROLL_DEFAULTS, LOCKED_PLATE_INSET, componentOfferedForKind } from '../src/lib/builtinComponents.ts';`,
			`export { dialRollSampleStop, placedDialRollKind, resolveDialRollStyle } from '../src/lib/dialRollLook.ts';`,
			`export { BUILTIN_LIBRARY_COMPONENTS } from '../src/lib/builtinLibrary.ts';`,
			`export { isComponentMounted, sceneMountKey, trackComponentMount } from '../src/lib/mountedComponents.ts';`,
			`export { reserveExpandingBoard, expandingBoardReserved, expandingBoardLiftRows } from '../src/lib/referenceLayouts/holdAndWin.ts';`,
			`export { addedRowSeat } from '../../game-config/src/holdAndWin.ts';`,
			`export { DEFAULT_INACTIVE_OVERLAY } from '../../game-config/src/coinBoard.ts';`,
			`export { resolveReelGridFromNode } from '../src/lib/reelGrid.ts';`,
			`export { HOLD_AND_WIN_BANNER_CUE, HOLD_AND_WIN_BANNER_SCREENS, HOLD_AND_WIN_BANNER_SHOW_SOURCES, HOLD_AND_WIN_PIECE_SCREENS, SELF_MOUNTED_BANNER_SCREENS, STAMP_PLACER_SCREENS, bannerScreenShows, isSelfMountedBannerScreen, missingHoldAndWinScreens, withRemovedScreen } from '../src/lib/holdAndWinBanners.ts';`,
			`export { engineOwnedOnly } from '../src/lib/engineOwnedOnly.ts';`,
		].join('\n'),
		resolveDir: HERE,
		loader: 'ts',
		sourcefile: 'test-hold-and-win-template.entry.ts',
	},
	bundle: true,
	platform: 'node',
	format: 'esm',
	write: false,
	logLevel: 'silent',
});

const tmp = join(tmpdir(), `hold-and-win-template-test-${process.pid}.mjs`);
await writeFile(tmp, bundled.outputFiles[0].text, 'utf8');
let mod;
try {
	mod = await import(pathToFileURL(tmp).href);
} finally {
	await rm(tmp, { force: true });
}

const hash = (value) =>
	createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 16);

// `bookOfBorut` is the Book-of reference set (a lines look, not a kind).
const EXISTING_KINDS = ['lines', 'bookOfBorut', 'ways', 'cluster', 'scatter'];
const EXISTING_TEMPLATES = ['lines', 'ways'];

const current = {
	sceneSets: Object.fromEntries(EXISTING_KINDS.map((k) => [k, hash(mod.getFullSceneSet(k))])),
	templates: Object.fromEntries(EXISTING_TEMPLATES.map((k) => [k, hash(mod.getTemplate(k))])),
	components: Object.fromEntries(
		mod.BUILTIN_LIBRARY_COMPONENTS.filter((def) => !def.capability).map((def) => [
			def.id,
			hash(def),
		]),
	),
};

if (process.argv.includes('--print')) {
	console.log(JSON.stringify(current, null, '\t'));
	process.exit(0);
}

const PINNED = {
	sceneSets: {
		lines: '5a0b7dfbcec7837b',
		// book-feature Phase 7: the Book-of set became a reference set of lines — only its doc's
		// `gameType` moved (`bookOf` → `lines`; scenes/bookof.json differs in that line alone).
		bookOfBorut: 'd08b587924b9efdb',
		ways: 'a916b41d79ac520a',
		cluster: '856c7d6f4504389c',
		scatter: 'dc289350e590c719',
	},
	templates: {
		lines: 'd0cfc7cabd389bfc',
		ways: 'd91e190fd13e14a7',
	},
	components: {
		hudReadout: '6f661f0cae53432f',
		button: '1673e469e2732636',
		textBox: 'c7a596493c17425b',
		freeSpinCounter: '558cdb2eef7db645',
		infoBar: 'b9de4b51554077c8',
		loadingIntro: '7f7087a38f02a673',
		transition: '4af3cf66eeaaead6',
		freeSpinIntroVisual: 'd5692d66c8d6226b',
		freeSpinOutroVisual: 'ad4d1cd5c1253f8b',
		win: '71a38a1aec1b23fe',
		tapToContinue: '39cf7fc4059e2116',
		loadingBar: '3604c26577671fe3',
		expandingSymbol: '0861db2dfb2a224b',
		freeSpinIntroSymbolReveal: '7a031172a96f7ca2',
		featureCard: '9fc876968e91e11a',
		confirmDialog: '7d44a35a92e64c1e',
		optionCard: '7e7ba516c11653f5',
		// Phase 11c: the operator platform jackpot belongs to every kind, so its bar is offered to all
		// of them on purpose — a new library entry, not a change to any existing screen or component.
		platformJackpotBar: '76fce9d675bc4c8f',
		// The segmented counter (a count-mode repeater of its segment) counts respins or free spins, so
		// it is offered to every kind — a new library entry no existing screen places.
		segmentedCounter: '01bdca67dc4830f3',
		segmentedCounterSegment: 'efba786993eed387',
		// The seed bridge prop and its pieces (arcade-prop-components P4–P5): `internal`, so no palette
		// offers them, and placed only by a zone-art entry — a new library entry no screen places.
		bridgeProp: '04e9e731d2e8a703',
		bridgePropWater: 'a900bd5172d3611d',
		bridgePropPillar: '8b3bb3999b2061f3',
		bridgePropDeckNear: '57891d1ea6291576',
		bridgePropDeckMiddle: 'b4cc7c5c8def4b60',
		bridgePropDeckFar: 'a583eec213cbf750',
		bridgePropSlope: '37a1254212f0b508',
		// The Pack Reveal (docs/design/pack-reveal.md): placed by any slot kind, so it has no gate.
		packReveal: 'affb582500cef316',
		// The seed tree prop and its piece (arcade-prop-components §10): internal, placed only by a
		// zone-art entry on `tree#`.
		treeProp: 'db63dac765e2d8de',
		treePropTree: '425e8a91dc389535',
		// The foil card, pack and light (pack-template S1): parts any component may place, on no screen
		// of another kind.
		foilCard: 'a143b361d89ffa50',
		foilPack: 'fa4d2e39fa943686',
		foilLight: '64a5710697544e6e',
	},
};

let failures = 0;
const assert = (cond, msg) => {
	if (!cond) {
		failures++;
		console.error(`FAIL: ${msg}`);
	}
};

for (const group of ['sceneSets', 'templates', 'components']) {
	for (const [id, pinned] of Object.entries(PINNED[group])) {
		assert(
			current[group][id] === pinned,
			`${group}.${id} changed (${current[group][id]} ≠ ${pinned})`,
		);
	}
	for (const id of Object.keys(current[group])) {
		assert(
			id in PINNED[group],
			`${group}.${id} is new and unpinned — a new shared piece must be kind-gated`,
		);
	}
}

// ─── The Hold and Win scene set ───────────────────────────────────────────────────────────────

const doc = mod.getFullSceneSet('holdAndWin');
const sceneById = new Map(doc.scenes.map((scene) => [scene.id, scene]));
// A collector bonus with enhancements (Phase 14b) adds its own screens on request only.
const enhanced = mod.getFullSceneSet('holdAndWin', { enhancements: true });
const enhancedById = new Map(enhanced.scenes.map((scene) => [scene.id, scene]));
const ENHANCEMENT_SCREENS = [
	'enhancements',
	'dialRoll',
	'enhancementsBanner',
	'superBonusBanner',
	'featureTopUpBanner',
];
const walk = (nodes, out = []) => {
	for (const node of nodes) {
		out.push(node);
		if (node.children) walk(node.children, out);
	}
	return out;
};
const instancesIn = (scene) => walk(scene.nodes).filter((n) => n.kind === 'componentInstance');

const FEATURE = [
	'respinBackground',
	'respinBoard',
	'lockedRows',
	'respinCounter',
	'flightLabels',
	'totalWinBar',
	'letters',
	'wheel',
	'featureIntro',
	'jackpotWin',
	'featureOutro',
];
const ALWAYS = ['loading', 'background', 'basegame', 'basegameOverlays', 'jackpotBar', 'pots'];
const BASE_BEATS = ['luckySpin', 'buyFeature', 'buyConfirm', 'hudBar', 'hudCorners'];
for (const id of [...FEATURE, ...ALWAYS, ...BASE_BEATS]) {
	assert(sceneById.has(id), `missing scene ${id}`);
}
for (const id of ['specialBook', 'freeSpinIntro', 'freeSpinCounter', 'freeSpinOutro', 'freegame']) {
	assert(!sceneById.has(id), `${id} is a free-spin / Book-of screen — not in the default set`);
}
for (const id of FEATURE) {
	const scene = sceneById.get(id);
	assert(
		scene?.role === 'mode' && scene.modeId === 'holdAndWin',
		`${id} is not a holdAndWin mode screen`,
	);
}
for (const id of [...ALWAYS, 'luckySpin']) {
	assert(sceneById.get(id)?.role !== 'mode', `${id} must show outside the feature`);
}
assert(sceneById.get('loading')?.role === 'loading', 'loading keeps its role');

// One message host, in the base game (it stays mounted under the respin board).
const hosts = doc.scenes.flatMap((scene) =>
	instancesIn(scene)
		.filter((n) => n.componentId === 'infoBar')
		.map(() => scene.id),
);
assert(hosts.length === 1 && hosts[0] === 'basegame', `one infoBar, in basegame (got ${hosts})`);

// Every instance resolves to a built-in and survives the scaffold projection.
const builtinIds = new Set(mod.BUILTIN_COMPONENTS.map((def) => def.id));
const scaffold = mod.engineOwnedOnly(doc);
assert(
	scaffold.scenes.length === doc.scenes.length,
	'the scaffold keeps every screen, the banner screens included',
);
for (const id of ENHANCEMENT_SCREENS) {
	assert(!sceneById.has(id), `${id} is in the set without enhancements`);
}
// The dials stand above the board in the base game too (the partner's game); the banners are the
// feature's.
assert(enhancedById.get('enhancements')?.role === undefined, 'enhancements is not a base screen');
for (const id of ['enhancementsBanner', 'superBonusBanner']) {
	assert(enhancedById.get(id)?.modeId === 'holdAndWin', `${id} is not a holdAndWin mode screen`);
}
// A surprise trigger tops the board up in the base game, before the feature opens.
assert(
	enhancedById.get('featureTopUpBanner')?.role === undefined,
	'featureTopUpBanner is a base-game screen',
);
assert(
	enhanced.scenes.filter((s) => !ENHANCEMENT_SCREENS.includes(s.id)).length === doc.scenes.length,
	'the enhancements option adds only its own screens',
);
{
	const dials = enhancedById
		.get('enhancements')
		.nodes.filter((n) => n.bind?.component === 'EnhancementDialPart');
	assert(
		JSON.stringify(dials.map((n) => n.bind.props.kind)) ===
			JSON.stringify(['extraRow', 'boost', 'multiply', 'extraRespins']),
		'the Enhancements screen places the four dials, Expand to Respin',
	);
	// A collector roll (Game Config `holdAndWin.collectorRoll`) adds its own screen and replaces the
	// Boost and Multiply dials; without the option nothing of it is in any set.
	const rolled = mod.getFullSceneSet('holdAndWin', { enhancements: true, collectorRoll: true });
	const rolledById = new Map(rolled.scenes.map((scene) => [scene.id, scene]));
	for (const set of [doc, enhanced]) {
		assert(
			!set.scenes.some((scene) => scene.id === 'collectorRoll') &&
				!JSON.stringify(set).includes('"collectorRoll"'),
			'no Collector roll screen or component without the collectorRoll option',
		);
	}
	const rollScreen = rolledById.get('collectorRoll');
	assert(
		rollScreen?.role === 'mode' && rollScreen.modeId === 'holdAndWin',
		'the Collector roll screen is a holdAndWin mode screen',
	);
	assert(
		JSON.stringify(instancesIn(rollScreen).map((n) => n.componentId)) === '["collectorRoll"]',
		'the Collector roll screen places one Collector Roll',
	);
	const rolledDials = rolledById
		.get('enhancements')
		.nodes.filter((n) => n.bind?.component === 'EnhancementDialPart');
	assert(
		JSON.stringify(rolledDials.map((n) => n.bind.props.kind)) ===
			JSON.stringify(['extraRow', 'extraRespins']),
		'under a collector roll the Enhancements screen places Expand and Respin only',
	);
	assert(
		rolledDials[0].x + rolledDials[1].x === dials[0].x + dials[3].x,
		'the two dials stay centred where the four were',
	);
	assert(
		rolled.scenes.length === enhanced.scenes.length &&
			!rolledById.has('dialRoll') &&
			JSON.stringify(
				rolled.scenes.filter((s) => !['collectorRoll', 'enhancements'].includes(s.id)),
			) ===
				JSON.stringify(enhanced.scenes.filter((s) => !['dialRoll', 'enhancements'].includes(s.id))),
		'the collectorRoll option swaps the Dial roll screen for its own and changes the dials',
	);
	const rollDef = mod.BUILTIN_COMPONENTS.find((d) => d.id === 'collectorRoll');
	assert(
		rollDef?.capability === 'holdAndWin' &&
			rollDef.root.children[0].bind.component === 'CollectorRollPart' &&
			JSON.stringify(rollDef.params.map((p) => p.key)) ===
				JSON.stringify(Object.keys(mod.COLLECTOR_ROLL_DEFAULTS)) &&
			rollDef.params.every((p) => p.default === mod.COLLECTOR_ROLL_DEFAULTS[p.key]),
		'the Collector Roll is a Hold and Win component whose params are its look',
	);
	assert(
		mod.STAMP_PLACER_SCREENS.includes('collectorRoll') &&
			mod
				.missingHoldAndWinScreens(rolled.scenes, enhanced.scenes, [])
				.map((scene) => scene.id)
				.join() === 'collectorRoll' &&
			mod.missingHoldAndWinScreens(rolled.scenes, enhanced.scenes, ['collectorRoll']).length === 0,
		'the game mounts the Collector roll screen itself, and Add to layout offers it until deleted',
	);
	// The dials' roll (docs/design/hold-and-win-enhancements.md §7): with enhancements the set places
	// two Dial Rolls on their own mode screen, each drawing its own kind's strip where it stands, on
	// its dial; the dials themselves are the nodes they were.
	const dialRoll = enhancedById.get('dialRoll');
	assert(
		dialRoll?.role === 'mode' && dialRoll.modeId === 'holdAndWin',
		'the Dial roll screen is a holdAndWin mode screen',
	);
	assert(
		JSON.stringify(instancesIn(dialRoll).map((n) => [n.id, n.componentId, n.params])) ===
			JSON.stringify(
				['boost', 'multiply'].map((kind) => [
					`dial-roll-${kind}`,
					'dialRoll',
					{ place: 'here', dials: kind },
				]),
			),
		'the Dial roll screen places a Boost roll and a Multiply roll, each drawn where it stands',
	);
	{
		const order = enhanced.scenes.map((scene) => scene.id);
		assert(
			order.indexOf('dialRoll') > order.indexOf('enhancements'),
			'the Dial roll screen stacks over the Enhancements screen, so a roll draws over its dial',
		);
		const before = enhanced.scenes.filter((scene) => scene.id !== 'dialRoll');
		const merged = mod.mergeMissingScreens(before, enhanced.scenes, ['dialRoll']).map((s) => s.id);
		assert(
			merged.indexOf('dialRoll') === merged.indexOf('enhancements') + 1,
			'added to an existing layout, the Dial roll screen lands right over the Enhancements screen',
		);
	}
	for (const kind of ['boost', 'multiply']) {
		const roll = dialRoll.nodes.find((n) => n.id === `dial-roll-${kind}`);
		const dial = dials.find((n) => n.bind.props.kind === kind);
		assert(
			roll.x === dial.x &&
				roll.y === dial.y &&
				JSON.stringify(roll.overrides) === JSON.stringify(dial.overrides),
			`the ${kind} roll stands on its dial in every layout`,
		);
	}
	{
		// A Dial Roll saved before `place` hands its look to the dials, as it did; one placed `here`
		// draws one kind: the one it names, or inside a dial that dial's.
		const style = (params) => mod.resolveDialRollStyle((key) => params[key]);
		const legacy = style({});
		assert(
			legacy.place === 'onDial' && legacy.dials === 'both' && legacy.skewX === 0,
			'a Dial Roll with no place param draws on the dials, for both',
		);
		assert(
			style({ place: 'elsewhere' }).place === 'onDial' && style({ place: 'here' }).place === 'here',
			'only "here" places a roll',
		);
		const here = style({ place: 'here' });
		assert(
			mod.placedDialRollKind(style({ place: 'here', dials: 'multiply' }), 'boost') === 'multiply' &&
				mod.placedDialRollKind(here, 'boost') === 'boost' &&
				mod.placedDialRollKind(here, 'extraRow') === undefined &&
				mod.placedDialRollKind(here, undefined) === undefined,
			'a placed roll draws the kind it names, else its enclosing Boost or Multiply dial’s, else none',
		);
		assert(
			mod.placedDialRollKind(here, undefined, 'enhancement:multiply') === 'multiply' &&
				mod.placedDialRollKind(here, undefined, 'enhancement:extraRow') === undefined &&
				mod.placedDialRollKind(here, undefined, 'letter:boost') === undefined,
			'a placed roll in a dial component’s art, beside its dial part, draws that dial’s kind',
		);
		assert(
			style({ fontSize: 40 }).height === 60 &&
				style({ fontSize: 40, height: 90 }).height === 90 &&
				style({}).autoFit === true &&
				style({ autoFit: false }).autoFit === false,
			'the window is 1.5 labels high until it is given a height, and fits its labels unless told not to',
		);
		assert(
			style({}).stopReel === 0 &&
				style({}).stopDelay === 0 &&
				style({}).stopTime === 0 &&
				style({ stopReel: 2 }).stopReel === 2 &&
				style({ stopReel: -1, stopDelay: -5 }).stopReel === 0 &&
				style({ stopReel: -1, stopDelay: -5 }).stopDelay === 0 &&
				style({ stopDelay: 400 }).stopDelay === 400,
			'a roll stops with its hit or miss unless it names a reel or a delay',
		);
		assert(
			mod.dialRollSampleStop(style({ dials: 'boost' })) === '+3.00' &&
				mod.dialRollSampleStop(here) === '×3',
			'the editor previews a hit of the roll’s kind',
		);
	}
	assert(
		!doc.scenes.some((scene) => scene.id === 'dialRoll') &&
			!JSON.stringify(doc).includes('dialRoll'),
		'no Dial roll screen or component without the enhancements option',
	);
	const dialRollDef = mod.BUILTIN_COMPONENTS.find((d) => d.id === 'dialRoll');
	assert(
		dialRollDef?.capability === 'holdAndWin' &&
			dialRollDef.root.children[0].bind.component === 'DialRollPart' &&
			JSON.stringify(dialRollDef.params.map((p) => p.key).sort()) ===
				JSON.stringify(Object.keys(mod.DIAL_ROLL_DEFAULTS).sort()) &&
			dialRollDef.params.every((p) => p.default === mod.DIAL_ROLL_DEFAULTS[p.key]) &&
			mod.DIAL_ROLL_DEFAULTS.missText === 'X',
		'the Dial Roll is a Hold and Win component whose params are its look; its miss stop is an X',
	);
	{
		// An existing collector + enhancements layout: every screen but the new one.
		const before = enhanced.scenes.filter((scene) => scene.id !== 'dialRoll');
		assert(
			mod.STAMP_PLACER_SCREENS.includes('dialRoll') &&
				mod
					.missingHoldAndWinScreens(enhanced.scenes, before, [])
					.map((scene) => scene.id)
					.join() === 'dialRoll' &&
				mod.missingHoldAndWinScreens(enhanced.scenes, before, ['dialRoll']).length === 0,
			'the game mounts the Dial roll screen itself, and Add to layout offers it until deleted',
		);
	}
	// Each dial is the coded one drawn exactly: a group per state, shown while its state value is
	// that state's index, with the coded plate and label, and on a miss the red X.
	for (const dial of dials) {
		const kind = dial.bind.props.kind;
		const source = `enhancement.${kind}.state`;
		assert(dial.bind.props.pulseScale === 1.25, `${kind}: the dial pulses from 125%`);
		assert(
			JSON.stringify(dial.children.map((n) => n.label)) ===
				JSON.stringify(['Off', 'On', 'Hit', 'Miss']),
			`${kind}: the dial has its four states`,
		);
		dial.children.forEach((group, index) => {
			const shows = (value) =>
				group.valueBindings.every((b) => {
					const above = value >= b.threshold;
					return b.source === source && (b.below ? !above : above);
				});
			assert(
				[0, 1, 2, 3].every((value) => shows(value) === (value === index)),
				`${kind}/${group.label}: shown only at state ${index}`,
			);
			const [plate, label] = group.children;
			assert(
				plate.kind === 'rect' && plate.width === 74.4 && plate.borderRadius === 37.2,
				`${kind}/${group.label}: the coded round plate`,
			);
			assert(
				label.params.source === `enhancement.${kind}.label` &&
					label.params.fontSize === (group.label === 'Hit' ? 18 : 12),
				`${kind}/${group.label}: the coded label`,
			);
		});
		const [off, , , miss] = dial.children;
		assert(
			off.alpha === 0.55 && off.children[0].fillAlpha === 0.6,
			`${kind}: the off dial is dimmed`,
		);
		assert(
			miss.children[2]?.params.text === '✕' && miss.children[2].params.fill === 0xff4a4a,
			`${kind}: a miss shows the red X`,
		);
	}
	assert(
		instancesIn(enhancedById.get('enhancements')).some(
			(n) => n.params?.source === 'collectorsTotal',
		),
		"the Enhancements screen shows the collectors' total",
	);
	const anteIn = (set) =>
		walk(set.scenes.find((sc) => sc.id === 'hudBar').nodes).filter(
			(n) => n.componentId === 'button' && n.params?.action === 'ante',
		);
	const ante = anteIn(enhanced);
	assert(
		ante.length === 1 && ante[0].params.visibleSource === 'anteFeature',
		'the enhancements HUD has one ante switch, shown while the game has one',
	);
	assert(!anteIn(doc).length, 'a HUD without the enhancements option has an ante switch');
	assert(
		JSON.stringify(
			enhanced.scenes.find((sc) => sc.id === 'hudBar').nodes.filter((n) => n.id !== 'hud-btn-ante'),
		) === JSON.stringify(sceneById.get('hudBar').nodes),
		'the ante switch is the only change to the HUD bar',
	);
	const dial = mod.BUILTIN_COMPONENTS.find((d) => d.id === 'enhancementDial');
	assert(
		dial?.capability === 'holdAndWin' && dial.signalScopeKind === 'enhancement',
		'the Enhancement Dial is kind-gated and scoped by enhancement',
	);
}
assert(
	scaffold.scenes.filter((s) => mod.SELF_MOUNTED_BANNER_SCREENS.includes(s.id)).length ===
		doc.scenes.filter((s) => mod.SELF_MOUNTED_BANNER_SCREENS.includes(s.id)).length,
	'a new game lacks a banner screen',
);
for (const scene of doc.scenes.filter((s) => !mod.SELF_MOUNTED_BANNER_SCREENS.includes(s.id))) {
	const kept = scaffold.scenes.find((s) => s.id === scene.id);
	for (const node of instancesIn(scene)) {
		assert(builtinIds.has(node.componentId), `${scene.id}/${node.id}: unknown ${node.componentId}`);
	}
	assert(
		instancesIn(kept).length === instancesIn(scene).length,
		`${scene.id}: the scaffold dropped an engine piece`,
	);
}
const PLACED = ['prizeWheel', 'respinCells', 'lockedRow', 'flightLabels'];
for (const id of PLACED) {
	assert(
		doc.scenes.some((scene) => instancesIn(scene).some((n) => n.componentId === id)),
		`the template places no ${id}`,
	);
}
// The pots and the column letters are the coded ones drawn as plain nodes, exactly, inside their
// parts (`HoldAndWinPot.svelte`, `HoldAndWinLetter.svelte`).
{
	const json = (value) => JSON.stringify(value);
	const pots = doc.scenes.find((s) => s.id === 'pots').nodes;
	assert(
		json(pots.map((n) => n.bind?.component === 'PotMeter' && n.bind.props.meter)) ===
			json(['red', 'blue', 'green']),
		'the pots screen draws one Pot Meter part per pot',
	);
	const [plate, bar, level, activates] = pots[0].children;
	assert(
		plate.kind === 'rect' &&
			plate.width === 96 &&
			plate.height === 19.2 &&
			plate.borderRadius === 9.6 &&
			plate.color === 0 &&
			plate.fillAlpha === 0.6 &&
			plate.borderWidth === 3 &&
			plate.borderColor === 0xe0452f,
		'a pot plate is the coded one, ringed in the pot colour',
	);
	assert(
		bar.kind === 'rect' &&
			bar.x === -48 &&
			bar.anchor.x === 0 &&
			bar.color === 0xe0452f &&
			json(bar.valueBindings[0]) ===
				json({
					target: 'width',
					source: 'meter.red.share',
					inMin: 0,
					inMax: 1,
					outMin: 0,
					outMax: 96,
				}),
		'a pot level bar grows from the left end with the share',
	);
	assert(
		level.params.source === 'meter.red.label' &&
			level.params.verticalAlign === 'bottom' &&
			level.params.fontSize === 120 * 0.14 &&
			level.y + level.params.boxHeight / 2 === -(9.6 + 19.2 * 0.15) &&
			activates.params.source === 'meter.red.activates' &&
			activates.params.verticalAlign === 'top' &&
			activates.params.fontSize === 12 &&
			activates.y - activates.params.boxHeight / 2 === 9.6 + 19.2 * 0.15,
		'a pot label sits off the bar as the coded label does',
	);
	const strip = doc.scenes.find((s) => s.id === 'letters').nodes[0];
	assert(strip.bind?.component === 'LettersStrip', 'the letters sit inside the Letters Strip part');
	assert(
		json(strip.children.map((n) => [n.x, n.bind.props.reel])) ===
			json([-240, -120, 0, 120, 240].map((x, reel) => [x, reel])),
		'one letter per reel, over its reel',
	);
	const [dim, lit] = strip.children[0].children;
	assert(
		dim.params.source === 'letter.0.letter' &&
			dim.params.fill === 0x6b6b6b &&
			dim.params.strokeColor === 0 &&
			dim.alpha === 0.45 &&
			dim.valueBindings[0].below === true &&
			lit.params.fill === 0xffd24a &&
			lit.params.strokeColor === 0x7a3d00 &&
			lit.alpha === undefined &&
			lit.valueBindings[0].source === 'letter.0.lit' &&
			lit.params.fontSize === 120 * 0.36,
		'a letter is dim grey until its column completes, then gold',
	);
}
// The jackpot bar and the total win bar are the built-in panels drawn as plain nodes: the caption
// over the live value, at the built-in's sizes, inside the panel's part.
{
	const panel = (node, caption, source) =>
		node?.children?.[0]?.kind === 'text' &&
		node.children[0].text === caption &&
		node.children[0].y === 96 * -0.2 &&
		node.children[0].style.fontFamily === 'proxima-nova' &&
		node.children[0].style.fontSize === 22 &&
		node.children[0].style.fill === 0xffffff &&
		node.children[1]?.params.source === source &&
		node.children[1].y === 96 * 0.18 &&
		node.children[1].params.fontFamily === 'proxima-nova' &&
		node.children[1].params.fontSize === 34 &&
		node.children[1].params.fill === 0xffd35c;
	const bar = doc.scenes.find((s) => s.id === 'jackpotBar')?.nodes[0];
	const tiers = ['mini', 'minor', 'major', 'grand'];
	assert(bar?.children?.length === 4, 'the jackpot bar has four tiles');
	tiers.forEach((tier, index) => {
		const tile = bar?.children?.[index];
		assert(
			tile?.bind?.component === 'JackpotTilePart' &&
				tile.bind.props.source === `jackpot.${tier}` &&
				tile.x === (index - 1.5) * 256,
			`the ${tier} tile is a Jackpot Tile part, 256 apart`,
		);
		assert(
			panel(tile, tier.toUpperCase(), `jackpot.${tier}`),
			`the ${tier} tile is drawn as built`,
		);
	});
	const totalScene = doc.scenes.find((s) => s.id === 'totalWinBar');
	const total = totalScene?.nodes[0];
	assert(
		total?.bind?.component === 'TotalWinBarPart' &&
			totalScene.visibleSource === 'respinCounterShow',
		'the total win bar is its part, shown for the whole feature',
	);
	assert(panel(total, 'TOTAL WIN', 'featureTotal'), 'the total win bar is drawn as built');
}
// The respin counter is the coded one drawn exactly: its line inside the counter's part (which
// pulses it and catches the "+N"), the active modifiers under it.
{
	const counter = doc.scenes.find((s) => s.id === 'respinCounter')?.nodes[0];
	const part = counter?.children?.find((n) => n.bind?.component === 'RespinCounterPart');
	const line = part?.children?.[0];
	const modifiers = counter?.children?.find((n) => n.params?.source === 'activeModifiers');
	assert(part?.bind.props.pulseScale === 1.35, 'the counter pulses from 135%, as the coded one');
	assert(
		line?.params.source === 'respinCounterText' &&
			line.params.fontSize === 36 &&
			line.params.fill === 0xffffff &&
			line.params.fontWeight === 'bold' &&
			line.params.strokeWidth === 6,
		'the counter line is the coded "RESPINS 3"',
	);
	assert(
		modifiers?.y === 26.4 &&
			modifiers.params.fontSize === 12 &&
			modifiers.params.fill === 0xffe08a &&
			modifiers.params.strokeWidth === 4,
		'the active modifiers sit under the counter, as coded',
	);
}

// Kind gating: offered to Hold and Win only; every other built-in still offered everywhere. The pot
// parts are gated on `pots`, so the pots overlay add-on (docs/design/pots-overlay.md §4) offers
// them to any kind, and nothing else of the feature; a Hold and Win block offers all of it.
const GATED = [
	...PLACED,
	'lockedCell',
	'wheel',
	'wheelSegment',
	'wheelLabel',
	'wheelLanded',
	'potMeter',
	'lettersStrip',
	'respinCounter',
	'jackpotBar',
	'totalWinBar',
	'jackpotTile',
	'letterTile',
	'cellTile',
	'lineOverlay',
	'enhancementDial',
	'collectorRoll',
	'dialRoll',
	'flightLabel',
	'lineMultiples',
	'lineMultiple',
	'inactiveCells',
	'inactiveCell',
	'linesSelector',
	'linesStep',
];
const POTS = ['potMeter'];
for (const def of mod.BUILTIN_COMPONENTS) {
	const gated = GATED.includes(def.id);
	const pots = POTS.includes(def.id);
	assert(
		!gated || def.capability === (pots ? 'pots' : 'holdAndWin'),
		`${def.id} is not kind-gated (${def.capability})`,
	);
	// An `internal` def is placed by the engine, never offered: the palette rule is "no kind".
	if (def.internal) {
		assert(
			!mod.componentOfferedForKind(def, 'holdAndWin') && !mod.componentOfferedForKind(def, 'lines'),
			`${def.id} is internal yet offered`,
		);
		continue;
	}
	assert(mod.componentOfferedForKind(def, 'holdAndWin'), `${def.id} hidden from Hold and Win`);
	assert(
		mod.componentOfferedForKind(def, 'holdAndWin', { potsOverlay: true }),
		`${def.id} hidden from Hold and Win with the overlay`,
	);
	for (const kind of [...EXISTING_KINDS, 'myCustomKind', undefined]) {
		assert(
			mod.componentOfferedForKind(def, kind) === !gated,
			`${def.id} offered wrongly to ${kind}`,
		);
		assert(
			mod.componentOfferedForKind(def, kind, { holdAndWin: false, potsOverlay: false }) === !gated,
			`${def.id} offered wrongly to ${kind} with both add-ons off`,
		);
		assert(
			mod.componentOfferedForKind(def, kind, { potsOverlay: true }) === (!gated || pots),
			`${def.id} offered wrongly to ${kind} with the pots overlay`,
		);
		assert(
			mod.componentOfferedForKind(def, kind, { holdAndWin: true }),
			`${def.id} hidden from ${kind} with a Hold and Win block`,
		);
	}
}
const byId = (id) => mod.BUILTIN_COMPONENTS.find((d) => d.id === id);
assert(
	mod.componentOfferedForKind(byId('potMeter'), 'lines', { potsOverlay: true }),
	'a Book-of overlay host is offered the Pot Meter',
);
assert(
	!mod.componentOfferedForKind(byId('respinCells'), 'lines', { potsOverlay: true }),
	'…but not the respin cell tiles',
);
const pot = byId('potMeter');
const fork = { ...pot, capability: undefined, scope: 'project' };
assert(
	!mod.componentOfferedForKind(fork, 'lines'),
	'a saved copy of a gated built-in keeps its gate',
);
assert(
	mod.componentOfferedForKind(fork, 'lines', { potsOverlay: true }),
	'…and its gate is the built-in’s `pots`',
);
assert(
	!mod.componentOfferedForKind({ ...byId('respinCounter'), capability: undefined }, 'lines', {
		potsOverlay: true,
	}),
	'a saved respin counter stays off an overlay host',
);

// The template names every Hold and Win screen and pins no board shape (5×3 and 3×3 both fit).
const template = mod.getTemplate('holdAndWin');
assert(template && !template.board, 'the holdAndWin template exists and pins no board');
for (const id of [...FEATURE, 'jackpotBar', 'pots', 'luckySpin']) {
	assert(
		template?.scenes.some((scene) => scene.id === id),
		`the template lacks ${id}`,
	);
}
assert(
	!template?.scenes.some((scene) => scene.id.startsWith('freeSpin')),
	'the template has free-spin screens',
);

// Placement: on both boards, in every layout type, every persistent piece sits inside the main box
// and clear of the board. (The wheel and the beat screens cover the board on purpose.)
const SIZE = {
	'respin-counter': [240, 96],
	'jackpot-bar': [1008, 96],
	'total-win-bar': [360, 96],
	totalWinBar: [360, 96],
	jackpotBar: [1008, 96],
	PotMeter: [120, 70],
	infoBar: [504, 86],
	textBox: [260, 30],
};
// Reserving an expanding board's area (11b follow-up): the scaffold path and the editor action share
// one helper; it is absolute (reserving twice changes nothing) and touches only the reel grid.
{
	const plain = mod.getFullSceneSet('holdAndWin');
	assert(!mod.expandingBoardReserved(plain, 6), 'an unexpanded scaffold does not reserve 6 rows');
	const once = mod.reserveExpandingBoard(plain, 6);
	const twice = mod.reserveExpandingBoard(once, 6);
	assert(JSON.stringify(once) === JSON.stringify(twice), 'reserving twice changes nothing');
	assert(mod.expandingBoardReserved(once, 6), 'a reserved doc reads as reserved');
	const gridOf = (d) =>
		walk(d.scenes.find((sc) => sc.id === 'basegame').nodes).find((n) => n.kind === 'reelGrid');
	const g0 = gridOf(plain);
	const g1 = gridOf(once);
	assert(
		g1.x === g0.x && g1.y === g0.y && JSON.stringify(g1.overrides) === JSON.stringify(g0.overrides),
		'the grid node does not move',
	);
	assert(
		g1.cellSize === 66 && g1.boardNudgeRows === -1.5 && g1.boardNudgeY === undefined,
		`6 rows reserve 66 px cells nudged up 1.5 rows (got ${g1.cellSize}, ${g1.boardNudgeRows})`,
	);
	const withOption = mod.getFullSceneSet('holdAndWin', { maxRows: 6 });
	assert(
		gridOf(withOption).cellSize === 66 && gridOf(withOption).boardNudgeRows === -1.5,
		'getFullSceneSet takes maxRows',
	);
	assert(
		JSON.stringify(mod.getFullSceneSet('lines', { maxRows: 6 })) ===
			JSON.stringify(mod.getFullSceneSet('lines')),
		'other kinds ignore maxRows',
	);
	assert(mod.expandingBoardReserved(plain, 3), 'a board that never grows is always reserved');

	// Rows added ABOVE (Game Config `addRowsAt: 'above'`, Getting Hot's Expand / Force 5): the reserve
	// lowers the board by half its extra rows instead of lifting it, so the grown block still sits
	// where the base board's centre was; the scaffold and the Locked rows handle follow.
	const above = mod.reserveExpandingBoard(plain, 6, [], 'above');
	assert(
		gridOf(above).cellSize === 66 && gridOf(above).boardNudgeRows === 1.5,
		`rows added above nudge the board DOWN 1.5 rows (got ${gridOf(above).boardNudgeRows})`,
	);
	assert(mod.expandingBoardReserved(above, 6, [], 'above'), 'an above reserve reads as reserved');
	assert(
		!mod.expandingBoardReserved(above, 6),
		'and not as a below one, so Reserve offers the swap',
	);
	const swapped = gridOf(mod.reserveExpandingBoard(once, 6, [], 'above'));
	assert(swapped.boardNudgeRows === 1.5, 'reserving above over a below reserve flips the nudge');
	const seededAbove = mod.getFullSceneSet('holdAndWin', { maxRows: 6, addRowsAt: 'above' });
	assert(gridOf(seededAbove).boardNudgeRows === 1.5, 'getFullSceneSet takes addRowsAt');
	const lockedRowsY = (d) =>
		walk(d.scenes.flatMap((sc) => sc.nodes)).find((n) => n.id === 'locked-rows').y;
	const centreY = gridOf(withOption).y;
	assert(
		lockedRowsY(withOption) > centreY &&
			lockedRowsY(seededAbove) < centreY &&
			lockedRowsY(seededAbove) - centreY === centreY - lockedRowsY(withOption),
		'the Locked rows handle sits above the base grid when the rows open above',
	);
	const moded = mod.getFullSceneSet('holdAndWin', {
		maxRows: 5,
		respinModes: [
			{ id: 'holdAndWin', maxRows: 5 },
			{ id: 'force', maxRows: 5, addRowsAt: 'above' },
		],
	});
	const lockedY = (id) => walk(moded.scenes.flatMap((sc) => sc.nodes)).find((n) => n.id === id).y;
	assert(
		lockedY('locked-rows') > centreY && lockedY('locked-rows-force') < centreY,
		"a respin mode's own addRowsAt lays its screens out for rows above",
	);
}

// THE RESERVE HOLDS ON A SCALED GRID. The game adds the board nudge in layout px OUTSIDE the grid's
// per-layout scale (`boardLayout()`), so a px lift sized from the unscaled cell fell short on every
// scaled layout (Getting Hot: scale 2.59 desktop, 1.46 portrait — its grown 5-row board ran off the
// bottom). Read through the game's own resolver, the reserved grown block is centred on where the base
// board's centre was, in every layout, whatever that layout's scale.
{
	const plain = mod.getFullSceneSet('holdAndWin');
	const scales = { desktop: 2.59, landscape: 1.8, tablet: 1.2, portrait: 1.46 };
	const scaled = {
		...plain,
		scenes: plain.scenes.map((sc) => ({
			...sc,
			nodes: sc.nodes.map((n) => {
				if (n.kind !== 'reelGrid') return n;
				const overrides = { ...n.overrides };
				for (const [type, k] of Object.entries(scales)) {
					if (type === 'desktop') continue;
					overrides[type] = { ...overrides[type], scale: { x: k, y: k } };
				}
				return {
					...n,
					cellSize: 40,
					scale: { x: scales.desktop, y: scales.desktop },
					overrides,
				};
			}),
		})),
	};
	const gridOf = (d) =>
		walk(d.scenes.find((sc) => sc.id === 'basegame').nodes).find((n) => n.kind === 'reelGrid');
	const maxRows = 5;
	const grid = gridOf(mod.reserveExpandingBoard(scaled, maxRows));
	for (const type of Object.keys(scales)) {
		const base = mod.resolveReelGridFromNode(gridOf(scaled), type);
		const grown = mod.resolveReelGridFromNode(grid, type);
		const pitch = grown.cellHeight + grown.gapY;
		const top = grown.y + grown.boardNudgeY - (grid.rows * pitch) / 2;
		const centre = top + (maxRows * pitch) / 2;
		assert(
			Math.abs(centre - (base.y + base.boardNudgeY)) < 1e-6,
			`${type} (scale ${scales[type]}): the grown ${maxRows}-row block is centred where the base board was (off by ${centre - base.y})`,
		);
	}
	// A doc reserved the old way carries the px lift `-(extra × cellSize) / 2`: re-reserving swaps it
	// for the row nudge; an author's own px nudge is kept; an unreserved legacy doc reads as unreserved
	// (so the editor offers the button) and is never moved until the author presses it.
	const legacy = {
		...scaled,
		scenes: scaled.scenes.map((sc) => ({
			...sc,
			nodes: sc.nodes.map((n) => (n.kind === 'reelGrid' ? { ...n, boardNudgeY: -40 } : n)),
		})),
	};
	assert(!mod.expandingBoardReserved(legacy, maxRows), 'a px-lift reserve reads as unreserved');
	const migrated = gridOf(mod.reserveExpandingBoard(legacy, maxRows));
	assert(
		migrated.boardNudgeY === undefined && migrated.boardNudgeRows === -1,
		`the legacy px lift is replaced by the row nudge (got ${migrated.boardNudgeY}, ${migrated.boardNudgeRows})`,
	);
	const authored = {
		...scaled,
		scenes: scaled.scenes.map((sc) => ({
			...sc,
			nodes: sc.nodes.map((n) => (n.kind === 'reelGrid' ? { ...n, boardNudgeY: 7 } : n)),
		})),
	};
	const kept = mod.reserveExpandingBoard(authored, maxRows);
	assert(gridOf(kept).boardNudgeY === 7, "the author's own px nudge is kept");
	assert(mod.expandingBoardReserved(kept, maxRows), 'and reads as reserved');
	assert(
		mod.resolveReelGridFromNode(gridOf(scaled), 'desktop').boardNudgeY === 0,
		'no row nudge ⇒ the resolved nudge is the px nudge, unchanged',
	);
	// The old lift is recognised at any grid scale: a canvas rescale by k multiplies the node's scale
	// AND its px nudge by k (the cells stay), so the stored lift is −40 × k whatever scale the grid
	// had before (Getting Hot's was drag-resized to 2.59). The doc's canvas factors name k for a doc
	// that sat at the reference size; the grid's scale names it for a scale-1 grid on any canvas.
	const withGrid = (patch) => ({
		...scaled,
		scenes: scaled.scenes.map((sc) => ({
			...sc,
			nodes: sc.nodes.map((n) => (n.kind === 'reelGrid' ? { ...n, ...patch(n) } : n)),
		})),
	});
	const liftCases = [
		['scale 1, never rescaled', { scale: { x: 1, y: 1 }, boardNudgeY: -40 }, []],
		['scale 1, canvas-rescaled ×1.5', { scale: { x: 1.5, y: 1.5 }, boardNudgeY: -60 }, [1.5]],
		[
			'scale 1 on a 1280-wide canvas, rescaled ×2 (factor 2560 / 1920)',
			{ scale: { x: 2, y: 2 }, boardNudgeY: -80 },
			[2560 / 1920],
		],
		['drag-resized to 2.59, never rescaled', { boardNudgeY: -40 }, []],
		[
			'drag-resized to 2.59, then canvas-rescaled ×2',
			{ scale: { x: 5.18, y: 5.18 }, boardNudgeY: -80 },
			[2],
		],
		[
			'drag-resized to 2.59, then canvas-rescaled ×1.5',
			{ scale: { x: 2.59 * 1.5, y: 2.59 * 1.5 }, boardNudgeY: -40 * 1.5 },
			[1.5],
		],
		[
			'rescaled ×2, one layout box hand-edited (any layout tab open)',
			{ scale: { x: 5.18, y: 5.18 }, boardNudgeY: -80 },
			[1.7, 2, 2, 2],
		],
		['reserved after a ×2 canvas rescale', { boardNudgeY: -40 }, [2]],
	];
	for (const [label, patch, factor] of liftCases) {
		const doc = withGrid(() => patch);
		assert(
			!mod.expandingBoardReserved(doc, maxRows, factor),
			`${label}: the old px lift reads as unreserved`,
		);
		const once = mod.reserveExpandingBoard(doc, maxRows, factor);
		const g = gridOf(once);
		assert(
			g.boardNudgeY === undefined && g.boardNudgeRows === -1,
			`${label}: the old px lift is swapped for the row lift, not doubled (got ${g.boardNudgeY}, ${g.boardNudgeRows})`,
		);
		assert(mod.expandingBoardReserved(once, maxRows, factor), `${label}: and reads as reserved`);
		assert(
			JSON.stringify(mod.reserveExpandingBoard(once, maxRows, factor)) === JSON.stringify(once),
			`${label}: reserving again changes nothing`,
		);
	}
	// A px nudge that is not the old lift at any of those factors is the author's: kept beside the
	// row lift.
	for (const [label, patch, factor] of [
		['hand-set −25 px', { boardNudgeY: -25 }, []],
		['hand-set −25 px on a ×2 canvas', { scale: { x: 5.18, y: 5.18 }, boardNudgeY: -25 }, [2]],
		['hand-set −50 px on a ×2 canvas', { scale: { x: 5.18, y: 5.18 }, boardNudgeY: -50 }, [2]],
	]) {
		const g = gridOf(
			mod.reserveExpandingBoard(
				withGrid(() => patch),
				maxRows,
				factor,
			),
		);
		assert(
			g.boardNudgeY === patch.boardNudgeY && g.boardNudgeRows === -1,
			`${label}: the px nudge is kept beside the row lift (got ${g.boardNudgeY}, ${g.boardNudgeRows})`,
		);
	}
	// Loading never moves a doc: only the button writes (the editor reads `expandingBoardReserved`).
	const loaded = withGrid(() => ({ boardNudgeY: -40 }));
	const before = JSON.stringify(loaded);
	mod.expandingBoardReserved(loaded, maxRows);
	assert(JSON.stringify(loaded) === before, 'reading the reserve state leaves the doc unchanged');
	// A board that no longer grows (maxRows back to its rows) loses its row lift.
	const reserved = mod.reserveExpandingBoard(scaled, maxRows);
	assert(!mod.expandingBoardReserved(reserved, 3), 'a stale row lift reads as unreserved');
	const unlifted = gridOf(mod.reserveExpandingBoard(reserved, 3));
	assert(
		unlifted.boardNudgeRows === undefined && unlifted.cellSize === grid.cellSize,
		'reserving the base rows clears the row lift and keeps the cells',
	);
	assert(mod.expandingBoardReserved(scaled, 3), 'an unlifted board that never grows is reserved');

	// WHERE THE ROWS ARE ADDED (`addRowsAt`, `split` included). Through the game's resolver and the
	// game's own seat map (`addedRowSeat`), the whole grown block — the base rows plus every opened row at its seat —
	// is centred where the base board was, on every scaled layout, for every direction and every
	// count of extra rows (an even and an odd split included).
	for (const grow of ['below', 'above', 'split']) {
		for (const grownTo of [4, 5, 6]) {
			const reserved = mod.reserveExpandingBoard(scaled, grownTo, [], grow);
			const g = gridOf(reserved);
			const extra = grownTo - g.rows;
			const want =
				{ below: -extra / 2, above: extra / 2 }[grow] ??
				(Math.floor(extra / 2) - Math.ceil(extra / 2)) / 2;
			assert(
				(g.boardNudgeRows ?? 0) === want && mod.expandingBoardLiftRows(extra, grow) === want,
				`${grow} ×${grownTo}: the board moves ${want} rows (got ${g.boardNudgeRows})`,
			);
			if (want === 0)
				assert(g.boardNudgeRows === undefined, `${grow} ×${grownTo}: a 0 lift writes none`);
			assert(
				mod.expandingBoardReserved(reserved, grownTo, [], grow),
				`${grow} ×${grownTo}: reads as reserved`,
			);
			const seats = Array.from({ length: grownTo }, (_, row) =>
				mod.addedRowSeat(row, g.rows, grow),
			);
			for (const type of Object.keys(scales)) {
				const base = mod.resolveReelGridFromNode(gridOf(scaled), type);
				const grown = mod.resolveReelGridFromNode(g, type);
				const pitch = grown.cellHeight + grown.gapY;
				const row0 = grown.y + grown.boardNudgeY - (g.rows * pitch) / 2;
				const centre = row0 + ((Math.min(...seats) + Math.max(...seats) + 1) * pitch) / 2;
				assert(
					Math.abs(centre - (base.y + base.boardNudgeY)) < 1e-6,
					`${grow} ×${grownTo} ${type}: the grown block is centred where the base board was (off by ${centre - base.y - base.boardNudgeY})`,
				);
			}
		}
	}
	// A reserve for one direction reads as unreserved for another, so ⇕ Reserve rows is offered again
	// when the author changes it.
	const above = mod.reserveExpandingBoard(scaled, maxRows, [], 'above');
	assert(!mod.expandingBoardReserved(above, maxRows), 'an above reserve is not a below one');
	assert(
		JSON.stringify(mod.reserveExpandingBoard(above, maxRows)) ===
			JSON.stringify(mod.reserveExpandingBoard(scaled, maxRows)),
		're-reserving below replaces the above lift',
	);
}

// ABSENT `addRowsAt` = `below`, byte for byte: the reserve, the template and the scene set.
{
	const plain = mod.getFullSceneSet('holdAndWin');
	for (const rows of [4, 5, 6]) {
		assert(
			JSON.stringify(mod.reserveExpandingBoard(plain, rows, [], 'below')) ===
				JSON.stringify(mod.reserveExpandingBoard(plain, rows)),
			`reserve ×${rows}: below = absent`,
		);
		for (const board of [mod.HOLD_AND_WIN_BOARD, mod.HOLD_AND_WIN_HOTFIRE_BOARD]) {
			assert(
				JSON.stringify(
					mod.holdAndWinReferenceLayout(board, { maxRows: rows, addRowsAt: 'below' }),
				) === JSON.stringify(mod.holdAndWinReferenceLayout(board, { maxRows: rows })),
				`template ×${rows}: below = absent`,
			);
		}
		assert(
			JSON.stringify(mod.getFullSceneSet('holdAndWin', { maxRows: rows, addRowsAt: 'below' })) ===
				JSON.stringify(mod.getFullSceneSet('holdAndWin', { maxRows: rows })),
			`scene set ×${rows}: below = absent`,
		);
	}
	// An `above` template moves only the reel grid's row nudge and the Locked rows handle.
	const strip = (doc) =>
		JSON.stringify(doc, (key, value) => (key === 'boardNudgeRows' ? undefined : value));
	const gridOf = (d) =>
		walk(d.scenes.find((sc) => sc.id === 'basegame').nodes).find((n) => n.kind === 'reelGrid');
	const handleOf = (d) =>
		walk(d.scenes.find((sc) => sc.id === 'lockedRows').nodes).find((n) => n.id === 'locked-rows');
	const below = mod.holdAndWinReferenceLayout(mod.HOLD_AND_WIN_BOARD, { maxRows: 6 });
	const aboveLayout = mod.holdAndWinReferenceLayout(mod.HOLD_AND_WIN_BOARD, {
		maxRows: 6,
		addRowsAt: 'above',
	});
	assert(
		gridOf(aboveLayout).boardNudgeRows === 1.5 && gridOf(below).boardNudgeRows === -1.5,
		'an above template lowers the board by half its extra rows',
	);
	const handleMoved = (doc) =>
		strip({
			...doc,
			scenes: doc.scenes.map((sc) => ({
				...sc,
				nodes: sc.nodes.filter((n) => n.id !== 'locked-rows'),
			})),
		});
	assert(handleMoved(aboveLayout) === handleMoved(below), 'and nothing else moves but the handle');
	assert(handleOf(aboveLayout).y < handleOf(below).y, 'the Locked rows handle sits over the board');
	// The split template's pieces clear the same block (the reserve centres it whichever way it opens).
	assert(
		handleMoved(
			mod.holdAndWinReferenceLayout(mod.HOLD_AND_WIN_BOARD, { maxRows: 6, addRowsAt: 'split' }),
		) === handleMoved(below),
		'a split template places every piece as below does',
	);
}

// An expanding board (11b) reserves its maxRows area: the grid moves up, its cells shrink, and the
// pieces around it clear the whole grown block.
for (const [board, options] of [
	[mod.HOLD_AND_WIN_BOARD, {}],
	[mod.HOLD_AND_WIN_HOTFIRE_BOARD, {}],
	[mod.HOLD_AND_WIN_BOARD, { maxRows: 6 }],
	[mod.HOLD_AND_WIN_HOTFIRE_BOARD, { maxRows: 5 }],
]) {
	const layout = mod.holdAndWinReferenceLayout(board, options);
	const basegame = layout.scenes.find((s) => s.id === 'basegame');
	const grid = walk(basegame.nodes).find((n) => n.kind === 'reelGrid');
	assert(
		grid.reels === board.reels && grid.rows === board.rows,
		`the reel grid is ${board.reels}×${board.rows}`,
	);
	const maxRows = options.maxRows ?? board.rows;
	if (!options.maxRows)
		assert(grid.cellSize === board.cellSize, 'an unexpanding board keeps its cells');
	for (const [type, size] of Object.entries(layout.mainSizesMap)) {
		const g = type === 'desktop' ? {} : (grid.overrides?.[type] ?? {});
		const gx = g.x ?? grid.x;
		const gy = g.y ?? grid.y;
		// The base board is centred on the grid node, lifted by its board nudge; the reserved rows hang
		// below it.
		const cx = gx;
		const lift = (grid.boardNudgeY ?? 0) + (grid.boardNudgeRows ?? 0) * grid.cellSize;
		const top = gy + lift - (board.rows * grid.cellSize) / 2;
		const bottomEdge = top + maxRows * grid.cellSize;
		const cy = (top + bottomEdge) / 2;
		const bw = (board.reels * grid.cellSize) / 2;
		const bh = (bottomEdge - top) / 2;
		assert(top >= 0 && bottomEdge <= size.height, `${type}: the ${maxRows}-row block fits the box`);
		if (options.maxRows)
			assert(Math.abs(cy - size.height / 2) < 1, `${type}: the grown block is centred`);
		for (const id of [
			'basegame',
			'jackpotBar',
			'pots',
			'respinCounter',
			'totalWinBar',
			'letters',
		]) {
			for (const node of layout.scenes
				.find((s) => s.id === id)
				.nodes.filter((n) => n.kind === 'componentInstance' || n.id in SIZE || n.bind)) {
				const o = type === 'desktop' ? {} : (node.overrides?.[type] ?? {});
				const x = o.x ?? node.x;
				const y = o.y ?? node.y;
				const scale = (o.scale ?? node.scale)?.x ?? 1;
				const [w, h] =
					node.bind?.component === 'LettersStrip'
						? [board.reels * grid.cellSize, 70]
						: (SIZE[node.id] ?? SIZE[node.componentId ?? node.bind?.component]);
				const left = x - (w * scale) / 2;
				const right = x + (w * scale) / 2;
				const top = y - (h * scale) / 2;
				const bottom = y + (h * scale) / 2;
				const where = `${board.reels}×${maxRows} ${type} ${id}/${node.id}`;
				assert(
					left >= 0 && right <= size.width && top >= 0 && bottom <= size.height,
					`${where} leaves the main box`,
				);
				const clear = right <= cx - bw || left >= cx + bw || bottom <= cy - bh || top >= cy + bh;
				assert(clear, `${where} covers the board`);
			}
		}
	}
}

// Step-aside: a coded default yields only while its authored twin is MOUNTED, ref-counted.
const key = mod.sceneMountKey('luckySpin');
assert(!mod.isComponentMounted(key), 'nothing is mounted before a mount');
const releaseA = mod.trackComponentMount(key);
const releaseB = mod.trackComponentMount(key);
releaseA();
assert(mod.isComponentMounted(key), 'a second mount keeps it counted');
releaseB();
assert(
	!mod.isComponentMounted(key),
	'the last unmount releases it — the coded default plays again',
);
assert(!mod.isComponentMounted('luckySpin'), 'a screen key never collides with a component id');
// Every banner kind has its authored screens, each gated on its own source (the intro and outro,
// tap screens, on none); the wheel screen holds the `wheel` component the coded wheel steps aside
// for.
const GATE = mod.HOLD_AND_WIN_BANNER_SHOW_SOURCES;
for (const [kind, ids] of Object.entries(mod.HOLD_AND_WIN_BANNER_SCREENS)) {
	assert(ids.length > 0, `${kind} has no screen`);
	for (const id of ids) {
		assert(enhancedById.has(id), `${kind}: the set lacks its screen ${id}`);
		assert(enhancedById.get(id)?.visibleSource === GATE[id], `${id} is not gated on ${GATE[id]}`);
	}
}
// The banner screens the game mounts itself, and the Lucky Spin and jackpot-win screens a flow shows
// around their beat: always on top (over the coins in flight, as the coded banner), the title and
// detail lines fed by the banner, a feature beat's a feature screen.
const FEATURE_BANNERS = [
	'featureIntroBanner',
	'coinJackpotBanner',
	'jackpotUpgradeBanner',
	'upgradeBanner',
	'modifiersUnlockedBanner',
	'wheelPrizeBanner',
	'rowUnlockedBanner',
	'enhancementsBanner',
	'superBonusBanner',
	'featureTotalBanner',
	'featureOutroBanner',
];
const BEAT_BANNERS = ['luckySpin', 'jackpotWin'];
for (const id of [...mod.SELF_MOUNTED_BANNER_SCREENS, ...BEAT_BANNERS]) {
	const scene = enhancedById.get(id);
	assert(scene?.alwaysOnTop === true, `${id} is not always on top`);
	assert(
		FEATURE_BANNERS.includes(id) || id === 'jackpotWin'
			? scene?.role === 'mode' && scene.modeId === 'holdAndWin'
			: scene?.role === undefined,
		`${id} is on the wrong side of the feature`,
	);
	const banner = scene?.nodes[0];
	assert(
		banner?.kind === 'container' &&
			banner.elementFx?.[0]?.kind === 'popIn' &&
			banner.elementFx[0].cue === mod.HOLD_AND_WIN_BANNER_CUE,
		`${id}: its first node is not the coded banner, popping on every banner`,
	);
	const plate = banner?.kind === 'container' ? banner.children[0] : undefined;
	assert(
		plate?.kind === 'rect' && plate.anchor?.x === 0.5 && plate.borderColor === 0xffd24a,
		`${id}: its banner's first node is not the coded banner's plate`,
	);
	const sources = instancesIn(scene).map((n) => n.params?.source);
	assert(sources[0] === 'holdAndWinBanner', `${id}: its first line is not the banner title`);
	assert(
		sources.slice(1).every((source) => source === 'holdAndWinBannerDetail'),
		`${id}: a line is fed by neither banner source`,
	);
	assert(
		Object.values(mod.HOLD_AND_WIN_BANNER_SCREENS).some((ids) => ids.includes(id)),
		`${id} draws no banner kind`,
	);
}
assert(
	!mod.getFullSceneSet('holdAndWin', { potIds: [] }).scenes.some((s) => s.id === 'potFullBanner'),
	'a set without pots has a pot-full banner',
);
{
	// A new game carries every banner screen, a respin mode's copy included, as the built-in banner:
	// a custom kind saved off a project that put art on one keeps the banner but drops the art.
	const coin = doc.scenes.find((s) => s.id === 'coinJackpotBanner');
	const art = { id: 'coin-art', kind: 'sprite', x: 0, y: 0, assetKey: 'gold' };
	const authored = {
		...doc,
		scenes: [
			...doc.scenes,
			{ ...coin, id: 'coinJackpotBanner-super', modeId: 'super', nodes: [...coin.nodes, art] },
		],
	};
	const kept = mod.engineOwnedOnly(authored).scenes.find((s) => s.id === 'coinJackpotBanner-super');
	assert(
		JSON.stringify(kept?.nodes) === JSON.stringify(coin.nodes),
		'a scaffold drops a banner screen, or keeps the art on it',
	);
}
// Which screen draws a banner, and which sources show it. Nothing mounted ⇒ the coded banner. The
// two older sources keep their meaning — "that banner is up", mounted or not — and the platform
// jackpot, which the jackpot-win screen drew before it had a screen of its own, still shows there
// until its own screen is mounted.
{
	const none = () => false;
	const only =
		(...screens) =>
		(screen) =>
			screens.includes(screen);
	const kinds = Object.keys(mod.HOLD_AND_WIN_BANNER_SCREENS);
	for (const kind of kinds)
		assert(
			mod.bannerScreenShows(kind, 'luckySpin', none) === (kind === 'luckySpin'),
			`luckySpinShow moved for a ${kind} banner`,
		);
	for (const kind of kinds)
		assert(
			mod.bannerScreenShows(kind, 'jackpotWin', none) ===
				(kind === 'jackpot' || kind === 'platformJackpot'),
			`jackpotWinShow moved for a ${kind} banner`,
		);
	assert(
		mod.bannerScreenShows('platformJackpot', 'jackpotWin', only('jackpotWin')),
		'the platform jackpot draws on a mounted jackpot-win screen',
	);
	assert(
		mod.bannerScreenShows(
			'platformJackpot',
			'platformJackpotBanner',
			only('jackpotWin', 'platformJackpotBanner'),
		) &&
			!mod.bannerScreenShows(
				'platformJackpot',
				'jackpotWin',
				only('jackpotWin', 'platformJackpotBanner'),
			),
		'…its own screen first',
	);
	assert(
		!mod.bannerScreenShows('platformJackpot', 'jackpotWin', only('platformJackpotBanner')) &&
			mod.bannerScreenShows('platformJackpot', 'platformJackpotBanner', only('jackpotWin')),
		'the two never show one platform jackpot together',
	);
	assert(
		mod.bannerScreenShows('coinJackpot', 'coinJackpotBanner', only('coinJackpotBanner')) &&
			!mod.bannerScreenShows('coinJackpot', 'jackpotWin', only('jackpotWin')),
		'a coin jackpot draws on its own screen only',
	);
	for (const [screen, source] of Object.entries(mod.HOLD_AND_WIN_BANNER_SHOW_SOURCES))
		assert(
			kinds.filter((kind) => mod.bannerScreenShows(kind, screen, none)).length > 0,
			`${source} shows for no banner`,
		);
}
// The beat banners (2026-12-08): the Lucky Spin, the jackpot win and the feature intro's and outro's
// lines are the LARGE banner the game drew in code until 2026-12-19 (every one `size: 'large'`), drawn
// exactly: a 4.2-cell plate ringed 6 px, the title at 0.55 of a cell outlined 8 px, the jackpot's
// amount at 0.3 outlined 5. The scaffold keeps their plates. A flow that shows the intro's or
// outro's tap screen keeps drawing the line there; otherwise its banner screen draws it.
{
	const json = (value) => JSON.stringify(value);
	const cell = mod.HOLD_AND_WIN_BOARD.cellSize;
	const title = cell * 0.55;
	const detail = cell * 0.3;
	for (const [id, withDetail] of [
		['luckySpin', false],
		['jackpotWin', true],
		['featureIntroBanner', false],
		['featureOutroBanner', false],
	]) {
		const scene = sceneById.get(id);
		const [banner] = scene.nodes;
		const [plate, ...lines] = banner.children;
		const height = withDetail ? title + detail * 1.9 : title * 1.6;
		assert(
			plate.width === cell * 4.2 &&
				plate.height === height &&
				plate.borderRadius === height / 4 &&
				plate.borderWidth === 6 &&
				plate.fillAlpha === 0.72,
			`${id}: not the coded large plate`,
		);
		assert(
			json(lines.map((n) => [n.y, n.params.fontSize, n.params.strokeWidth, n.params.fill])) ===
				json([
					[withDetail ? -detail * 0.6 : 0, title, 8, 0xffd24a],
					...(withDetail ? [[title * 0.55, detail, 5, 0xffffff]] : []),
				]),
			`${id}: not the coded large lines`,
		);
		assert(
			scene.visibleSource === mod.HOLD_AND_WIN_BANNER_SHOW_SOURCES[id],
			`${id}: not gated on its banner`,
		);
		assert(
			json(scaffold.scenes.find((s) => s.id === id)?.nodes) === json(scene.nodes),
			`${id}: the scaffold drops its plate`,
		);
	}
	const only =
		(...screens) =>
		(screen) =>
			screens.includes(screen);
	for (const [kind, tap, banner] of [
		['featureIntro', 'featureIntro', 'featureIntroBanner'],
		['featureOutro', 'featureOutro', 'featureOutroBanner'],
	]) {
		assert(
			mod.bannerScreenShows(kind, banner, only(banner)),
			`${kind}: its banner screen does not draw it`,
		);
		assert(
			!mod.bannerScreenShows(kind, banner, only(tap, banner)),
			`${kind}: a tap screen a flow shows does not win over the banner screen`,
		);
		assert(
			json(mod.withRemovedScreen([], { id: banner, modeId: 'holdAndWin' })) === json([banner]),
			`${kind}: a delete of its banner screen is not recorded`,
		);
	}
}
assert(
	instancesIn(sceneById.get('wheel')).some((n) => n.componentId === 'prizeWheel'),
	'the wheel screen holds no Prize Wheel',
);
// The locked cells: the Locked rows screen draws each as a Locked Cell, the coded plate
// (`RespinLockedCell.svelte`) as plain nodes on a cell's box, exactly.
{
	const json = (value) => JSON.stringify(value);
	const lockedRows = sceneById.get('lockedRows');
	assert(
		lockedRows.role === 'mode' &&
			json(lockedRows.nodes.map((n) => [n.id, n.componentId, n.params])) ===
				json([['locked-rows', 'lockedRow', { lockedComponent: 'lockedCell' }]]),
		'the Locked rows screen draws every locked cell as a Locked Cell',
	);
	assert(
		!instancesIn(sceneById.get('respinBoard')).some((n) => n.componentId === 'lockedRow'),
		'the Respin board screen no longer holds the Locked rows',
	);
	assert(
		!mod
			.getFullSceneSet('holdAndWin', { coinBoard: true })
			.scenes.some((sc) => sc.id === 'lockedRows'),
		'a coin board, which never grows, has no Locked rows screen',
	);
	const cell = mod.BUILTIN_COMPONENTS.find((def) => def.id === 'lockedCell');
	const [plate, text] = cell.root.children;
	const side = mod.CELL_TILE_SIZE * (1 - mod.LOCKED_PLATE_INSET);
	assert(
		json(cell.root.children.map((n) => n.kind)) === json(['rect', 'text']) &&
			plate.x === 0 &&
			plate.y === 0 &&
			plate.anchor === undefined &&
			plate.width === side &&
			plate.height === side &&
			plate.color === 0x000000 &&
			plate.fillAlpha === 0.55 &&
			plate.borderRadius === 12 &&
			plate.borderWidth === 2 &&
			plate.borderColor === 0xffffff &&
			plate.alpha === 0.9,
		'the Locked Cell plate is the coded plate (94% of the cell, black at 0.55, white ring 2, 0.9)',
	);
	assert(
		text.text === 'LOCKED' &&
			text.x === 0 &&
			text.y === 0 &&
			json(text.anchor) === json({ x: 0.5, y: 0.5 }) &&
			json(text.style) ===
				json({ fontFamily: 'Arial', fontWeight: 'bold', fontSize: 18, fill: 0xffffff }),
		'the Locked Cell text is the coded LOCKED (Arial bold, 15% of the cell, white)',
	);
	const deleted = mod.withRemovedScreen([], lockedRows);
	const deletedCopy = mod.withRemovedScreen([], { id: 'lockedRows-force', modeId: 'force' });
	assert(
		json(deleted) === json(['lockedRows']) && json(deletedCopy) === json(['lockedRows-force']),
		"deleting the Locked rows screen (or a respin mode's copy) is recorded",
	);
}
// The stamps: a flight's "+N", an inactive coin-board cell and a coin's ×N are the coded pieces
// (`FlightLayer`, `CoinBoardLockedCells`, `RespinHeldSymbol`) as plain nodes, each handed to the
// game by a stamp component on its own screen, whose delete keeps the coded piece off.
{
	const json = (value) => JSON.stringify(value);
	const coin = mod.getFullSceneSet('holdAndWin', { coinBoard: true });
	const coinById = new Map(coin.scenes.map((sc) => [sc.id, sc]));
	const STAMPS = [
		{ set: doc, byScreen: sceneById, screen: 'flightLabels', node: 'flight-labels', mode: true },
		{ set: coin, byScreen: coinById, screen: 'inactiveCells', node: 'inactive-cells' },
		{ set: coin, byScreen: coinById, screen: 'lineMultiples', node: 'line-multiples' },
	];
	const STAMP_OF = {
		flightLabels: ['flightLabel', 'flightLabel'],
		inactiveCells: ['inactiveCell', 'inactiveCell'],
		lineMultiples: ['lineMultiple', 'lineMultiple'],
	};
	for (const { set, byScreen, screen, node, mode } of STAMPS) {
		const [stamp, component] = STAMP_OF[screen];
		const scene = byScreen.get(screen);
		assert((scene?.role === 'mode') === !!mode, `${screen} is a ${mode ? 'mode' : 'base'} screen`);
		assert(
			json(scene?.nodes.map((n) => [n.id, n.componentId, n.params])) ===
				json([[node, screen, { component }]]),
			`the ${screen} screen draws every spot as a ${component}`,
		);
		const def = byId(screen);
		const [part] = def.root.children;
		assert(
			part.bind.component === 'BoardStamp' &&
				part.bind.props.stamp === stamp &&
				json(def.params.map((p) => [p.key, p.kind, p.default])) ===
					json([['component', 'component', '']]),
			`${screen} hands its component to every ${stamp} spot`,
		);
		const drawn = byId(component);
		assert(
			def.params[0].fedParams.every((key) => drawn.params.some((p) => p.key === key)),
			`${component} takes what a ${stamp} spot feeds it`,
		);
		assert(
			instancesIn(mod.engineOwnedOnly(set).scenes.find((sc) => sc.id === screen)).length === 1,
			`a new game keeps the ${screen} screen's stamp`,
		);
		const deleted = mod.withRemovedScreen([], scene);
		assert(json(deleted) === json([screen]), `deleting the ${screen} screen is recorded`);
	}
	assert(
		json(mod.withRemovedScreen([], { id: 'flightLabels-force', modeId: 'force' })) ===
			json(['flightLabels-force']),
		"deleting a respin mode's Flight labels is recorded",
	);
	assert(
		!sceneById.has('inactiveCells') && !sceneById.has('lineMultiples'),
		'a board that is not a coin board has no inactive cells or line multiples',
	);
	const [mark] = byId('lineMultiple').root.children;
	assert(
		mark.kind === 'text' &&
			mark.x === mod.CELL_TILE_SIZE * 0.32 &&
			mark.y === -mod.CELL_TILE_SIZE * 0.32 &&
			json(mark.anchor) === json({ x: 0.5, y: 0.5 }) &&
			json(mark.style) ===
				json({
					fontFamily: 'Arial',
					fontWeight: 'bold',
					fontSize: 24,
					fill: 0xffe14d,
					stroke: { color: 0, width: 4 },
				}) &&
			mark.paramBindings.text === 'mark',
		'the Line Multiple is the coded ×N (Arial bold 20% of the cell, gold, outlined 4, top right)',
	);
	const inactive = byId('inactiveCell');
	const [fill] = inactive.root.children;
	assert(
		fill.kind === 'rect' &&
			fill.x === 0 &&
			fill.y === 0 &&
			fill.anchor === undefined &&
			fill.width === mod.CELL_TILE_SIZE &&
			fill.height === mod.CELL_TILE_SIZE &&
			fill.color === 0 &&
			fill.paramBindings.color === 'color' &&
			json(fill.valueBindings) === json([{ target: 'alpha', param: 'alpha' }]) &&
			json(inactive.params.map((p) => [p.key, p.default])) ===
				json([
					['color', parseInt(mod.DEFAULT_INACTIVE_OVERLAY.color.slice(1), 16)],
					['alpha', mod.DEFAULT_INACTIVE_OVERLAY.alpha],
				]) &&
			fill.color === inactive.params[0].default,
		'the Inactive Cell fills the cell in the Game Config colour (its default overlay, black at 0.6)',
	);
	const [label] = byId('flightLabel').root.children;
	assert(
		label.kind === 'text' &&
			label.x === 0 &&
			label.y === 0 &&
			json(label.anchor) === json({ x: 0.5, y: 0.5 }) &&
			json(label.style) ===
				json({
					fontFamily: 'Arial',
					fontWeight: 'bold',
					fontSize: 36,
					fill: 0xffffff,
					stroke: { color: 0, width: 6 },
				}) &&
			label.paramBindings.text === 'label',
		'the Flight Label is the coded "+N" (Arial bold 30% of the cell, white, outlined 6)',
	);
	const deleted = mod.withRemovedScreen([], coinById.get('respinBoard'));
	assert(json(deleted) === json(['respinBoard']), 'deleting the Coin board screen is recorded');
}

// ─── Add-on screens (pots overlay Phase 5b, docs/design/pots-overlay.md §4) ───────────────────
// The add-on flags merge the overlay's screens into another kind's set; with none set every set is
// the kind's own. The Hold and Win set itself is pinned three times: as it is; without the
// feature intro's and outro's "Scale with the window" tick (2026-10-23), which must hash as the set
// did before it, so the tick is that change's only edit; and without the tick and the banner
// screens (2026-10-20), which must hash as the set did before they joined, so the banners are the
// only change before that.
{
	const json = (value) => JSON.stringify(value);
	const ids = (d) => d.scenes.map((sc) => sc.id);
	const MODE_SCREENS = [
		'respinBackground',
		'respinBoard',
		'lockedRows',
		'respinCounter',
		'flightLabels',
		'totalWinBar',
		'letters',
		'wheel',
		'featureIntro',
		'jackpotWin',
		...FEATURE_BANNERS.filter((id) => !ENHANCEMENT_SCREENS.includes(id)),
		'featureOutro',
	];
	const BASE_BANNERS = ['instantWinBanner', 'randomMetreBanner', 'platformJackpotBanner'];
	// Re-pinned 2026-12-28 with BEFORE_WINDOW_SCALE and `featureCard`: only the sample amounts moved,
	// to the symbol on the right (`$2,000.00` → `2,000.00 $`).
	const HW_PINNED = {
		plain: '98dd2a42e6b61cd4',
		maxRows6: '6d3e0aacbd83e53b',
		hotfire: '0422d0f0d1d16833',
	};
	const BEFORE_WINDOW_SCALE = {
		plain: 'c671c045842350db',
		maxRows6: 'f02e6cb5a23bdc73',
		hotfire: '653bf22929de43db',
	};
	const WINDOW_SCALED = ['featureIntro', 'featureOutro'];
	const withoutWindowScale = (d) => ({
		...d,
		scenes: d.scenes.map((sc) => {
			if (!WINDOW_SCALED.includes(sc.id)) return sc;
			const rest = { ...sc };
			delete rest.scaleWithWindow;
			return rest;
		}),
	});
	// The expanding set's reel grid lifts in ROWS (2026-11-13) where it lifted in px: put the px lift
	// back, and the set must hash as it did, so the row nudge is that change's only edit.
	const withPxLift = (d) => ({
		...d,
		scenes: d.scenes.map((sc) => ({
			...sc,
			nodes: sc.nodes.map((n) => {
				if (n.kind !== 'reelGrid' || n.boardNudgeRows === undefined) return n;
				const rest = { ...n };
				delete rest.boardNudgeRows;
				return { ...rest, boardNudgeY: n.boardNudgeRows * n.cellSize };
			}),
		})),
	});
	// The screens the template draws as the coded pieces, exactly: the banners (the Lucky Spin and
	// jackpot-win screens included), the respin counter, the jackpot bar, the total win bar, the
	// pots, the letters, the wheel, the locked cells and the flights' "+N" label (the dials' screen
	// is in the `enhancements` set only).
	const BEFORE_CODED_PIECES = {
		plain: 'f023d2c4d38563b3',
		maxRows6: '94cf5c8c29a41503',
		hotfire: '38d18c885b82f138',
	};
	const withoutCodedPieces = (d) => ({
		...d,
		scenes: d.scenes
			.filter(
				(sc) =>
					!mod.SELF_MOUNTED_BANNER_SCREENS.includes(sc.id) &&
					![
						'respinCounter',
						'jackpotBar',
						'totalWinBar',
						'pots',
						'letters',
						'wheel',
						'lockedRows',
						'luckySpin',
						'jackpotWin',
						'flightLabels',
					].includes(sc.id),
			)
			// The Locked rows sat on the Respin board screen until they got their own (2026-12-07).
			.map((sc) => ({ ...sc, nodes: sc.nodes.filter((n) => n.id !== 'locked-rows') })),
	});
	const sets = {
		plain: mod.getFullSceneSet('holdAndWin'),
		maxRows6: mod.getFullSceneSet('holdAndWin', { maxRows: 6 }),
		hotfire: mod.holdAndWinReferenceLayout(mod.HOLD_AND_WIN_HOTFIRE_BOARD),
	};
	for (const [name, set] of Object.entries(sets)) {
		assert(hash(set) === HW_PINNED[name], `the Hold and Win set (${name}) changed`);
		assert(
			WINDOW_SCALED.every((id) => {
				const sc = set.scenes.find((scene) => scene.id === id);
				return sc?.space === 'canvas' && sc.scaleWithWindow === true;
			}),
			`the Hold and Win set (${name}) seeds its feature intro and outro unscaled`,
		);
		assert(
			hash(withPxLift(withoutWindowScale(set))) === BEFORE_WINDOW_SCALE[name],
			`the Hold and Win set (${name}) changed beyond the window-scale tick`,
		);
		assert(
			hash(withoutCodedPieces(withPxLift(withoutWindowScale(set)))) === BEFORE_CODED_PIECES[name],
			`the Hold and Win set (${name}) changed beyond its coded-piece screens`,
		);
	}
	assert(
		hash(mod.holdAndWinReferenceLayout(mod.HOLD_AND_WIN_BOARD)) === HW_PINNED.plain,
		'the Hold and Win reference changed',
	);
	const linesAddOn = mod.getFullSceneSet('lines', { potsOverlay: true, holdAndWin: true });
	assert(
		WINDOW_SCALED.every(
			(id) => linesAddOn.scenes.find((sc) => sc.id === id)?.scaleWithWindow === true,
		),
		'the Hold and Win add-on on a lines game seeds its feature intro and outro unscaled',
	);
	const hwDefault = json(mod.getFullSceneSet('holdAndWin'));
	assert(
		json(mod.getFullSceneSet('holdAndWin', { potIds: ['red', 'blue', 'green'] })) === hwDefault,
		'the default pot ids are red, blue, green',
	);
	assert(
		json(mod.getFullSceneSet('holdAndWin', { potsOverlay: true, holdAndWin: true })) === hwDefault,
		'the add-on flags change nothing on the holdAndWin kind',
	);
	assert(
		!ids(mod.getFullSceneSet('holdAndWin', { potIds: [] })).includes('pots'),
		'an empty pot list drops the pots screen',
	);
	{
		const pots = mod
			.getFullSceneSet('bookOfBorut', { potsOverlay: true, potIds: ['a', 'b', 'a'] })
			.scenes.find((scene) => scene.id === 'pots');
		assert(
			JSON.stringify(pots?.nodes.map((n) => n.id)) === JSON.stringify(['pot-a', 'pot-b']),
			'a repeated pot id yields one pot (unique node ids)',
		);
	}
	assert(
		mod.addOnSceneIds('holdAndWin', { potsOverlay: true, holdAndWin: true }).length === 0,
		'the holdAndWin kind has no add-on screens',
	);

	for (const kind of EXISTING_KINDS) {
		assert(
			hash(mod.getFullSceneSet(kind, { holdAndWin: false, potsOverlay: false })) ===
				PINNED.sceneSets[kind],
			`${kind}: flags off changed the set`,
		);
		assert(mod.addOnSceneIds(kind).length === 0, `${kind}: no flag, no add-on screens`);
		const plainIds = ids(mod.getFullSceneSet(kind));
		for (const options of [{ potsOverlay: true }, { holdAndWin: true, potsOverlay: true }]) {
			const added = mod.addOnSceneIds(kind, options);
			const merged = mod.getFullSceneSet(kind, options);
			for (const id of added) {
				const at = merged.scenes.findIndex((sc) => sc.id === id);
				assert(at > 0, `${kind}: add-on ${id} found a preceding screen`);
			}
			// The full set also offers the banner screens; the add-on merges none of them.
			assert(
				json(
					merged.scenes
						.filter((sc) => !added.includes(sc.id) && !mod.isSelfMountedBannerScreen(sc))
						.map((sc) => sc.id),
				) === json(plainIds),
				`${kind}: the kind's own screens keep their order`,
			);
			assert(
				!merged.scenes.some((sc) => mod.isSelfMountedBannerScreen(sc) && added.includes(sc.id)),
				`${kind}: the add-on merges a banner screen`,
			);
		}
	}

	const bookOf = mod.getFullSceneSet('bookOfBorut');
	const byId = (d) => new Map(d.scenes.map((sc) => [sc.id, json(sc)]));
	const keepsOwn = (merged, label) => {
		const own = byId(merged);
		for (const scene of bookOf.scenes)
			assert(own.get(scene.id) === json(scene), `${label}: ${scene.id} changed`);
	};

	const potsOnly = { potsOverlay: true, potIds: ['gold', 'jade'] };
	const withPots = mod.getFullSceneSet('bookOfBorut', potsOnly);
	assert(
		json(mod.addOnSceneIds('bookOfBorut', potsOnly)) === json(['pots']),
		'pots overlay adds pots (its pot-full banner is offered, not added)',
	);
	assert(
		withPots.scenes.length === bookOf.scenes.length + 3,
		'the full set has the pots and their two banners',
	);
	const potsAt = ids(withPots).indexOf('pots');
	assert(ids(withPots)[potsAt - 1] === 'basegame', 'the pots screen sits right after basegame');
	const pots = withPots.scenes[potsAt];
	assert(
		json(pots.nodes.map((n) => n.bind?.component === 'PotMeter' && n.bind.props.meter)) ===
			json(['gold', 'jade']),
		'the pots screen holds the config pots in order',
	);
	assert(
		json(pots.nodes.map((n) => n.x - withPots.mainSizesMap.desktop.width / 2)) === json([-80, 80]),
		'two pots stay centred on the board',
	);
	keepsOwn(withPots, 'pots overlay');
	assert(
		json(withPots.mainSizesMap) === json(bookOf.mainSizesMap),
		'the merge keeps the kind’s main sizes',
	);

	const bonus = { potsOverlay: true, holdAndWin: true, potIds: ['gold', 'jade'] };
	const withBonus = mod.getFullSceneSet('bookOfBorut', bonus);
	const expected = [
		'jackpotBar',
		'pots',
		'potFullBanner',
		'modifiersActiveBanner',
		...BASE_BANNERS,
		...MODE_SCREENS,
	];
	const addedIds = ids(withBonus).filter((id) => !ids(bookOf).includes(id));
	assert(
		json([...addedIds].sort()) === json([...expected].sort()),
		`a Hold and Win bonus adds pots, the jackpot bar, the base banners and the mode screens (got ${addedIds})`,
	);
	assert(
		json([...mod.addOnSceneIds('bookOfBorut', bonus)].sort()) ===
			json(expected.filter((id) => !mod.SELF_MOUNTED_BANNER_SCREENS.includes(id)).sort()),
		'addOnSceneIds names the same screens, but the banner screens',
	);
	assert(!ids(withBonus).includes('luckySpin'), 'Lucky Spin is never an add-on');
	for (const id of ['freeSpinIntro', 'freeSpinCounter', 'freeSpinOutro'])
		assert(ids(withBonus).includes(id), `the free-spin screen ${id} survives`);
	keepsOwn(withBonus, 'Hold and Win bonus');
	const overlaysAt = ids(withBonus).indexOf('basegameOverlays');
	assert(
		json(ids(withBonus).slice(overlaysAt + 1, overlaysAt + 7)) ===
			json([
				'instantWinBanner',
				'randomMetreBanner',
				'potFullBanner',
				'modifiersActiveBanner',
				'platformJackpotBanner',
				'wheel',
			]),
		'the base banners, then the beat screens, follow basegameOverlays',
	);

	// The editor's merge: an authored doc keeps every scene byte-identical; only the missing add-on
	// screens are inserted, and a second merge adds nothing.
	const authored = structuredClone(bookOf.scenes);
	const base = authored.find((sc) => sc.id === 'basegame');
	base.name = 'My base game';
	base.nodes[0] = { ...base.nodes[0], x: base.nodes[0].x + 37 };
	const before = json(authored);
	const addOns = mod.addOnSceneIds('bookOfBorut', bonus);
	const once = mod.mergeMissingScreens(authored, withBonus.scenes, addOns);
	assert(json(authored) === before, 'the merge does not mutate its input');
	const onceById = new Map(once.map((sc) => [sc.id, json(sc)]));
	for (const scene of authored)
		assert(onceById.get(scene.id) === json(scene), `merge: authored ${scene.id} changed`);
	assert(
		json(once.map((sc) => sc.id).filter((id) => !addOns.includes(id))) ===
			json(authored.map((sc) => sc.id)),
		'merge: authored screens keep their order',
	);
	assert(once.length === authored.length + addOns.length, 'merge adds every add-on screen');
	const twice = mod.mergeMissingScreens(once, withBonus.scenes, addOns);
	assert(json(twice) === json(once), 'a second merge adds nothing');

	const ownPots = { id: 'pots', name: 'My pots', nodes: [] };
	const hasPots = [...authored.slice(0, 3), ownPots, ...authored.slice(3)];
	const kept = mod.mergeMissingScreens(hasPots, withBonus.scenes, addOns);
	assert(
		kept.filter((sc) => sc.id === 'pots').length === 1 &&
			json(kept.find((sc) => sc.id === 'pots')) === json(ownPots),
		'a doc with its own pots screen keeps it',
	);
}

if (failures) {
	console.error(`\n${failures} failure(s).`);
	process.exit(1);
}
console.log('hold-and-win template: OK');
