/**
 * The info pages' text reaches `/localization` — `harvestGameInfoText` over the REAL
 * `resolveGameInfo` (`docs/design/game-info-pages.md` §5), and its place in the project harvest.
 *
 *   pnpm --filter launcher-api check:game-info-harvest   (run by the root `pnpm check:game-info`)
 *
 * Phase 4 adds the authored info screens: an `infoPage` screen keeps its page on save, its own text
 * is a row of its scene while its cards' fed text is not, and the editor frames a scroll list.
 *
 * Pins: one "Game info" section, origin `gameConfig`; every page title, generated heading and body
 * is a row, the operator-gated ones too (the harvest reads the most permissive context); the
 * author's rewordings, custom blocks and custom pages are rows; a figure printed beside a heading
 * is not; a captured feature picture (§8.2) adds, moves and removes no row — the harvest takes no
 * shots and needs none; and the section is wired into `harvestProjectSections` before the coded
 * chrome.
 */

import { readFileSync } from 'node:fs';
import {
	HARVEST_INFO_CTX,
	LEGACY_INFO_COPY,
	infoShotAutoKey,
	lineWinsCopy,
	resolveGameInfo,
	bookOfThermopylaePreset,
	normalizeGameConfigDoc,
	type GameConfigDoc,
} from 'game-config';
import {
	BUILTIN_COMPONENTS,
	defaultInfoPageScene,
	type ComponentDef,
	type LayoutDoc,
} from 'engine-layout';
import { normalizeDoc } from '../src/lib/server/editorStorage.ts';
import {
	repeaterBoxInView,
	repeaterBoxes,
	repeaterPlaceholderGrid,
} from '../src/routes/(app)/editor/editorCanvas.helpers.ts';
import {
	GAME_INFO_SECTION_ID,
	harvestGameInfoText,
	harvestSceneText,
} from '../src/lib/server/localizationHarvest.ts';

let failures = 0;
const check = (name: string, ok: boolean, extra: unknown = ''): void => {
	if (!ok) failures += 1;
	console.log(
		`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || extra === '' ? '' : ` — ${JSON.stringify(extra)}`}`,
	);
};

const book = (info?: unknown): GameConfigDoc => {
	const raw = { ...bookOfThermopylaePreset(), ...(info ? { info } : {}) };
	const doc = normalizeGameConfigDoc(raw);
	if (!doc) throw new Error('preset does not normalize');
	return doc;
};

const doc = book({
	sections: {
		rules: {
			blocks: { wild: { body: 'The Wild stands in for every paying symbol.' } },
			custom: [{ id: 'custom-1', heading: 'ABOUT', body: 'A game by Invisible Wall.' }],
		},
		'custom-story': {
			custom: [{ id: 'custom-a', heading: 'LEGEND', body: 'Long ago, three hundred stood.' }],
		},
	},
	customSections: [{ id: 'custom-story', title: 'STORY' }],
});

const sections = harvestGameInfoText(doc);
const [section] = sections;
const keys = new Set(section?.items.map((i) => i.key));
check(
	'one "Game info" section, origin gameConfig',
	sections.length === 1 &&
		section.sceneId === GAME_INFO_SECTION_ID &&
		section.sceneName === 'Game info' &&
		section.origin === 'gameConfig',
	sections.map((s) => [s.sceneId, s.sceneName, s.origin]),
);
check(
	'page titles, the custom page included',
	['PAYTABLE', 'PAYLINES', 'GAME RULES', 'STORY'].every((k) => keys.has(k)),
);
check(
	'custom blocks and the rewording are rows',
	[
		'ABOUT',
		'A game by Invisible Wall.',
		'LEGEND',
		'Long ago, three hundred stood.',
		'The Wild stands in for every paying symbol.',
	].every((k) => keys.has(k)),
);
check(
	'the reworded generated body is replaced, not doubled',
	!keys.has(LEGACY_INFO_COPY.wild.body),
);
check(
	'generated sentences with their figures inlined',
	[
		'3 or more SCATTER award 10 free spins.',
		'During Free Spins, 3 or more SCATTER award 10 more free spins.',
		'BONUS costs 100× the bet and starts the feature straight away.',
	].every((k) => keys.has(k)),
);
check(
	'operator-gated blocks are rows (most permissive context)',
	[
		LEGACY_INFO_COPY.rtp.body,
		LEGACY_INFO_COPY.buyRtp.heading,
		LEGACY_INFO_COPY.creditValue.body,
	].every((k) => keys.has(k)),
);
check('a figure beside a heading is not a row', !keys.has('10,000×') && !keys.has('96.00%'));
check('keys are the source text', section?.items.every((i) => i.key === i.source) === true);
check('each string once', section?.items.length === keys.size);
check('no doc ⇒ nothing', harvestGameInfoText(null).length === 0);

// Captured feature pictures carry no text: with a shot for every rule the pages hold the same
// strings, in the same order, as the harvest read without any.
const strings = (featureShots?: Record<string, string>) =>
	resolveGameInfo(doc, { ...HARVEST_INFO_CTX, featureShots }).sections.flatMap((s) => [
		s.title,
		...s.blocks.flatMap((b) => [b.heading, b.body]),
	]);
