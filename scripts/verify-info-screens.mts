// Offline fixture for the AUTHORED info page screens (`docs/design/game-info-pages.md` §4, Phase 4):
// the `infoPage` role, the info repeater sources' items, the page sequencing the coded overlay and
// the screens share, the seeds, and the scroll / measured-column / payline-grid geometry.
//
//   pnpm check:info-screens        (chained into `pnpm check:game-info`)
//
// WHAT IT PROVES:
//   1. `infoPage` is a scene role with its label, and `infoPageScenes` / `infoSceneFor` find a page's
//      screen by `infoSection`;
//   2. page sequencing: PAYTABLE opens the paytable page, INFO the others (each on its first), a
//      button with no pages opens the other's, one clamped cursor, and prev / next stay on the pages
//      — the overlay and the game read the same helpers (asserted on their source), so with no
//      screens it pages exactly as before;
//   3. the sources' items: the paytable's payouts lines and per-count amounts, the paylines' pattern
//      and colour, a page's blocks with the figure appended to the translated heading;
//   4. the `infoBlocks:<page>` family resolves through `getRepeaterSource`, an exact name winning;
//   5. the seeds: one per page kind, role-tagged, a scrolling repeater of the right card and source,
//      prev / next / close on the registered actions, the theme font on their own text, and every
//      component they place is a built-in `collectComponentIds` collects (so they ship);
//   6. the scroll, measured-column and payline-grid geometry;
//   Phase 5: the rule card's picture (symbol art or an atlas frame) at its size and side through
//   value bindings, the theme heading colour on the cards (the title's, then the accent's, when it
//   sets none — one helper for the cards, the seeds and the coded overlay), the HUD lifted over a
//   screen, and THE PAGE'S FOOT: one line for the coded overlay and the clip `<InfoScreens>` puts on
//   an authored screen, a scroll viewport ending at it, and the seeds laid out above it per layout.
//   Phase 6A: info IMAGES — the registry the game fills from its bundle, the box an image is fitted
//   in (never larger than the file), the rule card drawing one through its symbol-key sprite at the
//   fitted size with no change to the card, an image the game does not ship drawing nothing, and
//   the coded overlay laying one out from the index.

import { readFileSync } from 'node:fs';

import {
	INFO_RULE_BLOCK_DEF,
	INFO_SYMBOL_ROW_DEF,
	PAYLINE_GRID_DEF,
	RUNTIME_BUILTIN_COMPONENTS,
} from '../packages/engine-layout/src/lib/builtinComponents.ts';
import { collectComponentIds } from '../packages/engine-layout/src/lib/collectComponentIds.ts';
import {
	ENGINE_ACTION_CATALOG,
	REPEATER_SOURCE_CATALOG,
	REPEATER_SOURCE_LABELS,
	INFO_PAGE_VALUE_SOURCE_KEYS,
	TEXT_SOURCE_KEYS,
	VALUE_SOURCE_KEYS,
} from '../packages/engine-layout/src/lib/componentCatalog.ts';
import { DEFAULT_LAYOUT_PROFILE } from '../packages/constants-shared/layoutProfile.ts';
import {
	INFO_PAGE_DEFAULT_RIGHT,
	infoPageBottom,
	infoPageRight,
	type InfoLayoutKind,
} from '../packages/game-config/src/gameInfo.ts';
import {
	INFO_IMAGE_BOX_SHARE,
	INFO_RULE_BLOCK_WIDTH,
	INFO_RULE_ICON_SIZE,
	INFO_RULE_IMAGE_VIEW,
	INFO_RULE_PICTURE_GAP,
	INFO_RULE_TEXT_WIDTH,
	INFO_RULE_TEXT_X,
	clampInfoPage,
	infoBlockHeading,
	infoBlockItems,
	infoRuleBlockLayout,
	infoBlocksSource,
	infoListFootInset,
	infoModalOf,
	infoPageAt,
	infoPageColours,
	infoPageEdgeX,
	infoPageFootY,
	infoPageIndicator,
	infoPagesFor,
	infoPaylineItems,
	infoPaytableItems,
	stepInfoPage,
} from '../packages/engine-layout/src/lib/infoPages.ts';
import {
	clearInfoShots,
	fitInfoImage,
	infoImageBox,
	infoImageKeys,
	infoShot,
	infoShotAssetKey,
	infoShotUrl,
	registerInfoShots,
	registeredInfoShots,
} from '../packages/engine-layout/src/lib/infoShots.ts';
import {
	INFO_SCREEN_CONTROL_HALF,
	defaultInfoPageScene,
	infoScreenClearsRight,
	missingInfoPageScenes,
} from '../packages/engine-layout/src/lib/infoScreens.ts';
import { paylineGridGeometry } from '../packages/engine-layout/src/lib/paylineGrid.ts';
import {
	clearRepeaterSources,
	getRepeaterSource,
	registerRepeaterSourceFamily,
	registerRepeaterSources,
	type RepeaterItem,
	type RepeaterSource,
} from '../packages/engine-layout/src/lib/registerRepeaterSources.ts';
import {
	clampRepeaterScroll,
	clampRepeaterView,
	columnStackOffsets,
	repeaterScrollMax,
	repeaterScrollThumb,
	repeaterViewportSize,
} from '../packages/engine-layout/src/lib/repeaterScroll.ts';
import {
	SCENE_ROLE_LABELS,
	infoPageScenes,
	infoSceneFor,
	isSceneRole,
} from '../packages/engine-layout/src/lib/sceneRole.ts';
import type { LayoutNode, RepeaterNode, Scene } from '../packages/engine-layout/src/lib/types.ts';

let failures = 0;
const check = (name: string, ok: boolean, extra: unknown = ''): void => {
	if (!ok) failures += 1;
	console.log(
		`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || extra === '' ? '' : ` — ${JSON.stringify(extra)}`}`,
	);
};
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

// ── 1. role ───────────────────────────────────────────────────────────────────────────────────────
check(
	'infoPage is a role, labelled',
	isSceneRole('infoPage') && SCENE_ROLE_LABELS.infoPage === 'info page',
);
const sections = [
	{ id: 'paytable', kind: 'paytable' as const, title: 'PAYTABLE', blocks: [] },
	{ id: 'rules', kind: 'rules' as const, title: 'GAME RULES', blocks: [] },
	{ id: 'custom-story', kind: 'rules' as const, title: 'STORY', blocks: [] },
	{ id: 'paylines', kind: 'paylines' as const, title: 'PAYLINES', blocks: [] },
];
const sectionById = (id: string) => sections.find((s) => s.id === id)!;
const scenes: Scene[] = [
	{ id: 'basegame', role: 'basegame', nodes: [] },
	defaultInfoPageScene(sectionById('rules')),
	{ id: 'stray', role: 'infoPage', nodes: [] },
];
check(
	'infoPageScenes lists the role-tagged screens',
	same(
		infoPageScenes(scenes).map((s) => s.id),
		['info-rules', 'stray'],
	),
);
check(
	'infoSceneFor finds a page by infoSection',
	infoSceneFor(scenes, 'rules')?.id === 'info-rules',
);
check(
	'a page with no screen has none (the coded page draws it)',
	infoSceneFor(scenes, 'paytable') === undefined,
);

