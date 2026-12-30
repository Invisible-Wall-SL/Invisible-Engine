import {
	TAP_ARM_AFTER_SIGNAL_PARAM,
	TAP_DIM_ALPHA_PARAM,
	TAP_TO_CONTINUE_PARAM,
} from '../tapToContinue';
import type {
	LayoutDoc,
	LayoutNode,
	LayoutType,
	NodeOverride,
	ReelGridNode,
	Scene,
} from '../types';
import { potColour } from 'game-config';
import { HOLD_AND_WIN_PANEL_STYLE, JACKPOT_TIERS, JACKPOT_TILE_PITCH } from '../builtinComponents';
import { linesSelectorScene } from '../coinBoardLines';
import { isDialRollKind } from '../dialRollLook';
import { anteSwitchNode } from './hud';
import { HOLD_AND_WIN_BANNER_CUE, HOLD_AND_WIN_BANNER_SHOW_SOURCES } from '../holdAndWinBanners';
import { engineSkeletonLayout, type EngineSkeletonBoard } from './engineSkeleton';

/**
 * The Hold and Win reference layout (design `docs/design/hold-and-win.md` §5–§6, Phase 6) — ONE
 * scene set that makes all three reference games: Grand (column letters), Super Hotfire Diamonds
 * (3×3, a wheel) and 3 Pots of Egypt (pots). Every piece a preset does not use draws nothing (a pot
 * whose meter the config lacks, letters without a column-letters board end, a wheel without
 * prizes), so no preset needs its own screens.
 *
 * Built on the shared engine skeleton (loading, background, base board, overlays, buy screens,
 * HUD) minus the free-spin screens — the feature is the respins, not free spins (a hybrid adds them
 * back with "Add missing screens" from another kind, or by hand). Screens, in layer order:
 *
 * - `respinBackground` — the feature's backdrop (artist art; the coded `Background` shows the
 *   feature background while the game type is `respin`).
 * - `basegame` — the reel grid and the MESSAGE HOST: the `infoBar` every engine toast draws in
 *   ("UNLOCKED: PAYER", "PAYER ACTIVE", "MINI JACKPOT …"). The base game stays mounted under the
 *   respin board for the whole feature, so this one host serves both; a second host in a feature
 *   screen would draw every toast twice.
 * - `jackpotBar`, `pots` — on screen in the base game and the feature alike (a pot fills in the
 *   base game; the jackpot table is always shown).
 * - the feature (`role: 'mode'`, `modeId: 'holdAndWin'` — mounted while the mode is on the stack):
 *   `respinBoard` (frame art over the coded respin board; its `respinCells` instance authors the
 *   cell tiles and gap), `lockedRows` (an expanding board's locked cells, each a Locked Cell: the
 *   coded plate as plain nodes), `respinCounter` (the coded counter and its active modifiers, drawn
 *   exactly), `flightLabels` (the "+N" riding an add-respins flight, a Flight Label: the coded
 *   label as plain nodes), `totalWinBar`, `letters`, `wheel` (a Prize Wheel: the coded wheel as
 *   plain nodes), `featureIntro`, `featureOutro`, `jackpotWin`, and the feature's banner screens
 *   (the intro and outro lines, a coin jackpot, a jackpot upgrade, a wheel prize, a row unlocked,
 *   the feature total).
 * - `luckySpin` — the base-game Lucky Spin banner — and the base game's banner screens (an instant
 *   win, a random metre, a pot full, the platform jackpot).
 *
 * The intro, outro and wheel HOLD the round like the free-spin intro/outro: a flow shows them
 * around their beat (`showContainer` … `showContainer{awaitComplete}` … `hideContainer`). The Lucky
 * Spin and jackpot-win screens follow the coded banner instead (`luckySpinShow` / `jackpotWinShow`),
 * which the same beat sets whichever path presents it. The banner screens follow it too, and the
 * game mounts them itself (`SELF_MOUNTED_BANNER_SCREENS`). Every one of them, the Lucky Spin and
 * jackpot-win screens included, starts as the coded banner's plate and lines, drawn exactly, for the
 * artist to replace.
 *
 * Everything is placed AROUND the board, never on it (but the banner screens, centred on it as the
 * coded banner is), and the board's rows (3) are the same in every preset — so the 3×3 Hotfire
 * board (narrower) fits the same layout as 5×3; pass its shape as `board`.
 *
 * A COIN BOARD (`coinBoard`, `docs/design/hold-and-win-coin-board.md`) has no line game: the respin
 * board is the base game. Its `respinBoard` screen is a base screen (up in the base game and the
 * feature alike) named "Coin board", holding the cell tiles and a placed **Line Overlay**; the
 * `basegame` screen keeps only the board's position (no reels draw), the message host and nothing
 * else; two more base screens draw its cells no paying line crosses (`inactiveCells`, each an
 * Inactive Cell) and the ×N a `perLine` tally marks on a coin (`lineMultiples`, each a Line
 * Multiple), the coded looks as plain nodes; it has no pots and no locked rows; and a **Lines
 * selector** screen follows the HUD bar, the coded selector as plain nodes where it drew. The counter,
 * the Total Win bar and the rest of the feature stay mode screens.
 *
 * An EXPANDING board (design §7 11b) passes its `maxRows`: the template then reserves the
 * grown board's area ({@link reserveExpandingBoard}) and places the `lockedRow` handle over it. Two
 * arrangements: wide (desktop/landscape) puts the counter and the total either side of the board,
 * tall (tablet/portrait) stacks them above and below.
 */

/** The 5×3 board of Grand and 3 Pots of Egypt (`SYMBOL_SIZE = 120`, `REEL_PADDING = 0.53`). */
export const HOLD_AND_WIN_BOARD: EngineSkeletonBoard = {
	reels: 5,
	rows: 3,
	cellSize: 120,
	reelPadding: 0.53,
};

/** Super Hotfire Diamonds' 3×3 board — the `collector` preset. */
export const HOLD_AND_WIN_HOTFIRE_BOARD: EngineSkeletonBoard = { ...HOLD_AND_WIN_BOARD, reels: 3 };

/**
 * How an EXPANDING board's area is reserved (design §7 11b). Its rows grow below the base grid (or
 * above it, Game Config `addRowsAt: 'above'`), so the board's cells shrink until the grown block takes at most this share of the SHORTEST layout
 * box's height, and the reel grid's ROW nudge (`boardNudgeRows` — cells, masks and symbols move
 * together; the row lead would move the symbols out of their masks) lifts the base rows by half the
 * extra rows (lowers them, when the rows grow above), so the whole `maxRows` block sits where the
 * base board's centre was, in every layout,
 * without moving the node. The lift is in rows, not px: the px nudge is added outside each layout's
 * grid scale, so a px lift sized from the unscaled cell fell short on every scaled layout. Both are
 * absolute, so reserving twice changes nothing.
 */
