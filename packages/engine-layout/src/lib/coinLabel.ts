/**
 * THE COIN VALUE LABEL — how a Hold and Win symbol prints its value or jackpot tier on itself, as
 * authored in the Invisible Symbols State Machine (`doc.coinLabel`, design
 * `docs/design/hold-and-win.md` §5 Symbols SM row).
 *
 * One home for the shape, its coded defaults and its prune, shared by the tool (the setters and the
 * dirty signature), the server (`normalizeSymbolsDoc`) and the game (`apps/lines` `coinLabel.ts`), so
 * "what an untouched field means" cannot drift between them. Pure and dependency-free, the same
 * reason {@link ./tumblePattern} lives here.
 *
 * SPARSE everywhere: a field equal to its coded default is pruned, an empty sub-object is dropped,
 * and an untouched project persists no `coinLabel` key at all — so its board prints exactly the
 * label the engine coded before the block existed.
 */

export interface CoinLabelStyle {
	/** A bitmap font name: an engine builtin (`gold`) or a project Font Maker font. */
	font?: string;
	/** Font size as a multiple of the symbol size. */
	size?: number;
	/** `#rrggbb`, multiplied over the bitmap font. */
	tint?: string;
}

export const COIN_LABEL_CASH_FORMATS = ['money', 'betMultiple'] as const;
export type CoinLabelCashFormat = (typeof COIN_LABEL_CASH_FORMATS)[number];

export interface CoinLabelCash {
	/** `money` (default) = the player's currency; `betMultiple` = `1.5×`. */
	format?: CoinLabelCashFormat;
	/** The fewest decimals printed. Never cuts a non-zero digit — only trailing zeros beyond it. */
	decimals?: number;
	/** Drop every trailing fraction zero (`$3.00` → `$3`, `$1.50` → `$1.5`). */
	trimZeros?: boolean;
}

export interface CoinLabelJackpot {
	/** What the tier prints instead of its name; a multiplier's ` ×N` suffix is kept. */
	text?: string;
	/** Overrides the shared style field by field for this tier. */
	style?: CoinLabelStyle;
}

export interface CoinLabelPlacement {
	/** Offset from the cell centre, as a multiple of the symbol size. */
	x?: number;
	y?: number;
	/** Multiplies the whole label. */
	scale?: number;
	/** The widest the label may draw before it shrinks to fit, × symbol size. */
	maxWidth?: number;
}

/** One symbol's own label placement — its art puts the value's plate elsewhere (a collector's). */
export interface CoinLabelSymbol {
	/** Overrides the shared placement field by field for this symbol. */
	placement?: CoinLabelPlacement;
}

export interface CoinLabelPop {
	enabled?: boolean;
	/** Peak scale of the pop. */
	scale?: number;
	/** Whole pop length (up and back), ms. */
	ms?: number;
}

export interface CoinLabelAnimation {
	/** The label pops as its coin lands and sticks on the respin board. */
	landPop?: CoinLabelPop;
	/** How long one label's count-up runs (a payer, a multiplier boost, a collect), ms. */
	countMs?: number;
	/** The label pops when a count-up lands on its new value. */
	boostPop?: CoinLabelPop;
	/**
	 * The pop of the HIT READOUT — the "×3" / "+$5.00" an enhancement hit prints on the coin before
	 * it counts to its new value. ON unless authored off (`enabled: false`): the readout is what the
	 * player reads the hit by, and only an enhancement hit ever draws it.
	 */
	hitPop?: CoinLabelPop;
	/** How long the hit readout holds on the coin before the count-up starts, ms; 0 = no readout. */
	hitMs?: number;
}

export interface CoinLabelConfig {
	/** Cash coin / collector / payer / multiplier text. */
	style?: CoinLabelStyle;
	cash?: CoinLabelCash;
	/** Keyed by the jackpot tier name as the Game Config declares it (`MINI`). */
	jackpots?: Record<string, CoinLabelJackpot>;
	placement?: CoinLabelPlacement;
	/** Keyed by symbol name (`COL`). */
	symbols?: Record<string, CoinLabelSymbol>;
	animation?: CoinLabelAnimation;
}

/** What the engine prints with when nothing is authored. */
export const COIN_LABEL_DEFAULTS = {
	font: 'gold',
	size: 0.3,
	x: 0,
	y: 0,
	scale: 1,
	maxWidth: 0.9,
	popScale: 1.25,
	popMs: 260,
	hitMs: 500,
} as const;

