/**
 * `/config`'s Game info section (`docs/design/game-info-pages.md` §3): the setters of
 * `routes/(app)/config/gameInfoDoc.ts` run on a page's live `$state` doc (`./lib/liveState.ts`).
 *
 *   pnpm --filter launcher-api check:game-info-config   (run by the root `pnpm check:game-info`)
 *
 * Pins: every page and block is listed, hidden ones too, in the game's order; each setter stores
 * exactly what the normalizer keeps (a save would not change the doc), and the default stores
 * nothing; a reword records the generated text it was written against, the validator flags it
 * stale when that text moves, "Accept new text" clears that and "Revert" drops the wording; a
 * required block or the rules page cannot be hidden; author pages and blocks add and delete; the
 * operator-only blocks are tagged; the theme writes and clears; a picture's thumbnail art, its
 * state against the default and the preview's colours, picture boxes and page-height frame
 * (`infoPictures.ts`); the frame index the thumbnails read (`symbols/spriteIndex.ts`); an author
 * rule's own issues; the page wires the section; and an image picture (§8.1): its row, its own
 * default size and side, its size in the preview, the picker's list and refusals, and the warning
 * for an image the project does not have; and a captured feature shot (§8.2): it is its rule's
 * default picture in the rows and the preview, tagged, removed by the bin and brought back by
 * reset, turned off for the game by "Use captured pictures", and kept from the Images tab's bin
 * while a shown rule defaults to it.
 */

import { readFileSync } from 'node:fs';
import {
	HARVEST_INFO_CTX,
	INFO_LAYOUT_KINDS,
	INFO_PAGE_BOTTOM_MAX,
	infoPageBottomMax,
	INFO_PAGE_DEFAULT_BACKGROUND_ALPHA,
	INFO_PAGE_DEFAULT_BOTTOM,
	INFO_PAGE_DEFAULT_RIGHT,
	infoPageRightMax,
	LEGACY_INFO_COPY,
	addHoldAndWinBonus,
	bookOfThermopylaePreset,
	gameInfoImageRefs,
	infoShotAutoKey,
	normalizeGameConfigDoc,
	resolveGameInfo,
	validateGameConfigDoc,
	type GameConfigDoc,
} from 'game-config';
import * as info from '../src/routes/(app)/config/gameInfoDoc.ts';
import * as pictures from '../src/routes/(app)/config/infoPictures.ts';
import { pageIssues } from '../src/routes/(app)/config/pageDoc.ts';
import type { RegionSet } from '../src/routes/(app)/editor/editorRegions.client.ts';
import { spriteIndexOf } from '../src/routes/(app)/symbols/spriteIndex.ts';
import { liveState } from './lib/liveState.ts';

let failures = 0;
const check = (name: string, ok: boolean, extra: unknown = ''): void => {
	if (!ok) failures += 1;
	console.log(
		`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || extra === '' ? '' : ` — ${JSON.stringify(extra)}`}`,
	);
};

const { live, saved } = await liveState();
const fresh = (): GameConfigDoc => {
	const doc = normalizeGameConfigDoc(bookOfThermopylaePreset());
	if (!doc) throw new Error('preset does not normalize');
	return live(doc);
};
/** A save would store the same doc: the setter wrote only what the normalizer keeps. */
const stable = (doc: GameConfigDoc): boolean => {
	const plain = saved(doc);
	return JSON.stringify(normalizeGameConfigDoc(plain)) === JSON.stringify(plain);
};
const issuesAt = (doc: GameConfigDoc, path: string) =>
	validateGameConfigDoc(saved(doc)).filter((i) => i.path === path);

// 1. the listing
{
	const doc = fresh();
	const pages = info.infoPageRows(doc);
	const rules = pages.find((p) => p.id === 'rules');
	check(
		'1. pages in the game order',
		pages.map((p) => p.id).join() === 'paytable,rules,paylines',
		pages.map((p) => p.id),
	);
	check(
		'1. only rules pages are text-editable; the rules page is required',
		pages.map((p) => [p.textEditable, p.required]).join() === 'false,false,true,true,false,false',
	);
	const rtp = rules?.blocks.find((b) => b.id === 'rtp');
	const wild = rules?.blocks.find((b) => b.id === 'wild');
	check('1. RTP is tagged operator-only and required', !!rtp?.operator && !!rtp.required);
	check('1. the wild is neither', !!wild && !wild.operator && !wild.required);
	check('1. an un-authored doc has no info', doc.info === undefined);
}

// 2. pages: hide, reorder, rename, author page
{
	const doc = fresh();
	info.setPageHidden(doc, 'paylines', true);
	info.setPageHidden(doc, 'rules', true);
	const pages = info.infoPageRows(doc);
	check(
		'2. a hidden page is still listed, marked hidden; the rules page cannot be hidden',
		pages.find((p) => p.id === 'paylines')?.hidden === true &&
			pages.find((p) => p.id === 'rules')?.hidden === false &&
			saved(doc).info?.sections?.rules === undefined,
	);
	check(
		'2. the game drops the hidden page',
		!info.previewGameInfo(saved(doc)).sections.some((s) => s.id === 'paylines'),
	);
	info.movePage(doc, 'rules', 0);
	check(
		'2. reorder writes info.order',
		saved(doc).info?.order?.join() === 'rules,paytable,paylines' && stable(doc),
	);
	info.movePage(doc, 'rules', 1);
	check('2. back to the default order stores no order', saved(doc).info?.order === undefined);
	info.setPageTitle(doc, 'paytable', 'PAYS');
	info.setPageTitle(doc, 'rules', LEGACY_INFO_COPY.gameRules);
	check(
		'2. rename stores a title; the generated title stores nothing',
		saved(doc).info?.sections?.paytable?.title === 'PAYS' &&
			saved(doc).info?.sections?.rules === undefined,
	);
	const id = info.addCustomPage(doc);
	info.setPageTitle(doc, id, 'STORY');
	info.setPageTitle(doc, id, '  ');
	const block = info.addCustomBlock(doc, id, { heading: 'LEGEND', body: 'Long ago.' });
	const story = info.infoPageRows(doc).find((p) => p.id === id);
	check(
		'2. an author page adds (on a live doc), keeps its title, holds a custom block',
		story?.title === 'STORY' &&
			story.custom &&
			story.blocks.map((b) => b.id).join() === block &&
			stable(doc),
		saved(doc).info,
	);
	info.deleteCustomPage(doc, id);
	check(
		'2. deleting the author page drops it and its blocks',
		!info.infoPageRows(doc).some((p) => p.id === id) &&
			saved(doc).info?.sections?.[id] === undefined,
	);
	info.setPageHidden(doc, 'paylines', false);
	info.setPageTitle(doc, 'paytable', '');
	check('2. undoing everything removes info', saved(doc).info === undefined, saved(doc).info);
}

// 3. reword → stale → accept / revert
{
	const doc = fresh();
	info.setBlockText(doc, 'rules', 'wild', 'body', 'The Wild stands in for every paying symbol.');
	const basis = saved(doc).info?.sections?.rules?.blocks?.wild?.basis;
	check(
		'3. a reword stores the generated text as its basis',
		basis === `${LEGACY_INFO_COPY.wild.heading}\n${LEGACY_INFO_COPY.wild.body}` && stable(doc),
		basis,
	);
	check(
		'3. the game shows the wording',
		info
			.previewGameInfo(saved(doc))
			.sections.find((s) => s.id === 'rules')
			?.blocks.find((b) => b.id === 'wild')?.body === 'The Wild stands in for every paying symbol.',
	);
	// The generated free-spins award moves: a reword written against the old text goes stale.
	info.setBlockText(doc, 'rules', 'freeSpins.award', 'body', 'Ten free spins, on the house.');
	const award = (d: GameConfigDoc) =>
		info
			.infoPageRows(d)
			.find((p) => p.id === 'rules')
			?.blocks.find((b) => b.id === 'freeSpins.award');
	const before = award(doc)?.generatedBody;
	const fs = doc.freeSpins;
	if (fs?.awards?.[0]) fs.awards[0].spins = 12;
	else if (fs) fs.awards = [{ count: 3, spins: 12 }];
	const after = award(doc);
	check(
		'3. a moved figure marks the wording stale, and the validator warns',
		before !== after?.generatedBody &&
			after?.stale === true &&
			issuesAt(doc, 'info.sections.rules.blocks.freeSpins.award.basis').length === 1,
		{ before, after: after?.generatedBody },
	);
	info.acceptGeneratedText(doc, 'rules', 'freeSpins.award');
	check(
		'3. Accept new text clears the stale flag, keeps the wording',
		award(doc)?.stale === false &&
			award(doc)?.body === 'Ten free spins, on the house.' &&
			issuesAt(doc, 'info.sections.rules.blocks.freeSpins.award.basis').length === 0,
	);
	info.revertBlockText(doc, 'rules', 'freeSpins.award');
	info.setBlockText(doc, 'rules', 'wild', 'body', LEGACY_INFO_COPY.wild.body);
	check('3. Revert and an unchanged text drop the override', saved(doc).info === undefined);
}