// ── 2. sequencing ────────────────────────────────────────────────────────────────────────────────
check(
	'infoModalOf names only the two info modals',
	infoModalOf('payTable') === 'payTable' &&
		infoModalOf('gameRules') === 'gameRules' &&
		infoModalOf('settings') === undefined &&
		infoModalOf(undefined) === undefined,
);
const pt = infoPagesFor(sections, 'payTable');
const gr = infoPagesFor(sections, 'gameRules');
check(
	'PAYTABLE opens the paytable page',
	same(
		pt.map((s) => s.id),
		['paytable'],
	),
);
check(
	'INFO opens every other page, in order',
	same(
		gr.map((s) => s.id),
		['rules', 'custom-story', 'paylines'],
	),
);
check(
	'the cursor is clamped onto the pages, the same for every reader',
	clampInfoPage(0, 3) === 0 &&
		clampInfoPage(7, 3) === 2 &&
		clampInfoPage(-1, 3) === 0 &&
		clampInfoPage(2, 0) === 0 &&
		infoPageAt(gr, 0)?.id === 'rules' &&
		infoPageAt(gr, 9)?.id === 'paylines' &&
		infoPageAt([], 0) === undefined,
);
const noPaytable = sections.filter((s) => s.kind !== 'paytable');
check(
	"a button with no pages opens the other button's",
	same(
		infoPagesFor(noPaytable, 'payTable').map((s) => s.id),
		['rules', 'custom-story', 'paylines'],
	),
);
check(
	'prev / next stay on the pages',
	stepInfoPage(0, -1, 3) === 0 && stepInfoPage(2, 1, 3) === 2 && stepInfoPage(1, 1, 3) === 2,
);
check(
	'page indicator: "2 / 3", none for a single page',
	infoPageIndicator(1, 3) === '2 / 3' && infoPageIndicator(0, 1) === '',
);
const overlay = readFileSync(
	new URL('../packages/components-ui-pixi/src/components/InfoOverlay.svelte', import.meta.url),
	'utf8',
);
check(
	'the coded overlay pages through the shared helpers',
	[
		'infoPagesFor(',
		'clampInfoPage(page, pages.length)',
		'stepInfoPage(shownPage, -1',
		'stepInfoPage(shownPage, 1',
		'infoBlockHeading(',
	].every((n) => overlay.includes(n)),
);
const game = readFileSync(
	new URL('../apps/lines/src/components/Game.svelte', import.meta.url),
	'utf8',
);
check(
	"the game picks the authored screen with the overlay's clamped page",
	game.includes('infoPageAt(infoPagesNow(), infoPager.page)'),
);
check(
	'the coded overlay steps aside only on an authored page',
	overlay.includes('props.authored?.has(current.id)'),
);

// ── 3. items ─────────────────────────────────────────────────────────────────────────────────────
const rows = [
	{
		symbol: 'H1',
		payouts: [
			{ occurs: 5, amountText: '$10.00' },
			{ occurs: 4, amountText: '$2.00' },
			{ occurs: 3, amountText: '$0.50' },
		],
	},
	{ symbol: 'SCAT', payouts: [{ occurs: 3, amountText: '$1.00' }] },
];
const pay = infoPaytableItems(rows, {
	H1: { type: 'sprite', assetKey: 'h1.png' },
	SCAT: { type: 'spine', assetKey: 'scatRig', animationName: 'idle' },
});
check(
	'paytable: one item per row, keyed by symbol',
	same(
		pay.map((i) => i.key),
		['H1', 'SCAT'],
	),
);
check(
	"paytable: the coded page's payout lines",
	pay[0].values.payouts === 'x5   $10.00\nx4   $2.00\nx3   $0.50',
);
check(
	'paytable: per-count amounts, empty where none',
	pay[0].values.pay5 === '$10.00' && pay[0].values.pay3 === '$0.50' && pay[0].values.pay2 === '',
);
check(
	'paytable: a sprite icon is iconKey, a rig iconRig + iconAnimation',
	pay[0].values.iconKey === 'h1.png' &&
		pay[0].values.iconRig === '' &&
		pay[1].values.iconRig === 'scatRig' &&
		pay[1].values.iconAnimation === 'idle' &&
		pay[1].values.iconKey === '',
);
const lines = infoPaylineItems(
	[
		[1, 1, 1, 1, 1],
		[0, 1, 2, 1, 0],
	],
	['#ff0000', undefined],
	3,
	0xffd24a,
);
check(
	'paylines: index, pattern, rows, colour (authored, else the accent)',
	same(lines[0].values, { index: '1', pattern: '1,1,1,1,1', rows: 3, color: 0xff0000 }) &&
		lines[1].values.color === 0xffd24a,
);
const tr = (text: string) =>
	text === 'MAX WIN' ? 'GANANCIA MÁXIMA' : text === 'BET' ? 'APUESTA' : `«${text}»`;
const blocks = [
	{
		id: 'maxWin',
		heading: 'MAX WIN',
		body: 'Wins are capped.',
		figure: { value: '5,000×', unit: 'BET' },
	},
	{ id: 'wild', heading: 'WILD', body: 'Substitutes.', picture: { kind: 'symbol', id: 'W' } },
] as const;
const blockItems = infoBlockItems(blocks, tr, { W: { type: 'sprite', assetKey: 'w.png' } });
check(
	'blocks: heading translated with the figure appended (the coded headingOf)',
	blockItems[0].values.heading === 'GANANCIA MÁXIMA — 5,000× APUESTA' &&
		infoBlockHeading(blocks[0], tr) === blockItems[0].values.heading,
);
check(
	'blocks: body translated, a symbol picture resolved to its art',
	blockItems[0].values.body === '«Wins are capped.»' &&
		blockItems[1].values.iconKey === 'w.png' &&
		blockItems[1].values.heading === '«WILD»',
);
for (const [def, item] of [
	[INFO_SYMBOL_ROW_DEF, pay[0]],
	[PAYLINE_GRID_DEF, lines[0]],
	[INFO_RULE_BLOCK_DEF, blockItems[0]],
] as const) {
	const params = new Map((def.params ?? []).map((p) => [p.key, p]));
	check(
		`${def.id}: every item value is an engineProvided param`,
		Object.keys(item.values).every((k) => params.get(k)?.engineProvided === true),
		Object.keys(item.values).filter((k) => params.get(k)?.engineProvided !== true),
	);
}