/** The tiers the tool offers when the project's Game Config declares none. */
export const COIN_LABEL_FALLBACK_JACKPOTS = ['MINI', 'MINOR', 'MAJOR', 'GRAND'] as const;

/** Inclusive ranges an authored number is clamped into. */
export const COIN_LABEL_BOUNDS = {
	size: [0.05, 1.5],
	offset: [-1, 1],
	scale: [0.1, 4],
	maxWidth: [0.1, 2],
	decimals: [0, 4],
	popScale: [1, 3],
	popMs: [0, 2000],
	countMs: [0, 10000],
	hitMs: [0, 5000],
} as const satisfies Record<string, readonly [number, number]>;

const HEX = /^#[0-9a-f]{6}$/i;

const clamp = (value: number, [min, max]: readonly [number, number]) =>
	Math.min(max, Math.max(min, value));

/** A finite number clamped into `range`, or undefined when it is not a number or equals `fallback`. */
const authored = (
	value: number | undefined,
	range: readonly [number, number],
	fallback?: number,
	integer = false,
): number | undefined => {
	if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
	const clamped = clamp(integer ? Math.round(value) : value, range);
	return clamped === fallback ? undefined : clamped;
};

const compact = <T extends object>(value: T): T | undefined =>
	Object.keys(value).length ? value : undefined;

export function pruneCoinLabelStyle(style: CoinLabelStyle | undefined): CoinLabelStyle | undefined {
	if (!style) return undefined;
	const next: CoinLabelStyle = {};
	const font = typeof style.font === 'string' ? style.font.trim() : '';
	if (font) next.font = font;
	const size = authored(style.size, COIN_LABEL_BOUNDS.size);
	if (size !== undefined) next.size = size;
	if (typeof style.tint === 'string' && HEX.test(style.tint)) next.tint = style.tint.toLowerCase();
	return compact(next);
}

/** A pop's sparse form. One that is `on` by default keeps only an authored `enabled: false`, or the
 *  scale / length it was tuned to; untouched, it persists nothing. */
function prunePop(pop: CoinLabelPop | undefined, on = false): CoinLabelPop | undefined {
	if (on ? pop?.enabled === false : pop?.enabled !== true)
		return on ? { enabled: false } : undefined;
	const next: CoinLabelPop = { enabled: true };
	const scale = authored(pop?.scale, COIN_LABEL_BOUNDS.popScale, COIN_LABEL_DEFAULTS.popScale);
	if (scale !== undefined) next.scale = scale;
	const ms = authored(pop?.ms, COIN_LABEL_BOUNDS.popMs, COIN_LABEL_DEFAULTS.popMs, true);
	if (ms !== undefined) next.ms = ms;
	return on && Object.keys(next).length === 1 ? undefined : next;
}

/** A placement's sparse form: each field clamped, and dropped where it equals what it would inherit
 *  — `inherited`'s field, else the coded default. */
function prunePlacement(
	p: CoinLabelPlacement | undefined,
	inherited: CoinLabelPlacement = {},
): CoinLabelPlacement | undefined {
	if (!p) return undefined;
	const placement: CoinLabelPlacement = {};
	const x = authored(p.x, COIN_LABEL_BOUNDS.offset, inherited.x ?? COIN_LABEL_DEFAULTS.x);
	if (x !== undefined) placement.x = x;
	const y = authored(p.y, COIN_LABEL_BOUNDS.offset, inherited.y ?? COIN_LABEL_DEFAULTS.y);
	if (y !== undefined) placement.y = y;
	const scale = authored(
		p.scale,
		COIN_LABEL_BOUNDS.scale,
		inherited.scale ?? COIN_LABEL_DEFAULTS.scale,
	);
	if (scale !== undefined) placement.scale = scale;
	const maxWidth = authored(
		p.maxWidth,
		COIN_LABEL_BOUNDS.maxWidth,
		inherited.maxWidth ?? COIN_LABEL_DEFAULTS.maxWidth,
	);
	if (maxWidth !== undefined) placement.maxWidth = maxWidth;
	return compact(placement);
}

/**
 * The sparse form of a coin label block: out-of-range numbers clamped, a non-hex tint or blank font
 * dropped, every default pruned, every empty object removed. Undefined when nothing authored is
 * left, so an untouched project persists no key. Idempotent.
 */