// 4. blocks: hide, reorder, picture, author block
{
	const doc = fresh();
	info.setBlockHidden(doc, 'rules', 'maxWin', true);
	info.setBlockHidden(doc, 'rules', 'wild', true);
	const rules = () => info.infoPageRows(doc).find((p) => p.id === 'rules');
	check(
		'4. a required block cannot be hidden; a hidden one is still listed',
		saved(doc).info?.sections?.rules?.blocks?.maxWin === undefined &&
			rules()?.blocks.find((b) => b.id === 'wild')?.hidden === true,
	);
	const ids = rules()?.blocks.map((b) => b.id) ?? [];
	info.moveBlock(doc, 'rules', ids[1], 0);
	check(
		'4. reorder writes blockOrder (hidden blocks keep their place)',
		saved(doc).info?.sections?.rules?.blockOrder?.slice(0, 2).join() === `${ids[1]},${ids[0]}` &&
			stable(doc),
	);
	info.moveBlock(doc, 'rules', ids[1], 1);
	check(
		'4. the default order stores none',
		saved(doc).info?.sections?.rules?.blockOrder === undefined,
	);
	const symbol = Object.keys(doc.symbols)[0];
	const pic = { kind: 'symbol', id: symbol } as const;
	info.setBlockPicture(doc, 'rules', 'malfunction', pic);
	const id = info.addCustomBlock(doc, 'rules');
	info.setCustomBlockText(doc, 'rules', id, 'heading', 'ABOUT');
	info.setCustomBlockText(doc, 'rules', id, 'body', '');
	info.setBlockPicture(doc, 'rules', id, pic);
	const custom = rules()?.blocks.find((b) => b.id === id);
	check(
		'4. picture on a generated block; author block added on a live doc, a blank body not written',
		JSON.stringify(saved(doc).info?.sections?.rules?.blocks?.malfunction?.picture) ===
			JSON.stringify(pic) &&
			custom?.heading === 'ABOUT' &&
			custom.body === 'Describe the rule here.' &&
			JSON.stringify(custom.picture) === JSON.stringify(pic) &&
			!custom.generated &&
			stable(doc),
		saved(doc).info,
	);
	const ART = 'invisible_wall/demo/manifests/atlas_manifest_UI.json::coin';
	const wildRow = () => rules()?.blocks.find((b) => b.id === 'wild');
	const generatedWild = wildRow()?.generatedPicture;
	info.setBlockPicture(doc, 'rules', 'wild', { kind: 'art', key: ART });
	info.setBlockPictureLayout(doc, 'rules', 'wild', 'pictureSize', 'large');
	info.setBlockPictureLayout(doc, 'rules', 'wild', 'pictureSide', 'above');
	check(
		'4. an art picture with its size and side on a generated block',
		wildRow()?.picture?.kind === 'art' &&
			wildRow()?.pictureSize === 'large' &&
			wildRow()?.pictureSide === 'above' &&
			generatedWild?.kind === 'symbol' &&
			stable(doc),
		wildRow(),
	);
	info.setBlockPicture(doc, 'rules', 'scatter', { kind: 'none' });
	check(
		'4. none removes a generated picture and is stored',
		!rules()?.blocks.find((b) => b.id === 'scatter')?.picture &&
			saved(doc).info?.sections?.rules?.blocks?.scatter?.picture?.kind === 'none',
	);
	info.setBlockPicture(doc, 'rules', 'scatter', undefined);
	info.setBlockPicture(doc, 'rules', 'wild', generatedWild);
	info.setBlockPictureLayout(doc, 'rules', 'wild', 'pictureSize', 'medium');
	info.setBlockPictureLayout(doc, 'rules', 'wild', 'pictureSide', undefined);
	check(
		'4. the generated picture and the default size and side store nothing',
		saved(doc).info?.sections?.rules?.blocks?.wild?.picture === undefined &&
			saved(doc).info?.sections?.rules?.blocks?.scatter === undefined &&
			saved(doc).info?.sections?.rules?.blocks?.wild?.pictureSize === undefined,
		saved(doc).info?.sections?.rules?.blocks,
	);
	info.deleteCustomBlock(doc, 'rules', id);
	info.setBlockPicture(doc, 'rules', 'malfunction', undefined);
	info.setBlockHidden(doc, 'rules', 'wild', false);
	check('4. undoing everything removes info', saved(doc).info === undefined, saved(doc).info);
}

// 4b. orphaned overrides, and the issues of one block
{
	const doc = fresh();
	info.setBlockText(doc, 'rules', 'freeSpins.award', 'body', 'Ten free spins, on the house.');
	const stored = saved(doc);
	stored.info!.sections!.rules!.blocks!.gone = { body: 'A rule the game dropped.' };
	const withOrphan = live(stored);
	const rules = () => info.infoPageRows(withOrphan).find((p) => p.id === 'rules');
	check(
		'4b. an override on a block the game no longer generates is listed as orphaned',
		rules()?.orphans.join() === 'gone' && !rules()?.blocks.some((b) => b.id === 'gone'),
		rules()?.orphans,
	);
	const issues = [
		{ path: 'info.sections.rules.blocks.freeSpins' },
		{ path: 'info.sections.rules.blocks.freeSpins.hidden' },
		{ path: 'info.sections.rules.blocks.freeSpins.award.basis' },
		{ path: 'info.sections.rules.blocks.freeSpins.award' },
	];
	check(
		"4b. a dotted block id does not take a longer id's issues",
		info
			.infoBlockIssues(issues, 'rules', 'freeSpins')
			.map((i) => i.path)
			.join() ===
			'info.sections.rules.blocks.freeSpins,info.sections.rules.blocks.freeSpins.hidden' &&
			info.infoBlockIssues(issues, 'rules', 'freeSpins.award').length === 2,
	);
	info.removeBlockOverride(withOrphan, 'rules', 'gone');
	check(
		'4b. Remove drops the orphaned override, and only it',
		rules()?.orphans.length === 0 &&
			!!saved(withOrphan).info?.sections?.rules?.blocks?.['freeSpins.award'] &&
			stable(withOrphan),
	);
	info.removeBlockOverride(withOrphan, 'rules', 'freeSpins.award');
	check('4b. removing the last override removes info', saved(withOrphan).info === undefined);
}