export const EXPANDING_BLOCK_SHARE = 0.495;

/** Where an expanding board's added rows draw (Game Config `addRowsAt`; absent ⇒ `below`;
 *  `split` alternates, the first below). */
export type ExpandingRowsAt = 'below' | 'above' | 'split';

/**
 * The row nudge that centres the grown block where the base board was: `(above − below) / 2` rows,
 * counting the `extra` added rows each way — `below` −extra/2, `above` +extra/2, `split` (odd rows
 * below, even above) `(⌊extra/2⌋ − ⌈extra/2⌉) / 2`, so 0 or −½.
 */
export const expandingBoardLiftRows = (
	extra: number,
	addRowsAt: ExpandingRowsAt = 'below',
): number => {
	if (addRowsAt === 'split') return (Math.floor(extra / 2) - Math.ceil(extra / 2)) / 2;
	return (addRowsAt === 'above' ? extra : -extra) / 2;
};

/** What reserving `maxRows` writes on a reel grid (an absent field is cleared). */
export type ExpandingBoardReserve = Pick<
	ReelGridNode,
	'cellSize' | 'boardNudgeRows' | 'boardNudgeY'
>;

/**
 * Is `nudge` the px lift the first reserve wrote — `-(extra × cellSize) / 2` — then or after a
 * canvas rescale? `canvasRescale` multiplies a reel grid's px nudge and its scale by the factor and
 * leaves its cells alone, so a rescaled lift is that lift × the factor. The factor is read two ways:
 * off the canvas (`canvasFactors`: how many times the game-type reference each layout's box is),
 * which holds whatever scale the grid had (a drag-resized one); and off the grid's own scales,
 * which holds for a grid at scale 1 on a canvas authored at any size.
 */
const isLegacyLift = (
	grid: Pick<ReelGridNode, 'cellSize' | 'scale' | 'overrides'>,
	extra: number,
	nudge: number | undefined,
	canvasFactors: readonly number[],
): boolean => {
	if (nudge === undefined || !(nudge < 0)) return false;
	const factors = [
		1,
		...canvasFactors,
		grid.scale?.x,
		...Object.values(grid.overrides ?? {}).map((override) => override?.scale?.x),
	];
	const lift = (extra * grid.cellSize) / 2;
	return factors.some(
		(k) => k !== undefined && k > 0 && Math.abs(nudge + lift * k) <= 1e-6 * Math.max(1, lift * k),
	);
};

/**
 * The cell size and row nudge that reserve `maxRows` for a grid of `rows` rows at `cellSize`. A px
 * nudge that is the lift an earlier reserve wrote ({@link isLegacyLift}) is that lift, not the
 * author's, so it is cleared in favour of the row nudge; any other px nudge is kept. A board that no
 * longer grows (`maxRows` ≤ its rows) keeps its cells and loses any row nudge. `canvasFactors` are how
 * many times the game-type reference each layout's box is (none known ⇒ only ×1 and the grid's
 * scales are tried). `addRowsAt` is where the added rows draw: the row nudge lifts the board for
 * rows below and lowers it for rows above ({@link expandingBoardLiftRows}); a lift of 0 (an even
 * `split`) writes no row nudge.
 */
export const expandingBoardReserve = (
	grid: Pick<
		ReelGridNode,
		'rows' | 'cellSize' | 'boardNudgeY' | 'boardNudgeRows' | 'scale' | 'overrides'
	>,
	maxRows: number,
	mainSizes: LayoutDoc['mainSizesMap'],
	canvasFactors: readonly number[] = [],
	addRowsAt: ExpandingRowsAt = 'below',
): ExpandingBoardReserve => {
	const extra = Math.max(0, maxRows - grid.rows);
	if (!extra) return { cellSize: grid.cellSize, boardNudgeY: grid.boardNudgeY };
	const shortest = Math.min(...Object.values(mainSizes).map((size) => size.height));
	const cellSize = Math.min(
		grid.cellSize,
		Math.floor((shortest * EXPANDING_BLOCK_SHARE) / maxRows),
	);
	const boardNudgeY = isLegacyLift(grid, extra, grid.boardNudgeY, canvasFactors)
		? undefined
		: grid.boardNudgeY;
	const lift = expandingBoardLiftRows(extra, addRowsAt);
	return { cellSize, boardNudgeRows: lift === 0 ? undefined : lift, boardNudgeY };
};

/** Does every reel grid of `doc` already reserve `maxRows`? */
export const expandingBoardReserved = (
	doc: LayoutDoc,
	maxRows: number,
	canvasFactors: readonly number[] = [],
	addRowsAt: ExpandingRowsAt = 'below',
): boolean =>
	reelGridsOf(doc).every((grid) => {
		const want = expandingBoardReserve(grid, maxRows, doc.mainSizesMap, canvasFactors, addRowsAt);
		return (
			grid.cellSize === want.cellSize &&
			grid.boardNudgeRows === want.boardNudgeRows &&
			grid.boardNudgeY === want.boardNudgeY
		);
	});

/** `doc` with every reel grid reserving `maxRows` (cell size + row nudge; nothing else moves). */
export const reserveExpandingBoard = (
	doc: LayoutDoc,
	maxRows: number,
	canvasFactors: readonly number[] = [],
	addRowsAt: ExpandingRowsAt = 'below',
): LayoutDoc => ({
	...doc,
	scenes: doc.scenes.map((scene) => ({
		...scene,
		nodes: scene.nodes.map((node) => {
			if (node.kind !== 'reelGrid') return node;
			const want = expandingBoardReserve(node, maxRows, doc.mainSizesMap, canvasFactors, addRowsAt);
			const { boardNudgeY: _px, boardNudgeRows: _rows, ...rest } = node;
			return {
				...rest,
				cellSize: want.cellSize,
				...(want.boardNudgeRows !== undefined ? { boardNudgeRows: want.boardNudgeRows } : {}),
				...(want.boardNudgeY !== undefined ? { boardNudgeY: want.boardNudgeY } : {}),
			};
		}),
	})),
});

const reelGridsOf = (doc: LayoutDoc): ReelGridNode[] =>
	doc.scenes.flatMap((scene) =>
		scene.nodes.filter((node): node is ReelGridNode => node.kind === 'reelGrid'),
	);

/**
 * Template options: an expanding board's `maxRows` (absent ⇒ the board never grows), the pots
 * screen's pots, one Pot Meter per id (absent ⇒ the Pots preset's three; empty ⇒ no pots screen),
 * and `jackpotBar: false` for a game with no jackpot tiers (no Jackpot bar screen).
 */
