import type { TextStyle } from 'engine-layout';

/**
 * The font looks a repaint can give a game's words (ADR-0016 "Fonts"). Pure. The words stay live
 * text: a look is a real font plus the colour, outline and shadow it is drawn with.
 */

/** Titles and numbers can carry a loud font, small text has to stay readable: each has a main look. */
export type FontClass = 'big' | 'small';
export const FONT_CLASSES: readonly FontClass[] = ['big', 'small'];
/** Text drawn at this size or more, in game pixels, counts as big. */
export const BIG_TEXT = 22;
export const fontClassOf = (size: number): FontClass => (size >= BIG_TEXT ? 'big' : 'small');

export interface FontLook {
	/** Catalog id of the font, which text styles name it by. */
	font: string;
	/** The one weight the font has. Absent when it has several, and a text then keeps its own. */
	weight?: string;
	/** Off: a text keeps the colour, outline and shadow it has. */
	colours: boolean;
	fill: number;
	/** `width` is a share of the text's size, like the shadow's `distance` and `blur`. */
	stroke?: { color: number; width: number };
	shadow?: { color: number; distance: number; blur: number };
}

export interface FontLooks {
	big: FontLook[];
	small: FontLook[];
}

const GOOGLE_FONTS_COMMIT = 'd50d12f162efc7bde4ce60f64b03949c56c9f317'; // pragma: allowlist secret
const GOOGLE_ID = 'google-';

export interface FreeFont {
	id: string;
	name: string;
	/** What it looks like, for the model that picks from the list. */
	feel: string;
	use: readonly FontClass[];
	/** Its files, by path in google/fonts' `ofl/` folder. */
	files: readonly { path: string; weight: string }[];
	/** How much smaller it is set, so that its words are no wider than a plain bold font's. */
	fit: number;
}

const both: readonly FontClass[] = ['big', 'small'];
const big: readonly FontClass[] = ['big'];
const small: readonly FontClass[] = ['small'];