// 5. theme
{
	const doc = fresh();
	info.setInfoTheme(doc, 'fontFamily', 'Cinzel');
	info.setInfoTheme(doc, 'titleColor', '#ffcc00');
	check(
		'5. theme writes',
		saved(doc).info?.theme?.fontFamily === 'Cinzel' &&
			saved(doc).info?.theme?.titleColor === '#ffcc00' &&
			stable(doc),
	);
	info.setInfoTheme(doc, 'headingColor', '#00ff00');
	info.setInfoTheme(doc, 'backgroundColor', '#ff69b4');
	info.setInfoBackgroundAlpha(doc, 0.7);
	info.setInfoPageBottom(doc, 'portrait', 400);
	check(
		'5. heading and background colours, opacity and a page bottom write',
		JSON.stringify(saved(doc).info?.theme) ===
			JSON.stringify({ fontFamily: 'Cinzel', titleColor: '#ffcc00', headingColor: '#00ff00', backgroundColor: '#ff69b4', backgroundAlpha: 0.7, bottom: { portrait: 400 } }) && // prettier-ignore
			stable(doc),
		saved(doc).info?.theme,
	);
	info.setInfoBackgroundAlpha(doc, 1.5);
	const alpha = saved(doc).info?.theme?.backgroundAlpha;
	check(
		'5. an opacity out of range is reported, or stored inside 0–1: never drawn as typed',
		issuesAt(doc, 'info.theme.backgroundAlpha').length === 1 ||
			(alpha !== undefined && alpha >= 0 && alpha <= 1),
		alpha,
	);
	info.setInfoTheme(doc, 'fontFamily', '');
	info.setInfoTheme(doc, 'titleColor', '');
	info.setInfoTheme(doc, 'headingColor', '');
	info.setInfoTheme(doc, 'backgroundColor', '');
	info.setInfoBackgroundAlpha(doc, undefined);
	info.setInfoPageBottom(doc, 'portrait', undefined);
	check(
		'5. clearing returns to the engine default',
		saved(doc).info === undefined,
		saved(doc).info,
	);
	info.setInfoBackgroundAlpha(doc, 0.5);
	info.setInfoBackgroundAlpha(doc, INFO_PAGE_DEFAULT_BACKGROUND_ALPHA);
	for (const kind of INFO_LAYOUT_KINDS) {
		info.setInfoPageBottom(doc, kind, 300);
		info.setInfoPageBottom(doc, kind, INFO_PAGE_DEFAULT_BOTTOM[kind]);
	}
	check(
		"5. the engine's own opacity and a layout's own bottom store nothing",
		saved(doc).info === undefined,
		saved(doc).info,
	);
	info.setInfoPageBottom(doc, 'desktop', INFO_PAGE_DEFAULT_BOTTOM.portrait);
	check(
		"5. another layout's default is a value like any other",
		saved(doc).info?.theme?.bottom?.desktop === INFO_PAGE_DEFAULT_BOTTOM.portrait && stable(doc),
	);
	info.setInfoPageBottom(doc, 'desktop', undefined);

	info.setInfoPageRight(doc, 'desktop', 300);
	info.setInfoPageRight(doc, 'landscape', 0);
	check(
		'5. a page right writes per layout; 0 where the engine keeps a column clear is a value',
		JSON.stringify(saved(doc).info?.theme) ===
			JSON.stringify({ right: { desktop: 300, landscape: 0 } }) && stable(doc),
		saved(doc).info?.theme,
	);
	info.setInfoPageBottom(doc, 'portrait', 400);
	info.setInfoPageRight(doc, 'desktop', undefined);
	check(
		'5. the page right and the page bottom are stored apart: clearing one leaves the other',
		JSON.stringify(saved(doc).info?.theme) ===
			JSON.stringify({ bottom: { portrait: 400 }, right: { landscape: 0 } }),
		saved(doc).info?.theme,
	);
	info.setInfoPageBottom(doc, 'portrait', undefined);
	for (const kind of INFO_LAYOUT_KINDS) {
		info.setInfoPageRight(doc, kind, 120);
		info.setInfoPageRight(doc, kind, INFO_PAGE_DEFAULT_RIGHT[kind]);
	}
	check(
		"5. a layout's own page right stores nothing, and the emptied theme is dropped",
		saved(doc).info === undefined,
		saved(doc).info,
	);
	info.setInfoPageRight(doc, 'tablet', Number.NaN);
	check('5. a page right that is no number stores nothing', saved(doc).info === undefined);
}

// 6. pictures: thumbnail art, state against the default, an author rule's issues
{
	const ART = 'invisible_wall/demo/manifests/atlas_manifest_UI.json::coin';
	const sprite = (assetKey: string) => ({ type: 'sprite', assetKey });
	const art = pictures.infoSymbolArt(
		['H1', 'W', 'S', 'M', 'F', 'X'],
		{
			H1: { static: sprite('h1.webp') },
			W: { static: sprite('w.png') },
			S: { static: { type: 'spine', assetKey: 'S', previewKey: 'symbols/s', animationName: 'idle' } }, // prettier-ignore
			M: { static: { type: 'spine', assetKey: 'M' } },
			F: { static: { type: 'flipbook', assetKey: 'a/b.json' } },
			GONE: { static: sprite('gone.png') },
		},
		{ W: { static: sprite(ART) }, X: {} },
	);
	check(
		'6. symbol art: the authored static over the default, a rig by its preview key, a flipbook told apart, no entry without art or outside the list',
		JSON.stringify(art) ===
			JSON.stringify({
				H1: { type: 'sprite', frame: 'h1.webp' },
				W: { type: 'sprite', frame: ART },
				S: { type: 'rig', key: 'symbols/s', animationName: 'idle' },
				M: { type: 'rig', key: 'M' },
				F: { type: 'flipbook' },
			}),
		art,
	);
	const rigs = pictures.infoRigRefs({ ...art, S2: art.S, M2: { type: 'rig', key: 'M', animationName: 'win' } }); // prettier-ignore
	check(
		'6. each rig (bundle, animation) is drawn once',
		rigs.map(pictures.rigStillKey).join('|') === 'symbols/s\nidle|M\n|M\nwin',
		rigs,
	);

	const doc = fresh();
	const row = (id: string) =>
		info
			.infoPageRows(doc)
			.find((p) => p.id === 'rules')
			?.blocks.find((b) => b.id === id);
	const state = (id: string) => pictures.infoPictureState(row(id) ?? {});
	const unpictured = info
		.infoPageRows(doc)
		.find((p) => p.id === 'rules')
		?.blocks.find((b) => !b.generatedPicture)?.id;
	const before = [state('wild'), state(unpictured ?? '')].join();
	info.setBlockPicture(doc, 'rules', 'wild', { kind: 'art', key: ART });
	info.setBlockPicture(doc, 'rules', 'scatter', { kind: 'none' });
	check(
		'6. a picture is default, own, removed or none',
		before === 'default,none' && state('wild') === 'own' && state('scatter') === 'removed',
		{ before, wild: state('wild'), scatter: state('scatter'), unpictured },
	);
	const wild = row('wild');
	check(
		'6. a picture is named by its symbol or its region',
		!!wild?.picture &&
			pictures.infoPictureName(wild.picture) === 'coin' &&
			!!wild.generatedPicture &&
			wild.generatedPicture.kind === 'symbol' &&
			pictures.infoPictureName(wild.generatedPicture) === wild.generatedPicture.id,
	);
	check(
		'6. picture boxes follow the game scale',
		[
			pictures.infoPictureBox('small', 40),
			pictures.infoPictureBox('medium', 40),
			pictures.infoPictureBox('large', 40),
		].join() === '26,40,64',
	);

	const id = info.addCustomBlock(doc, 'rules');
	const other = info.addCustomBlock(doc, 'rules');
	info.setBlockPicture(doc, 'rules', other, { kind: 'symbol', id: 'NOPE' });
	info.setBlockPicture(doc, 'rules', 'wild', { kind: 'art', key: 'coin' });
	const issues = validateGameConfigDoc(saved(doc));
	check(
		'6. an unknown symbol warns on its author rule only; a bare art key errors on its rule',
		info.infoCustomBlockIssues(issues, saved(doc), 'rules', other).map((i) => i.severity).join() === 'warning' && // prettier-ignore
			info.infoCustomBlockIssues(issues, saved(doc), 'rules', id).length === 0 &&
			info.infoCustomBlockIssues(issues, saved(doc), 'rules', 'custom-none').length === 0 &&
			info.infoBlockIssues(issues, 'rules', 'wild').map((i) => i.severity).join() === 'error', // prettier-ignore
		issues.filter((i) => i.path.startsWith('info')),
	);
}

