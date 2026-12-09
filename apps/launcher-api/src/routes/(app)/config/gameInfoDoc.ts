import {
	HARVEST_INFO_CTX,
	INFO_PAGE_DEFAULT_BACKGROUND_ALPHA,
	INFO_PAGE_DEFAULT_BOTTOM,
	INFO_PAGE_DEFAULT_RIGHT,
	MATH_SECTION_IDS,
	REQUIRED_INFO_BLOCKS,
	RULES_SECTION_ID,
	gameInfoBasis,
	infoPictureLayout,
	normalizeGameInfoConfig,
	resolveGameInfo,
	withoutInfoOverrides,
	type GameConfigDoc,
	type GameInfoBlock,
	type GameInfoConfig,
	type GameInfoContext,
	type GameInfoPicture,
	type GameInfoPictureLayout,
	type GameInfoPictureRef,
	type InfoLayoutKind,
	type GameInfoSectionConfig,
	type GameInfoSectionKind,
	type GameInfoShots,
	type GameInfoTheme,
} from 'game-config';

/**
 * How `/config`'s Game info section edits `doc.info` (`docs/design/game-info-pages.md` §2.3, §3).
 * Every setter ends by storing exactly what `normalizeGameInfoConfig` keeps (the info block is
 * re-normalized through a JSON copy — the page's doc is a `$state` proxy, which `structuredClone`
 * cannot copy), so the page never looks dirty for a value a save would drop. The views read the
 * REAL `resolveGameInfo`, so what the section lists is what the game shows. A setter reads the
 * generator off a plain copy as well (`rowsOf`, `generatedBlock`): the generator clones too.
 * `check:game-info-config` runs every setter on a live `$state` doc, a game with a pots overlay
 * among them, and re-normalizes.
 *
 * A rule's DEFAULT picture is its captured feature shot where the project has one (§8.2), so
 * whatever reads or writes a picture takes the project's shots (`shots`, `infoPictures.ts`
 * `infoFeatureShots`): the listing, the preview and the two picture setters. Without them a
 * setter would take the symbol for the default and store nothing when the author picks it.
 */

/** The context an operator's strictest launch gives: no RTP, no figures. A block missing from it but
 *  present under the most permissive one shows only when an operator turns it on. */
const BARE_CTX: GameInfoContext = {
	displayRTP: false,
	showBuyBonusPayback: false,
	showHighChancePayback: false,
	disabledBuyFeature: false,
	formatNumber: (n) => String(n),
};

/** The preview's context: everything an operator can turn on, shown. */
export const PREVIEW_INFO_CTX: GameInfoContext = {
	...HARVEST_INFO_CTX,
	betRange: '0.10 – 100.00',
	creditValue: '0.01',
};

export type InfoBlockRow = {
	id: string;
	generated: boolean;
	/** What the game shows: the author's wording when there is one. */
	heading: string;
	body: string;
	/** What the game draws beside the block (absent ⇒ none). */
	picture?: GameInfoPictureRef;
	/** Its size and side, defaults applied. */
	pictureSize: NonNullable<GameInfoPictureLayout['pictureSize']>;
	pictureSide: NonNullable<GameInfoPictureLayout['pictureSide']>;
	/** A generated block's own text (what the reword is written against). */
	generatedHeading: string;
	generatedBody: string;
	/** The picture the generator gives it, before an override. */
	generatedPicture?: GameInfoPictureRef;
	/** The author's stored wording, field by field (absent ⇒ the generated text). */
	reword: { heading?: string; body?: string };
	hidden: boolean;
	required: boolean;
	/** Only shown when the operator turns it on (an RTP, a bet range…). */
	operator: boolean;
	/** The generated text has moved since the wording was written. */
	stale: boolean;
};

export type InfoPageRow = {
	id: string;
	kind: GameInfoSectionKind;
	title: string;
	generatedTitle: string;
	hidden: boolean;
	/** The rules page: it holds the required blocks, so it cannot be hidden. */
	required: boolean;
	/** An author page (`customSections`): renamed in place, deletable. */
	custom: boolean;
	/** A rules page: its blocks are edited. Paytable and paylines are drawn from the math. */
	textEditable: boolean;
	blocks: InfoBlockRow[];
	/** Ids of the stored block overrides that no longer reach a listed block (the game stopped
	 *  generating it): they do nothing, so the section offers to remove them. */
	orphans: string[];
};