// ── 3b. pictures on the rule card (Phase 5) ──────────────────────────────────────────────────────
const ART = 'invisible_wall/demo/manifests/atlas_manifest_UI.json::coin_gold';
const pictured = infoBlockItems(
	[
		{ id: 'a', heading: 'A', body: 'a', picture: { kind: 'art', key: ART }, pictureSide: 'right', pictureSize: 'large' }, // prettier-ignore
		{ id: 'b', heading: 'B', body: 'b', picture: { kind: 'symbol', id: 'W' }, pictureSide: 'above' }, // prettier-ignore
		{ id: 'c', heading: 'C', body: 'c', picture: { kind: 'symbol', id: 'GONE' } },
	],
	tr,
	{ W: { type: 'sprite', assetKey: 'w.png' } },
	{ headingColor: 0x00ff00 },
);
const v = (i: number) => pictured[i].values as Record<string, unknown>;
check(
	'an art picture is the frame, never a symbol key',
	v(0).pictureFrame === ART && v(0).iconKey === '' && v(1).pictureFrame === '',
);
check(
	'the theme heading colour reaches every card; absent ⇒ the card keeps its own',
	pictured.every((item) => item.values.headingColor === 0x00ff00) &&
		!('headingColor' in blockItems[0].values),
);
check(
	'layout: the default is the authored pose (medium, left) — no offset',
	same(infoRuleBlockLayout({}, true), { pictureX: 0, pictureY: 0, pictureScale: 1, textX: 0, textY: 0, textWidth: INFO_RULE_TEXT_WIDTH }), // prettier-ignore
	infoRuleBlockLayout({}, true),
);
check(
	'layout: right, large — the picture at the right edge, the text from the left, narrower',
	v(0).pictureScale === 1.6 &&
		(v(0).pictureX as number) + INFO_RULE_ICON_SIZE / 2 + (INFO_RULE_ICON_SIZE * 1.6) / 2 ===
			INFO_RULE_BLOCK_WIDTH && // prettier-ignore
		v(0).textX === -INFO_RULE_TEXT_X &&
		(v(0).textWidth as number) < INFO_RULE_TEXT_WIDTH,
	v(0),
);
check(
	'layout: above — centred over a full-width text pushed down by the picture',
	(v(1).pictureX as number) + INFO_RULE_ICON_SIZE / 2 === INFO_RULE_BLOCK_WIDTH / 2 &&
		(v(1).textY as number) > INFO_RULE_ICON_SIZE &&
		v(1).textWidth === INFO_RULE_BLOCK_WIDTH,
	v(1),
);
check(
	'layout: a symbol with no art is no picture — the text takes the width',
	v(2).iconKey === '' && v(2).textWidth === INFO_RULE_BLOCK_WIDTH && v(2).textX === -INFO_RULE_TEXT_X, // prettier-ignore
);
const ruleNodes: LayoutNode[] = [];
const walk = (n: LayoutNode) => {
	ruleNodes.push(n);
	if (n.kind === 'container') n.children.forEach(walk);
};
walk(INFO_RULE_BLOCK_DEF.root);
const node = (id: string) => ruleNodes.find((n) => n.id === id);
const bindsTo = (id: string, target: string, param: string) =>
	!!node(id)?.valueBindings?.some((b) => b.target === target && b.param === param);
check(
	'card: the picture sprite reads a frame or a symbol key, moved and sized by its params',
	node('infoRuleBlock-icon')?.paramBindings?.region === 'pictureFrame' &&
		node('infoRuleBlock-icon')?.paramBindings?.assetKey === 'iconKey' &&
		['infoRuleBlock-icon', 'infoRuleBlock-rig'].every(
			(id) => bindsTo(id, 'x', 'pictureX') && bindsTo(id, 'y', 'pictureY') && bindsTo(id, 'scale', 'pictureScale'), // prettier-ignore
		),
);
check(
	'card: both texts move by textX / textY and wrap at textWidth',
	['infoRuleBlock-heading', 'infoRuleBlock-body'].every(
		(id) =>
			bindsTo(id, 'x', 'textX') &&
			bindsTo(id, 'y', 'textY') &&
			node(id)?.paramBindings?.['style.wordWrapWidth'] === 'textWidth',
	),
);
check(
	'every picture item value is an engineProvided card param',
	Object.keys(pictured[0].values).every(
		(k) => (INFO_RULE_BLOCK_DEF.params ?? []).find((p) => p.key === k)?.engineProvided || k === 'headingColor', // prettier-ignore
	),
);

