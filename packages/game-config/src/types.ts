/**
 * Invisible Game Config — the per-project GAME MATH CONTRACT (design doc
 * `invisible-game-config.md`).
 *
 * This is the frontend's view of the math, NOT the math itself: the RGS remains the authority on
 * outcomes; this doc tells the client what to draw and what to expect. It exists because every
 * online project currently shares the ONE `apps/lines/src/game/config.ts` compiled into the shared
 * `_runtime/lines` bundle — same symbol dictionary, same 20 paylines, same strips for everyone.
 *
 * The shape mirrors the Invisible Engine config the math team already produces, **byte-compatible on
 * purpose**: `special_properties` and `max_win` are snake_case because that is how a real config
 * arrives, and paste-in from the math team is a first-class flow. Do not "tidy" the wire names.
 *
 * Dependency-free (no Zod, no Svelte, no Pixi) so it is Node-resolvable and the contract is
 * fixture-verifiable offline — same rule as `engine-flipbook`. The Zod validator lives in the
 * launcher (`gameConfigStorage.ts`); the TYPE lives here because the game and the tool must agree.
 */

import type { PartnerPaytable } from './serverPaytable';
import type { HoldAndWin } from './holdAndWin';
import type { PotsOverlay } from './potsOverlay';
import type { CoinOverlay } from './coinOverlay';
import type { CoinBoard } from './coinBoard';
import type { GameSounds } from './sounds';
import type { GameModeDecl } from './modes';
import type { BonusImport } from './bonusImports';
import type { CardBlock } from './cardGame';
import type { PackBlock } from './packGame';
import type { ArcadeBlock, Match3Block } from './family';
import type { GameInfoConfig } from './gameInfo';

export const GAME_CONFIG_DOC_VERSION = 1;

/**
 * One paytable row: occurrence-count → payout multiplier, e.g. `{ '5': 20 }`.
 *
 * A LIST of single-entry objects rather than one `{ '5': 20, '4': 10 }` map, because that is the
 * math export shape. Multi-key objects are tolerated on read (see `normalizeSymbol`) so a
 * hand-written or tool-emitted config is not rejected for being tidier than the export.
 */
export type PaytableRow = Record<string, number>;

/**
 * A symbol's entry in the DICTIONARY. Both fields are optional: a purely decorative symbol may have
 * neither.
 *
 * A `scatter` symbol's `paytable` is its SCATTER pay — × total bet, anywhere on the board — not a
 * line row; with none authored it pays `DEFAULT_SCATTER_PAYTABLE` (see `shownPaytable`).
 *
 * Dictionary membership does NOT mean the game deals the symbol — that is what the strips say.
 * See {@link symbolsInPlay}.
 */
export type GameConfigSymbol = {
	paytable?: PaytableRow[];
	special_properties?: string[];
};

/** One cell of a cosmetic reel strip. An object (not a bare string) to match the engine shape. */
export type ReelStripCell = { name: string };

/** One reel's strip, top to bottom. */
export type ReelStrip = ReelStripCell[];

/**
 * Cosmetic strips keyed by GAME TYPE (`basegame` / `freegame` / whatever a game declares), each
 * holding one strip per reel. These are the blur filler the spinning reel cycles through — not the
 * real weighted strips, which the math team owns and which never reach the client.
 *
 * They are nevertheless the only client-side statement of the **in-play symbol set**, which is why
 * they are the gate every "does this game have symbol X?" question must ask.
 */
export type PaddingReels = Record<string, ReelStrip[]>;

/** One entry of the bet selector / buy-bonus menu. `max_win` is snake_case per the math export. */
export type BetMode = {
	cost: number;
	feature: boolean;
	buyBonus: boolean;
	rtp: number;
	max_win: number;
};

/**
 * How a bet mode presents in the menu:
 * - `base` — the default stake; no card, it's just the game.
 * - `ante` — a persistent boost the player toggles on and leaves on (the upstream SDK calls it "activate").
 * - `buy` — a one-shot purchase of the feature.
 *
 * `ante` is EXPLICIT-only: the two math booleans (`feature`/`buyBonus`) cannot express it (the base
 * mode itself is `feature: true`), so an ante mode has to be marked here. `base`/`buy` are derived
 * from `buyBonus` when unset — see `resolveBetModes`.
 */
export type BetModeKind = 'base' | 'ante' | 'buy';

/**
 * The player-facing copy for a bet mode. Every field is a **source string in the base language** —
 * the runtime renders it through the i18n resolver, whose key IS the source text, so these strings
 * localize exactly like scene text does. Sparse: an unauthored field falls back to a derived default
 * (see `resolveBetModes`), so a config need only override what it wants to change.
 */
export type BetModeText = {
	title?: string;
	description?: string;
	button?: string;
	dialog?: string;
	/** The label the bet readout shows while this mode is the active stake (an ante's persistent
	 *  badge, e.g. "DOUBLE CHANCE"). Unset ⇒ the HUD falls back to the generic "BET". */
	betAmountLabel?: string;
};