export type HoldAndWinTemplateOptions = {
	maxRows?: number;
	/** The expanding board's rows draw above the base grid (Game Config `addRowsAt: 'above'`):
	 *  the reserve lowers the board instead of lifting it; `split` alternates them, below first.
	 *  Absent ⇒ below. */
	addRowsAt?: 'above' | 'split';
	potIds?: readonly string[];
	jackpotBar?: false;
	/** The base game is the coin board (`docs/design/hold-and-win-coin-board.md`): see
	 *  {@link holdAndWinReferenceLayout}. */
	coinBoard?: true;
	/** A collector bonus with enhancements (Phase 14b, the partner's Fortune Vault Force 5): the
	 *  Enhancements screen — four Enhancement Dials above the board and the collectors' running total
	 *  — the "ACTIVE" / "SUPER BONUS" banner screens, the surprise trigger's "SURPRISE!" banner screen
	 *  and the HUD's ante switch, and the Dial roll screen, whose Dial Roll rolls the Boost and
	 *  Multiply dials' faces every respin. Absent ⇒ none of them. */
	enhancements?: true;
	/** That bonus rolls a text reel over each collector (Game Config `holdAndWin.collectorRoll`): the
	 *  Collector roll screen, a Collector Roll on the board, and no Boost or Multiply dial, which the
	 *  roll replaces. Absent ⇒ neither. */
	collectorRoll?: true;
};

export const HOLD_AND_WIN_MODE = 'holdAndWin';

/** The Pots screen: one Pot Meter per pot, on screen in the base game and the feature alike. */
export const POTS_SCREEN = 'pots';

/** The pot banner screens — a pot filling, and what full pots activate — which come and go with the
 *  Pots screen. */
export const POT_BANNER_SCREENS: readonly string[] = ['potFullBanner', 'modifiersActiveBanner'];

/** The meters of the Pots preset (`holdAndWinPresets.ts`) — one pot each. */
const POT_METERS = ['red', 'blue', 'green'] as const;

type Spot = { dx: number; dy: number; scale?: number };
type Arrangement = 'wide' | 'tall';

const ARRANGEMENT: Record<string, Arrangement> = {
	desktop: 'wide',
	landscape: 'wide',
	tablet: 'tall',
	portrait: 'tall',
};

/**
 * Board-relative placement in every layout type. The board is centred in each main box (as the
 * skeleton's reel grid is), so an offset from the box centre is an offset from the board.
 */
const placeIn =
	(sizes: LayoutDoc['mainSizesMap']) =>
	(wide: Spot, tall: Spot = wide) => {
		const at = (type: string, spot: Spot) => {
			const size = sizes[type];
			return {
				x: size.width / 2 + spot.dx,
				y: size.height / 2 + spot.dy,
				...(spot.scale !== undefined ? { scale: { x: spot.scale, y: spot.scale } } : {}),
			};
		};
		const overrides: Partial<Record<LayoutType, NodeOverride>> = {};
		for (const type of Object.keys(sizes)) {
			if (type === 'desktop') continue;
			overrides[type] = at(type, ARRANGEMENT[type] === 'tall' ? tall : wide);
		}
		return { ...at('desktop', wide), overrides };
	};

const instance = (
	id: string,
	label: string,
	componentId: string,
	spot: Pick<LayoutNode, 'x' | 'y' | 'scale' | 'overrides' | 'screenAnchor'>,
	params?: Record<string, unknown>,
): LayoutNode => ({
	id,
	label,
	kind: 'componentInstance',
	componentId,
	...spot,
	...(params ? { params } : {}),
});

const HEADLINE_FILL = 0xffd35c;
const HEADLINE = (text: string) => ({ text, fontSize: 72, fill: HEADLINE_FILL });

/**
 * A banner screen the template seeds: its lines in the editor (the game fills both from the banner,
 * `holdAndWinBanner` / `holdAndWinBannerDetail`) and whether the coded banner it replaces is the
 * large one.
 */
type BannerScreen = {
	id: keyof typeof HOLD_AND_WIN_BANNER_SHOW_SOURCES;
	name: string;
	title: string;
	detail?: string;
	large?: true;
};

/** The base game's banner screens — up outside the feature too — after the Lucky Spin intro. */
const BASE_BANNERS: BannerScreen[] = [
	{
		id: 'instantWinBanner',
		name: 'Instant win banner',
		title: 'INSTANT WIN',
		detail: '×2  $20.00',
	},
	{ id: 'randomMetreBanner', name: 'Random metre banner', title: 'RANDOM METRE' },
	{ id: 'potFullBanner', name: 'Pot full banner', title: 'PAYER ACTIVATED' },
	{ id: 'modifiersActiveBanner', name: 'Modifiers active banner', title: 'PAYER ACTIVE' },
	{
		id: 'platformJackpotBanner',
		name: 'Platform jackpot banner',
		title: 'GRAND JACKPOT',
		detail: '2,000.00 $',
		large: true,
	},
];

/** The feature's banner screens, after the jackpot win. */
const FEATURE_BANNERS: BannerScreen[] = [
	{ id: 'coinJackpotBanner', name: 'Coin jackpot banner', title: 'MINI', detail: '15.00 $' },
	{ id: 'jackpotUpgradeBanner', name: 'Jackpot upgrade banner', title: 'MINOR UPGRADE' },
	{ id: 'upgradeBanner', name: 'Upgrade banner', title: 'UPGRADE' },
	{
		id: 'modifiersUnlockedBanner',
		name: 'Modifiers unlocked banner',
		title: 'UNLOCKED: PAYER',
	},
	{
		id: 'wheelPrizeBanner',
		name: 'Wheel prize banner',
		title: 'COIN BOOST ×2',
		detail: 'EVERY COIN ×2',
	},
	{ id: 'rowUnlockedBanner', name: 'Row unlocked banner', title: 'ROW UNLOCKED', detail: '5 ROWS' },
	{ id: 'featureTotalBanner', name: 'Feature total banner', title: 'BONUS WIN $20.00' },
];

/** A collector bonus's banner screens (Phase 14b), with the `enhancements` option only. */
const ENHANCEMENT_BANNERS: BannerScreen[] = [
	{ id: 'enhancementsBanner', name: 'Enhancements banner', title: 'BOOST · MULTIPLY ACTIVE' },
	{ id: 'superBonusBanner', name: 'Super bonus banner', title: 'SUPER BONUS', large: true },
];

/** A surprise trigger's banner, over the base game, with the `enhancements` option only. */
const TOP_UP_BANNER: BannerScreen = {
	id: 'featureTopUpBanner',
	name: 'Surprise top-up banner',
	title: 'SURPRISE!',
};