export function pruneCoinLabel(config: CoinLabelConfig | undefined): CoinLabelConfig | undefined {
	if (!config) return undefined;
	const next: CoinLabelConfig = {};

	const style = pruneCoinLabelStyle(config.style);
	if (style) next.style = style;

	if (config.cash) {
		const cash: CoinLabelCash = {};
		if (config.cash.format === 'betMultiple') cash.format = 'betMultiple';
		const decimals = authored(config.cash.decimals, COIN_LABEL_BOUNDS.decimals, undefined, true);
		if (decimals !== undefined) cash.decimals = decimals;
		if (config.cash.trimZeros === true) cash.trimZeros = true;
		const kept = compact(cash);
		if (kept) next.cash = kept;
	}

	const jackpots: Record<string, CoinLabelJackpot> = {};
	for (const [tier, entry] of Object.entries(config.jackpots ?? {})) {
		const name = tier.trim();
		if (!name || !entry) continue;
		const kept: CoinLabelJackpot = {};
		const text = typeof entry.text === 'string' ? entry.text.trim() : '';
		if (text) kept.text = text;
		const tierStyle = pruneCoinLabelStyle(entry.style);
		if (tierStyle) kept.style = tierStyle;
		if (Object.keys(kept).length) jackpots[name] = kept;
	}
	const keptJackpots = compact(jackpots);
	if (keptJackpots) next.jackpots = keptJackpots;

	const placement = prunePlacement(config.placement);
	if (placement) next.placement = placement;

	const symbols: Record<string, CoinLabelSymbol> = {};
	for (const [symbol, entry] of Object.entries(config.symbols ?? {})) {
		const name = symbol.trim();
		if (!name || !entry) continue;
		// A symbol's field equal to the SHARED value (not the coded one) is what it inherits anyway.
		const own = prunePlacement(entry.placement, placement);
		if (own) symbols[name] = { placement: own };
	}
	const keptSymbols = compact(symbols);
	if (keptSymbols) next.symbols = keptSymbols;

	if (config.animation) {
		const a = config.animation;
		const animation: CoinLabelAnimation = {};
		const landPop = prunePop(a.landPop);
		if (landPop) animation.landPop = landPop;
		const countMs = authored(a.countMs, COIN_LABEL_BOUNDS.countMs, undefined, true);
		if (countMs !== undefined) animation.countMs = countMs;
		const boostPop = prunePop(a.boostPop);
		if (boostPop) animation.boostPop = boostPop;
		const hitPop = prunePop(a.hitPop, true);
		if (hitPop) animation.hitPop = hitPop;
		const hitMs = authored(a.hitMs, COIN_LABEL_BOUNDS.hitMs, COIN_LABEL_DEFAULTS.hitMs, true);
		if (hitMs !== undefined) animation.hitMs = hitMs;
		const kept = compact(animation);
		if (kept) next.animation = kept;
	}

	return compact(next);
}

/** The look one label resolves to: the tier's style over the shared one over the coded default, and
 *  the symbol's own placement over the shared one over the coded default. */
export interface CoinLabelLook {
	font: string;
	size: number;
	tint?: string;
	x: number;
	y: number;
	scale: number;
	maxWidth: number;
}

export function resolveCoinLabelLook(
	config: CoinLabelConfig | undefined,
	jackpot?: string,
	symbol?: string,
): CoinLabelLook {
	const tier = jackpot === undefined ? undefined : config?.jackpots?.[jackpot]?.style;
	const style = config?.style;
	const own = symbol === undefined ? undefined : config?.symbols?.[symbol]?.placement;
	const placement = { ...config?.placement, ...own };
	const tint = tier?.tint ?? style?.tint;
	return {
		font: tier?.font ?? style?.font ?? COIN_LABEL_DEFAULTS.font,
		size: tier?.size ?? style?.size ?? COIN_LABEL_DEFAULTS.size,
		...(tint ? { tint } : {}),
		x: placement?.x ?? COIN_LABEL_DEFAULTS.x,
		y: placement?.y ?? COIN_LABEL_DEFAULTS.y,
		scale: placement?.scale ?? COIN_LABEL_DEFAULTS.scale,
		maxWidth: placement?.maxWidth ?? COIN_LABEL_DEFAULTS.maxWidth,
	};
}

/** An authored pop with its defaults filled, or null when it is off. `on`: a pop that is on unless
 *  authored off (the hit readout's). */
export function resolveCoinLabelPop(
	pop: CoinLabelPop | undefined,
	on = false,
): { scale: number; ms: number } | null {
	if (on ? pop?.enabled === false : pop?.enabled !== true) return null;
	return {
		scale: pop?.scale ?? COIN_LABEL_DEFAULTS.popScale,
		ms: pop?.ms ?? COIN_LABEL_DEFAULTS.popMs,
	};
}