// 7. the page look as the preview states it
{
	check(
		'7. colours fall back as the game does: title to accent, heading to title',
		JSON.stringify(pictures.infoColours({})) ===
			JSON.stringify({ accent: '#ffd24a', title: '#ffd24a', heading: '#ffd24a', text: '#ffffff', background: '#000000' }) && // prettier-ignore
			pictures.infoColours({ accentColor: '#112233' }).heading === '#112233' &&
			pictures.infoColours({ titleColor: '#445566' }).heading === '#445566' &&
			pictures.infoColours({ titleColor: '#445566', headingColor: '#778899' }).heading ===
				'#778899',
	);
	check(
		'7. the dim is the theme background and opacity, the coded one by default, clamped when out of range',
		pictures.infoDimCss({}) === 'rgba(0, 0, 0, 0.92)' &&
			pictures.infoDimCss({ backgroundColor: '#ff69b4', backgroundAlpha: 0.5 }) ===
				'rgba(255, 105, 180, 0.5)' &&
			pictures.infoDimCss({ backgroundColor: 'pink', backgroundAlpha: 1.5 }) === 'rgba(0, 0, 0, 1)',
	);
	check(
		'7. the opacity slider shows the stored opacity, the default without one',
		[undefined, 0, 0.7, 1.5].map(pictures.infoAlphaPercent).join() === '92,0,70,100',
	);
	const desktop = pictures.infoPageFrame({}, 'desktop');
	const portrait = pictures.infoPageFrame({ bottom: { portrait: 480 } }, 'portrait');
	check(
		'7. the page-height frame: the default bottom on the reference screen, an authored one per layout',
		desktop.width === 1920 &&
			desktop.height === 1080 &&
			desktop.bottom === INFO_PAGE_DEFAULT_BOTTOM.desktop &&
			desktop.hudShare === INFO_PAGE_DEFAULT_BOTTOM.desktop / 1080 &&
			portrait.width === 1080 &&
			portrait.height === 1920 &&
			portrait.bottom === 480 &&
			portrait.hudShare === 0.25 &&
			pictures.infoPageFrame({ bottom: { portrait: 480 } }, 'tablet').bottom ===
				INFO_PAGE_DEFAULT_BOTTOM.tablet,
		{ desktop, portrait },
	);
	check(
		'7. a typed page bottom is brought inside what the layout takes',
		INFO_LAYOUT_KINDS.every(
			(kind) =>
				pictures.infoPageBottomLimit(kind) === infoPageBottomMax(kind) &&
				pictures.clampInfoPageBottom(kind, infoPageBottomMax(kind) + 50) ===
					infoPageBottomMax(kind) &&
				pictures.clampInfoPageBottom(kind, -5) === 0 &&
				pictures.clampInfoPageBottom(kind, 260) === 260,
		) && pictures.infoPageBottomLimit('desktop') < pictures.infoPageBottomLimit('portrait'),
	);
	check(
		'7. a typed page right is brought inside what the layout takes',
		INFO_LAYOUT_KINDS.every(
			(kind) =>
				pictures.infoPageRightLimit(kind) === infoPageRightMax(kind) &&
				pictures.clampInfoPageRight(kind, infoPageRightMax(kind) + 50) === infoPageRightMax(kind) &&
				pictures.clampInfoPageRight(kind, -5) === 0 &&
				pictures.clampInfoPageRight(kind, 260) === 260,
		) && pictures.infoPageRightLimit('portrait') < pictures.infoPageRightLimit('landscape'),
	);
	const landscape = pictures.infoPageFrame({}, 'landscape');
	const authored = pictures.infoPageFrame({ right: { desktop: 480, landscape: 0 } }, 'desktop');
	check(
		"7. the frame has the page's right edge: the default per layout, an authored one, none at 0",
		landscape.right === INFO_PAGE_DEFAULT_RIGHT.landscape &&
			landscape.right > 0 &&
			landscape.sideShare === INFO_PAGE_DEFAULT_RIGHT.landscape / 1920 &&
			desktop.right === 0 &&
			desktop.sideShare === 0 &&
			authored.right === 480 &&
			authored.sideShare === 0.25 &&
			pictures.infoPageFrame({ right: { desktop: 480, landscape: 0 } }, 'landscape').right === 0,
		{ landscape, authored },
	);
	check(
		'7. the frame caption is one line, and names the right edge only when the page has one',
		pictures.infoPageFrameCaption(desktop) ===
			`Stops ${INFO_PAGE_DEFAULT_BOTTOM.desktop} px above the bottom of 1920 × 1080` &&
			pictures.infoPageFrameCaption(
				pictures.infoPageFrame({ bottom: { landscape: 260 } }, 'landscape'),
			) ===
				`Stops 260 px above the bottom and ${INFO_PAGE_DEFAULT_RIGHT.landscape} px left of the right edge of 1920 × 1080`,
		[pictures.infoPageFrameCaption(desktop), pictures.infoPageFrameCaption(landscape)],
	);
	{
		const pasted = fresh();
		const over = infoPageRightMax('portrait') + 1;
		info.setInfoPageRight(pasted, 'portrait', over);
		check(
			'7. a stored page right over the limit (a pasted config) is reported, not rewritten',
			issuesAt(pasted, 'info.theme.right.portrait').length === 1 &&
				saved(pasted).info?.theme?.right?.portrait === over &&
				pictures.infoPageFrame(saved(pasted).info?.theme ?? {}, 'portrait').right ===
					infoPageRightMax('portrait'),
		);
	}
	const doc = fresh();
	info.setInfoPageBottom(doc, 'tablet', INFO_PAGE_BOTTOM_MAX + 1);
	check(
		'7. a stored page bottom over the maximum (a pasted config) is kept for the validator to report',
		issuesAt(doc, 'info.theme.bottom.tablet').length === 1 &&
			pictures.infoPageFrame(saved(doc).info?.theme ?? {}, 'tablet').hudShare < 1,
	);
}

// 8. the frame index the thumbnails look a frame up in
{
	const set = (assetKey: string, names: string[]): RegionSet => ({
		assetKey,
		pageKey: `${assetKey}.png`,
		pageVersion: '',
		pageWidth: 64,
		pageHeight: 64,
		regions: names.map((name, i) => ({ name, x: i * 8, y: 0, w: 8, h: 8 })),
	});
	const sheets = [{ key: 'c/p/sheets/Mine/' }, { key: 'builtin:symbolsStatic' }];
	const index = spriteIndexOf(sheets, [
		set('c/p/sheets/Mine/atlas_manifest_Mine.json', ['h1.png', 'coin.png', 'coin.webp']),
		set('builtin:symbolsStatic', ['h1.webp', 'w.png']),
	]);
	check(
		'8. a frame resolves scoped by manifest or by source, or bare; the first sheet wins',
		index.get('c/p/sheets/Mine/atlas_manifest_Mine.json::h1.png')?.region.name === 'h1.png' &&
			index.get('c/p/sheets/Mine/::h1.png')?.region.name === 'h1.png' &&
			index.get('h1.png')?.set.assetKey === 'c/p/sheets/Mine/atlas_manifest_Mine.json' &&
			index.get('h1')?.set.assetKey === 'c/p/sheets/Mine/atlas_manifest_Mine.json' &&
			index.get('h1.webp')?.set.assetKey === 'builtin:symbolsStatic' &&
			index.get('w')?.region.name === 'w.png',
	);
	check('8. a stem two regions of one sheet share is not a key', !index.has('coin'));
}