// ── 3c. info images (Phase 6A) ───────────────────────────────────────────────────────────────────
check(
	'no info image is registered until the game registers its index',
	registeredInfoShots().length === 0 && infoShot('wide.png') === undefined && infoShotUrl('wide.png') === undefined, // prettier-ignore
);
registerInfoShots(
	{ 'wide.png': { w: 1280, h: 720 }, 'small.webp': { w: 400, h: 300 }, 'tall.jpg': { w: 600, h: 1500 }, 'bad.png': { w: 0, h: 10 } }, // prettier-ignore
	(key) => `https://cdn.example/game/info-shots/${key}`,
);
check(
	'the registry: each shipped image by key, with its size, its loadedAssets key and its URL',
	same(infoShot('wide.png'), { key: 'wide.png', w: 1280, h: 720, assetKey: 'info-shots/wide.png' }) &&
		infoShotAssetKey('small.webp') === 'info-shots/small.webp' &&
		infoShotUrl('small.webp') === 'https://cdn.example/game/info-shots/small.webp' &&
		infoShot('bad.png') === undefined &&
		infoShot('gone.png') === undefined &&
		infoShotUrl('gone.png') === undefined &&
		registeredInfoShots().length === 3, // prettier-ignore
	registeredInfoShots(),
);
check(
	'the box shares: small 20%, medium 30%, large 45% — of the list height, and beside the text of the column',
	same(INFO_IMAGE_BOX_SHARE, { small: 0.2, medium: 0.3, large: 0.45 }) &&
		INFO_RULE_IMAGE_VIEW === 640 &&
		same(infoImageBox('above', 'large', 1536, 600), { w: 1536, h: 270 }) &&
		same(infoImageBox('left', 'medium', 1000, 600), { w: 300, h: 180 }) &&
		same(infoImageBox('right', 'small', 1000, 600), { w: 200, h: 120 }),
);
check(
	'an image is fitted inside its box at its own aspect, and never drawn larger than the file',
	same(fitInfoImage({ w: 1280, h: 720 }, { w: 1536, h: 270 }), { w: 480, h: 270 }) &&
		same(fitInfoImage({ w: 1280, h: 720 }, { w: 320, h: 600 }), { w: 320, h: 180 }) &&
		same(fitInfoImage({ w: 400, h: 300 }, { w: 1536, h: 900 }), { w: 400, h: 300 }),
);
const imaged = infoBlockItems(
	[
		{ id: 'a', heading: 'A', body: 'a', picture: { kind: 'image', key: 'wide.png' } },
		{ id: 'b', heading: 'B', body: 'b', picture: { kind: 'image', key: 'wide.png' }, pictureSize: 'medium', pictureSide: 'left' }, // prettier-ignore
		{ id: 'c', heading: 'C', body: 'c', picture: { kind: 'image', key: 'small.webp' }, pictureSize: 'small', pictureSide: 'right' }, // prettier-ignore
		{ id: 'd', heading: 'D', body: 'd', picture: { kind: 'image', key: 'gone.png' } },
		{ id: 'e', heading: 'E', body: 'e', picture: { kind: 'image', key: 'tall.jpg' } },
	],
	tr,
	{},
);
const iv = (i: number) => imaged[i].values as Record<string, number | string>;
/** The picture as the card's sprite draws it: a square box of the icon size × `pictureScale`
 *  centred on the authored pose + the offsets, the image contained in it at `aspect`. */
const drawn = (i: number, aspect: number) => {
	const side = INFO_RULE_ICON_SIZE * (iv(i).pictureScale as number);
	const w = aspect >= 1 ? side : side * aspect;
	const h = aspect >= 1 ? side / aspect : side;
	const cx = INFO_RULE_ICON_SIZE / 2 + (iv(i).pictureX as number);
	const cy = INFO_RULE_ICON_SIZE / 2 + (iv(i).pictureY as number);
	return { left: cx - w / 2, right: cx + w / 2, top: cy - h / 2, bottom: cy + h / 2, w, h };
};
const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;
const large = INFO_RULE_IMAGE_VIEW * INFO_IMAGE_BOX_SHARE.large;
check(
	"card: an image is the symbol-key sprite's texture (its loadedAssets key), no frame, no rig",
	iv(0).iconKey === 'info-shots/wide.png' && iv(0).pictureFrame === '' && iv(0).iconRig === '' && iv(2).iconKey === 'info-shots/small.webp', // prettier-ignore
	imaged[0].values,
);
check(
	'card: with no size or side it is large, above — centred, as tall as the box allows, the text under it at full width',
	near(drawn(0, 16 / 9).h, large) &&
		near(drawn(0, 16 / 9).w, (large * 16) / 9) &&
		near(drawn(0, 16 / 9).top, 0) &&
		near((drawn(0, 16 / 9).left + drawn(0, 16 / 9).right) / 2, INFO_RULE_BLOCK_WIDTH / 2) &&
		near(iv(0).textY as number, large + INFO_RULE_PICTURE_GAP / 2) &&
		iv(0).textWidth === INFO_RULE_BLOCK_WIDTH &&
		iv(0).textX === -INFO_RULE_TEXT_X,
	[imaged[0].values, drawn(0, 16 / 9)],
);
check(
	'card: medium, left — at the left edge inside its share of the column, the text beside it',
	near(drawn(1, 16 / 9).left, 0) &&
		near(drawn(1, 16 / 9).top, 0) &&
		near(drawn(1, 16 / 9).w, INFO_RULE_BLOCK_WIDTH * INFO_IMAGE_BOX_SHARE.medium) &&
		near(INFO_RULE_TEXT_X + (iv(1).textX as number), drawn(1, 16 / 9).w + INFO_RULE_PICTURE_GAP) &&
		near(iv(1).textWidth as number, INFO_RULE_BLOCK_WIDTH - drawn(1, 16 / 9).w - INFO_RULE_PICTURE_GAP) &&
		iv(1).textY === 0, // prettier-ignore
	[imaged[1].values, drawn(1, 16 / 9)],
);
check(
	'card: small, right — at the right edge, the text from the left and narrower',
	near(drawn(2, 4 / 3).right, INFO_RULE_BLOCK_WIDTH) &&
		near(drawn(2, 4 / 3).top, 0) &&
		near(drawn(2, 4 / 3).h, INFO_RULE_IMAGE_VIEW * INFO_IMAGE_BOX_SHARE.small) &&
		iv(2).textX === -INFO_RULE_TEXT_X &&
		near(iv(2).textWidth as number, INFO_RULE_BLOCK_WIDTH - drawn(2, 4 / 3).w - INFO_RULE_PICTURE_GAP), // prettier-ignore
	[imaged[2].values, drawn(2, 4 / 3)],
);
check(
	'card: an image the game does not ship is no picture — nothing drawn, no room taken',
	same(imaged[3].values, infoBlockItems([{ id: 'd', heading: 'D', body: 'd' }], tr, {})[0].values),
	imaged[3].values,
);
check(
	'card: a tall image is held by the height of its box',
	near(drawn(4, 600 / 1500).h, large) && drawn(4, 600 / 1500).w < drawn(4, 600 / 1500).h,
	drawn(4, 600 / 1500),
);
check(
	'card: every image item value is an engineProvided param of the unchanged card',
	Object.keys(imaged[0].values).every(
		(k) => (INFO_RULE_BLOCK_DEF.params ?? []).find((p) => p.key === k)?.engineProvided,
	),
);
check(
	'the images a page shows: registered ones only, once each',
	same(
		infoImageKeys([
			{ picture: { kind: 'image', key: 'wide.png' } },
			{ picture: { kind: 'image', key: 'gone.png' } },
			{ picture: { kind: 'symbol' } },
			{ picture: { kind: 'art', key: 'small.webp' } },
			{},
			{ picture: { kind: 'image', key: 'small.webp' } },
			{ picture: { kind: 'image', key: 'wide.png' } },
		]),
		['wide.png', 'small.webp'],
	),
);
registerInfoShots(undefined, () => '');
check('an index of none registers nothing', registeredInfoShots().length === 0);
clearInfoShots();