/**
 * The PRESENTATION of a bet mode — kind, menu order, and copy. An INVISIBLE-ENGINE extension, NOT
 * part of the math export (which owns only the math half, {@link BetMode}); a paste-in config
 * simply omits it, exactly like {@link GameConfigDoc.paylineColors}. Kept OUT of `betModes` so those
 * entries round-trip a math export byte-for-byte.
 */
export type BetModePresentation = {
	kind?: BetModeKind;
	/** Menu order, ascending. Ties (and unset) fall back to the order the mode appears in `betModes`. */
	order?: number;
	text?: BetModeText;
	art?: BetModeArt;
	/**
	 * The CARD component this mode renders in the buy-feature menu — a {@link ComponentDef} id (the
	 * same id space the Scene Editor / `componentInstance` nodes use). Lets each bet mode present with
	 * its OWN authored card instead of the one shared `featureCard`. Absent ⇒ the mode falls back to
	 * the repeater node's default `featureCard`, byte-identical to before (parity).
	 *
	 * BAKE/SHIP: a card assigned here is discovered at RUNTIME, so `collectComponentIds` (which walks
	 * the scene doc statically) can't see it — the bake collector reads THIS field separately and
	 * folds the named def into the export→bake→pull set, exactly as scene component ids travel. A
	 * `card` naming a non-existent component is skipped safely (⇒ the default `featureCard`).
	 */
	card?: string;
	/**
	 * Per-mode overrides for the card component's params — a generic map from a card-component param
	 * KEY (e.g. `panelImage` / `iconFrameImage` / `buttonImage` / `spineKey` / `panelTint`) to the
	 * value this mode's card renders with. Fed through the repeater into the card instance, so ONE
	 * shared `featureCard` (or the mode's assigned {@link card}) renders visually-distinct cards per
	 * bet mode WITHOUT a separate component per card. Any param the card DECLARES may be overridden
	 * (chrome OR content); a param absent from the map keeps the component's authored default (parity).
	 *
	 * BAKE/SHIP: a value may be an editor-art frame or rig bundle key (a different panel/icon/rig
	 * per card). Those keys are chosen at RUNTIME, so the static scene/def walk can't see them — the
	 * bake collector reads THIS field (`betModeCardParamRefs`) and folds each referenced art/rig key
	 * into the export→bake→pull set, exactly as the mode `icon` art travels. Absent ⇒ parity.
	 */
	cardParams?: Record<string, string | number | boolean>;
	/**
	 * An ANTE shown as the HUD's on/off switch (the `ante` button action) instead of as a card in the
	 * buy menu. Only meaningful on an `ante` mode; absent ⇒ the ante is a buy-menu card, as before.
	 */
	toggle?: boolean;
	/**
	 * The symbols the SPINNING filler reels show while this mode is the stake — e.g. an ante whose
	 * reels deal only coins, collectors and blanks. Presentation only: the base strips are filtered
	 * to these symbols for the roll, and the dealt board still comes from the server. Absent ⇒ the
	 * base strips, as before.
	 */
	fillerSymbols?: string[];
	/**
	 * The operator may switch this ante or buy off, and the server then refuses its bet. Set ⇒ such a
	 * refusal drops the option for the session with a message instead of the error modal. Absent ⇒
	 * a refusal is an error, as before.
	 */
	refusable?: boolean;
};

/**
 * A bet mode's ART, by editor-art asset KEY (Invisible Game Config Phase 7 — bet-mode assets).
 * Each field holds an EXISTING editor-art key (the same key space the Scene Editor / component art
 * uses), NOT a literal URL: the runtime resolves it to the already-baked texture, so the art rides
 * the live-asset chain (export → deploy → bake → pull → register) for free. Absent ⇒ no art (the
 * menu falls back to text). Kept separate from `text` so a copy-only edit never touches art.
 */
export type BetModeArt = {
	/** The mode's menu/selector icon. */
	icon?: string;
	/** The buy/confirm dialog's hero image. */
	dialogImage?: string;
	/** The volatility indicator art. */
	volatility?: string;
};

/** Presentation overrides keyed by the SAME mode key as {@link GameConfigDoc.betModes}. */
export type BetModePresentationMap = Record<string, BetModePresentation>;

/**
 * A bet mode folded into what the menu needs: the math from {@link BetMode} + the presentation from
 * {@link BetModePresentation}, with every default already resolved. The ONE shape the runtime maps
 * into its `BetModeMeta` — see `resolveBetModes`. Text fields are still SOURCE strings (the runtime
 * translates them at render).
 */