// 9. wiring
{
	const page = readFileSync(
		new URL('../src/routes/(app)/config/+page.svelte', import.meta.url),
		'utf8',
	);
	check('9. /config renders the Game info section', page.includes('<GameInfoSection'));
	const section = readFileSync(
		new URL('../src/routes/(app)/config/GameInfoSection.svelte', import.meta.url),
		'utf8',
	);
	check(
		'9. text fields buffer while typing and write on change (no snap-back mid-edit)',
		!/oninput=\{\(e\) =>\s*set(PageTitle|BlockText|CustomBlockText)/.test(section) &&
			(section.match(/onchange=\{\(\) =>\s*commitDraft\(/g) ?? []).length === 7,
	);
	check(
		'9. the opacity slider and the page edges draft too: nothing writes the doc on input',
		!/oninput=\{\(e\) =>\s*(setInfo|edge\.set)/.test(section) &&
			/oninput=\{typed\(ALPHA_DRAFT\)\}/.test(section) &&
			/oninput=\{typed\(draft\)\}/.test(section) &&
			/commitDraft\(draft, \(v\) =>\s*edge\.set\(doc, kind, v\.trim\(\) \? edge\.clamp\(kind, Number\(v\)\) : undefined\)/.test(
				section,
			),
	);
	const edgeRow = (key: string, names: string[]): boolean => {
		const at = section.indexOf(`key: '${key}',`);
		const row = at < 0 ? '' : section.slice(at, section.indexOf('},', at));
		return names.every((name) => row.includes(name));
	};
	check(
		'9. Page bottom and Page right are two rows of one list, each with its own defaults, limit, clamp and setter',
		edgeRow('bottom', ["label: 'Page bottom'", 'INFO_PAGE_DEFAULT_BOTTOM', 'infoPageBottomLimit', 'clampInfoPageBottom', 'setInfoPageBottom']) && // prettier-ignore
			edgeRow('right', [
				"label: 'Page right'",
				'INFO_PAGE_DEFAULT_RIGHT',
				'infoPageRightLimit',
				'clampInfoPageRight',
				'setInfoPageRight',
			]) && // prettier-ignore
			section.includes('{#each PAGE_EDGES as edge (edge.key)}') &&
			section.includes('<InfoTip label={edge.label}>{edge.help}</InfoTip>') &&
			section.includes('placeholder={String(edge.defaults[kind])}') &&
			section.includes('max={edge.limit(kind)}') &&
			section.includes('onclick={() => edge.set(doc, kind, undefined)}'),
	);
	check(
		"9. a page edge's issues show under its own row, and the frame and the preview draw the right edge",
		section.includes('{#each issuesFor(`info.theme.${edge.key}`) as issue') &&
			section.includes('style:margin-right="{frame.sideShare * 100}%"') &&
			section.includes('style:right="{frame.sideShare * 100}%"') &&
			section.includes('{#if frame.right > 0}') &&
			section.includes('{infoPageFrameCaption(frame)}'),
	);
	check(
		'9. a sheet that cannot be read does not hold the other thumbnails back',
		section.includes('Promise.allSettled(') && !/Promise\.all\(/.test(section),
	);
	const symbolsPage = readFileSync(
		new URL('../src/routes/(app)/symbols/+page.svelte', import.meta.url),
		'utf8',
	);
	check(
		'9. Invisible Symbols builds its frame index with the same function',
		symbolsPage.includes('spriteIndexOf(list, sets)') && !symbolsPage.includes('stemCount'),
	);
	check(
		'9. the page hands the section its symbol art and the atlas list, and the load reads them',
		/<GameInfoSection[^>]*symbolArt=\{data\.symbolArt\}[^>]*pickSheets=\{data\.pickSheets\}/s.test(
			page,
		) &&
			readFileSync(
				new URL('../src/routes/(app)/config/+page.server.ts', import.meta.url),
				'utf8',
			).includes('infoSymbolArt('),
	);
	check(
		'9. art is picked with the shared region picker, scoped by its sheet',
		/<RegionPicker[^>]*\bscoped\b/s.test(section) && !section.includes('class="icon-pick"'),
	);
	const picker = readFileSync(
		new URL('../src/routes/(app)/config/InfoImagePicker.svelte', import.meta.url),
		'utf8',
	);
	const serverLoad = readFileSync(
		new URL('../src/routes/(app)/config/+page.server.ts', import.meta.url),
		'utf8',
	);
	check(
		'9. the picker has a third tab, Images, which stores { kind: image, key } through setBlockPicture',
		/PICK_TABS = \[[^\]]*id: 'symbols'[^\]]*id: 'art'[^\]]*id: 'images', label: 'Images'/s.test(section) &&
			section.includes('{#each PICK_TABS as tab (tab.id)}') &&
			/<InfoImagePicker\s+bind:images[\s\S]*?used=\{usedImages\}[\s\S]*?setBlockPicture\(doc, page\.id, b\.id, \{ kind: 'image', key \}, shots\)/s.test(section), // prettier-ignore
	);
	check(
		'9. the images in use are read off the snapshot, never the live doc',
		section.includes('gameInfoImageRefs(snapshot, shots)') &&
			!/gameInfoImageRefs\(doc\b/.test(section),
	);
	const calls = (name: string) => [...section.matchAll(new RegExp(`\\b${name}\\(([^;]*?)\\)\\}`, 'gs'))].map((m) => m[1]); // prettier-ignore
	check(
		"9. the project's captured shots reach every resolver and every picture setter of the section",
		section.includes('const shots = $derived(infoFeatureShots(images))') &&
			section.includes('infoPageRows(snapshot, shots)') &&
			section.includes('previewGameInfo(snapshot, shots)') &&
			calls('setBlockPicture').length === 5 &&
			calls('setBlockPictureLayout').length === 2 &&
			[...calls('setBlockPicture'), ...calls('setBlockPictureLayout')].every((args) => /,\s*shots,?\s*$/.test(args)), // prettier-ignore
		[calls('setBlockPicture'), calls('setBlockPictureLayout')],
	);
	check(
		'9. "Use captured pictures" is a switch on the card with its help in a tooltip, and the capture controls have their place beside it',
		/<input\s+type="checkbox"\s+checked=\{doc\.info\?\.autoShots !== false\}\s+onchange=\{\(e\) => setInfoAutoShots\(doc, e\.currentTarget\.checked\)\}[\s\S]{0,80}Use captured pictures<\/label/.test(section) && // prettier-ignore
			section.includes('<InfoTip label="Captured pictures">') &&
			section.includes('{@render captureControls?.()}') &&
			section.includes('captureControls?: Snippet;'),
	);
	check(
		'9. a rule showing a captured picture is tagged, beside the default tag',
		/\{#if pictureState === 'default'\}<span class="tag">default<\/span>\{\/if\}\s*\{#if infoPictureCaptured\(b\.picture, imagesByKey\)\}<span[^>]*class="tag"[^>]*>captured<\/span/s.test(section), // prettier-ignore
	);
	check(
		'9. the page holds the image list, hands it to the section and to the issues, and the load reads it',
		page.includes('let infoImages = $state(data.infoImages)') &&
			/<GameInfoSection[^>]*bind:images=\{infoImages\}/s.test(page) &&
			/pageIssues\([^;]*infoImages: infoImages\?\.map\(/s.test(page) &&
			serverLoad.includes('listInfoShots(clientKey, projectKey)') &&
			/pageIssues\(doc, gameType, \{ projection, infoImages:/.test(serverLoad),
	);
	check(
		'9. the Images tab uploads and deletes through the scoped endpoint, asks before deleting, and bins only an unused image',
		picker.includes("resolve('/api/game-config/info-shots')") &&
			picker.includes("method: 'POST'") &&
			picker.includes("method: 'DELETE'") &&
			picker.includes('askConfirm(') &&
			picker.includes('{#if !used.has(image.key)}') &&
			picker.includes('infoImageRefusal(res.status, body)'),
	);
	check(
		'9. the Images tab tags a captured image, and the load keeps where each image came from',
		picker.includes(
			`{#if image.source === 'capture'}<span class="captured">captured</span>{/if}`,
		) &&
			picker.includes('{infoImageFacts(image)}{infoImageOrigin(image)}') &&
			serverLoad.includes('infoImageOf(shot)'),
	);
	check(
		'9. the Images tab says what it is in a tooltip, with icon buttons (no intro paragraph)',
		picker.includes('<InfoTip label="Images">') &&
			(picker.match(/<IconButton/g) ?? []).length === 3 &&
			!/<button[^>]*>\s*(Upload|Delete)/.test(picker),
	);
	check(
		"9. the preview sizes an image as the game does, from the list's own size",
		section.includes('infoImagePreviewSize(image, layout, frame, previewColumn)') &&
			section.includes('bind:clientWidth={previewColumn}'),
	);
}

// 10. every setter on a doc whose generated pages need a copy the generator makes itself. A game
//     with a pots overlay (Hold and Win) has the generator `structuredClone` the overlay's trigger
//     half, and `structuredClone` refuses a `$state` proxy: a setter that read the generator off
//     the page's doc threw, and the click did nothing (the picture bin, on every rule of the game).
{
	const base = normalizeGameConfigDoc(bookOfThermopylaePreset());
	const withBonus = base && normalizeGameConfigDoc(addHoldAndWinBonus(base, 'pots').doc);
	if (!withBonus) throw new Error('the Hold and Win preset does not normalize');
	const doc = live(withBonus);
	const HW = 'holdAndWin.holdAndWin';

	let threw = '';
	try {
		resolveGameInfo(doc, HARVEST_INFO_CTX);
	} catch (e) {
		threw = String(e);
	}
	check(
		'10. premise: the generator cannot read this doc as a $state proxy (else pick a doc that still reaches structuredClone)',
		threw.includes('could not be cloned'),
		threw,
	);

	const ran = new Set<string>();
	const rows = () => info.infoPageRows(saved(doc));
	const page = (id: string) => rows().find((p) => p.id === id);
	const row = (id: string, pageId = 'rules') => page(pageId)?.blocks.find((b) => b.id === id);
	const stored = (id: string) => saved(doc).info?.sections?.rules?.blocks?.[id];
	const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
	/** Run one setter on the live doc: it must not throw, must leave what `then` states, and must
	 *  leave a doc a save would store as it is. */
	const run = <K extends keyof typeof info>(
		name: K,
		what: string,
		call: (setter: (typeof info)[K]) => unknown,
		then: (result: unknown) => boolean,
	): unknown => {
		ran.add(name);
		let result: unknown;
		let error = '';
		try {
			result = call(info[name]);
		} catch (e) {
			error = String(e);
		}
		check(`10. ${name}: ${what}`, !error && then(result) && stable(doc), error || saved(doc).info);
		return result;
	};

	const generatedPicture = row(HW)?.generatedPicture;
	check(
		'10. the Hold and Win rule is on the page with a default picture',
		generatedPicture?.kind === 'symbol' && same(row(HW)?.picture, generatedPicture),
		row(HW),
	);
	run('setBlockPicture', 'the bin removes a default picture',
		(set) => set(doc, 'rules', HW, { kind: 'none' }),
		() => row(HW)?.picture === undefined && same(stored(HW)?.picture, { kind: 'none' })); // prettier-ignore
	run('setBlockPicture', 'reset goes back to the default and stores nothing',
		(set) => set(doc, 'rules', HW, undefined),
		() => same(row(HW)?.picture, generatedPicture) && saved(doc).info === undefined); // prettier-ignore
	run('setBlockPicture', 'a symbol is picked',
		(set) => set(doc, 'rules', 'wild', { kind: 'symbol', id: 'H1' }),
		() => same(row('wild')?.picture, { kind: 'symbol', id: 'H1' })); // prettier-ignore
	run('setBlockPictureLayout', 'size',
		(set) => set(doc, 'rules', HW, 'pictureSize', 'small'),
		() => row(HW)?.pictureSize === 'small' && stored(HW)?.pictureSize === 'small'); // prettier-ignore
	run('setBlockPictureLayout', 'side',
		(set) => set(doc, 'rules', HW, 'pictureSide', 'right'),
		() => row(HW)?.pictureSide === 'right'); // prettier-ignore
	run('setBlockPictureLayout', 'the default size stores nothing',
		(set) => set(doc, 'rules', HW, 'pictureSize', undefined),
		() => same(stored(HW), { pictureSide: 'right' })); // prettier-ignore
	info.setBlockPictureLayout(doc, 'rules', HW, 'pictureSide', undefined);
	info.setBlockPicture(doc, 'rules', 'wild', undefined);
	const SHOT = { kind: 'image', key: 'hold-and-win.webp' } as const;
	run('setBlockPicture', 'an image is picked: large and above, only the picture stored',
		(set) => set(doc, 'rules', HW, SHOT),
		() => same(row(HW)?.picture, SHOT) && row(HW)?.pictureSize === 'large' && row(HW)?.pictureSide === 'above' && same(stored(HW), { picture: SHOT })); // prettier-ignore
	run('setBlockPictureLayout', "an image's own default size (large) stores nothing",
		(set) => set(doc, 'rules', HW, 'pictureSize', 'large'),
		() => same(stored(HW), { picture: SHOT })); // prettier-ignore
	run('setBlockPictureLayout', 'medium is a choice on an image, and is stored',
		(set) => set(doc, 'rules', HW, 'pictureSize', 'medium'),
		() => row(HW)?.pictureSize === 'medium' && same(stored(HW), { picture: SHOT, pictureSize: 'medium' })); // prettier-ignore
	run('setBlockPictureLayout', "…as left is, and an image's own default side (above) stores nothing",
		(set) => (set(doc, 'rules', HW, 'pictureSide', 'left'), set(doc, 'rules', HW, 'pictureSide', 'above')),
		() => row(HW)?.pictureSide === 'above' && same(stored(HW), { picture: SHOT, pictureSize: 'medium' })); // prettier-ignore
	info.setBlockPictureLayout(doc, 'rules', HW, 'pictureSize', undefined);
	run('setBlockPicture', 'a key that is not an image file name is not stored',
		(set) => set(doc, 'rules', HW, { kind: 'image', key: '../Config.JSON' }),
		() => same(row(HW)?.picture, generatedPicture) && saved(doc).info === undefined); // prettier-ignore

	// A captured feature shot is the rule's default (§8.2). The project's images are held as the
	// page holds them — a `$state` list — and read as the section reads them.
	const HW_SHOT = { kind: 'image', key: infoShotAutoKey(HW) } as const;
	const WILD_SHOT = { kind: 'image', key: infoShotAutoKey('wild') } as const;
	const images = live<pictures.InfoImage[]>([
		{ key: HW_SHOT.key, w: 1280, h: 720, bytes: 90_000, source: 'capture', block: HW, capturedAt: '2026-12-07T10:00:00.000Z' }, // prettier-ignore
		{ key: 'auto-holdandwin-old.webp', w: 1280, h: 720, bytes: 90_000, source: 'capture', block: HW, capturedAt: '2026-12-01T10:00:00.000Z' }, // prettier-ignore
		{ key: WILD_SHOT.key, w: 1280, h: 720, bytes: 80_000, source: 'capture', block: 'wild', capturedAt: '2026-12-07T10:00:00.000Z' }, // prettier-ignore
		{ key: 'mine.png', w: 640, h: 360, bytes: 20_000, source: 'upload', block: 'scatter' },
	]);
	const shots = pictures.infoFeatureShots(images);
	const byKey = pictures.infoImagesByKey(images);
	const shotRow = (id: string) =>
		info
			.infoPageRows(saved(doc), shots)
			.find((p) => p.id === 'rules')
			?.blocks.find((b) => b.id === id);
	const previewed = (id: string) =>
		info
			.previewGameInfo(saved(doc), shots)
			.sections.find((s) => s.id === 'rules')
			?.blocks.find((b) => b.id === id);
	const tags = (id: string) => {
		const b = shotRow(id);
		return [pictures.infoPictureState(b ?? {}), pictures.infoPictureCaptured(b?.picture, byKey)];
	};
	const used = () => gameInfoImageRefs(saved(doc), shots);
	check(
		"10. the project's shots: the newest capture of each rule, never an upload",
		same(shots, { featureShots: { [HW]: HW_SHOT.key, wild: WILD_SHOT.key } }),
		shots,
	);
	check(
		'10. a rule with a captured shot shows it by default: tagged default and captured, large and above',
		same(shotRow(HW)?.picture, HW_SHOT) &&
			same(shotRow(HW)?.generatedPicture, HW_SHOT) &&
			same(tags(HW), ['default', true]) &&
			shotRow(HW)?.pictureSize === 'large' &&
			shotRow(HW)?.pictureSide === 'above' &&
			same(previewed(HW)?.picture, HW_SHOT) &&
			saved(doc).info === undefined,
		shotRow(HW),
	);
	check(
		'10. …a rule without one keeps its symbol, untagged; and without the shots every row is as before',
		same(tags('scatter'), ['default', false]) &&
			shotRow('scatter')?.picture?.kind === 'symbol' &&
			same(row(HW)?.picture, generatedPicture),
		shotRow('scatter'),
	);
	check('10. both captured defaults ship, and so keep their file', same(used(), [WILD_SHOT.key, HW_SHOT.key]), used()); // prettier-ignore
	run('setBlockPicture', 'the bin removes a captured default for that rule',
		(set) => set(doc, 'rules', HW, { kind: 'none' }, shots),
		() => shotRow(HW)?.picture === undefined && same(stored(HW), { picture: { kind: 'none' } }) && same(tags(HW), ['removed', false]) && previewed(HW)?.picture === undefined); // prettier-ignore
	check('10. …and its image is no longer in use, so the Images tab offers its bin', same(used(), [WILD_SHOT.key]), used()); // prettier-ignore
	run('setBlockPicture', 'reset goes back to the captured picture and stores nothing',
		(set) => set(doc, 'rules', HW, undefined, shots),
		() => same(shotRow(HW)?.picture, HW_SHOT) && saved(doc).info === undefined); // prettier-ignore
	run('setBlockPicture', "the rule's symbol is a choice over its captured default, and is stored",
		(set) => set(doc, 'rules', HW, generatedPicture, shots),
		() => same(shotRow(HW)?.picture, generatedPicture) && same(stored(HW), { picture: generatedPicture }) && same(tags(HW), ['own', false]) && shotRow(HW)?.pictureSize === 'medium'); // prettier-ignore
	run('setBlockPicture', 'picking the captured picture by hand is the default again: nothing stored',
		(set) => set(doc, 'rules', HW, HW_SHOT, shots),
		() => same(tags(HW), ['default', true]) && saved(doc).info === undefined); // prettier-ignore
	run('setBlockPicture', "another rule's captured picture is an own picture, still tagged captured",
		(set) => set(doc, 'rules', 'scatter', WILD_SHOT, shots),
		() => same(tags('scatter'), ['own', true]) && same(stored('scatter'), { picture: WILD_SHOT })); // prettier-ignore
	info.setBlockPicture(doc, 'rules', 'scatter', undefined, shots);
	run('setBlockPictureLayout', "a captured default's own size (large) stores nothing",
		(set) => set(doc, 'rules', HW, 'pictureSize', 'large', shots),
		() => saved(doc).info === undefined); // prettier-ignore
	run('setBlockPictureLayout', '…medium is a choice on it, and is stored',
		(set) => set(doc, 'rules', HW, 'pictureSize', 'medium', shots),
		() => shotRow(HW)?.pictureSize === 'medium' && same(stored(HW), { pictureSize: 'medium' }) && same(shotRow(HW)?.picture, HW_SHOT)); // prettier-ignore
	info.setBlockPictureLayout(doc, 'rules', HW, 'pictureSize', undefined, shots);
	run('setInfoAutoShots', 'off: every rule is back on its symbol, and only the switch is stored',
		(set) => set(doc, false),
		() => same(saved(doc).info, { autoShots: false }) && same(shotRow(HW)?.picture, generatedPicture) && same(shotRow(HW)?.generatedPicture, generatedPicture) && same(tags(HW), ['default', false]) && shotRow('wild')?.picture?.kind === 'symbol' && same(previewed(HW)?.picture, generatedPicture) && used().length === 0); // prettier-ignore
	run('setBlockPicture', 'off: a captured picture can still be picked by hand, and is then stored',
		(set) => set(doc, 'rules', HW, HW_SHOT, shots),
		() => same(tags(HW), ['own', true]) && same(stored(HW), { picture: HW_SHOT }) && same(used(), [HW_SHOT.key])); // prettier-ignore
	info.setBlockPicture(doc, 'rules', HW, undefined, shots);
	run('setInfoAutoShots', 'on again stores nothing',
		(set) => set(doc, true),
		() => saved(doc).info === undefined && same(shotRow(HW)?.picture, HW_SHOT)); // prettier-ignore
	check(
		'10. no image list (it could not be read): no shots, every rule on its symbol',
		same(pictures.infoFeatureShots(null), { featureShots: {} }) &&
			same(info.infoPageRows(saved(doc), pictures.infoFeatureShots(null)), rows()),
	);

	run('setBlockText', 'a reword',
		(set) => set(doc, 'rules', HW, 'body', 'Six coins start the feature.'),
		() => row(HW)?.body === 'Six coins start the feature.' && row(HW)?.reword.body !== undefined && stored(HW)?.basis !== undefined); // prettier-ignore
	const basis = stored(HW)?.basis;
	doc.info!.sections!.rules.blocks![HW].basis = 'OLD HEADING\nold body';
	check('10. a wording written against other text is stale', row(HW)?.stale === true);
	run('acceptGeneratedText', 'the wording is written against the current text again',
		(accept) => accept(doc, 'rules', HW),
		() => row(HW)?.stale === false && stored(HW)?.basis === basis && row(HW)?.body === 'Six coins start the feature.'); // prettier-ignore
	run('revertBlockText', 'the generated text is back, nothing stored',
		(revert) => revert(doc, 'rules', HW),
		() => row(HW)?.body === row(HW)?.generatedBody && saved(doc).info === undefined); // prettier-ignore

	run('setBlockHidden', 'hide',
		(set) => set(doc, 'rules', HW, true),
		() => row(HW)?.hidden === true); // prettier-ignore
	run('setBlockHidden', 'show stores nothing',
		(set) => set(doc, 'rules', HW, false),
		() => row(HW)?.hidden === false && saved(doc).info === undefined); // prettier-ignore
	const order = page('rules')?.blocks.map((b) => b.id) ?? [];
	run('moveBlock', 'to the top',
		(move) => move(doc, 'rules', HW, 0),
		() => page('rules')?.blocks[0]?.id === HW); // prettier-ignore
	run('moveBlock', 'back to its place stores nothing',
		(move) => move(doc, 'rules', HW, order.indexOf(HW)),
		() => same(page('rules')?.blocks.map((b) => b.id), order) && saved(doc).info === undefined); // prettier-ignore

	doc.info = {
		sections: { rules: { blocks: { gone: { body: 'A rule the game no longer has.' } } } },
	};
	check('10. an override of a rule the game does not generate is an orphan', same(page('rules')?.orphans, ['gone'])); // prettier-ignore
	run('removeBlockOverride', 'the orphan is dropped',
		(remove) => remove(doc, 'rules', 'gone'),
		() => same(page('rules')?.orphans, []) && saved(doc).info === undefined); // prettier-ignore

	const custom = run('addCustomBlock', 'a rule of the author\'s',
		(add) => add(doc, 'rules'),
		(id) => typeof id === 'string' && row(id)?.generated === false) as string; // prettier-ignore
	run('setCustomBlockText', 'its body',
		(set) => set(doc, 'rules', custom, 'body', 'Coins hold for the whole feature.'),
		() => row(custom)?.body === 'Coins hold for the whole feature.'); // prettier-ignore
	run('setBlockPicture', 'a picture on the author\'s rule',
		(set) => set(doc, 'rules', custom, { kind: 'symbol', id: 'H2' }),
		() => same(row(custom)?.picture, { kind: 'symbol', id: 'H2' })); // prettier-ignore
	run('setBlockPictureLayout', 'its size',
		(set) => set(doc, 'rules', custom, 'pictureSize', 'large'),
		() => row(custom)?.pictureSize === 'large'); // prettier-ignore
	run('deleteCustomBlock', 'the rule is gone, nothing stored',
		(del) => del(doc, 'rules', custom),
		() => row(custom) === undefined && saved(doc).info === undefined); // prettier-ignore

	const pages = rows().map((p) => p.id);
	run('movePage', 'the last page first',
		(move) => move(doc, pages[pages.length - 1], 0),
		() => rows()[0]?.id === pages[pages.length - 1]); // prettier-ignore
	run('movePage', 'back to its place stores nothing',
		(move) => move(doc, pages[pages.length - 1], pages.length - 1),
		() => same(rows().map((p) => p.id), pages) && saved(doc).info === undefined); // prettier-ignore
	run('setPageHidden', 'hide a page',
		(set) => set(doc, 'paylines', true),
		() => page('paylines')?.hidden === true); // prettier-ignore
	info.setPageHidden(doc, 'paylines', false);
	run('setPageTitle', 'rename a page',
		(set) => set(doc, 'rules', 'HOUSE RULES'),
		() => page('rules')?.title === 'HOUSE RULES'); // prettier-ignore
	info.setPageTitle(doc, 'rules', '');
	const customPage = run('addCustomPage', 'a page of the author\'s',
		(add) => add(doc),
		(id) => typeof id === 'string' && page(id)?.custom === true) as string; // prettier-ignore
	run('deleteCustomPage', 'the page is gone, nothing stored',
		(del) => del(doc, customPage),
		() => page(customPage) === undefined && saved(doc).info === undefined); // prettier-ignore

	run('setInfoTheme', 'a colour',
		(set) => set(doc, 'headingColor', '#00ff00'),
		() => saved(doc).info?.theme?.headingColor === '#00ff00'); // prettier-ignore
	run('setInfoBackgroundAlpha', 'the opacity',
		(set) => set(doc, 0.5),
		() => saved(doc).info?.theme?.backgroundAlpha === 0.5); // prettier-ignore
	run('setInfoPageBottom', 'a page bottom',
		(set) => set(doc, 'desktop', 300),
		() => saved(doc).info?.theme?.bottom?.desktop === 300); // prettier-ignore
	run('setInfoPageRight', 'a page right',
		(set) => set(doc, 'landscape', 300),
		() => same(saved(doc).info?.theme, { headingColor: '#00ff00', backgroundAlpha: 0.5, bottom: { desktop: 300 }, right: { landscape: 300 } })); // prettier-ignore

	// The views a setter may read; every other export of the module is a setter and ran above.
	const VIEWS = ['infoPageRows', 'previewGameInfo', 'infoBlockIssues', 'infoCustomBlockIssues'];
	const notRun = Object.entries(info)
		.filter(([name, value]) => typeof value === 'function' && !VIEWS.includes(name) && !ran.has(name))
		.map(([name]) => name); // prettier-ignore
	check('10. every setter the module exports ran on this doc (a new one joins the list above)', notRun.length === 0, notRun); // prettier-ignore
}

// 11. an image picture (`docs/design/game-info-pages.md` §8.1)
{
	const doc = fresh();
	const SHOT = { kind: 'image', key: 'free-spins.webp' } as const;
	const row = (id: string) =>
		info
			.infoPageRows(saved(doc))
			.find((p) => p.id === 'rules')
			?.blocks.find((b) => b.id === id);
	const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
	info.setBlockPicture(doc, 'rules', 'wild', SHOT);
	const wild = row('wild');
	check(
		"11. an image picture is the rule's own, named by its file, large and above by default",
		same(wild?.picture, SHOT) &&
			pictures.infoPictureState(wild ?? {}) === 'own' &&
			pictures.infoPictureName(SHOT) === 'free-spins.webp' &&
			wild?.pictureSize === 'large' &&
			wild.pictureSide === 'above' &&
			stable(doc),
		wild,
	);
	const shown = info.previewGameInfo(saved(doc)).sections.find((s) => s.id === 'rules');
	check(
		'11. the preview resolves the same picture',
		same(shown?.blocks.find((b) => b.id === 'wild')?.picture, SHOT),
	);
	info.setBlockPictureLayout(doc, 'rules', 'scatter', 'pictureSize', 'large');
	check(
		'11. large is still a choice on a symbol picture (its default is medium)',
		saved(doc).info?.sections?.rules?.blocks?.scatter?.pictureSize === 'large',
	);
	const custom = info.addCustomBlock(doc, 'rules');
	info.setBlockPicture(doc, 'rules', custom, SHOT);
	info.setBlockPictureLayout(doc, 'rules', custom, 'pictureSize', 'large');
	info.setBlockPictureLayout(doc, 'rules', custom, 'pictureSide', 'right');
	const mine = saved(doc).info?.sections?.rules?.custom?.find((c) => c.id === custom);
	check(
		"11. an author rule's image: large stores nothing, right is stored",
		same(mine?.picture, SHOT) && mine?.pictureSize === undefined && mine?.pictureSide === 'right' && stable(doc), // prettier-ignore
		mine,
	);

	const warnings = (keys?: string[]) =>
		pageIssues(saved(doc), 'lines', { infoImages: keys }).filter((i) => i.message.includes('free-spins.webp')); // prettier-ignore
	const missing = warnings([]);
	check(
		'11. an image the project does not have is a warning on each rule that names it',
		same(
			missing.map((i) => [i.severity, i.path]),
			[
				['warning', 'info.sections.rules.blocks.wild.picture'],
				['warning', 'info.sections.rules.custom.0.picture'],
			],
		) &&
			info.infoBlockIssues(missing, 'rules', 'wild').length === 1 &&
			info.infoCustomBlockIssues(missing, saved(doc), 'rules', custom).length === 1,
		missing,
	);
	check('11. …none when the project has it', warnings(['free-spins.webp']).length === 0);
	check('11. …and none when the list could not be read', warnings(undefined).length === 0);

	const listed = pictures.infoImagesFrom({
		shots: [
			{ key: 'a.png', w: 1280, h: 720, bytes: 214_000, source: 'upload' },
			{ key: 'b.webp', w: 8, h: 4 },
			{ key: 'no-size.png' },
			'junk',
		],
	});
	check(
		"11. the picker reads the endpoint's list, leaving out what has no size",
		same(listed, [
			{ key: 'a.png', w: 1280, h: 720, bytes: 214_000, source: 'upload' },
			{ key: 'b.webp', w: 8, h: 4, bytes: 0, source: 'upload' },
		]) &&
			pictures.infoImagesFrom({ error: 'x' }) === null &&
			pictures.infoImagesFrom(null) === null,
		listed,
	);
	const captured = pictures.infoImagesFrom({
		shots: [
			{ key: 'auto-wild.webp', w: 1280, h: 720, bytes: 90_000, source: 'capture', block: 'wild', scenario: 'lines', screen: 'wild-win', capturedAt: '2026-12-07T10:00:00.000Z', basis: 'abc' }, // prettier-ignore
			{ key: 'odd.png', w: 8, h: 4, bytes: 9, source: 'generated', block: '', capturedAt: 7 },
		],
	});
	check(
		'11. …and keeps where an image came from: a capture with its rule and its time, anything else an upload',
		same(captured, [
			{ key: 'auto-wild.webp', w: 1280, h: 720, bytes: 90_000, source: 'capture', block: 'wild', capturedAt: '2026-12-07T10:00:00.000Z' }, // prettier-ignore
			{ key: 'odd.png', w: 8, h: 4, bytes: 9, source: 'upload' },
		]) &&
			same(pictures.infoFeatureShots(captured), { featureShots: { wild: 'auto-wild.webp' } }) &&
			pictures.infoImageOrigin(captured![0]) === ', captured for wild' &&
			pictures.infoImageOrigin(captured![1]) === '' &&
			pictures.infoImageSrc('/r', 'p', 'auto-wild.webp', captured![0]) ===
				'/r?project=p&key=auto-wild.webp&v=90000-1280x720-2026-12-07T10%3A00%3A00.000Z',
		captured,
	);
	const first = listed?.[0];
	check(
		'11. an image is read from the scoped route, stamped with its size',
		!!first &&
			pictures.infoImageSrc('/api/game-config/info-shots/file', 'my game', 'a.png', first) ===
				'/api/game-config/info-shots/file?project=my+game&key=a.png&v=214000-1280x720' &&
			pictures.infoImageSrc('/r', 'p', 'a.png') === '/r?project=p&key=a.png' &&
			pictures.infoImageFacts(first) === '1280 × 720, 214 KB' &&
			same(Object.keys(pictures.infoImagesByKey(listed) ?? {}), ['a.png', 'b.webp']) &&
			pictures.infoImagesByKey(null) === null,
	);
	check(
		"11. a refusal is the server's reason, else the status",
		pictures.infoImageRefusal(413, { error: 'too_large', message: 'An info image is at most 1 MB; this one is 1.4 MB.' }) === 'An info image is at most 1 MB; this one is 1.4 MB.' && // prettier-ignore
			pictures.infoImageRefusal(413, null) === 'The server refused it (HTTP 413).' &&
			pictures.infoImageRefusal(500, { message: '  ' }) === 'The server refused it (HTTP 500).',
	);

	// The preview's size is the game's (`engine-layout` `fitInfoImage` in `infoImageBox`), brought
	// to a 288 px column. Desktop: the rules column is 1536 of 1920, the list 629.2 tall.
	const desktop = pictures.infoPageFrame({}, 'desktop');
	const portrait = pictures.infoPageFrame({}, 'portrait');
	const size = (
		image: { w: number; h: number },
		pictureSize: 'small' | 'medium' | 'large',
		pictureSide: 'left' | 'right' | 'above',
		frame = desktop,
	) => pictures.infoImagePreviewSize(image, { pictureSize, pictureSide }, frame, 288);
	const wide = { w: 1280, h: 720 };
	check(
		'11. a screenshot above its text is as tall as its share of the list allows',
		same(size(wide, 'large', 'above'), { w: 94, h: 53 }) &&
			same(size(wide, 'medium', 'above'), { w: 63, h: 35 }) &&
			same(size(wide, 'small', 'above'), { w: 42, h: 24 }),
		[size(wide, 'large', 'above'), size(wide, 'medium', 'above'), size(wide, 'small', 'above')],
	);
	check(
		'11. beside its text it is at most its share of the column across',
		size({ w: 1600, h: 200 }, 'large', 'left').w === Math.round(288 * 0.45) &&
			size({ w: 1600, h: 200 }, 'small', 'right').w === Math.round(288 * 0.2),
		[size({ w: 1600, h: 200 }, 'large', 'left'), size({ w: 1600, h: 200 }, 'small', 'right')],
	);
	check(
		'11. a small file is never drawn larger than itself',
		same(size({ w: 100, h: 50 }, 'large', 'above'), { w: 19, h: 9 }),
		size({ w: 100, h: 50 }, 'large', 'above'),
	);
	check(
		'11. the same picture takes more of the column on the portrait layout',
		size(wide, 'large', 'above', portrait).w > 2 * size(wide, 'large', 'above').w &&
			size(wide, 'large', 'above', portrait).w <= 288,
		size(wide, 'large', 'above', portrait),
	);
	check(
		'11. no column measured yet: no size',
		same(pictures.infoImagePreviewSize(wide, { pictureSize: 'large', pictureSide: 'above' }, desktop, 0), { w: 0, h: 0 }), // prettier-ignore
	);
}

console.log(failures ? `\n${failures} FAILED` : '\nall game-info config checks passed');
process.exit(failures ? 1 : 0);