/**
 * The beat banners, all large: the Lucky Spin and jackpot-win screens a flow shows around their
 * beat, and the intro's and outro's banner screens, which draw the Win Text intro and outro lines
 * (empty by default, so no banner) while no flow shows the tap screens.
 */
const LUCKY_SPIN_BANNER: BannerScreen = {
	id: 'luckySpin',
	name: 'Lucky Spin intro',
	title: 'LUCKY SPIN',
	large: true,
};
const JACKPOT_WIN_BANNER: BannerScreen = {
	id: 'jackpotWin',
	name: 'Jackpot win',
	title: 'GRAND JACKPOT',
	detail: '2,000.00 $',
	large: true,
};
const FEATURE_INTRO_BANNER: BannerScreen = {
	id: 'featureIntroBanner',
	name: 'Feature intro banner',
	title: 'HOLD AND WIN',
	large: true,
};
const FEATURE_OUTRO_BANNER: BannerScreen = {
	id: 'featureOutroBanner',
	name: 'Feature outro banner',
	title: 'TOTAL WIN $20.00',
	large: true,
};

/** The four dials, Expand to Respin, as the Enhancements screen places them. */
const DIALS = [
	{ kind: 'extraRow', label: 'Expand' },
	{ kind: 'boost', label: 'Boost' },
	{ kind: 'multiply', label: 'Multiply' },
	{ kind: 'extraRespins', label: 'Respin' },
] as const;

/** The enhancements a collector roll replaces. */
const ROLLED_DIALS: readonly string[] = ['boost', 'multiply'];

/** The banner's title gold and font, as the game drew its banner in code until 2026-12-19. */
const BANNER_FILL = 0xffd24a;
const BANNER_FONT = 'Arial';

/**
 * The coded banner's pop: from 60%, fully opaque, over 450 ms on Svelte's `backOut` (overshoot
 * 1.70158, which is Pop in's 0.1 × 17).
 */
const BANNER_POP = { from: 0.6, fade: false, overshoot: 0.1 };

/** The coded pieces' cell (`SYMBOL_SIZE`), which their sizes are fractions of. */
const CODED_CELL = HOLD_AND_WIN_BOARD.cellSize;

/** A text box's params for coded Arial-bold text with a black outline (none at width 0). */
const codedText = (fontSize: number, fill: number, strokeWidth: number) => ({
	fontFamily: BANNER_FONT,
	fontWeight: 'bold',
	fontSize,
	fill,
	strokeColor: 0x000000,
	strokeWidth,
});

/**
 * The respin counter, drawn exactly as the coded one (`apps/lines` `RespinCounterArt.svelte`):
 * "RESPINS 3" (the `respinCounterText` source) inside the counter's part, which pulses it from 135%
 * on every reset and "+N" and is where the "+N" flies, and the active modifiers under it.
 */
const respinCounterNode = (
	spot: Pick<LayoutNode, 'x' | 'y' | 'scale' | 'overrides'>,
): LayoutNode => ({
	id: 'respin-counter',
	label: 'Respin counter',
	kind: 'container',
	...spot,
	children: [
		{
			id: 'respin-counter-part',
			label: 'Counter (pulses, catches the "+N")',
			kind: 'container',
			x: 0,
			y: 0,
			bind: { component: 'RespinCounterPart', props: { pulseScale: 1.35 } },
			children: [
				instance(
					'respin-counter-line',
					'Respins left',
					'textBox',
					{ x: 0, y: 0 },
					{
						text: 'RESPINS 3',
						source: 'respinCounterText',
						...codedText(CODED_CELL * 0.3, 0xffffff, 6),
					},
				),
			],
		},
		instance(
			'respin-modifiers',
			'Active modifiers',
			'textBox',
			{ x: 0, y: CODED_CELL * 0.22 },
			{ text: '', source: 'activeModifiers', ...codedText(CODED_CELL * 0.1, 0xffe08a, 4) },
		),
	],
});

/** The built-in panels' box height (the Jackpot Tile and the Total Win Bar). */
const PANEL_HEIGHT = 96;

/**
 * A Hold and Win panel drawn as the built-in one draws it (`builtinComponents.ts`
 * `holdAndWinPanel`), as plain nodes the author edits: the caption over the live value, inside the
 * panel's coded part (`component`, fed `props`). The part keeps the behaviour (a tile's pulse on its
 * tier's win, the bar's coin catch); the frame is the author's art, put inside the part.
 */
const panelNode = (
	id: string,
	label: string,
	component: string,
	props: Record<string, unknown>,
	caption: string,
	source: string,
	sample: string,
	spot: Pick<LayoutNode, 'x' | 'y' | 'scale' | 'overrides'>,
): LayoutNode => ({
	id,
	label,
	kind: 'container',
	...spot,
	bind: { component, props },
	children: [
		{
			id: `${id}-caption`,
			label: 'Caption',
			kind: 'text',
			x: 0,
			y: PANEL_HEIGHT * HOLD_AND_WIN_PANEL_STYLE.captionY,
			anchor: { x: 0.5, y: 0.5 },
			text: caption,
			style: {
				fontFamily: HOLD_AND_WIN_PANEL_STYLE.fontFamily,
				fontSize: HOLD_AND_WIN_PANEL_STYLE.captionSize,
				fill: HOLD_AND_WIN_PANEL_STYLE.captionFill,
			},
		},
		instance(
			`${id}-value`,
			'Value',
			'textBox',
			{ x: 0, y: PANEL_HEIGHT * HOLD_AND_WIN_PANEL_STYLE.valueY },
			{
				text: sample,
				source,
				fontFamily: HOLD_AND_WIN_PANEL_STYLE.fontFamily,
				fontSize: HOLD_AND_WIN_PANEL_STYLE.valueSize,
				fill: HOLD_AND_WIN_PANEL_STYLE.valueFill,
			},
		),
	],
});

/** The coded dial's look per state (`apps/lines` `EnhancementDialArt.svelte`), Off to Miss. */
const DIAL_LOOKS = [
	{
		state: 'Off',
		fill: 0x1c1c1c,
		fillAlpha: 0.6,
		border: 0x555555,
		borderWidth: 2,
		text: 0x8a8a8a,
		alpha: 0.55,
	},
	{
		state: 'On',
		fill: 0x6b3a00,
		fillAlpha: 0.9,
		border: 0xffd24a,
		borderWidth: 4,
		text: 0xffe08a,
		alpha: 1,
	},
	{
		state: 'Hit',
		fill: 0xffe08a,
		fillAlpha: 1,
		border: 0xffffff,
		borderWidth: 4,
		text: 0x3a1f00,
		alpha: 1,
	},
	{
		state: 'Miss',
		fill: 0x2a0b0b,
		fillAlpha: 0.9,
		border: 0xd23b3b,
		borderWidth: 4,
		text: 0x9a6a6a,
		alpha: 1,
	},
] as const;

