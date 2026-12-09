import {
	INFO_ACCENT_FILL,
	INFO_BLOCKS_SOURCE,
	INFO_RULE_BLOCK_DEF,
	INFO_SYMBOL_ROW_DEF,
	PAYLINE_GRID_DEF,
	INFO_PAYLINES_SOURCE,
	INFO_PAYTABLE_SOURCE,
	clampInfoPage,
	infoBlockItems,
	infoImageKeys,
	infoModalOf,
	infoPageAt,
	infoPageColours,
	infoPageIndicator,
	infoPagesFor,
	infoPaylineItems,
	infoPaytableItems,
	loadInfoShots,
	registerComponentValues,
	registerComponents,
	registerInfoShots,
	registerRepeaterSourceFamily,
	registerRepeaterSources,
	registeredInfoShots,
	seatInfoShots,
	stepInfoPage,
	type InfoIconLike,
} from 'engine-layout';
import { repeaterSource } from 'components-ui-html';
import type { InfoSection } from 'components-ui-pixi';
import { textSource } from 'engine-game';
import { stateI18nDerived, stateModal } from 'state-shared';
import { buildPayTableRows } from 'utils-shared/paytable';
import { untrack } from 'svelte';

import { bakedInfoShots, infoShotSrc } from '../editor-scenes';
import { infoManifest } from './infoManifest';
import { stateApp } from './stateApp';

/**
 * The feeds the authored INFO PAGE screens draw from (`docs/design/game-info-pages.md` §4) — the
 * same `infoManifest` the coded overlay reads, as repeater lists — and the page cursor both share.
 *
 * The cursor is ONE value: the coded `InfoOverlay` binds it (and resets it whenever a button opens
 * the info screen), the `<InfoScreens>` takeover reads it to pick the page's screen, and the
 * `infoPrev` / `infoNext` actions step it. The pages come from the shared `infoPagesFor`, so an
 * authored page and a coded page always agree on which page is up.
 */
export const infoPager = $state({ page: 0 });

/** The pages the open info modal shows, in order; none while it is closed. */
export const infoPagesNow = (): InfoSection[] => {
	const modal = infoModalOf(stateModal.modal?.name);
	return modal ? infoPagesFor(infoManifest.sections, modal) : [];
};

/** Step the info cursor by `delta` pages (the `infoPrev` / `infoNext` actions). */
export const stepInfoPager = (delta: number): void => {
	infoPager.page = stepInfoPage(infoPager.page, delta, infoPagesNow().length);
};

const tr = (text: string): string => stateI18nDerived.translate(text);
const icons = (): Record<string, InfoIconLike> => infoManifest.symbols;

/**
 * Register the info cards and sources. The cards as BUILT-INS (lowest precedence, as
 * `registerHudMenus` registers `optionCard`): this runs after the boot's baked components, which a
 * project's edited card must keep shadowing. Every list is read live (the bet for the paytable's
 * amounts, the locale for the text, the config the runtime bundle brings), and only while an info
 * screen is mounted: a game with no info screen never subscribes, so it computes nothing it did not
 * before.
 */
export function registerInfoScreenSources(): void {
	registerComponents(
		{
			[INFO_SYMBOL_ROW_DEF.id]: INFO_SYMBOL_ROW_DEF,
			[INFO_RULE_BLOCK_DEF.id]: INFO_RULE_BLOCK_DEF,
			[PAYLINE_GRID_DEF.id]: PAYLINE_GRID_DEF,
		},
		{ builtin: true },
	);
	registerRepeaterSources({
		[INFO_PAYTABLE_SOURCE]: repeaterSource(() =>
			infoPaytableItems(buildPayTableRows(infoManifest.paytable, infoManifest.numLines), icons()),
		),
		[INFO_PAYLINES_SOURCE]: repeaterSource(() =>
			infoPaylineItems(
				infoManifest.paylines,
				infoManifest.paylineColors,
				infoManifest.numRows,
				infoManifest.theme?.accentColor ?? INFO_ACCENT_FILL,
			),
		),
	});
	registerRepeaterSourceFamily(INFO_BLOCKS_SOURCE, (sectionId) =>
		repeaterSource(() => {
			const section = infoManifest.sections.find((s) => s.id === sectionId);
			const { headingColor } = infoPageColours(infoManifest.theme);
			return section ? infoBlockItems(section.blocks, tr, icons(), { headingColor }) : [];
		}),
	);
	registerComponentValues({
		infoPageIndicator: textSource(() => {
			const count = infoPagesNow().length;
			return infoPageIndicator(clampInfoPage(infoPager.page, count), count);
		}),
	});
}

/**
 * The info images the game ships (`engine-layout` `infoShots.ts`; rule 8's last step): register the
 * bundle's index, then — only when it holds one — keep each image's room in `loadedAssets` once the
 * boot load is done, and fetch the files of the info page on screen the first time it opens (the
 * coded page and an authored screen share the cursor, so one watch serves both). Never part of the
 * boot load. Call during the game component's init. A game that ships no info image registers
 * nothing and starts no effect.
 */
export function bindInfoShots(): void {
	registerInfoShots(bakedInfoShots(), infoShotSrc);
	if (!registeredInfoShots().length) return;
	const loadedAssets = () => stateApp.loadedAssets as Record<string, unknown>;
	$effect(() => {
		if (stateApp.loaded) untrack(() => seatInfoShots(loadedAssets));
	});
	$effect(() => {
		const keys = infoImageKeys(infoPageAt(infoPagesNow(), infoPager.page)?.blocks ?? []);
		if (keys.length) untrack(() => loadInfoShots(keys, loadedAssets));
	});
}