const plain = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** The most permissive context with the project's feature shots: what the listing resolves under. */
const listingCtx = (shots: GameInfoShots): GameInfoContext => ({
	...HARVEST_INFO_CTX,
	featureShots: shots.featureShots,
});

/** The doc with every hidden page and block shown, so the section lists them all, in place. */
function unhidden(doc: GameConfigDoc): GameConfigDoc {
	const info = doc.info ? plain(doc.info) : undefined;
	for (const section of Object.values(info?.sections ?? {})) {
		delete section.hidden;
		for (const over of Object.values(section.blocks ?? {})) delete over.hidden;
	}
	return info ? { ...doc, info } : doc;
}

/** Every page, hidden ones too, in the game's order, each with every block that can appear. */
export function infoPageRows(doc: GameConfigDoc, shots: GameInfoShots = {}): InfoPageRow[] {
	const info = doc.info;
	const ctx = listingCtx(shots);
	const generated = resolveGameInfo(withoutInfoOverrides(doc), ctx).sections;
	const bareIds = new Set(
		resolveGameInfo(withoutInfoOverrides(doc), BARE_CTX).sections.flatMap((s) =>
			s.blocks.map((b) => b.id),
		),
	);
	const customIds = new Set((info?.customSections ?? []).map((s) => s.id));
	return resolveGameInfo(unhidden(doc), ctx).sections.map((section) => {
		const config = info?.sections?.[section.id];
		const gen = generated.find((s) => s.id === section.id);
		const genBlocks = new Map((gen?.blocks ?? []).map((b) => [b.id, b]));
		const listed = new Set(section.blocks.filter((b) => b.generated).map((b) => b.id));
		return {
			id: section.id,
			kind: section.kind,
			title: section.title,
			generatedTitle: gen?.title ?? section.title,
			hidden: !!config?.hidden && section.id !== RULES_SECTION_ID,
			required: section.id === RULES_SECTION_ID,
			custom: customIds.has(section.id),
			textEditable: !MATH_SECTION_IDS.includes(section.id),
			blocks: section.blocks.map((b) => blockRow(b, genBlocks.get(b.id), config)),
			orphans: Object.keys(config?.blocks ?? {}).filter((id) => !listed.has(id)),
		};
	});

	function blockRow(
		b: GameInfoBlock,
		gen: GameInfoBlock | undefined,
		config: GameInfoSectionConfig | undefined,
	): InfoBlockRow {
		const over = gen ? config?.blocks?.[b.id] : undefined;
		const required = REQUIRED_INFO_BLOCKS.includes(b.id);
		return {
			id: b.id,
			generated: b.generated,
			heading: b.heading,
			body: b.body,
			...(b.picture ? { picture: b.picture } : {}),
			...infoPictureLayout(b),
			generatedHeading: gen?.heading ?? b.heading,
			generatedBody: gen?.body ?? b.body,
			...(gen?.picture ? { generatedPicture: gen.picture } : {}),
			reword: {
				...(over?.heading !== undefined ? { heading: over.heading } : {}),
				...(over?.body !== undefined ? { body: over.body } : {}),
			},
			hidden: !!over?.hidden && !required,
			required,
			operator: b.generated && !bareIds.has(b.id),
			stale: !!gen && over?.basis !== undefined && over.basis !== gameInfoBasis(gen),
		};
	}
}

/** The fields a block override stores — the only path segments an issue on it ends in. */
const OVERRIDE_FIELDS = new Set([
	'hidden',
	'heading',
	'body',
	'picture',
	'pictureSize',
	'pictureSide',
	'basis',
]);

/**
 * The issues on ONE block's override. Block ids hold dots (`freeSpins.award`), so a prefix match
 * would hand `freeSpins` the issues of `freeSpins.award`: the path must be the block's, or the
 * block's plus one override field.
 */