const nodeView = readFileSync(
	new URL('../packages/engine-layout/src/lib/LayoutNodeView.svelte', import.meta.url),
	'utf8',
);
check(
	'a text node takes a bound wrap width (`style.wordWrapWidth`)',
	nodeView.includes("'style.wordWrapWidth'"),
);
check(
	'the coded overlay: page bottom, heading colour and pictures from the theme and block',
	[
		'infoPageBottom(t.bottom, stateLayoutDerived.layoutKind(), std.height)',
		'fill: headingColor',
		'infoPictureLayout(block)',
		'INFO_PICTURE_SCALE[pictureSize]',
		'fallbackKey=',
	].every((n) => overlay.includes(n)) && !overlay.includes('BAR_BASE'),
);
check(
	'the coded overlay: an image picture from the registry, fitted in the shared box',
	[
		'infoShot(picture.key)',
		'fitInfoImage(image, infoImageBox(pictureSide, pictureSize, rulesWidth, view))',
		'width={item.boxW}',
		'height={item.boxH}',
	].every((n) => overlay.includes(n)),
);

// ── 4. family sources ────────────────────────────────────────────────────────────────────────────
const store = (items: RepeaterItem[]): RepeaterSource => ({
	subscribe: (run) => (run(items), () => {}),
});
const seen: string[] = [];
clearRepeaterSources();
registerRepeaterSourceFamily(
	'infoBlocks',
	(id) => (seen.push(id), store([{ key: id, values: {} }])),
);
registerRepeaterSources({ 'infoBlocks:pinned': store([]) });
let got: RepeaterItem[] = [];
getRepeaterSource(infoBlocksSource('custom-story'))?.subscribe((items) => (got = items));
check(
	'infoBlocks:<page> resolves through the family, with the page id',
	got[0]?.key === 'custom-story' && seen.includes('custom-story'),
);
check(
	'an exact registration wins over the family',
	getRepeaterSource('infoBlocks:pinned') !== undefined && !seen.includes('pinned'),
);
check(
	'an unknown family resolves nothing',
	getRepeaterSource('nope:x') === undefined && getRepeaterSource('infoBlocks') === undefined,
);
clearRepeaterSources();

// ── 5. seeds ─────────────────────────────────────────────────────────────────────────────────────
const theme = { fontFamily: 'gold', titleColor: 0x00ffcc };
const listOf = (scene: Scene) => scene.nodes.find((n) => n.kind === 'repeater') as RepeaterNode;
const expected = {
	paytable: ['infoPaytable', 'infoSymbolRow', 'grid'],
	paylines: ['infoPaylines', 'paylineGrid', 'grid'],
	rules: ['infoBlocks:rules', 'infoRuleBlock', 'column'],
} as const;
for (const section of sections.filter((s) => !s.id.startsWith('custom-'))) {
	const scene = defaultInfoPageScene(section, theme);
	const list = listOf(scene);
	const [source, componentId, direction] = expected[section.kind];
	check(
		`seed ${section.id}: role-tagged canvas screen`,
		scene.role === 'infoPage' &&
			scene.infoSection === section.id &&
			scene.space === 'canvas' &&
			scene.scaleWithWindow === true,
	);
	check(
		`seed ${section.id}: a scrolling ${componentId} ${direction} of ${source}`,
		list.source === source &&
			list.componentId === componentId &&
			list.layout.direction === direction &&
			(list.scroll?.height ?? 0) > 0,
	);
	const actions = scene.nodes.flatMap((n) =>
		n.kind === 'componentInstance' && typeof n.params?.action === 'string' ? [n.params.action] : [],
	);
	check(
		`seed ${section.id}: prev / next / close on registered actions`,
		same(actions.sort(), ['close', 'infoNext', 'infoPrev']) &&
			actions.every((a) => ENGINE_ACTION_CATALOG.includes(a)),
	);
	const title = scene.nodes.find((n) => n.kind === 'text');
	check(
		`seed ${section.id}: titled source-as-key in the theme font and colour`,
		title?.kind === 'text' &&
			title.text === section.title &&
			title.style?.fontFamily === 'gold' &&
			title.style.fill === 0x00ffcc,
	);
}
check(
	'rules seed: a measured column (variable heights)',
	listOf(defaultInfoPageScene(sectionById('rules'))).layout.measure === true,
);
check(
	'a custom rules page gets its own blocks source',
	listOf(defaultInfoPageScene(sectionById('custom-story'))).source === 'infoBlocks:custom-story',
);
check(
	'no theme ⇒ proxima-nova',
	(
		defaultInfoPageScene(sections[0]).nodes.find((n) => n.kind === 'text') as {
			style?: { fontFamily?: string };
		}
	).style?.fontFamily === 'proxima-nova',
);
const missing = missingInfoPageScenes(scenes, sections);
const dimOf = (scene: Scene) => scene.nodes.find((n) => n.id.endsWith('-dim'));
const plainDim = dimOf(defaultInfoPageScene(sectionById('rules')));
check(
	'seed backdrop: covers the window (the game clips the screen at the page foot)',
	plainDim?.kind === 'rect' &&
		same(plainDim.screenAnchor, { x: 0.5, y: 0.5 }) &&
		plainDim.y === 0 &&
		plainDim.overrides === undefined &&
		plainDim.color === 0x000000 &&
		plainDim.alpha === 0.9,
	plainDim,
);
const themedDim = dimOf(
	defaultInfoPageScene(sectionById('rules'), { backgroundColor: 0xff69b4, backgroundAlpha: 0.7 }),
);
check(
	'seed backdrop: the theme colour and opacity',
	themedDim?.kind === 'rect' && themedDim.color === 0xff69b4 && themedDim.alpha === 0.7,
);
check(
	'seed title: the theme title colour, else its accent, else gold',
	[
		[{ titleColor: 0x112233, accentColor: 0x445566 }, 0x112233],
		[{ accentColor: 0x445566 }, 0x445566],
		[{}, 0xffd24a],
	].every(([seedTheme, fill]) => {
		const title = defaultInfoPageScene(sectionById('rules'), seedTheme as object).nodes.find(
			(n) => n.kind === 'text',
		);
		return title?.kind === 'text' && title.style?.fill === fill;
	}),
);

