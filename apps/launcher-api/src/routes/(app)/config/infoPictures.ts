import { DEFAULT_LAYOUT_PROFILE, parseScopedFrameRef, resolveBucketBox } from 'engine-layout';
import {
	INFO_PAGE_DEFAULT_BACKGROUND,
	INFO_PAGE_DEFAULT_BACKGROUND_ALPHA,
	INFO_PICTURE_SCALE,
	infoPageBottom,
	infoPageBottomMax,
	infoPageRight,
	infoPageRightMax,
	type GameInfoPictureRef,
	type GameInfoPictureSize,
	type GameInfoTheme,
	type InfoLayoutKind,
} from 'game-config';
import type { SpriteHit } from '../symbols/spriteIndex';

/**
 * What `/config`'s Game info section draws of a rule's picture and of the page's look
 * (`docs/design/game-info-pages.md` §7): which art a symbol picture shows, how a picture stands
 * against its default, and the page's colours and height as the preview states them. Pure — the
 * doc edits are `./gameInfoDoc`; `check:game-info-config` runs these.
 */

/** The static binding of a symbols doc or of the coded defaults, as far as a thumbnail reads it. */
type StaticCell = {
	type: string;
	assetKey: string;
	animationName?: string;
	previewKey?: string;
};
type SymbolStates = Record<string, { static?: StaticCell } | undefined>;

/**
 * What the game draws for a symbol picture: its STATIC state, a sprite frame or a rig
 * (`apps/lines` `infoManifest.ts` `buildSymbols`). A flipbook static draws nothing there, so it is
 * told apart from a symbol with no art at all.
 */
export type InfoSymbolArt =
	| { type: 'sprite'; frame: string }
	| { type: 'rig'; key: string; animationName?: string }
	| { type: 'flipbook' };

/**
 * Each symbol's static art: the authored cell of the symbols doc, else the default's — the same
 * rule Invisible Symbols (`effectiveCell`) and the Scene Editor's reel preview follow. A default
 * rig cell is read through its `previewKey` (the skeleton of a shared-atlas bundle), as their rig
 * previews are. A symbol with no static binding has no entry.
 */
export function infoSymbolArt(
	symbols: readonly string[],
	defaults: SymbolStates,
	authored: SymbolStates,
): Record<string, InfoSymbolArt> {
	const out: Record<string, InfoSymbolArt> = {};
	for (const name of symbols) {
		const cell = authored[name]?.static ?? defaults[name]?.static;
		if (!cell?.assetKey) continue;
		if (cell.type === 'sprite') out[name] = { type: 'sprite', frame: cell.assetKey };
		else if (cell.type === 'spine') {
			out[name] = {
				type: 'rig',
				key: cell.previewKey ?? cell.assetKey,
				...(cell.animationName ? { animationName: cell.animationName } : {}),
			};
		} else if (cell.type === 'flipbook') out[name] = { type: 'flipbook' };
	}
	return out;
}

/** What a rule's picture is drawn from, read once by the Game info section for all of them. */
export type InfoPictureSources = {
	/** Each symbol's static art ({@link infoSymbolArt}); a symbol with none has no entry. */
	symbols: Record<string, InfoSymbolArt>;
	/** Frame → region over the project's sheets and the engine's; `null` while it is read. */
	index: Map<string, SpriteHit> | null;
	/** Rig stills by {@link rigStillKey} (`RigStills.svelte`). */
	stills: Record<string, string | null>;
};

export type InfoRigRef = { key: string; animationName?: string };

/** The key one rig still is kept under: the bundle and the animation it is posed in. */
export const rigStillKey = (ref: InfoRigRef): string => `${ref.key}\n${ref.animationName ?? ''}`;

/** Every rig the symbols' static art names, each (bundle, animation) once. */
export function infoRigRefs(art: Record<string, InfoSymbolArt>): InfoRigRef[] {
	const seen = new Set<string>();
	return Object.values(art).flatMap((a): InfoRigRef[] => {
		if (a.type !== 'rig' || seen.has(rigStillKey(a))) return [];
		seen.add(rigStillKey(a));
		return [{ key: a.key, ...(a.animationName ? { animationName: a.animationName } : {}) }];
	});
}

/**
 * How a rule's picture stands against its default (a generated rule's generated picture, else
 * none): `default` — the generated picture; `own` — one the author picked; `removed` — the author
 * took the generated one away; `none` — no picture and none by default.
 */
export type InfoPictureState = 'default' | 'own' | 'removed' | 'none';

export function infoPictureState(row: {
	picture?: GameInfoPictureRef;
	generatedPicture?: GameInfoPictureRef;
}): InfoPictureState {
	if (!row.picture) return row.generatedPicture ? 'removed' : 'none';
	return JSON.stringify(row.picture) === JSON.stringify(row.generatedPicture) ? 'default' : 'own';
}