export type ResolvedBetMode = {
	mode: string;
	kind: BetModeKind;
	/** What the bet selector multiplies the base bet by — the config's `cost`. */
	costMultiplier: number;
	maxWin: number;
	rtp: number;
	order: number;
	title: string;
	description: string;
	button: string;
	dialog: string;
	/** The HUD bet-readout label. Empty when unauthored, so the HUD keeps its generic "BET". */
	betAmountLabel: string;
	/** Editor-art asset keys for the mode's art, RESOLVED — empty strings when unauthored, so a
	 *  consumer renders nothing rather than a broken texture. The runtime maps these into
	 *  `BetModeData.assets` and resolves each key to its baked texture. */
	art: { icon: string; dialogImage: string; volatility: string };
	/** The card ComponentDef id this mode renders in the buy-feature menu — see
	 *  {@link BetModePresentation.card}. Empty string when unauthored, so the repeater item omits its
	 *  per-item `componentId` and falls back to the node's default `featureCard` (parity). */
	card: string;
	/** Per-mode overrides for the card component's params — see {@link BetModePresentation.cardParams}.
	 *  `{}` when unauthored, so the repeater item threads no overrides and every card param keeps the
	 *  component's authored default (parity). */
	cardParams: Record<string, string | number | boolean>;
	/** An ante shown as the HUD switch, not a buy card — see {@link BetModePresentation.toggle}. */
	toggle: boolean;
	/** The filler reels' symbols while this mode is the stake — see
	 *  {@link BetModePresentation.fillerSymbols}. `[]` when unauthored (the base strips). */
	fillerSymbols: string[];
	/** A refusal of this option is a message, not an error — see {@link BetModePresentation.refusable}. */
	refusable: boolean;
};

/**
 * A payline as ROW INDICES, one per reel: `[0, 1, 2, 1, 0]` on a 5-reel game. Keyed by line id
 * (a stringified number in every config seen so far, but treated as an opaque string here).
 */
export type Paylines = Record<string, number[]>;

/**
 * HOW a win is decided — the field that turns "game type" from an editor hint into something the
 * config actually states. Phase C of `docs/design/game-type-templates.md`.
 *
 * DELIBERATELY SPARSE, and the `lines` arm deliberately carries no payline data. The doc's existing
 * top-level `paylines`/`paylineColors` stay the storage for a lines game, so:
 *   - every config authored before this field existed normalizes byte-identically (absent ⇒ lines),
 *   - no migration rewrites a single stored doc, and
 *   - {@link resolveWinModel} is the ONE place the "absent means lines" default is spelled out.
 *
 * This diverges from the design doc's first sketch, which had the `lines` arm own `paylines`.
 * Moving them would have been a real migration of every authored doc in R2 for no gain.
 */
export type WinModel =
	| { type: 'lines' }
	| {
			type: 'ways';
			/** `ltr` pays left-to-right only; `both` also pays right-to-left. */
			direction: 'ltr' | 'both';
			/** Fewest adjacent reels that pay. */
			minKind: number;
	  }
	| {
			type: 'cluster';
			/** Fewest connected cells that form a paying cluster. */
			minCluster: number;
			adjacency: 'orthogonal' | 'diagonal';
	  }
	| {
			type: 'scatter';
			/** Fewest matching symbols anywhere on the board that pay. */
			minCount: number;
	  }
	| {
			/**
			 * A match-3 board (`docs/design/game-families.md` §2.1): no paylines, a win priced on the
			 * whole bet like `cluster`. NEVER STORED — `resolveWinModel` builds it from the doc's
			 * `match3` block, which is the one home of `minRun`.
			 */
			type: 'match3';
			/** Fewest gems in a row or column that match. */
			minRun: number;
	  };

/**
 * HOW THE BOARD PRESENTS A ROUND — the "Reel behaviour" contract
 * (`docs/design/perspective-board-mode.md` §"The mode switch").
 *
 * This lives in the game config, NOT on the Scene Editor's `reelGrid` node, and the distinction is
 * the point: the Scene Editor authors WHERE the board sits and what it looks like PER RATIO, while
 * whether a round rolls or swaps is a property of the GAME — one answer for every layout, every
 * scene and every screen it is drawn on. Authoring it beside the vanishing point invited a portrait
 * board that rolls and a landscape one that swaps, which is not a configuration anybody wants and
 * not a bug anybody would find.
 *
 * Every field is OPTIONAL and every default is the behaviour that shipped before this existed — the
 * reels roll, the drop-in style, no clear — so a config that omits the block (which is every config
 * authored to date) is byte-identical. Read it
 * through `resolveReelBehaviour` rather than touching the fields, for the same reason
 * `resolveCascade` and `resolveWinModel` exist: otherwise the defaults get re-implemented per call
 * site and eventually mis-implemented at one of them.
 */