export function infoBlockIssues<I extends { path: string }>(
	issues: readonly I[],
	sectionId: string,
	blockId: string,
): I[] {
	const at = `info.sections.${sectionId}.blocks.${blockId}`;
	return issues.filter(
		(i) =>
			i.path === at ||
			(i.path.startsWith(`${at}.`) && OVERRIDE_FIELDS.has(i.path.slice(at.length + 1))),
	);
}

/**
 * The issues on ONE author rule. The validator names an author rule by its place in the page's
 * `custom` list (`info.sections.<page>.custom.<index>…`), not by its id.
 */
export function infoCustomBlockIssues<I extends { path: string }>(
	issues: readonly I[],
	doc: GameConfigDoc,
	sectionId: string,
	blockId: string,
): I[] {
	const index = doc.info?.sections?.[sectionId]?.custom?.findIndex((c) => c.id === blockId) ?? -1;
	if (index < 0) return [];
	const at = `info.sections.${sectionId}.custom.${index}`;
	return issues.filter((i) => i.path === at || i.path.startsWith(`${at}.`));
}

/** What the game shows with the project's feature shots, every operator figure on
 *  ({@link PREVIEW_INFO_CTX}). */
export const previewGameInfo = (doc: GameConfigDoc, shots: GameInfoShots = {}) =>
	resolveGameInfo(doc, { ...PREVIEW_INFO_CTX, featureShots: shots.featureShots });

// ─── writes ──────────────────────────────────────────────────────────────────────────────────

/** Store `doc.info` as the normalizer keeps it; delete it when it says nothing. */
function commit(doc: GameConfigDoc, info: GameInfoConfig): void {
	const normalized = normalizeGameInfoConfig(plain(info));
	if (normalized) doc.info = normalized;
	else delete doc.info;
}

/** Edit a plain copy of `doc.info`, then store it normalized. */
function edit(doc: GameConfigDoc, change: (info: GameInfoConfig) => void): void {
	const info: GameInfoConfig = doc.info ? plain(doc.info) : {};
	change(info);
	commit(doc, info);
}

/**
 * The pages as a setter reads them: off a plain copy of the doc. A setter is handed the page's
 * `$state` proxy, and the generator `structuredClone`s parts of some docs (a pots overlay's
 * trigger half), which throws on a proxy — so no setter passes `doc` itself to the generator; it
 * reads through this or {@link generatedBlock}.
 */
const rowsOf = (doc: GameConfigDoc): InfoPageRow[] => infoPageRows(plain(doc));

function sectionOf(info: GameInfoConfig, id: string): GameInfoSectionConfig {
	const sections = (info.sections ??= {});
	return (sections[id] ??= {});
}

const sameList = (a: readonly string[], b: readonly string[]) =>
	a.length === b.length && a.every((id, i) => id === b[i]);

const moved = (ids: string[], id: string, to: number): string[] => {
	const from = ids.indexOf(id);
	if (from < 0) return ids;
	const out = ids.filter((x) => x !== id);
	out.splice(Math.max(0, Math.min(to, out.length)), 0, id);
	return out;
};

/** Move page `id` to position `to` of the listed pages. The default order stores nothing. */
export function movePage(doc: GameConfigDoc, id: string, to: number): void {
	const ids = moved(
		rowsOf(doc).map((p) => p.id),
		id,
		to,
	);
	edit(doc, (info) => {
		delete info.order;
		const natural = rowsOf({ ...doc, info }).map((p) => p.id);
		if (!sameList(ids, natural)) info.order = ids;
	});
}

/** Hide or show a page. The rules page holds the required blocks: it is never hidden. */
export function setPageHidden(doc: GameConfigDoc, id: string, hidden: boolean): void {
	if (id === RULES_SECTION_ID) return;
	edit(doc, (info) => {
		const section = sectionOf(info, id);
		if (hidden) section.hidden = true;
		else delete section.hidden;
	});
}

/** Retitle a page. An author page's title is its own (a blank one is not written: a page needs a
 *  title); a generated page's blank or unchanged title goes back to the generated one. */