/** A picture by name: the symbol's id, or the atlas region without its sheet. */
export const infoPictureName = (picture: GameInfoPictureRef): string =>
	picture.kind === 'symbol' ? picture.id : parseScopedFrameRef(picture.key).region || picture.key;

/** A picture's box in the preview, `medium` being `base` px (the game's `INFO_PICTURE_SCALE`). */
export const infoPictureBox = (size: GameInfoPictureSize, base: number): number =>
	Math.round(base * INFO_PICTURE_SCALE[size]);

const HEX = /^#[0-9a-f]{6}$/i;

/** The dim behind the page as a CSS colour: the theme's background and opacity, else the coded
 *  page's. An opacity out of range is drawn clamped (the validator reports it). */
export function infoDimCss(theme: GameInfoTheme): string {
	const typed = theme.backgroundColor ?? '';
	const hex = HEX.test(typed) ? typed : INFO_PAGE_DEFAULT_BACKGROUND;
	const n = parseInt(hex.slice(1), 16);
	const alpha = Math.max(
		0,
		Math.min(1, theme.backgroundAlpha ?? INFO_PAGE_DEFAULT_BACKGROUND_ALPHA),
	);
	return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/** The engine's own colours, used where the theme sets none (`InfoOverlay.svelte`). */
export const INFO_DEFAULT_ACCENT = '#ffd24a';
export const INFO_DEFAULT_TEXT = '#ffffff';

/** The colours the coded page draws with, the fallbacks applied: the title falls back to the
 *  accent and the rule headings to the title. */
export function infoColours(
	theme: GameInfoTheme,
): Record<'accent' | 'title' | 'heading' | 'text' | 'background', string> {
	const accent = theme.accentColor ?? INFO_DEFAULT_ACCENT;
	const title = theme.titleColor ?? accent;
	return {
		accent,
		title,
		heading: theme.headingColor ?? title,
		text: theme.textColor ?? INFO_DEFAULT_TEXT,
		background: theme.backgroundColor ?? INFO_PAGE_DEFAULT_BACKGROUND,
	};
}

/** The opacity slider's place (0–100) for a stored opacity, the default when there is none. */
export const infoAlphaPercent = (alpha: number | undefined): number =>
	Math.round(Math.max(0, Math.min(1, alpha ?? INFO_PAGE_DEFAULT_BACKGROUND_ALPHA)) * 100);

/** The highest page bottom a layout's field takes: the validator's limit for that layout. */
export const infoPageBottomLimit = (kind: InfoLayoutKind): number => infoPageBottomMax(kind);

/** A typed page bottom brought inside what the layout takes: 0 to {@link infoPageBottomLimit}. */
export const clampInfoPageBottom = (kind: InfoLayoutKind, value: number): number =>
	Math.max(0, Math.min(infoPageBottomLimit(kind), value));

/** The furthest in a layout's page-right field takes: the validator's limit for that layout. */
export const infoPageRightLimit = (kind: InfoLayoutKind): number => infoPageRightMax(kind);

/** A typed page right brought inside what the layout takes: 0 to {@link infoPageRightLimit}. */
export const clampInfoPageRight = (kind: InfoLayoutKind, value: number): number =>
	Math.max(0, Math.min(infoPageRightLimit(kind), value));

/** One layout's screen as the page schematic draws it — see {@link infoPageFrame}. */
export type InfoPageFrame = {
	width: number;
	height: number;
	bottom: number;
	hudShare: number;
	right: number;
	sideShare: number;
};

/**
 * One layout's screen as the page schematic draws it: the default reference screen
 * (`DEFAULT_LAYOUT_PROFILE`'s box for that layout), where the page stops (`bottom`, design px up
 * from the foot of the screen; `right`, design px in from its right edge, 0 for no right edge) and
 * the shares of the height and of the width left outside the page.
 */
export function infoPageFrame(theme: GameInfoTheme, kind: InfoLayoutKind): InfoPageFrame {
	const { width, height } = resolveBucketBox(DEFAULT_LAYOUT_PROFILE, kind);
	const bottom = infoPageBottom(theme.bottom, kind);
	const right = infoPageRight(theme.right, kind);
	return {
		width,
		height,
		bottom,
		hudShare: Math.max(0, Math.min(1, bottom / height)),
		right,
		sideShare: Math.max(0, Math.min(1, right / width)),
	};
}

/** The schematic's one-line caption; the right edge is named only when the page has one. */
export const infoPageFrameCaption = (frame: InfoPageFrame): string =>
	`Stops ${frame.bottom} px above the bottom` +
	(frame.right > 0 ? ` and ${frame.right} px left of the right edge` : '') +
	` of ${frame.width} × ${frame.height}`;