export type ReelBehaviour = {
	/**
	 * Replace symbols IN PLACE — the opening board of a round DROPS IN and cascades instead of the
	 * reels rolling. Absent ⇒ `false` ⇒ the reels roll exactly as they always have.
	 *
	 * With this on, the reel-shaped behaviours stand down because there is no roll for them to
	 * describe: reel anticipation (and its camera), sequential reel stop, and stacked pictures.
	 */
	swapInPlace?: boolean;
	/**
	 * HOW a swap-in-place board presents the new board. Absent ⇒ `'dropIn'`.
	 *
	 * A SIBLING of {@link swapInPlace} rather than a widening of it, and it stays one here: the mode
	 * is a boolean already sitting in authored docs, so a union would either break those docs or make
	 * "is the mode on" three comparisons instead of one. It also states the dependency honestly — a
	 * style with no `swapInPlace` beside it is INERT, because the mode switch is the only thing that
	 * routes a reveal to a swap presentation at all.
	 *
	 * - `'dropIn'` — the whole new board falls in together (the shipped drop-in).
	 * - `'columnCascade'` — the resting board DRAINS column by column, left to right, and each column
	 *   refills from the top as it empties. {@link columnStaggerMs} sets the spacing.
	 * - `'emerge'` — the new symbols do not TRAVEL at all. Each one appears on its own seat and plays
	 *   its authored `intro` state there. The other two styles both answer "where does the board come
	 *   from"; this one answers "nowhere — it surfaces in place", which is the picture a game whose
	 *   symbols rise out of water (or fade up, or grow) needs, and which no amount of shortening a
	 *   fall produces. {@link columnStaggerMs} sweeps it column by column.
	 */
	swapStyle?: SwapStyle;
	/**
	 * Milliseconds between one column STARTING its swap and the next one starting, under
	 * `swapStyle: 'columnCascade'` and `swapStyle: 'emerge'`. Absent ⇒ the presentation's own default
	 * (140 ms, which sits beside the reel spin's 145 ms per-reel stagger so the sweep reads at a
	 * familiar speed).
	 *
	 * ONE knob serves both styles rather than each growing its own, because it is the same authored
	 * fact — how far apart the columns start — and the two presentations differ in what a column DOES
	 * on its beat, not in how the beats are spaced.
	 *
	 * The DEFAULT differs between them, though, because their defining picture does. A cascade is
	 * sequential by nature, so absent means the 140 ms sweep. An emerge is not: "the symbols appear
	 * in place" is the whole style, and a sweep is a flourish on top of it — so absent means `0`,
	 * every column at once, and an author who wants the wave asks for it.
	 *
	 * ONE knob covers both readings of "the columns fall at different times", which is why there is no
	 * second switch beside it: a column takes at minimum its drain plus its slide, so a stagger SHORTER
	 * than that overlaps the columns into a wave, and one LONGER than a whole column makes them
	 * strictly sequential — column 2 only starts once column 1 has finished. `0` is a legal authored
	 * value (every column at once, no sweep) and is therefore NOT the same as absent. Negative or
	 * non-finite ⇒ absent. Ignored entirely by `'dropIn'`, which lands the whole board in one
	 * movement and so has no per-column beat to space.
	 */
	columnStaggerMs?: number;
	/**
	 * CLEAR the outgoing symbols instead of just replacing them: they play their authored `explosion`
	 * state and leave, and only then do their replacements fall in. Absent ⇒ `false` ⇒ the outgoing
	 * symbols are simply gone when the new ones arrive.
	 *
	 * WHAT IT MEANS DEPENDS ON THE STYLE, because "the thing being replaced" does:
	 * - `'dropIn'` — the whole board clears at once, ahead of the single fall.
	 * - `'columnCascade'` — each column clears ON ITS OWN BEAT, in place of that column's DRAIN. The
	 *   column pops away rather than sliding out of the bottom of the window; the sweep, the stagger
	 *   and the refill are otherwise identical.
	 *
	 * It is NOT redundant with the cascade's drain, which is the mistake the first cut of this field
	 * made by gating it to `'dropIn'`. A drain and a clear are two different PICTURES of the same
	 * beat — one slides the column out, the other pops it in place — and which one a game wants is
	 * exactly the kind of thing this block exists to let a project choose.
	 *
	 * Only meaningful with {@link swapInPlace}: a rolling round replaces nothing, it re-spins.
	 * `resolveReelBehaviour` enforces that so the dependency is stated in ONE place; the STORED value
	 * is left alone, so toggling the mode off and back does not lose the setting.
	 */
	clearBoard?: boolean;
};

/**
 * The FREE-SPINS feature — whether the game has it and what triggers it. An INVISIBLE-ENGINE
 * extension, not part of the math export.
 *
 * The RGS decides when free spins happen, so this states the rule the CLIENT and OUR mock follow;
 * a partner server keeps its own. Departure-only like {@link GameConfigDoc.cascade}: every field is
 * optional, absent ⇒ free spins on, triggered by 3 or more of the in-play scatter anywhere on the
 * board — which is every config authored before this block existed. Read it through
 * `resolveFreeSpins` rather than directly, so the defaults live in one place.
 */