export function setPageTitle(doc: GameConfigDoc, id: string, title: string): void {
	const page = rowsOf(doc).find((p) => p.id === id);
	if (!page) return;
	edit(doc, (info) => {
		if (page.custom) {
			const entry = info.customSections?.find((s) => s.id === id);
			if (entry && title.trim()) entry.title = title;
			return;
		}
		const section = sectionOf(info, id);
		if (!title.trim() || title === page.generatedTitle) delete section.title;
		else section.title = title;
	});
}

const freeId = (taken: Iterable<string>, stem: string): string => {
	const used = new Set(taken);
	let n = 1;
	while (used.has(`custom-${stem}${n}`)) n += 1;
	return `custom-${stem}${n}`;
};

/** Add an author rules page after the others; returns its id. */
export function addCustomPage(doc: GameConfigDoc, title = 'MORE RULES'): string {
	const id = freeId(
		rowsOf(doc).map((p) => p.id),
		'page',
	);
	edit(doc, (info) => {
		info.customSections = [...(info.customSections ?? []), { id, title }];
	});
	return id;
}

/** Delete an author page with its blocks and its place in the order. */
export function deleteCustomPage(doc: GameConfigDoc, id: string): void {
	edit(doc, (info) => {
		info.customSections = (info.customSections ?? []).filter((s) => s.id !== id);
		if (info.sections) delete info.sections[id];
		if (info.order) info.order = info.order.filter((x) => x !== id);
	});
}

/** Move block `blockId` of page `sectionId` to position `to`. The default order stores nothing. */
export function moveBlock(
	doc: GameConfigDoc,
	sectionId: string,
	blockId: string,
	to: number,
): void {
	const page = rowsOf(doc).find((p) => p.id === sectionId);
	if (!page) return;
	const ids = moved(
		page.blocks.map((b) => b.id),
		blockId,
		to,
	);
	edit(doc, (info) => {
		const section = sectionOf(info, sectionId);
		delete section.blockOrder;
		const natural = rowsOf({ ...doc, info })
			.find((p) => p.id === sectionId)
			?.blocks.map((b) => b.id);
		if (!natural || !sameList(ids, natural)) section.blockOrder = ids;
	});
}

/** Hide or show a generated block. A required one is never hidden. */
export function setBlockHidden(
	doc: GameConfigDoc,
	sectionId: string,
	blockId: string,
	hidden: boolean,
): void {
	if (hidden && REQUIRED_INFO_BLOCKS.includes(blockId)) return;
	edit(doc, (info) => {
		const blocks = (sectionOf(info, sectionId).blocks ??= {});
		const over = (blocks[blockId] ??= {});
		if (hidden) over.hidden = true;
		else delete over.hidden;
	});
}

/** The block as the generator states it, before the author's overrides — read as {@link rowsOf}
 *  reads. Its picture is the default: with `shots`, the rule's feature shot where it has one. */
const generatedBlock = (
	doc: GameConfigDoc,
	sectionId: string,
	blockId: string,
	shots: GameInfoShots = {},
) =>
	resolveGameInfo(plain(withoutInfoOverrides(doc)), listingCtx(shots))
		.sections.find((s) => s.id === sectionId)
		?.blocks.find((b) => b.id === blockId);

/**
 * Reword a generated block's heading or body. A blank or unchanged field goes back to the generated
 * text. The first reword records `basis` — the generated text it was written against — so the
 * validator can say when that text moves; a later edit keeps it (only "Accept new text" moves it).
 */
export function setBlockText(
	doc: GameConfigDoc,
	sectionId: string,
	blockId: string,
	field: 'heading' | 'body',
	value: string,
): void {
	const gen = generatedBlock(doc, sectionId, blockId);
	if (!gen) return;
	edit(doc, (info) => {
		const blocks = (sectionOf(info, sectionId).blocks ??= {});
		const over = (blocks[blockId] ??= {});
		if (!value.trim() || value === gen[field]) delete over[field];
		else over[field] = value;
		if (over.heading === undefined && over.body === undefined) delete over.basis;
		else over.basis ??= gameInfoBasis(gen);
	});
}

/** Drop a block's whole override (an orphaned one: the block it names is no longer generated). */
export function removeBlockOverride(doc: GameConfigDoc, sectionId: string, blockId: string): void {
	edit(doc, (info) => {
		const blocks = info.sections?.[sectionId]?.blocks;
		if (blocks) delete blocks[blockId];
	});
}

