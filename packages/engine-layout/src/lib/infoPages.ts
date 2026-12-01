import type { RepeaterItem } from './registerRepeaterSources';

/**
 * The in-game info screen's PAGES — which pages each button opens, in what order, where it opens,
 * and how prev / next step — plus the repeater items the authored info screens draw
 * (`docs/design/game-info-pages.md` §4). ONE home for the sequencing, read by both the coded
 * `components-ui-pixi` `InfoOverlay` and the game's `<InfoScreens>` takeover, so an authored page
 * and a coded page can never disagree about which page is on screen. Pure and Svelte-free.
 */

/** The two modals that open the info screen: the PAYTABLE button and the INFO button. */
export type InfoModal = 'payTable' | 'gameRules';

/** The page shape the sequencing reads (`game-config`'s `GameInfoSection`, the overlay's `InfoSection`). */
export interface InfoPageLike {
	id: string;
	kind: string;
}

/** The info modal `name` names, or `undefined` for any other modal (or none). */
export function infoModalOf(name: string | undefined | null): InfoModal | undefined {
	return name === 'payTable' || name === 'gameRules' ? name : undefined;
}

/**
 * The pages a button opens, in resolved order: PAYTABLE → the paytable page(s); INFO → every other
 * page. A button whose pages are all hidden opens the other button's instead.
 */
export function infoPagesFor<S extends InfoPageLike>(
	sections: readonly S[],
	modal: InfoModal,
): S[] {
	const paytablePages = sections.filter((s) => s.kind === 'paytable');
	const infoPages = sections.filter((s) => s.kind !== 'paytable');
	const [mine, theirs] =
		modal === 'gameRules' ? [infoPages, paytablePages] : [paytablePages, infoPages];
	return mine.length ? mine : theirs;
}

/** `page` kept on the `count` pages: the cursor every reader shows (a button opens on page 0). */
export function clampInfoPage(page: number, count: number): number {
	return Math.min(Math.max(0, Math.floor(page)), Math.max(0, count - 1));
}

/** The page on screen for cursor `page`, or `undefined` when there are none. */
export function infoPageAt<S>(pages: readonly S[], page: number): S | undefined {
	return pages[clampInfoPage(page, pages.length)];
}

/** `page` stepped by `delta`, kept on the `count` pages (prev on the first and next on the last stay). */
export function stepInfoPage(page: number, delta: number, count: number): number {
	return clampInfoPage(page + delta, count);
}

/** `2 / 5` — the page indicator, empty for a single page (the coded overlay draws none then). */
export function infoPageIndicator(page: number, count: number): string {
	return count > 1 ? `${page + 1} / ${count}` : '';
}

// ─── Repeater sources ────────────────────────────────────────────────────────────────────────────

/** One paying symbol per item: `iconKey`/`iconRig`/`iconAnimation`, `symbol`, `payouts`, `pay5`…`pay2`. */
export const INFO_PAYTABLE_SOURCE = 'infoPaytable';
/** One payline per item: `index`, `pattern`, `rows`, `color`. */
export const INFO_PAYLINES_SOURCE = 'infoPaylines';
/**
 * The blocks of ONE info page: `infoBlocks:<sectionId>`. A repeater is keyed by source name alone,
 * so the page is part of the name — the seed of a page writes its own, and the game registers the
 * family once (`registerRepeaterSourceFamily`), answering any page id.
 */
export const INFO_BLOCKS_SOURCE = 'infoBlocks';

/** The repeater source of info page `sectionId`'s blocks. */
export function infoBlocksSource(sectionId: string): string {
	return `${INFO_BLOCKS_SOURCE}:${sectionId}`;
}

/** The counts a paytable row's `pay<N>` values cover. */
export const INFO_PAY_COUNTS = [5, 4, 3, 2] as const;

/** A symbol's static art: a sprite region, or a rig bundle and its animation. */
export interface InfoIconLike {
	type: 'sprite' | 'spine';
	assetKey: string;
	animationName?: string;
}

/** `iconKey` (a sprite) or `iconRig` + `iconAnimation` (a rig); every key present, empty when unused. */
function iconValues(icon: InfoIconLike | undefined): Record<string, string> {
	return {
		iconKey: icon?.type === 'sprite' ? icon.assetKey : '',
		iconRig: icon?.type === 'spine' ? icon.assetKey : '',
		iconAnimation: icon?.type === 'spine' ? (icon.animationName ?? '') : '',
	};
}

/** One paytable row: `utils-shared`'s `PayoutRow` (highest count first, amounts at the current bet). */
export interface InfoPayRowLike {
	symbol: string;
	payouts: { occurs: number; amountText: string }[];
}

/** The paytable as items — the coded page's `x5   $1.00` lines joined, and each count on its own. */
export function infoPaytableItems(
	rows: readonly InfoPayRowLike[],
	icons: Record<string, InfoIconLike>,
): RepeaterItem[] {
	return rows.map((row) => {
		const pays = Object.fromEntries(
			INFO_PAY_COUNTS.map((n) => [
				`pay${n}`,
				row.payouts.find((p) => p.occurs === n)?.amountText ?? '',
			]),
		);
		return {
			key: row.symbol,
			values: {
				symbol: row.symbol,
				...iconValues(icons[row.symbol]),
				payouts: row.payouts.map((p) => `x${p.occurs}   ${p.amountText}`).join('\n'),
				...pays,
			},
		};
	});
}

/** `#rrggbb` or a number as a colour number; anything else ⇒ `fallback`. */
function colourOf(value: string | number | undefined, fallback: number): number {
	if (typeof value === 'number') return value;
	if (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value))
		return Number.parseInt(value.slice(1), 16);
	return fallback;
}

/**
 * The paylines as items: `index` (1-based, as text), `pattern` (the row per reel, `1,0,0,0,1`),
 * `rows` (the board's rows) and `color` (the line's authored colour, else `accent`).
 */
export function infoPaylineItems(
	lines: readonly (readonly number[])[],
	colors: readonly (string | number | undefined)[] | undefined,
	rows: number,
	accent: number,
): RepeaterItem[] {
	return lines.map((line, i) => ({
		key: String(i + 1),
		values: {
			index: String(i + 1),
			pattern: line.join(','),
			rows,
			color: colourOf(colors?.[i], accent),
		},
	}));
}

/** The block shape the rules items read (`game-config`'s `GameInfoBlock`). */
export interface InfoBlockLike {
	id: string;
	heading: string;
	body: string;
	icon?: string;
	figure?: { value: string; unit?: string };
}

/**
 * `MAX WIN — 5,000× BET`: the translated heading, then the block's figure (its value as given, its
 * unit translated) — exactly what the coded rules page prints.
 */
export function infoBlockHeading(block: InfoBlockLike, tr: (text: string) => string): string {
	const { heading, figure } = block;
	return figure
		? [tr(heading), '—', figure.value, ...(figure.unit ? [tr(figure.unit)] : [])].join(' ')
		: tr(heading);
}

/** One page's blocks as items: `heading` (figure appended) and `body`, both translated, and the icon. */
export function infoBlockItems(
	blocks: readonly InfoBlockLike[],
	tr: (text: string) => string,
	icons: Record<string, InfoIconLike>,
): RepeaterItem[] {
	return blocks.map((block) => ({
		key: block.id,
		values: {
			heading: infoBlockHeading(block, tr),
			body: tr(block.body),
			...iconValues(block.icon ? icons[block.icon] : undefined),
		},
	}));
}