export type FreeSpinsConfig = {
	/** `false` ⇒ this game has no free spins. Absent ⇒ on. Only `false` is stored. */
	enabled?: false;
	/** The config symbol id whose count triggers (and retriggers) the feature. Absent ⇒ the in-play
	 *  scatter symbol. Kept while `enabled` is `false`, so switching off and on loses nothing. */
	triggerSymbol?: string;
	/** Fewest trigger symbols anywhere on the board that award free spins. Absent ⇒ 3. */
	triggerCount?: number;
	/** `true` ⇒ every award row (both tables) gives a uniform random whole number between its
	 *  `spins` and `maxSpins`. Absent ⇒ each row gives exactly `spins`. Only `true` is stored. */
	randomAwards?: true;
	/** Spins awarded on entering the feature, per trigger count. Absent ⇒ 10 for any count. */
	awards?: FreeSpinsAward[];
	/** Spins ADDED on a retrigger during free spins, per trigger count. Absent ⇒ 5 for any count. */
	retriggerAwards?: FreeSpinsAward[];
	/**
	 * The Book-of EXPANDING SPECIAL (`docs/design/book-feature.md` §3.1): when free spins start, one
	 * paying symbol is drawn, and on each free spin it expands over every reel it covers once it
	 * covers enough of them. Present (even `{}`) ⇒ on; absent ⇒ no special. Kept while `enabled` is
	 * false, like the trigger fields. Read it through `resolveExpandingSymbol`.
	 */
	expandingSymbol?: ExpandingSymbolConfig;
};

/** The expanding special's draw and threshold — see {@link FreeSpinsConfig.expandingSymbol}. */
export type ExpandingSymbolConfig = {
	/** Draw weight per symbol id. Absent ⇒ every eligible in-play symbol, equally; present ⇒ only
	 *  the symbols it names. */
	weights?: Record<string, number>;
	/** Fewest reels the special must cover to expand (and pay), per symbol. Absent ⇒ 3. */
	minReels?: Record<string, number>;
};

/**
 * One row of a free-spins award table. Rows are read by trigger COUNT: a row awards for its own
 * count and every count above it, up to the next row's.
 */
export type FreeSpinsAward = {
	/** Fewest trigger symbols this row applies to. */
	count: number;
	/** Spins awarded. With random awards on, the LOW end of the range. */
	spins: number;
	/** With random awards on, the HIGH end (inclusive). Absent ⇒ `spins`. Kept while random awards
	 *  are off, so switching them back on restores the range. */
	maxSpins?: number;
};

/**
 * Wilds that fill their whole reel when they land, before any win is counted (the reference game's
 * fairy). Its presence is the feature.
 */
export type ExpandingWildsConfig = {
	/** The wilds that expand, by dictionary name. Each must be a dealt, non-scatter wild. */
	symbols: string[];
	/**
	 * When the CLIENT draws an expansion. The server always expands before the count; this only
	 * decides the picture. `onWin` (absent, the reference game): only when a paying line of the spin
	 * crosses the reel — otherwise the reel keeps its landed cells on screen, which no win line
	 * needs. `always`: every time.
	 */
	show?: ExpandingWildsShow;
};

/** Every {@link ExpandingWildsConfig.show}, the default first. */
export const EXPANDING_WILDS_SHOW = ['onWin', 'always'] as const;
export type ExpandingWildsShow = (typeof EXPANDING_WILDS_SHOW)[number];

/** Every {@link GrowingWildConfig.pattern}, the default first. */
export const GROWING_WILD_PATTERNS = ['plus', 'vertical', 'horizontal', 'all8'] as const;
export type GrowingWildPattern = (typeof GROWING_WILD_PATTERNS)[number];

/**
 * A wild that copies itself onto the cells around it when it lands, after the expanding wilds and
 * before any win is counted (the reference game's clover). Its presence is the feature.
 */
export type GrowingWildConfig = {
	/** The wild that grows, by dictionary name. It must be a dealt, non-scatter wild. */
	symbol: string;
	/** 0-based reels it may land on in the base game. Absent ⇒ the centre reel. */
	reels?: number[];
	/** 0-based reels it may land on in free spins. Absent ⇒ the same as {@link reels}. */
	freeSpinReels?: number[];
	/** Which neighbours it copies onto. Absent ⇒ `plus` (up, down, left, right). */
	pattern?: GrowingWildPattern;
};

/** Every {@link ReelBehaviour.swapStyle} literal, for validation + the tool's picker. */
export const SWAP_STYLES = ['dropIn', 'columnCascade', 'emerge'] as const;

/** The styles whose columns arrive on their OWN beat, and which therefore spend
 *  {@link ReelBehaviour.columnStaggerMs}. `'dropIn'` is the one that does not — it lands the whole
 *  board in a single movement. Named once here so the validator, the authoring tool and the
 *  presentation cannot disagree about which styles the knob is live for. */
export const COLUMN_STAGGERED_SWAP_STYLES = ['columnCascade', 'emerge'] as const;

export type SwapStyle = (typeof SWAP_STYLES)[number];

/** Every `WinModel` discriminant, for validation. The slot picker offers the first four; `match3`
 *  is a match-3 doc's alone. */