/** "Accept new text": the wording stays, and is now written against the current generated text. */
export function acceptGeneratedText(doc: GameConfigDoc, sectionId: string, blockId: string): void {
	const gen = generatedBlock(doc, sectionId, blockId);
	const over = doc.info?.sections?.[sectionId]?.blocks?.[blockId];
	if (!gen || !over || (over.heading === undefined && over.body === undefined)) return;
	edit(doc, (info) => {
		const stored = info.sections?.[sectionId]?.blocks?.[blockId];
		if (stored) stored.basis = gameInfoBasis(gen);
	});
}

/** Drop the wording: the block shows its generated text again. */
export function revertBlockText(doc: GameConfigDoc, sectionId: string, blockId: string): void {
	edit(doc, (info) => {
		const over = info.sections?.[sectionId]?.blocks?.[blockId];
		if (!over) return;
		delete over.heading;
		delete over.body;
		delete over.basis;
	});
}

const samePicture = (a: GameInfoPicture | undefined, b: GameInfoPicture | undefined): boolean =>
	JSON.stringify(a ?? { kind: 'none' }) === JSON.stringify(b ?? { kind: 'none' });

/**
 * The picture drawn beside a block: a symbol, an atlas region (`{ kind: 'art', key }`, the scoped
 * `<manifest>::<region>` ref the region picker returns), one of the project's info images
 * (`{ kind: 'image', key }`, its file name) or `{ kind: 'none' }`. `undefined` is the default: a
 * generated block's generated picture — its feature shot (`shots`) where it has one, else its
 * symbol — an author block's none. A generated block's generated picture stores nothing.
 */
export function setBlockPicture(
	doc: GameConfigDoc,
	sectionId: string,
	blockId: string,
	picture: GameInfoPicture | undefined,
	shots: GameInfoShots = {},
): void {
	const gen = generatedBlock(doc, sectionId, blockId, shots);
	edit(doc, (info) => {
		const section = sectionOf(info, sectionId);
		const custom = section.custom?.find((c) => c.id === blockId);
		if (custom) {
			if (picture && picture.kind !== 'none') custom.picture = picture;
			else delete custom.picture;
			return;
		}
		if (!gen) return;
		const blocks = (section.blocks ??= {});
		const over = (blocks[blockId] ??= {});
		if (!picture || samePicture(picture, gen.picture)) delete over.picture;
		else over.picture = picture;
	});
}

/**
 * A block's picture size or side; `undefined` (or the default) stores nothing. The default is the
 * block's picture's: an image is large and above its text, any other picture medium and left
 * (`infoPictureLayout`).
 */
export function setBlockPictureLayout<K extends keyof GameInfoPictureLayout>(
	doc: GameConfigDoc,
	sectionId: string,
	blockId: string,
	field: K,
	value: GameInfoPictureLayout[K] | undefined,
	shots: GameInfoShots = {},
): void {
	const gen = generatedBlock(doc, sectionId, blockId, shots);
	edit(doc, (info) => {
		const section = sectionOf(info, sectionId);
		const custom = section.custom?.find((c) => c.id === blockId);
		const target = custom ?? (gen ? ((section.blocks ??= {})[blockId] ??= {}) : undefined);
		if (!target) return;
		const picture = target.picture ?? (custom ? undefined : gen?.picture);
		if (value === undefined || value === infoPictureLayout({ picture })[field])
			delete target[field];
		else target[field] = value;
	});
}

/** Add an author block at the end of a page; returns its id. */
export function addCustomBlock(
	doc: GameConfigDoc,
	sectionId: string,
	block: { heading?: string; body?: string; picture?: GameInfoPictureRef } = {},
): string {
	const page = rowsOf(doc).find((p) => p.id === sectionId);
	const id = freeId(
		(page?.blocks ?? []).map((b) => b.id),
		'rule',
	);
	edit(doc, (info) => {
		const section = sectionOf(info, sectionId);
		section.custom = [
			...(section.custom ?? []),
			{
				id,
				heading: block.heading ?? 'NEW RULE',
				body: block.body?.trim() ? block.body : 'Describe the rule here.',
				...(block.picture ? { picture: block.picture } : {}),
			},
		];
	});
	return id;
}