/** `[folder/file, name, feel, use, width against a plain bold sans]`; two files are 400 and 700. */
type Row = readonly [
	string | readonly [string, string],
	string,
	string,
	readonly FontClass[],
	number,
];
const ROWS: readonly Row[] = [
	[
		'lilitaone/LilitaOne-Regular',
		'Lilita One',
		'chunky rounded, friendly casino and candy',
		big,
		0.89,
	],
	['titanone/TitanOne-Regular', 'Titan One', 'very fat rounded cartoon', big, 1.06],
	['paytoneone/PaytoneOne-Regular', 'Paytone One', 'bold soft rounded sans', both, 0.99],
	['bowlbyone/BowlbyOne-Regular', 'Bowlby One', 'heavy wide poster', big, 1.22],
	['chango/Chango-Regular', 'Chango', 'huge inflated bubble letters', big, 1.41],
	['bangers/Bangers-Regular', 'Bangers', 'slanted comic book shout', big, 0.72],
	['carterone/CarterOne', 'Carter One', 'bold playful brush, slightly slanted', big, 0.97],
	['shrikhand/Shrikhand-Regular', 'Shrikhand', 'fat italic retro display', big, 1.08],
	['lobster/Lobster-Regular', 'Lobster', 'bold retro script', big, 0.84],
	['oleoscript/OleoScript-Bold', 'Oleo Script', 'flowing bold script', big, 0.88],
	['kaushanscript/KaushanScript-Regular', 'Kaushan Script', 'energetic brush script', big, 0.91],
	['righteous/Righteous-Regular', 'Righteous', 'smooth geometric art deco, groovy', both, 0.94],
	['limelight/Limelight-Regular', 'Limelight', 'art deco cinema marquee, high contrast', big, 1.07],
	['passionone/PassionOne-Bold', 'Passion One', 'dense heavy poster sans', big, 0.83],
	['anton/Anton-Regular', 'Anton', 'tall condensed heavy headline', big, 0.78],
	['bebasneue/BebasNeue-Regular', 'Bebas Neue', 'tall condensed clean capitals', both, 0.68],
	['bungee/Bungee-Regular', 'Bungee', 'blocky urban signage', big, 1.24],
	['alfaslabone/AlfaSlabOne-Regular', 'Alfa Slab One', 'very heavy slab serif', big, 1.12],
	['rye/Rye-Regular', 'Rye', 'wild west saloon wood type', big, 1.07],
	['blackopsone/BlackOpsOne-Regular', 'Black Ops One', 'military stencil', big, 1.13],
	['russoone/RussoOne-Regular', 'Russo One', 'sturdy sporty techno sans', both, 1.05],
	['racingsansone/RacingSansOne-Regular', 'Racing Sans One', 'slanted racing speed', big, 0.93],
	['audiowide/Audiowide-Regular', 'Audiowide', 'wide sci-fi electronic', both, 1.15],
	['michroma/Michroma-Regular', 'Michroma', 'very wide thin futuristic', big, 1.39],
	['pressstart2p/PressStart2P-Regular', 'Press Start 2P', '8-bit pixel arcade', both, 2.06],
	[
		'cinzeldecorative/CinzelDecorative-Bold',
		'Cinzel Decorative',
		'ornate Roman capitals, epic fantasy',
		big,
		1.2,
	],
	[
		'abrilfatface/AbrilFatface-Regular',
		'Abril Fatface',
		'elegant heavy high-contrast serif, luxury',
		big,
		0.97,
	],
	['almendra/Almendra-Bold', 'Almendra', 'calligraphic fantasy storybook', big, 0.88],
	['uncialantiqua/UncialAntiqua-Regular', 'Uncial Antiqua', 'Celtic uncial, medieval', big, 1.13],
	['medievalsharp/MedievalSharp', 'MedievalSharp', 'carved medieval, readable', both, 0.95],
	['pirataone/PirataOne-Regular', 'Pirata One', 'condensed blackletter, pirates', big, 0.68],
	['germaniaone/GermaniaOne-Regular', 'Germania One', 'modern angular gothic', both, 0.79],
	['metalmania/MetalMania-Regular', 'Metal Mania', 'spiky heavy metal', big, 0.81],
	['creepster/Creepster-Regular', 'Creepster', 'dripping horror', big, 0.76],
	[
		['poppins/Poppins-Regular', 'poppins/Poppins-Bold'],
		'Poppins',
		'clean geometric sans',
		small,
		1.01,
	],
	[
		['firasans/FiraSans-Regular', 'firasans/FiraSans-Bold'],
		'Fira Sans',
		'neutral, very readable sans',
		small,
		0.92,
	],
	[
		['ptsans/PT_Sans-Web-Regular', 'ptsans/PT_Sans-Web-Bold'],
		'PT Sans',
		'neutral humanist sans',
		small,
		0.91,
	],
	[['kanit/Kanit-Regular', 'kanit/Kanit-Bold'], 'Kanit', 'modern squared sans, sporty', both, 0.94],
	[
		['titilliumweb/TitilliumWeb-Regular', 'titilliumweb/TitilliumWeb-Bold'],
		'Titillium Web',
		'technical clean sans',
		small,
		0.89,
	],
	[
		['barlowcondensed/BarlowCondensed-Medium', 'barlowcondensed/BarlowCondensed-Bold'],
		'Barlow Condensed',
		'narrow plain sans',
		small,
		0.72,
	],
	[
		['rajdhani/Rajdhani-Medium', 'rajdhani/Rajdhani-Bold'],
		'Rajdhani',
		'narrow squared futuristic',
		both,
		0.83,
	],
	[
		['chakrapetch/ChakraPetch-Regular', 'chakrapetch/ChakraPetch-Bold'],
		'Chakra Petch',
		'cut-corner cyber sans',
		both,
		0.97,
	],
	[['mali/Mali-Regular', 'mali/Mali-Bold'], 'Mali', 'friendly handwritten, rounded', small, 1.06],
	[
		['philosopher/Philosopher-Regular', 'philosopher/Philosopher-Bold'],
		'Philosopher',
		'soft flared serifless, mystic',
		both,
		0.92,
	],
	[
		['crimsontext/CrimsonText-Regular', 'crimsontext/CrimsonText-Bold'],
		'Crimson Text',
		'classic book serif',
		small,
		0.88,
	],
	[
		['playfairdisplaysc/PlayfairDisplaySC-Regular', 'playfairdisplaysc/PlayfairDisplaySC-Bold'],
		'Playfair Display SC',
		'elegant small capitals serif',
		both,
		1.1,
	],
];

/** Fonts under the SIL Open Font License, which allows use in a paid game. Each was checked to hold
 *  the euro, pound and yen signs. */
export const FREE_FONTS: readonly FreeFont[] = ROWS.map(([files, name, feel, use, width]) => ({
	id: GOOGLE_ID + name.toLowerCase().replaceAll(' ', '-'),
	name,
	feel,
	use,
	files: (typeof files === 'string' ? [files] : files).map((file, i) => ({
		path: `${file}.ttf`,
		weight: i ? '700' : 'normal',
	})),
	fit: Math.round(Math.min(1, 1 / width) * 100) / 100,
}));
const byId = new Map(FREE_FONTS.map((f) => [f.id, f]));