export const WIN_MODEL_TYPES = ['lines', 'ways', 'cluster', 'scatter', 'match3'] as const;

export type WinModelType = (typeof WIN_MODEL_TYPES)[number];

/** A win tier's celebration bracket. `big` tiers get the full-screen big-win presentation (a rig
 *  + count-up); `small`/`medium` present as a plain number. Mirrors the coded `winLevelMap` `type`. */
export type WinTierType = 'small' | 'medium' | 'big';

/** The rig animation names a big-win tier plays: intro (once) → idle (loops during the count-up) →
 *  outro (once). Every field required — a half-authored animation set has no meaning. */
export type WinTierAnimation = {
	intro: string;
	idle: string;
	outro: string;
};

/** A tier's optional sounds. `sfx` is a one-shot cue, `bgm` the music bed while the tier presents. */
export type WinTierSound = {
	sfx?: string;
	bgm?: string;
};

/**
 * One AUTHORED win tier — the config's replacement for one row of the coded `winLevelMap` table.
 * The owner decides how many tiers exist, names them, and sets each tier's amount `threshold`
 * (win-as-bet-multiplier). The tiers are an ORDERED list (ascending thresholds); the tier's
 * 1-based position in that list is its `level`, the number the facade emits and the engine looks up.
 *
 * `animation` / `spineKey` / `sound` / `durationMs` are optional — a `small`/`medium` tier usually
 * omits `animation` (plain-number presentation), a `big` tier carries it. `spineKey` lets a tier
 * point at its own rig bundle (default: the component's `bigwin`).
 */
export type WinLevelTier = {
	/** Stable id, matched by `escalateFrom` and by the coded alias-lookup path. */
	alias: string;
	/** Player-facing caption for this tier (e.g. "BIG WIN"). Defaults to `alias` when unset. */
	name: string;
	/** Win as a multiple of the total bet at/above which this tier applies. Ascending across the list. */
	threshold: number;
	type: WinTierType;
	animation?: WinTierAnimation;
	/** Rig bundle key for this tier's art. Absent ⇒ the big-win component's default bundle. */
	spineKey?: string;
	sound?: WinTierSound;
	/** How long the presentation (and its count-up) holds, in milliseconds. */
	durationMs?: number;
};

/** A win tier with its resolved 1-based `level` — the shape the runtime and the tool consume. */
export type ResolvedWinTier = WinLevelTier & { level: number };

/**
 * Where a SHORT column sits inside the board's bounding box on a stepped grid — `center` (the
 * default, and what a 3/4/5/4/3 diamond wants), `top`, or `bottom` (a ground-anchored pyramid).
 * One fact about the whole board, so it is authored once at the top level rather than per reel.
 */
export type GridAlign = 'center' | 'top' | 'bottom';

/** Where every amount in the game prints its currency symbol: after it, before it, or nowhere. */
export type CurrencyPosition = 'right' | 'left' | 'hidden';

/**
 * The whole authored config. **DENSE, not sparse** — unlike Win Text or the Symbols SM, a project
 * either has a complete config or has none at all and falls through to the compiled template. A
 * half-merged config is a config with a missing symbol dictionary, so there is no partial doc type.
 */