/**
 * One enhancement dial, drawn exactly as the coded one: a group per state, each shown while
 * `enhancement.<kind>.state` is its index (0 off, 1 on, 2 hit, 3 miss), with the plate, the label
 * (`enhancement.<kind>.label`: the name, or what the hit adds while hit) and on a miss the red X,
 * all inside the dial's part, which pulses them from 125% on each light, hit and miss and is where
 * a hit's beam leaves from.
 */
const dialNode = (
	kind: string,
	label: string,
	spot: Pick<LayoutNode, 'x' | 'y' | 'scale' | 'overrides'>,
): LayoutNode => {
	const size = CODED_CELL * 0.62;
	const stateSource = `enhancement.${kind}.state`;
	return {
		id: `enhancement-dial-${kind}`,
		label: `${label} dial`,
		kind: 'container',
		...spot,
		bind: { component: 'EnhancementDialPart', props: { kind, pulseScale: 1.25 } },
		children: DIAL_LOOKS.map((look, index): LayoutNode => {
			const hit = look.state === 'Hit';
			return {
				id: `enhancement-dial-${kind}-${look.state.toLowerCase()}`,
				label: look.state,
				kind: 'container',
				x: 0,
				y: 0,
				...(look.alpha === 1 ? {} : { alpha: look.alpha }),
				valueBindings: [
					...(index > 0
						? [{ target: 'visible' as const, source: stateSource, threshold: index }]
						: []),
					...(index < DIAL_LOOKS.length - 1
						? [
								{
									target: 'visible' as const,
									source: stateSource,
									threshold: index + 1,
									below: true,
								},
							]
						: []),
				],
				children: [
					{
						id: `enhancement-dial-${kind}-${look.state.toLowerCase()}-plate`,
						label: 'Plate',
						kind: 'rect',
						x: 0,
						y: 0,
						anchor: { x: 0.5, y: 0.5 },
						width: size,
						height: size,
						color: look.fill,
						...(look.fillAlpha === 1 ? {} : { fillAlpha: look.fillAlpha }),
						borderRadius: size / 2,
						borderWidth: look.borderWidth,
						borderColor: look.border,
					},
					instance(
						`enhancement-dial-${kind}-${look.state.toLowerCase()}-label`,
						'Label',
						'textBox',
						{ x: 0, y: 0 },
						{
							text: label,
							source: `enhancement.${kind}.label`,
							...codedText(CODED_CELL * (hit ? 0.15 : 0.1), look.text, hit ? 0 : 3),
						},
					),
					...(look.state === 'Miss'
						? [
								instance(
									`enhancement-dial-${kind}-miss-x`,
									'X',
									'textBox',
									{ x: 0, y: 0 },
									{ text: '✕', ...codedText(size * 0.85, 0xff4a4a, 5) },
								),
							]
						: []),
				],
			};
		}),
	};
};

/** The coded pot's bar (`apps/lines` `HoldAndWinPot.svelte`) and the gap to its labels. */
const POT_WIDTH = CODED_CELL * 0.8;
const POT_HEIGHT = CODED_CELL * 0.16;
const POT_LABEL_GAP = POT_HEIGHT * 0.15;

/**
 * A pot label: a text box whose bottom (`above`) or top edge sits `gap` px off the bar, as the
 * coded label's anchor does, in a box as wide as the bar.
 */
const potLabel = (
	id: string,
	label: string,
	source: string,
	sample: string,
	fontSize: number,
	above: boolean,
): LayoutNode => {
	const boxHeight = Math.ceil(fontSize * 1.5);
	const edge = POT_HEIGHT / 2 + POT_LABEL_GAP;
	return instance(
		id,
		label,
		'textBox',
		{ x: 0, y: above ? -edge - boxHeight / 2 : edge + boxHeight / 2 },
		{
			text: sample,
			source,
			...codedText(fontSize, 0xffffff, 4),
			align: 'center',
			verticalAlign: above ? 'bottom' : 'top',
			boxWidth: POT_WIDTH,
			boxHeight,
		},
	);
};

/**
 * One pot, drawn exactly as the coded one: the dark plate ringed in the pot's colour, the level
 * bar growing from its left end (`meter.<id>.share`, shown from the first level), "<ID> level/max"
 * over it and what a full pot activates under it — inside the pot's part, which grows it a step
 * per size stage, pulses it as it fills and is where the specials fly.
 */
const potNode = (
	meter: string,
	index: number,
	spot: Pick<LayoutNode, 'x' | 'y' | 'scale' | 'overrides'>,
): LayoutNode => {
	const colour = potColour(meter, index);
	const share = `meter.${meter}.share`;
	const bar = { anchor: { x: 0.5, y: 0.5 }, width: POT_WIDTH, height: POT_HEIGHT };
	return {
		id: `pot-${meter}`,
		label: `Pot (${meter})`,
		kind: 'container',
		...spot,
		bind: { component: 'PotMeter', props: { meter } },
		children: [
			{
				id: `pot-${meter}-plate`,
				label: 'Plate',
				kind: 'rect',
				x: 0,
				y: 0,
				...bar,
				color: 0x000000,
				fillAlpha: 0.6,
				borderRadius: POT_HEIGHT / 2,
				borderWidth: 3,
				borderColor: colour,
			},
			{
				id: `pot-${meter}-level-bar`,
				label: 'Level bar',
				kind: 'rect',
				x: -POT_WIDTH / 2,
				y: 0,
				...bar,
				anchor: { x: 0, y: 0.5 },
				color: colour,
				borderRadius: POT_HEIGHT / 2,
				valueBindings: [
					{ target: 'width', source: share, inMin: 0, inMax: 1, outMin: 0, outMax: POT_WIDTH },
					{ target: 'visible', source: share, threshold: 0.001 },
				],
			},
			potLabel(
				`pot-${meter}-level`,
				'Level',
				`meter.${meter}.label`,
				`${meter.toUpperCase()} 0/10`,
				CODED_CELL * 0.14,
				true,
			),
			potLabel(
				`pot-${meter}-activates`,
				'Activates',
				`meter.${meter}.activates`,
				'',
				CODED_CELL * 0.1,
				false,
			),
		],
	};
};

/** The coded column letter's look per state (`apps/lines` `HoldAndWinLetter.svelte`). */
const LETTER_LOOKS = [
	{ state: 'Dim', fill: 0x6b6b6b, stroke: 0x000000, alpha: 0.45 },
	{ state: 'Lit', fill: 0xffd24a, stroke: 0x7a3d00, alpha: 1 },
] as const;