export const freeFont = (id: string): FreeFont | undefined => byId.get(id);
export const freeFontUrl = (path: string): string =>
	`https://raw.githubusercontent.com/google/fonts/${GOOGLE_FONTS_COMMIT}/ofl/${path}`;
/** The one weight a look sets for a font with these files. */
export const onlyWeight = (files: readonly { weight?: string }[]): string | undefined =>
	files.length === 1 ? (files[0].weight ?? 'normal') : undefined;

// ── Reading one ──────────────────────────────────────────────────────────────

const isRecord = (v: unknown): v is Record<string, unknown> =>
	typeof v === 'object' && v !== null && !Array.isArray(v);
const FONT_ID = /^[\w][\w .-]{0,119}$/;
const WEIGHT = /^(normal|bold|[1-9]00)$/;
const colour = (v: unknown): number | undefined =>
	typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 0xffffff ? v : undefined;
const share = (v: unknown, max: number): number =>
	typeof v === 'number' && v > 0 ? Math.round(Math.min(v, max) * 1000) / 1000 : 0;

/** `raw` as a look, its keys always in the same order; null when it names no font. */
export function normalizeLook(raw: unknown): FontLook | null {
	if (!isRecord(raw) || typeof raw.font !== 'string' || !FONT_ID.test(raw.font)) return null;
	const stroke = isRecord(raw.stroke) ? raw.stroke : {};
	const shadow = isRecord(raw.shadow) ? raw.shadow : {};
	const [strokeColour, width] = [colour(stroke.color), share(stroke.width, 0.25)];
	const [shadowColour, distance] = [colour(shadow.color), share(shadow.distance, 0.2)];
	const blur = share(shadow.blur, 0.4);
	return {
		font: raw.font,
		...(typeof raw.weight === 'string' && WEIGHT.test(raw.weight) ? { weight: raw.weight } : {}),
		colours: raw.colours === true,
		fill: colour(raw.fill) ?? 0xffffff,
		...(strokeColour !== undefined && width ? { stroke: { color: strokeColour, width } } : {}),
		...(shadowColour !== undefined && (distance || blur)
			? { shadow: { color: shadowColour, distance, blur } }
			: {}),
	};
}

export const sameLook = (a: FontLook | null | undefined, b: FontLook | null | undefined) =>
	JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// ── Drawing with one ─────────────────────────────────────────────────────────

/** The text style fields a look decides. */
export const LOOK_KEYS = [
	'fontFamily',
	'fontWeight',
	'fontSize',
	'fill',
	'stroke',
	'dropShadow',
	'accent',
] as const;

const DOWN = Math.PI / 2;
/** The engine draws a text with no size at this one. */
export const DEFAULT_TEXT_SIZE = 26;
const tenth = (n: number) => Math.round(n * 10) / 10;

/** A text's size once `look` is on it. */
export const fittedSize = (size: number, look: FontLook): number => {
	const fit = freeFont(look.font)?.fit ?? 1;
	return fit < 1 ? Math.round(size * fit * 2) / 2 : size;
};
export const strokeWidth = (size: number, look: FontLook): number =>
	look.stroke ? tenth(size * look.stroke.width) : 0;

/** `style` drawn with `look`. Letter spacing, alignment, wrapping and an accent's colour stay the
 *  author's. */
export function styledWith(style: TextStyle, look: FontLook): TextStyle {
	const next: TextStyle = { ...style, fontFamily: look.font };
	if (look.weight) {
		next.fontWeight = look.weight;
		// A weight the font does not have is smeared on by the browser.
		if (style.accent?.fontWeight) next.accent = { ...style.accent, fontWeight: look.weight };
	}
	const size = style.fontSize ?? DEFAULT_TEXT_SIZE;
	const fitted = fittedSize(size, look);
	if (fitted !== size) next.fontSize = fitted;
	if (!look.colours) return next;
	next.fill = look.fill;
	delete next.stroke;
	delete next.dropShadow;
	const { stroke, shadow } = look;
	if (stroke) next.stroke = { color: stroke.color, width: strokeWidth(size, look) };
	if (shadow) {
		next.dropShadow = {
			color: shadow.color,
			alpha: 1,
			angle: DOWN,
			distance: tenth(size * shadow.distance),
			blur: tenth(size * shadow.blur),
		};
	}
	return next;
}