// The seeds per layout: every node above the page's foot on that layout, in px from the window's
// centre (where the layout's box is centred), and the list as tall as the room allows.
const BUTTON_HALF = 75;
const placedOn = (node: LayoutNode, layout: string) => ({
	...node,
	...(node.overrides?.[layout] ?? {}),
});
for (const bottoms of [{}, { desktop: 320, landscape: 300, tablet: 500, portrait: 600 }] as Partial<
	Record<InfoLayoutKind, number>
>[]) {
	for (const kind of ['paytable', 'rules'] as const) {
		const seed = defaultInfoPageScene(sectionById(kind), { bottom: bottoms });
		for (const bucket of DEFAULT_LAYOUT_PROFILE.buckets) {
			const layout = bucket.id as InfoLayoutKind;
			const half = bucket.box.height / 2;
			const footLine = half - infoPageBottom(bottoms, layout);
			const listFoot = footLine - infoListFootInset(bucket.box.height);
			const list = listOf(seed);
			const view = repeaterViewportSize(list, layout);
			const listTop = placedOn(list, layout).y;
			const title = placedOn(
				seed.nodes.find((n) => n.kind === 'text')!,
				layout,
			);
			const page = placedOn(
				seed.nodes.find((n) => n.id.endsWith('-page'))!,
				layout,
			);
			const navs = ['prev', 'next'].map((side) =>
				placedOn(
					seed.nodes.find((n) => n.id.endsWith(`-${side}`))!,
					layout,
				),
			);
			const label = `seed ${kind} on ${layout}${bottoms.desktop ? ' (raised bottom)' : ''}`;
			// The page's right edge on this layout, in px right of the window's centre (none ⇒ undefined).
			const right = infoPageRight(undefined, layout, bucket.box.width);
			const edge = right > 0 ? bucket.box.width / 2 - right : undefined;
			const listDrop = bucket.stacked ? 320 : 210;
			check(
				`${label}: title, page and list hang from the top of the box, the list hung by its top`,
				title.y === -half + 110 &&
					page.y === -half + (bucket.stacked ? 225 : 170) &&
					listTop === -half + listDrop &&
					same(list.anchor, { x: 0.5, y: 0 }),
				{ title: title.y, page: page.y, listTop },
			);
			check(
				`${label}: the list ends above the page foot, by the coded page's inset`,
				!!view &&
					view.height >= 120 &&
					listTop + view.height <= listFoot + 0.5 &&
					listTop + view.height > listFoot - 1,
				{ listTop, height: view?.height, listFoot, footLine },
			);
			check(
				bucket.stacked
					? `${label}: ‹ page › in a row between the title and the list`
					: `${label}: ‹ / › at the window's edges, level with the list`,
				navs.every((nav) => nav.y + BUTTON_HALF <= footLine) &&
					(bucket.stacked
						? navs.every(
								(nav) =>
									nav.screenAnchor?.x === 0.5 &&
									nav.y === page.y &&
									nav.y - BUTTON_HALF >= title.y &&
									nav.y + BUTTON_HALF <= listTop,
							)
						: navs[0].screenAnchor?.x === 0 &&
							(edge === undefined
								? navs[1].screenAnchor?.x === 1 && navs[1].x === -110
								: navs[1].screenAnchor?.x === 0.5 && navs[1].x === edge - 110) &&
							navs.every((nav) => nav.y > listTop && nav.y < listTop + (view?.height ?? 0))),
				navs.map((nav) => ({ at: nav.screenAnchor, x: nav.x, y: nav.y })),
			);
			const close = placedOn(
				seed.nodes.find((n) => n.id.endsWith('-close'))!,
				layout,
			);
			const listX = placedOn(list, layout).x;
			check(
				edge === undefined
					? `${label}: no right edge — centred on the window, close at its right`
					: `${label}: laid out left of the page's right edge — centred in the page, close and › inside it`,
				edge === undefined
					? title.x === 0 && page.x === 0 && listX === 0 && close.screenAnchor?.x === 1 && close.x === -110
					: title.x === -right / 2 &&
						page.x === -right / 2 &&
						listX === -right / 2 &&
						listX + (view?.width ?? 0) / 2 <= edge &&
						close.screenAnchor?.x === 0.5 &&
						close.x + BUTTON_HALF <= edge &&
						navs[1].x + BUTTON_HALF <= edge, // prettier-ignore
				{ right, title: title.x, list: listX, width: view?.width, close: close.x },
			);
		}
	}
}
// ── the page's right edge (`info.theme.right`) ───────────────────────────────────────────────────
// One line across for the coded overlay and the clip on an authored screen; a screen is clipped
// there only when every control of its own stays left of it.
const LANDSCAPE = DEFAULT_LAYOUT_PROFILE.buckets.find((b) => b.id === 'landscape')!;
const windowOf = (width: number, height: number, box = LANDSCAPE.box) => ({
	width,
	height,
	scale: Math.min(width / box.width, height / box.height),
});
const edgeOf = (window: { width: number; scale: number }, right: number, box = LANDSCAPE.box) =>
	infoPageEdgeX(window.width, { width: box.width, scale: window.scale }, right);