/**
 * One column letter, drawn exactly as the coded one: dim grey until its column completes
 * (`letter.<reel>.lit`), then gold, inside the letter's part, which pulses it from 160% as it
 * lights. Its letter is the config's (`letter.<reel>.letter`, empty past the mode's letters).
 */
const letterNode = (reel: number, x: number): LayoutNode => ({
	id: `letter-${reel}`,
	label: `Letter ${reel + 1}`,
	kind: 'container',
	x,
	y: 0,
	bind: { component: 'LetterTilePart', props: { reel, pulseScale: 1.6 } },
	children: LETTER_LOOKS.map((look, lit): LayoutNode => ({
		...instance(
			`letter-${reel}-${look.state.toLowerCase()}`,
			look.state,
			'textBox',
			{ x: 0, y: 0 },
			{
				text: 'GRAND'[reel] ?? '',
				source: `letter.${reel}.letter`,
				fontFamily: BANNER_FONT,
				fontWeight: 'bold',
				fontSize: CODED_CELL * 0.36,
				fill: look.fill,
				strokeColor: look.stroke,
				strokeWidth: 6,
			},
		),
		...(look.alpha === 1 ? {} : { alpha: look.alpha }),
		valueBindings: [
			{ target: 'visible', source: `letter.${reel}.lit`, ...(lit ? {} : { below: true }) },
		],
	})),
});

const tap = (id: string, armAfterSignal?: string): LayoutNode => ({
	id,
	label: 'Tap to continue',
	kind: 'componentInstance',
	componentId: 'tapToContinue',
	x: 0,
	y: 0,
	params: {
		[TAP_TO_CONTINUE_PARAM]: true,
		[TAP_DIM_ALPHA_PARAM]: 0.5,
		...(armAfterSignal ? { [TAP_ARM_AFTER_SIGNAL_PARAM]: armAfterSignal } : {}),
	},
});

const modeScene = (scene: Omit<Scene, 'role' | 'modeId'>): Scene => ({
	...scene,
	role: 'mode',
	modeId: HOLD_AND_WIN_MODE,
});

/**
 * A coin board's base-game screen. It keeps the id `basegame`, because the runtime draws the board
 * (the reels' place) only while that screen is up, but it holds no reels: the reel grid there is
 * only the board's position and cell size, and the coin board draws on it from boot.
 */
const coinBoardBase = (scene: Scene): Scene => ({
	...scene,
	name: 'Base game (coin board)',
	nodes: scene.nodes.map((node) =>
		node.kind === 'reelGrid' ? { ...node, label: 'Board (where the coin board sits)' } : node,
	),
});

/** The skeleton screens the feature replaces. */
const FREE_SPIN_SCENES = new Set(['freeSpinIntro', 'freeSpinCounter', 'freeSpinOutro']);