/** Edit an author block's heading or body. A block needs a body, so a blank one is not written. */
export function setCustomBlockText(
	doc: GameConfigDoc,
	sectionId: string,
	blockId: string,
	field: 'heading' | 'body',
	value: string,
): void {
	if (field === 'body' && !value.trim()) return;
	edit(doc, (info) => {
		const custom = info.sections?.[sectionId]?.custom?.find((c) => c.id === blockId);
		if (custom) custom[field] = value;
	});
}

export function deleteCustomBlock(doc: GameConfigDoc, sectionId: string, blockId: string): void {
	edit(doc, (info) => {
		const section = info.sections?.[sectionId];
		if (!section) return;
		section.custom = (section.custom ?? []).filter((c) => c.id !== blockId);
		if (section.blockOrder) section.blockOrder = section.blockOrder.filter((x) => x !== blockId);
	});
}

/** "Use captured pictures": on is the default and stores nothing; off stores `autoShots: false`,
 *  and every rule goes back to its symbol default (a picture picked by hand is kept). */
export function setInfoAutoShots(doc: GameConfigDoc, on: boolean): void {
	edit(doc, (info) => {
		if (on) delete info.autoShots;
		else info.autoShots = false;
	});
}

/** The theme's text fields: the font and the `#rrggbb` colours. */
export type InfoThemeKey = Exclude<keyof GameInfoTheme, 'backgroundAlpha' | 'bottom' | 'right'>;

/** Set one theme field; blank is the engine's default. */
export function setInfoTheme(doc: GameConfigDoc, key: InfoThemeKey, value: string): void {
	edit(doc, (info) => {
		const theme = (info.theme ??= {});
		if (value.trim()) theme[key] = value.trim();
		else delete theme[key];
	});
}

/** The dim's opacity (0–1); `undefined` — or the engine's own opacity — is the engine's default
 *  and stores nothing. Out of range is stored as typed, for the validator to report. */
export function setInfoBackgroundAlpha(doc: GameConfigDoc, value: number | undefined): void {
	const isDefault =
		value === undefined || !Number.isFinite(value) || value === INFO_PAGE_DEFAULT_BACKGROUND_ALPHA;
	edit(doc, (info) => {
		const theme = (info.theme ??= {});
		if (isDefault) delete theme.backgroundAlpha;
		else theme.backgroundAlpha = value;
	});
}

/** The page's two edges a layout can move, and where each stops when the config names none. */
const PAGE_EDGE_DEFAULT = { bottom: INFO_PAGE_DEFAULT_BOTTOM, right: INFO_PAGE_DEFAULT_RIGHT };

function setPageEdge(
	doc: GameConfigDoc,
	edge: keyof typeof PAGE_EDGE_DEFAULT,
	kind: InfoLayoutKind,
	value: number | undefined,
): void {
	const isDefault =
		value === undefined || !Number.isFinite(value) || value === PAGE_EDGE_DEFAULT[edge][kind];
	edit(doc, (info) => {
		const stops = ((info.theme ??= {})[edge] ??= {});
		if (isDefault) delete stops[kind];
		else stops[kind] = value;
	});
}

/** Where the page stops on one layout (design px up from the bottom); `undefined` — or that
 *  layout's coded stop (`INFO_PAGE_DEFAULT_BOTTOM`) — is the default and stores nothing. */
export function setInfoPageBottom(
	doc: GameConfigDoc,
	kind: InfoLayoutKind,
	value: number | undefined,
): void {
	setPageEdge(doc, 'bottom', kind, value);
}

/** Where the page stops on its right on one layout (design px in from the right edge);
 *  `undefined` — or that layout's coded stop (`INFO_PAGE_DEFAULT_RIGHT`) — is the default and
 *  stores nothing. 0 where the default is not 0 is an authored value: no right edge. */
export function setInfoPageRight(
	doc: GameConfigDoc,
	kind: InfoLayoutKind,
	value: number | undefined,
): void {
	setPageEdge(doc, 'right', kind, value);
}