const LANDSCAPE_WINDOWS = [windowOf(844, 390), windowOf(932, 380), windowOf(640, 470)];
check(
	'the right edge in the window: `right` px in from the centred box’s right; 0 is the window’s own edge',
	infoPageEdgeX(1920, { width: 1920, scale: 1 }, 227) === 1920 - 227 &&
		infoPageEdgeX(2400, { width: 1920, scale: 1 }, 227) === 1200 + 960 - 227 &&
		Math.abs(edgeOf(windowOf(844, 390), 227) - (422 + (960 - 227) * (390 / 1080))) < 1e-9 &&
		infoPageEdgeX(2400, { width: 1920, scale: 1 }, 0) === 2400,
);
check(
	'only landscape has a right edge by default',
	same(INFO_PAGE_DEFAULT_RIGHT, { desktop: 0, landscape: 227, tablet: 0, portrait: 0 }),
	INFO_PAGE_DEFAULT_RIGHT,
);
check('a control reaches half the built-in button', INFO_SCREEN_CONTROL_HALF === BUTTON_HALF);
for (const kind of ['paytable', 'paylines', 'rules'] as const) {
	const fresh = defaultInfoPageScene(sectionById(kind));
	check(
		`a new ${kind} seed is clipped at the right edge on every landscape window`,
		LANDSCAPE_WINDOWS.every((window) =>
			infoScreenClearsRight(fresh, 'landscape', window, edgeOf(window, 227)),
		),
	);
	// Seeded before pages had a right edge: what `right: 0` on every layout still lays out.
	const old = defaultInfoPageScene(sectionById(kind), { right: { landscape: 0 } });
	check(
		`an old ${kind} seed (close and › at the window’s right) is left whole`,
		same(placedOn(old.nodes.find((n) => n.id.endsWith('-close'))!, 'landscape').screenAnchor, { x: 1, y: 0 }) &&
			LANDSCAPE_WINDOWS.every(
				(window) => !infoScreenClearsRight(old, 'landscape', window, edgeOf(window, 227)),
			), // prettier-ignore
	);
}
{
	const window = windowOf(844, 390);
	const edge = edgeOf(window, 227);
	const fresh = defaultInfoPageScene(sectionById('rules'));
	const withNode = (node: LayoutNode): Scene => ({ ...fresh, nodes: [...fresh.nodes, node] });
	const extra = (x: number, more: Partial<LayoutNode> = {}): LayoutNode =>
		({ id: 'extra', kind: 'componentInstance', componentId: 'button', screenAnchor: { x: 0.5, y: 0.5 }, anchor: { x: 0.5, y: 0.5 }, x, y: 0, params: { action: 'close' }, ...more }) as LayoutNode; // prettier-ignore
	const inside = 960 - 227 - BUTTON_HALF;
	check(
		'the rule: a control touching the edge fits, one a pixel past it does not',
		infoScreenClearsRight(withNode(extra(inside)), 'landscape', window, edge) &&
			!infoScreenClearsRight(withNode(extra(inside + 4)), 'landscape', window, edge),
	);
	check(
		'the rule: a control hidden on this layout, or with no action, does not count',
		infoScreenClearsRight(withNode(extra(900, { overrides: { landscape: { visible: false } } })), 'landscape', window, edge) &&
			infoScreenClearsRight(withNode(extra(900, { params: { label: 'art' } })), 'landscape', window, edge) &&
			!infoScreenClearsRight(withNode(extra(900)), 'landscape', window, edge), // prettier-ignore
	);
	check(
		'the rule: a control inside a container is placed by it, at its scale',
		!infoScreenClearsRight(withNode({ id: 'box', kind: 'container', screenAnchor: { x: 0.5, y: 0.5 }, x: 600, y: 0, children: [{ ...extra(100), screenAnchor: undefined }] } as LayoutNode), 'landscape', window, edge) &&
			infoScreenClearsRight(withNode({ id: 'box', kind: 'container', screenAnchor: { x: 0.5, y: 0.5 }, x: 500, y: 0, scale: { x: 0.5, y: 0.5 }, children: [{ ...extra(100), screenAnchor: undefined }] } as LayoutNode), 'landscape', window, edge), // prettier-ignore
	);
}

const customProfile = {
	fallbackBucketId: 'wide',
	buckets: [
		{ id: 'tall', label: 'Tall', box: { width: 900, height: 1600 }, rule: {}, stacked: true },
		{ id: 'wide', label: 'Wide', box: { width: 2000, height: 1000 }, rule: {} },
	],
};
const customSeed = defaultInfoPageScene(sectionById('rules'), {}, customProfile);
check(
	"seed on a project's own layouts: the fallback layout places, the others override",
	listOf(customSeed).y === -500 + 210 &&
		listOf(customSeed).overrides?.tall?.y === -800 + 320 &&
		same(Object.keys(listOf(customSeed).overrides ?? {}), ['tall']) &&
		(repeaterViewportSize(listOf(customSeed), 'tall')?.height ?? 0) >
			(repeaterViewportSize(listOf(customSeed), 'wide')?.height ?? 0),
	listOf(customSeed),
);
check(
	'"Info pages" seeds only the uncovered pages',
	same(
		missing.map((s) => s.infoSection),
		['paytable', 'custom-story', 'paylines'],
	),
);
const ids = new Set(collectComponentIds(missing.flatMap((s) => s.nodes)));
const builtin = new Set(RUNTIME_BUILTIN_COMPONENTS.map((d) => d.id));
check(
	'collectComponentIds sees every card and button the seeds place',
	['infoSymbolRow', 'paylineGrid', 'infoRuleBlock', 'button', 'textBox'].every((id) => ids.has(id)),
	[...ids],
);
check(
	'every component the seeds place is a runtime built-in (ships with no export)',
	[...ids].every((id) => builtin.has(id)),
	[...ids].filter((id) => !builtin.has(id)),
);
check(
	'catalogs list the sources, labels and the page indicator',
	['infoPaytable', 'infoPaylines', 'infoBlocks:rules'].every(
		(k) => REPEATER_SOURCE_CATALOG.includes(k) && REPEATER_SOURCE_LABELS[k],
	) && INFO_PAGE_VALUE_SOURCE_KEYS.includes('infoPageIndicator'),
);
check(
	"the page indicator stays out of every existing component's source dropdown",
	!TEXT_SOURCE_KEYS.includes('infoPageIndicator') &&
		!VALUE_SOURCE_KEYS.includes('infoPageIndicator'),
);

// ── 6. geometry ──────────────────────────────────────────────────────────────────────────────────
const col = columnStackOffsets([120, undefined, 60], 90, 28);
check(
	'measured column: each item by its own height, the design height until measured',
	same(col.offsets, [0, 148, 266]) && col.total === 326,
);
check('measured column: empty is 0 tall', columnStackOffsets([], 90, 28).total === 0);
check(
	'scroll: max is the overflow, none when it fits',
	repeaterScrollMax(1000, 640) === 360 && repeaterScrollMax(500, 640) === 0,
);
check(
	'scroll: clamped to 0 … max',
	clampRepeaterScroll(-5, 360) === 0 &&
		clampRepeaterScroll(400, 360) === 360 &&
		clampRepeaterScroll(100, 0) === 0,
);
const t0 = repeaterScrollThumb(0, 1280, 640);
const t1 = repeaterScrollThumb(640, 1280, 640);
check(
	'scroll thumb: half the track for half the content, top to bottom',
	t0?.height === 320 && t0.y === 0 && t1?.y === 320,
);
check('scroll thumb: none when the content fits', repeaterScrollThumb(0, 600, 640) === null);