export type GameConfigDoc = {
	version: typeof GAME_CONFIG_DOC_VERSION;
	/**
	 * OPTIONAL game family (`docs/design/game-families.md` §2.1). An INVISIBLE-ENGINE extension;
	 * absent ⇒ a slot, which is every config authored before Phase 10. Read it through
	 * `resolveFamily` rather than directly, so the default lives in one place.
	 */
	family?: 'match3' | 'arcade' | 'card' | 'pack';
	/**
	 * OPTIONAL: who decides a round. Absent ⇒ the RGS; `rules` is a free-play game whose own rules
	 * decide, with no wallet (§2.3). Only a non-slot family stores it. Read it through
	 * `resolveOutcome`.
	 */
	outcome?: 'rules';
	/** OPTIONAL: where money prints its currency symbol. Absent ⇒ `right`, which is never stored.
	 *  Read it through `resolveCurrencyPosition`. */
	currencyPosition?: Exclude<CurrencyPosition, 'right'>;
	/** OPTIONAL match-3 rules (see {@link Match3Block}); kept only beside `family: 'match3'`. */
	match3?: Match3Block;
	/** OPTIONAL arcade play field and bodies (see {@link ArcadeBlock}); kept only beside
	 *  `family: 'arcade'`. */
	arcade?: ArcadeBlock;
	/** OPTIONAL card game rules, cards and decks (see {@link CardBlock}); kept only beside
	 *  `family: 'card'` (`docs/design/card-games.md` §9.1). */
	card?: CardBlock;
	/** OPTIONAL pack game shelf and look (see {@link PackBlock}); kept only beside `family: 'pack'`
	 *  (`docs/design/pack-template.md` §2). */
	pack?: PackBlock;
	providerName: string;
	gameName: string;
	gameID: string;
	rtp: number;
	numReels: number;
	/** Visible rows per reel — one entry per reel, so a stepped grid is expressible. */
	numRows: number[];
	/**
	 * OPTIONAL vertical alignment of a SHORT column inside the board's bounding box, when
	 * {@link numRows} is non-uniform. An INVISIBLE-ENGINE extension, not part of the math export;
	 * absent ⇒ `center`, which is what a 3/4/5/4/3 diamond wants. Inert on a uniform grid — every
	 * column is already full height, so there is no slack to place.
	 *
	 * Read it through `resolveGrid` rather than directly, so the default lives in one place.
	 */
	gridAlign?: GridAlign;
	betModes: Record<string, BetMode>;
	/**
	 * OPTIONAL per-mode presentation (kind / order / copy) for the bet-selector + buy-bonus menu, keyed
	 * by the SAME mode id as {@link betModes}. An INVISIBLE-ENGINE extension, not part of the math
	 * export — a paste-in config omits it and the runtime derives sane defaults (see `resolveBetModes`).
	 * Sparse: only modes with an override appear.
	 */
	betModePresentation?: BetModePresentationMap;
	paylines: Paylines;
	/**
	 * OPTIONAL win model (see {@link WinModel}). An INVISIBLE-ENGINE extension; absent ⇒ `lines`,
	 * which is what every config authored before Phase C means. Read it through
	 * {@link resolveWinModel} rather than directly, so the default lives in one place.
	 */
	winModel?: WinModel;
	/**
	 * OPTIONAL cascade (tumble) override. An INVISIBLE-ENGINE extension; absent ⇒ the win model's
	 * default — `cluster` / `scatter` tumble, `lines` / `ways` do not. Set it only to DEPART from
	 * that: `false` on a cluster game, or `true` to give a lines game the tumble overlay.
	 *
	 * Read it through `resolveCascade` rather than directly, so the default lives in one place.
	 */
	cascade?: boolean;
	/**
	 * OPTIONAL free-spins switch + trigger (see {@link FreeSpinsConfig}). An INVISIBLE-ENGINE
	 * extension; absent ⇒ free spins on, 3 or more of the in-play scatter trigger them. Stored only
	 * where it departs from that.
	 *
	 * Read it through `resolveFreeSpins` rather than directly, so the defaults live in one place.
	 */
	freeSpins?: FreeSpinsConfig;
	/**
	 * OPTIONAL board/reel BEHAVIOUR (see {@link ReelBehaviour}) — does a round roll or swap in place,
	 * does the outgoing board clear first, and do the columns fall staggered. An INVISIBLE-ENGINE
	 * extension, not part of the math export; absent ⇒ rolling reels, no clear, no stagger, which is
	 * every config authored before this field existed.
	 *
	 * Read it through `resolveReelBehaviour` rather than directly, so the defaults live in one place.
	 */
	reelBehaviour?: ReelBehaviour;
	/**
	 * OPTIONAL expanding wilds (see {@link ExpandingWildsConfig},
	 * `docs/design/expanding-and-growing-wilds.md`). A lines game only. Absent ⇒ no wild expands.
	 * Read it through `resolveExpandingWilds`.
	 */
	expandingWilds?: ExpandingWildsConfig;
	/**
	 * OPTIONAL growing wild (see {@link GrowingWildConfig}). A lines game only. Absent ⇒ no wild
	 * grows. Read it through `resolveGrowingWild`.
	 */
	growingWild?: GrowingWildConfig;
	/**
	 * OPTIONAL coin overlay (see `./coinOverlay`, `docs/design/bonus-games.md` §2.1) — the option a base
	 * game switches on: what lands in the base game, the pots, and the triggers, each naming the bonus
	 * mode it starts. Absent ⇒ no overlay.
	 */
	coinOverlay?: CoinOverlay;
	/**
	 * OPTIONAL coin board (see `./coinBoard`, `docs/design/hold-and-win-coin-board.md`) — a Hold and
	 * Win with no line game: the base game plays on the respin board, and only the cells an active
	 * payline passes through deal and pay. Absent ⇒ the base game plays on the reels.
	 */
	coinBoard?: CoinBoard;
	/**
	 * OPTIONAL game MODES (see `./modes`, `docs/design/hold-and-win.md` §4.5) — overrides of the
	 * built-in modes (`basegame`, `freeSpins`) and the project's own, each respin mode carrying its Hold
	 * and Win game. SPARSE: absent ⇒ the built-ins. Read it through `resolveGameModes`.
	 */
	modes?: GameModeDecl[];
	/**
	 * OPTIONAL bonuses IMPORTED from another project (see `./imports`, `docs/design/pots-overlay.md`
	 * §5 A): each one's mode, its provenance and the rename map a re-sync reuses. Absent ⇒ nothing
	 * imported, byte-identical to every config authored before it existed.
	 */
	imports?: BonusImport[];
	/** The symbol DICTIONARY — art/properties/payouts. Not the in-play set. */
	symbols: Record<string, GameConfigSymbol>;
	/**
	 * OPTIONAL partner-server paytable REFERENCE — the table a partner's boot `config` declared,
	 * captured in a browser and pasted into `/config`. An INVISIBLE-ENGINE extension; absent ⇒ no
	 * reference, no banner, no publish gate. See `partnerPaytableDrift`.
	 */
	partnerPaytable?: PartnerPaytable;
	/**
	 * OPTIONAL: our name for each symbol the server deals, our name → server name (`M1` → `PIC4`),
	 * set when `/config` names the symbols by what the server pays (H / M / L). The facade maps the
	 * wire through it instead of the shared fixed mapping. Absent ⇒ the shared mapping. See
	 * `./serverSymbolNames`.
	 */
	serverSymbolNames?: Record<string, string>;
	paddingReels: PaddingReels;
	/**
	 * OPTIONAL per-payline colour, keyed by the SAME payline id as {@link paylines}, as a `#rrggbb`
	 * hex string. An INVISIBLE-ENGINE extension, not part of the math export — a paste-in config
	 * simply omits it. When set for a line, the win line draws in this colour instead of the single
	 * Symbols-tool default, and the colour is broadcast so assets shown on that win can pick it up
	 * (the reusable win-colour hook). A line with no entry falls back to the default, so leaving it
	 * empty is byte-identical to before.
	 */
	paylineColors?: Record<string, string>;
	/**
	 * OPTIONAL config-authored WIN TIERS (big-win levels) — an ordered list, ascending by `threshold`.
	 * An INVISIBLE-ENGINE extension, not part of the math export; a paste-in config omits it. When
	 * ABSENT the game keeps its coded `winLevelMap` table AND the facade's coded threshold ladder — an
	 * un-authored project is byte-identical to before (see `resolveWinLevels`). When present, both the
	 * facade's tier computation and the big-win component read this list instead.
	 */
	winLevels?: WinLevelTier[];
	/**
	 * OPTIONAL sequential tier escalation. When `true`, a win landing on tier N plays each tier from
	 * the escalation start up to N in sequence (intro+idle per tier, outro only on the final tier) over
	 * ONE continuous count-up. Ignored unless `winLevels` is authored. OFF ⇒ today's single-tier path.
	 */
	escalateTiers?: boolean;
	/** The `alias` of the tier the escalation starts from. Unset ⇒ the first `big` tier. */
	escalateFrom?: string;
	/**
	 * OPTIONAL game-wide SOUND SLOT bindings (see `./sounds`) — which cue the engine plays at each
	 * named presentation moment (the cascade pop, the reel-stop ladder, the landing cues). An
	 * INVISIBLE-ENGINE extension, not part of the math export; a paste-in config omits it.
	 *
	 * SPARSE and departure-only: every slot ships a coded default in the catalogue, so an absent
	 * block means "play the full default set", NOT silence. Read it through `resolveSounds` rather
	 * than directly, so the defaults live in one place — and so a slot the author never touched
	 * keeps tracking the catalogue instead of freezing to whatever it held the day they saved.
	 */
	sounds?: GameSounds;
	/**
	 * OPTIONAL testing aids for the Invisible Test Server's mock RGS (see {@link GameTesting}). An
	 * INVISIBLE-ENGINE extension; the game, the bake and a delivery never read it, and it changes no
	 * pay, strip or RTP. Absent ⇒ nothing boosted. Read it through `resolveWinBoost`.
	 */
	testing?: GameTesting;
	/**
	 * OPTIONAL author overrides of the in-game info pages (see {@link GameInfoConfig}): reworded,
	 * hidden or reordered rules, extra blocks and pages, the coded page's font and colours. An
	 * INVISIBLE-ENGINE extension, sparse. Absent ⇒ the pages generated from this config. Read it
	 * through `resolveGameInfo`.
	 */
	info?: GameInfoConfig;
	updatedAt?: string;
};

/**
 * Testing aids that only the Invisible Test Server's mocks act on. `winBoost` is the "Win chance":
 * a base spin that pays nothing is redealt, up to this many deals in all — an integer 2..10, stored
 * only when above 1.
 */
export type GameTesting = { winBoost?: number };

/**
 * The compiled `apps/lines/src/game/config.ts` default export, before normalization. Structurally
 * a `GameConfigDoc` minus the fields this tool adds (`version`, `updatedAt`), which is exactly what
 * makes a template config a valid seed — see Phase 2.
 */
export type RawGameConfig = Omit<GameConfigDoc, 'version' | 'updatedAt'> & LegacyBonusKeys;

/**
 * The legacy bonus blocks a config stored before the split form may still carry (bonus-games
 * Phase 7b): a Hold and Win block and a pots overlay block. Only `normalizeGameConfigDoc` reads them,
 * migrating them into `coinOverlay` and the declared modes; a normalized doc never carries them.
 */
export type LegacyBonusKeys = { holdAndWin?: HoldAndWin; potsOverlay?: PotsOverlay };