const everyShot = Object.fromEntries(
	resolveGameInfo(doc, HARVEST_INFO_CTX)
		.sections.flatMap((s) => s.blocks)
		.map((b) => [b.id, infoShotAutoKey(b.id)]),
);
const pictured = resolveGameInfo(doc, { ...HARVEST_INFO_CTX, featureShots: everyShot })
	.sections.flatMap((s) => s.blocks)
	.filter((b) => b.picture?.kind === 'image').length;
check(
	'a captured picture on every rule moves no string of the pages the harvest reads',
	pictured > 5 && JSON.stringify(strings(everyShot)) === JSON.stringify(strings()),
	pictured,
);
check(
	'…and every row is still one of those strings: the harvest takes no shots',
	harvestGameInfoText.length === 1 && [...keys].every((k) => strings(everyShot).includes(k)),
);
check(
	'the "Use captured pictures" switch is not a row and changes none',
	JSON.stringify(harvestGameInfoText({ ...doc, info: { ...doc.info, autoShots: false } })) ===
		JSON.stringify(sections),
);

const spinsDoc = normalizeGameConfigDoc({
	...bookOfThermopylaePreset(),
	modes: [
		{ id: 'super', board: 'reels', label: 'SUPER', spins: { spins: 8, paylines: { '1': [1, 1, 1, 1, 1] } } }, // prettier-ignore
	],
});
if (!spinsDoc) throw new Error('spins doc does not normalize');
const lineKeys = new Set(harvestGameInfoText(spinsDoc)[0]?.items.map((i) => i.key));
check(
	"every line count the config can show is a row (a spins mode's own lines)",
	[1, Object.keys(spinsDoc.paylines).length].every((n) => lineKeys.has(lineWinsCopy(n).body)),
);

const wiring = readFileSync(
	new URL('../src/lib/server/localizationSections.ts', import.meta.url),
	'utf8',
);
const at = (needle: string) => wiring.indexOf(needle);
check(
	'wired into the project harvest, before the coded chrome',
	at('...harvestGameInfoText(gameConfig.doc)') > 0 &&
		at('...harvestGameInfoText(gameConfig.doc)') < at('...harvestUiText()'),
);

// The authored info page screens (Phase 4): the screen's own text is a row of its scene, the cards'
// repeater-fed values are not (they are the config's rows above), and the page survives a save.
const infoSeeds = resolveGameInfo(doc, HARVEST_INFO_CTX).sections.map((section) =>
	defaultInfoPageScene(section),
);
const saved = normalizeDoc({ version: 1, scenes: infoSeeds });
check(
	'an info screen keeps its role and page on save',
	saved.scenes.every(
		(scene, i) => scene.role === 'infoPage' && scene.infoSection === infoSeeds[i].infoSection,
	),
);
const stale = normalizeDoc({
	version: 1,
	scenes: [{ id: 'x', nodes: [], role: 'basegame', infoSection: 'rules' }],
});
check('a page id on another role is dropped', stale.scenes[0]?.infoSection === undefined);
const builtins = new Map<string, ComponentDef>(BUILTIN_COMPONENTS.map((d) => [d.id, d]));
const screenRows = await harvestSceneText(
	{ version: 1, scenes: infoSeeds } as LayoutDoc,
	async (id) => builtins.get(id),
);
const rulesRows = new Set(
	screenRows.find((s) => s.sceneId === 'info-rules')?.items.map((i) => i.key),
);
check("an info screen's title is a row of its scene", rulesRows.has('GAME RULES'));
check(
	"its cards' fed text is not (the config harvest owns it)",
	![...rulesRows].some((k) => k === LEGACY_INFO_COPY.wild.body || k === 'HEADING'),
	[...rulesRows],
);

// The editor draws a seeded scroll list as its viewport, the sample items clipped to it.
const rulesSeed = infoSeeds.find((scene) => scene.infoSection === 'rules');
const rulesList = rulesSeed?.nodes.find((n) => n.kind === 'repeater');
const ruleDef = builtins.get('infoRuleBlock');
if (rulesList?.kind === 'repeater' && ruleDef) {
	const grid = repeaterPlaceholderGrid(rulesList, { count: 12, def: ruleDef });
	const boxes = repeaterBoxes(rulesList, ruleDef, grid, [], 0.5, 0.5);
	const top = -grid.h * 0.5;
	const shown = boxes.filter((box) => repeaterBoxInView(rulesList, grid, top, box.container.y));
	check(
		'editor: a scroll list frames its viewport and clips the sample to it',
		grid.h === rulesList.scroll?.height &&
			grid.w === rulesList.scroll?.width &&
			shown.length > 0 &&
			shown.length < boxes.length,
		{ w: grid.w, h: grid.h, shown: shown.length, of: boxes.length },
	);
} else check('editor: the rules seed has a list', false);

console.log(failures ? `\n${failures} FAILED` : '\nall game-info harvest checks passed');
process.exit(failures ? 1 : 0);