// ── 7. the page's foot (Phase 5) ─────────────────────────────────────────────────────────────────
const overridden = {
	scroll: { height: 600, width: 960 },
	overrides: { portrait: { height: 1200 }, tablet: { width: 800 } },
};
check(
	'scroll viewport: a layout override of its width / height is that layout’s viewport',
	same(repeaterViewportSize(overridden, 'desktop'), { width: 960, height: 600 }) &&
		same(repeaterViewportSize(overridden, 'portrait'), { width: 960, height: 1200 }) &&
		same(repeaterViewportSize(overridden, 'tablet'), { width: 800, height: 600 }) &&
		same(repeaterViewportSize(overridden, undefined), { width: 960, height: 600 }) &&
		repeaterViewportSize({}, 'desktop') === undefined &&
		repeaterViewportSize({ ...overridden, count: { preview: 3 } }, 'desktop') === undefined,
);
check(
	'scroll viewport under a floor: ends at the floor when it would cross it, else untouched',
	clampRepeaterView(600, undefined) === 600 &&
		clampRepeaterView(600, 900) === 600 &&
		clampRepeaterView(600, 420) === 420 &&
		clampRepeaterView(600, -30) === 0,
);
check(
	'…so the last item is reached: the scroll range grows by what the floor cut off',
	repeaterScrollMax(1000, clampRepeaterView(600, 420)) === 580 &&
		repeaterScrollThumb(580, 1000, clampRepeaterView(600, 420))?.y ===
			420 - (repeaterScrollThumb(580, 1000, 420)?.height ?? 0),
);
check(
	'the page foot in the window: `bottom` design px up from the foot of the centred standard box',
	infoPageFootY(1080, { height: 1080, scale: 1 }, 159) === 1080 - 159 &&
		infoPageFootY(720, { height: 1080, scale: 720 / 1080 }, 300) === 520 &&
		// A window taller than the box (a phone): the box is centred, so the foot is not the window's.
		infoPageFootY(2254, { height: 1920, scale: 1 }, 600) === 1127 + 960 - 600 &&
		infoPageFootY(860, { height: 1920, scale: 412 / 1080 }, 222) ===
			430 + (960 - 222) * (412 / 1080),
);
check(
	'the content’s gap above the foot is a breathing gap only (the default foot clears the HUD)',
	infoListFootInset(1080) === 10.8 && infoListFootInset(1920) === 19.2,
);
check(
	'theme colours: the title falls back to the accent, a heading to the title',
	same(infoPageColours({ titleColor: 1, accentColor: 2, headingColor: 3 }), {
		titleColor: 1,
		headingColor: 3,
	}) &&
		same(infoPageColours({ titleColor: 1, accentColor: 2 }), { titleColor: 1, headingColor: 1 }) &&
		same(infoPageColours({ accentColor: 2 }), { titleColor: 2, headingColor: 2 }) &&
		infoPageColours({}).headingColor === undefined &&
		infoPageColours(undefined).titleColor === undefined,
);
const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');
const infoScreensView = read('../packages/engine-layout/src/lib/InfoScreens.svelte');
const repeaterView = read('../packages/engine-layout/src/lib/Repeater.svelte');
const gameFeed = read('../apps/lines/src/game/infoScreens.svelte.ts');
check(
	'one foot line: the coded overlay and the authored screens’ clip read `infoPageFootY`',
	overlay.includes('infoPageFootY(ch, std, pageBottom)') &&
		/infoPageFootY\(\s*stateLayoutDerived\.canvasSizes\(\)\.height,\s*standard,\s*infoPageBottom\(bottom, stateLayoutDerived\.layoutKind\(\), standard\.height\),/.test(
			infoScreensView,
		),
);
check(
	'the HUD is not lifted over an info screen: the screen stops above it instead',
	!game.includes('LAYER_BAND_TOP + 1') &&
		game.includes(
			'stateUi.menuOpen ? Math.max(hudZIndex, LAYER_BAND_WIN_PRESENTATION + 1) : hudZIndex',
		),
);
check(
	'an authored screen is masked at the foot and hands it down as the scroll floor',
	infoScreensView.includes('<Rectangle isMask width={clipWidth} height={foot} />') &&
		infoScreensView.includes('setViewFloorContext(() => foot)') &&
		game.includes(
			'<InfoScreens scene={infoScreen} zIndex={0} bottom={infoScreenBottom} right={infoScreenRight} />',
		) && // prettier-ignore
		game.includes('infoScreen ? infoManifest.theme?.bottom : undefined'),
);
check(
	'…and at the page’s right edge, only when its own controls stay left of it',
	infoScreensView.includes('infoPageRight(right, stateLayoutDerived.layoutKind(), standard.width)') &&
		infoScreensView.includes('if (!scene || edge >= canvas.width) return canvas.width;') &&
		/infoScreenClearsRight\(scene, stateLayoutDerived\.layoutType\(\), view, edge\)\s*\? Math\.max\(0, edge\)\s*: canvas\.width/.test(infoScreensView) &&
		game.includes('infoScreen ? infoManifest.theme?.right : undefined'), // prettier-ignore
);
check(
	'the coded overlay lays out inside the right edge: its dim, its width, its list',
	[
		'infoPageRight(t.right, stateLayoutDerived.layoutKind(), std.width)',
		'const pageWidth = $derived(std.width - pageRight);',
		'width={Math.max(infoPageEdgeX(cw, std, pageRight), 0)}',
		'{@const W = pageWidth}',
		'const rulesLeft = $derived(pageWidth * 0.1);',
		'const rulesWidth = $derived(pageWidth * 0.8);',
	].every((n) => overlay.includes(n)) && !/\bW = std\.width\b/.test(overlay),
);
check(
	'a scroll viewport ends at the floor: its mask, scroll surface, range and thumb',
	repeaterView.includes('clampRepeaterView(viewport.height, floorRoom)') &&
		repeaterView.includes('<Rectangle isMask width={viewport.width} height={viewHeight} />') &&
		repeaterView.includes('repeaterScrollMax(groupSize.height, viewHeight)') &&
		repeaterView.includes('repeaterScrollThumb(scrollY, groupSize.height, viewHeight)') &&
		!repeaterView.includes('height={viewport.height}'),
);
check(
	'the cards and the coded overlay take their heading colour from one helper',
	gameFeed.includes('const { headingColor } = infoPageColours(infoManifest.theme);') &&
		overlay.includes('const colours = $derived(infoPageColours(t));') &&
		overlay.includes('colours.headingColor ?? accent'),
);
const g = paylineGridGeometry('0,1,2,1,0', 3, 220, 110);
check(
	'payline grid: fitted inside the box, right of the label column',
	g.line.length === 5 &&
		g.rows === 3 &&
		g.cell > 0 &&
		g.left >= g.labelWidth &&
		g.left + g.cell * 5 <= 220 + 1e-9 &&
		g.top >= 0 &&
		g.top + g.cell * 3 <= 110 + 1e-9,
);
check(
	'payline grid: a pattern beyond `rows` grows the board; junk draws nothing',
	paylineGridGeometry('0,4', 3, 220, 110).rows === 5 &&
		paylineGridGeometry('a,b', 3, 220, 110).line.length === 0,
);

console.log(failures ? `\n${failures} FAILED` : '\nall info-screen checks passed');
process.exit(failures ? 1 : 0);