export function holdAndWinReferenceLayout(
	baseBoard: EngineSkeletonBoard = HOLD_AND_WIN_BOARD,
	{
		maxRows,
		addRowsAt,
		potIds: rawPotIds = POT_METERS,
		jackpotBar,
		coinBoard,
		enhancements,
		collectorRoll,
	}: HoldAndWinTemplateOptions = {},
): LayoutDoc {
	// A doc that repeats a meter id fails validation but still loads; one pot per id keeps node ids
	// unique. A coin board has no pots (Game Config refuses them there).
	const potIds = coinBoard ? [] : [...new Set(rawPotIds)];
	const extraRows = Math.max(0, (maxRows ?? baseBoard.rows) - baseBoard.rows);
	const raw = engineSkeletonLayout({
		gameType: 'holdAndWin',
		projectKey: 'holdAndWin',
		board: baseBoard,
	});
	const skeleton = extraRows
		? reserveExpandingBoard(raw, baseBoard.rows + extraRows, [], addRowsAt)
		: raw;
	const { cellSize } = expandingBoardReserve(
		baseBoard,
		baseBoard.rows + extraRows,
		raw.mainSizesMap,
	);
	/** How far the reserved block's edges sit past the base board's. The same for every `addRowsAt`:
	 *  the reserve's lift centres the grown block on the base board's centre whichever way it opens. */
	const blockGrowth =
		((baseBoard.rows + extraRows) * cellSize - baseBoard.rows * baseBoard.cellSize) / 2;
	/** A piece at least this far above or below the centre sits above or below the board. */
	const baseHalf = (baseBoard.rows * baseBoard.cellSize) / 2;
	/** A piece above the board moves up with the block's top edge, one below with its bottom. */
	const clear = (spot: Spot): Spot =>
		extraRows && Math.abs(spot.dy) >= baseHalf
			? { ...spot, dy: spot.dy + Math.sign(spot.dy) * blockGrowth }
			: spot;
	const placeAround = placeIn(skeleton.mainSizesMap);
	/** How far above the board's centre its top edge sits — every row it can open included. */
	const dialsAbove = ((baseBoard.rows + extraRows) * cellSize) / 2;
	// A collector roll replaces Boost and Multiply, so their dials are not placed.
	const dials = collectorRoll ? DIALS.filter(({ kind }) => !ROLLED_DIALS.includes(kind)) : DIALS;
	/** Where the `index`th dial stands: in a row just above the open board's top. */
	const dialSpot = (index: number) => {
		const spot = { dx: (index - (dials.length - 1) / 2) * 92, dy: -(dialsAbove + 46) };
		return placeAround(spot, spot);
	};
	const place = (wide: Spot, tall: Spot = wide) => placeAround(clear(wide), clear(tall));
	// The intro/outro are `canvas` screens (their tap dim covers the window), so their text is
	// pinned to the window centre rather than placed in the main box.
	const centred = (id: string, label: string, dy: number, params: Record<string, unknown>) =>
		instance(id, label, 'textBox', { screenAnchor: { x: 0.5, y: 0.5 }, x: 0, y: dy }, params);

	/**
	 * A banner screen: always on top (over the coins in flight, as the coded banner is), shown while
	 * its banner is up, and drawn exactly as the coded banner draws it: the plate, the title in gold
	 * and the detail in white under it, both Arial bold with a black outline, at the coded sizes
	 * (fractions of the 120 px cell), popping in from 60% on every banner
	 * (`HOLD_AND_WIN_BANNER_CUE`). The artist swaps the plate for their art.
	 */
	const bannerScene = (banner: BannerScreen): Scene => {
		const cell = HOLD_AND_WIN_BOARD.cellSize;
		// Unrounded, as the coded banner computes them.
		const titleSize = cell * (banner.large ? 0.55 : 0.28);
		const detailSize = cell * (banner.large ? 0.3 : 0.2);
		const titleDy = banner.detail ? -detailSize * 0.6 : 0;
		const plateHeight = banner.detail ? titleSize + detailSize * 1.9 : titleSize * 1.6;
		const text = (fontSize: number, fill: number, strokeWidth: number) => ({
			fontFamily: BANNER_FONT,
			fontWeight: 'bold',
			fontSize,
			fill,
			strokeColor: 0x000000,
			strokeWidth,
		});
		return {
			id: banner.id,
			name: banner.name,
			alwaysOnTop: true,
			visibleSource: HOLD_AND_WIN_BANNER_SHOW_SOURCES[banner.id],
			nodes: [
				{
					id: `${banner.id}-banner`,
					label: 'Banner',
					kind: 'container',
					...place({ dx: 0, dy: 0 }),
					elementFx: [
						{
							id: 'efx1',
							kind: 'popIn',
							trigger: 'cue',
							cue: HOLD_AND_WIN_BANNER_CUE,
							params: BANNER_POP,
						},
					],
					children: [
						{
							id: `${banner.id}-plate`,
							label: 'Plate',
							kind: 'rect',
							x: 0,
							y: 0,
							anchor: { x: 0.5, y: 0.5 },
							width: cell * (banner.large ? 4.2 : 2.2),
							height: plateHeight,
							color: 0x000000,
							fillAlpha: 0.72,
							borderRadius: plateHeight / 4,
							borderWidth: banner.large ? 6 : 3,
							borderColor: BANNER_FILL,
						},
						instance(
							`${banner.id}-title`,
							'Title',
							'textBox',
							{ x: 0, y: titleDy },
							{
								text: banner.title,
								source: 'holdAndWinBanner',
								...text(titleSize, BANNER_FILL, banner.large ? 8 : 5),
							},
						),
						...(banner.detail
							? [
									instance(
										`${banner.id}-detail`,
										'Detail',
										'textBox',
										{ x: 0, y: titleSize * 0.55 },
										{
											text: banner.detail,
											source: 'holdAndWinBannerDetail',
											...text(detailSize, 0xffffff, 5),
										},
									),
								]
							: []),
					],
				},
			],
		};
	};
	// The pot banners only where pots fill.
	const baseBanners = [
		...BASE_BANNERS.filter(({ id }) => !POT_BANNER_SCREENS.includes(id) || potIds.length),
		...(enhancements ? [TOP_UP_BANNER] : []),
	].map(bannerScene);
	const featureBanners = [...FEATURE_BANNERS, ...(enhancements ? ENHANCEMENT_BANNERS : [])].map(
		(banner) => modeScene(bannerScene(banner)),
	);

	const messageHost = instance(
		'message-host',
		'Messages (engine toasts)',
		'infoBar',
		place({ dx: 0, dy: 235 }, { dx: 0, dy: 340 }),
	);

	/** Centred on the board: three pots land at -160 / 0 / +160. */
	const potDx = (index: number) => (index - (potIds.length - 1) / 2) * 160;
	const potsScene: Scene = {
		id: POTS_SCREEN,
		name: 'Pots',
		nodes: potIds.map((meter, index) =>
			potNode(meter, index, place({ dx: potDx(index), dy: -235 }, { dx: potDx(index), dy: -300 })),
		),
	};

	const jackpotBarScene: Scene[] = [
		{
			id: 'jackpotBar',
			name: 'Jackpot bar',
			// The built-in Jackpot Bar drawn as plain nodes: MINI · MINOR · MAJOR · GRAND, each the
			// jackpot's name over its value at the current bet.
			nodes: [
				{
					id: 'jackpot-bar',
					label: 'Jackpot bar',
					kind: 'container',
					...place({ dx: 0, dy: -330 }, { dx: 0, dy: -400, scale: 0.75 }),
					children: JACKPOT_TIERS.map((tier, index) =>
						panelNode(
							`jackpot-bar-${tier}`,
							tier.toUpperCase(),
							'JackpotTilePart',
							{ source: `jackpot.${tier}` },
							tier.toUpperCase(),
							`jackpot.${tier}`,
							'2,000.00 $',
							{ x: (index - (JACKPOT_TIERS.length - 1) / 2) * JACKPOT_TILE_PITCH, y: 0 },
						),
					),
				},
			],
		},
	];

	const featureScenes: Scene[] = [
		...(jackpotBar === false ? [] : jackpotBarScene),
		...(potIds.length ? [potsScene] : []),
		modeScene({
			id: 'respinBackground',
			name: 'Respin background',
			space: 'background',
			nodes: [],
		}),
		coinBoard
			? // The coin board's base game IS this board, so its screen is up in the base game and the
				// feature alike, and the Line Overlay marks the paying lines on it. A coin board never
				// grows (Game Config refuses board expansion there), so it has no locked rows.
				{
					id: 'respinBoard',
					name: 'Coin board',
					nodes: [
						instance('respin-cell-tiles', 'Cell tiles', 'respinCells', place({ dx: 0, dy: 0 })),
						instance('line-overlay', 'Line Overlay', 'lineOverlay', place({ dx: 0, dy: 0 })),
					],
				}
			: modeScene({
					id: 'respinBoard',
					name: 'Respin board',
					// The cell tiles draw at the board's own seats, so the instance's spot is only where the
					// editor shows its handle; with no tile image it draws nothing.
					nodes: [
						instance(
							'respin-cell-tiles',
							'Respin cell tiles',
							'respinCells',
							place({ dx: 0, dy: 0 }),
						),
					],
				}),
		...(coinBoard
			? [
					// The coin board's stamps: what its cells no paying line crosses draw (an Inactive
					// Cell, the Game Config's colour) and the ×N a `perLine` tally puts on each coin (a
					// Line Multiple). Like the cell tiles, their spot is only where the editor shows
					// the handle.
					{
						id: 'inactiveCells',
						name: 'Inactive cells',
						nodes: [
							instance(
								'inactive-cells',
								'Inactive cells',
								'inactiveCells',
								place({ dx: 0, dy: 0 }),
								{ component: 'inactiveCell' },
							),
						],
					},
					{
						id: 'lineMultiples',
						name: 'Line multiples',
						nodes: [
							instance(
								'line-multiples',
								'Line multiples',
								'lineMultiples',
								place({ dx: 0, dy: 0 }),
								{ component: 'lineMultiple' },
							),
						],
					},
				]
			: [
					modeScene({
						id: 'lockedRows',
						name: 'Locked rows',
						// An expanding board's locked cells, each drawn as a Locked Cell (draws nothing on a
						// board that never grows). Its handle sits over the reserved rows, on the side of
						// the base grid they open on.
						nodes: [
							instance(
								'locked-rows',
								'Locked rows',
								'lockedRow',
								placeAround({
									dx: 0,
									dy: ((addRowsAt === 'above' ? -1 : 1) * (baseBoard.rows * cellSize)) / 2,
								}),
								{ lockedComponent: 'lockedCell' },
							),
						],
					}),
				]),
		modeScene({
			id: 'respinCounter',
			name: 'Respin counter',
			nodes: [respinCounterNode(place({ dx: -470, dy: -40 }, { dx: -170, dy: -225, scale: 0.8 }))],
		}),
		modeScene({
			id: 'flightLabels',
			name: 'Flight labels',
			// The "+N" an add-respins special flies into the counter, drawn as a Flight Label on each
			// flight's head; the handle sits on the board.
			nodes: [
				instance('flight-labels', 'Flight labels', 'flightLabels', place({ dx: 0, dy: 0 }), {
					component: 'flightLabel',
				}),
			],
		}),
		...(collectorRoll
			? [
					modeScene({
						id: 'collectorRoll',
						name: 'Collector roll',
						// The text reel a collector roll spins over each held collector, drawn in this
						// Collector Roll's look at every rolling collector's seat; the handle sits on the
						// board.
						nodes: [
							instance(
								'collector-roll',
								'Collector roll',
								'collectorRoll',
								place({ dx: 0, dy: 0 }),
								{},
							),
						],
					}),
				]
			: []),
		...(enhancements
			? [
					{
						id: 'enhancements',
						name: 'Enhancements',
						// A base screen: the dials stand above the board from the first spin, unlit until a
						// feature draws them (the partner's game), drawn as the coded dials (`dialNode`). The
						// dials sit in a row just above the open board's top, the collectors' total under
						// the counter, shown only while the respin board is up.
						nodes: [
							...dials.map(({ kind, label }, index) => dialNode(kind, label, dialSpot(index))),
							{
								...instance(
									'collectors-total',
									'Collectors total',
									'textBox',
									place({ dx: -470, dy: 110 }, { dx: 0, dy: 330 }),
									{ text: '', source: 'collectorsTotal', fontSize: 30, fill: HEADLINE_FILL },
								),
								valueBindings: [{ target: 'visible', source: 'cellsTotal' }],
							},
						],
					} satisfies Scene,
				]
			: []),
		...(enhancements && !collectorRoll
			? [
					modeScene({
						id: 'dialRoll',
						name: 'Dial roll',
						// The strip the Boost and Multiply dials roll every respin: one Dial Roll for each,
						// placed `here`, so each draws its own strip in its own box, over its dial — this
						// screen comes after Enhancements, so it draws over the dials. Moved into a dial's art
						// (or any group that moves), a roll moves with it.
						nodes: dials.flatMap(({ kind, label }, index) =>
							isDialRollKind(kind)
								? [
										instance(`dial-roll-${kind}`, `${label} roll`, 'dialRoll', dialSpot(index), {
											place: 'here',
											dials: kind,
										}),
									]
								: [],
						),
					}),
				]
			: []),
		modeScene({
			id: 'totalWinBar',
			name: 'Total win bar',
			// The built-in Total Win Bar drawn as plain nodes: "TOTAL WIN" over the feature's total,
			// shown for the whole feature, as the built-in's `visibleSource` shows it.
			visibleSource: 'respinCounterShow',
			nodes: [
				panelNode(
					'total-win-bar',
					'Total win bar',
					'TotalWinBarPart',
					{},
					'TOTAL WIN',
					'featureTotal',
					'12.50 $',
					place({ dx: 490, dy: 0 }, { dx: 0, dy: 250, scale: 0.85 }),
				),
			],
		}),
		modeScene({
			id: 'letters',
			name: 'Letters',
			nodes: [
				{
					id: 'letters-strip',
					label: 'Letters',
					kind: 'container',
					...place({ dx: 0, dy: -235 }, { dx: 0, dy: -300 }),
					bind: { component: 'LettersStrip', props: {} },
					children: Array.from({ length: baseBoard.reels }, (_, reel) =>
						letterNode(reel, (reel - (baseBoard.reels - 1) / 2) * cellSize),
					),
				},
			],
		}),
	];

	const beatScenes: Scene[] = [
		bannerScene(LUCKY_SPIN_BANNER),
		...baseBanners,
		modeScene({
			id: 'wheel',
			name: 'Wheel',
			nodes: [
				instance(
					'wheel',
					'Wheel',
					'prizeWheel',
					place({ dx: 0, dy: 0 }, { dx: 0, dy: 0, scale: 0.9 }),
				),
			],
		}),
		modeScene({
			id: 'featureIntro',
			name: 'Feature intro',
			space: 'canvas',
			scaleWithWindow: true,
			alwaysOnTop: true,
			nodes: [
				tap('feature-intro-tap'),
				centred('feature-intro-title', 'Title', -60, HEADLINE('HOLD AND WIN')),
				centred('feature-intro-respins', 'Respins', 40, {
					text: '3',
					source: 'respinsLeft',
					fontSize: 56,
				}),
				centred('feature-intro-modifiers', 'Active modifiers', 110, {
					text: '',
					source: 'activeModifiers',
					fontSize: 28,
				}),
			],
		}),
		modeScene(bannerScene(FEATURE_INTRO_BANNER)),
		modeScene(bannerScene(JACKPOT_WIN_BANNER)),
		...featureBanners,
		modeScene({
			id: 'featureOutro',
			name: 'Feature outro',
			space: 'canvas',
			scaleWithWindow: true,
			alwaysOnTop: true,
			nodes: [
				tap('feature-outro-tap'),
				centred('feature-outro-title', 'Title', -60, HEADLINE('TOTAL WIN')),
				centred('feature-outro-total', 'Total', 40, {
					text: '',
					source: 'featureTotal',
					fontSize: 64,
				}),
			],
		}),
		modeScene(bannerScene(FEATURE_OUTRO_BANNER)),
	];

	const scenes: Scene[] = [];
	for (const scene of skeleton.scenes) {
		if (FREE_SPIN_SCENES.has(scene.id)) continue;
		if (scene.id === 'basegame') {
			const base = coinBoard ? coinBoardBase(scene) : scene;
			scenes.push({ ...base, nodes: [...base.nodes, messageHost] }, ...featureScenes);
		} else if (scene.id === 'basegameOverlays') {
			scenes.push(scene, ...beatScenes);
		} else if ((coinBoard || enhancements) && scene.id === 'hudBar') {
			scenes.push(
				enhancements ? { ...scene, nodes: [...scene.nodes, anteSwitchNode()] } : scene,
				...(coinBoard ? [linesSelectorScene(scene)] : []),
			);
		} else {
			scenes.push(scene);
		}
	}
	return { ...skeleton, scenes };
}
