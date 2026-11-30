/**
 * The MATH CONTRACT the Invisible Test Server's mock RGS deals a project with — protocol, cascade
 * and grid (dimensions, paylines, in-play symbol pool, wild, cluster/scatter shape, free-spins
 * rule) — derived from that project's own Invisible Game Config.
 *
 * It lives here, apart from `publishGame.ts`, because it is resolved on TWO paths and the two must
 * never disagree:
 *
 *   - **publish** (`publishGame`) snapshots it into the test-server manifest (`test_server/games.json`),
 *     which is what an offline/degraded test server falls back to;
 *   - **on demand** (`GET /api/game-config/mock`), so the running mock re-reads the project and
 *     deals the board its CLIENT draws without anyone remembering to republish.
 *
 * WHICH config that is depends on who is playing, and the answer changed with published runtime
 * snapshots (#841). A PLAYER boot reads the Game Config frozen into the project's published snapshot
 * (`publishedRuntime.ts`); an AUTHORING boot (`ie_authoring=1`) reads the live one. A mock that
 * followed the live config therefore dealt an unpublished 8×4 into a published 5×3 client — the very
 * client/server split this module was written to close, re-opened from the other side. So there are
 * two {@link MockContractSource}s, each read from exactly what the matching client boots:
 * `published` from the snapshot (falling back to live only where the runtime endpoint does too — a
 * game with no snapshot yet), `live` from the authoring data. The test server asks for each on its
 * own mock (see `refreshContract` in `services/test-server/server.mjs`).
 *
 * A REAL RGS is still authoritative — that direction is a certification requirement, not a choice,
 * and `game/gameConfig.ts`'s `__IE_SERVER_CONFIG__` overlay implements it. This module only makes
 * OUR mock derive its answer from the project instead of from a stale copy of it.
 */
import {
	BOOK_FREE_SPINS_DEFAULTS,
	DEFAULT_FREE_SPINS_TRIGGER_COUNT,
	freeSpinsAwardsAreDefault,
	freeSpinsTriggerIsDefault,
	freeSpinsTriggerStrips,
	holdAndWinMockInputs,
	inPlayScatterSymbol,
	isScatterSymbol,
	match3MockInputs,
	potsOverlayOf,
	normalizeGameConfigDoc,
	potsOverlayMockInputs,
	resolveBetModes,
	resolveExpandingSymbol,
	resolveExpandingWilds,
	resolveGrowingWild,
	resolveFreeSpins,
	resolveOutcome,
	resolveWinBoost,
	resolveWinModel,
	symbolsInPlay,
	type GameConfigDoc,
	type PaytableRow,
	type PotsOverlayMockInputs,
	type ResolvedFreeSpins,
	withTesting,
} from 'game-config';
import {
	bookMapping,
	linesMapping,
	mapSymbol,
	withServerSymbolNames,
	type GameMapping,
} from 'rgs-translator-eagaming/game-mappings';
import { loadGameConfigDoc } from './gameConfigStorage';
import { protocolFor } from './mockProtocol';
import { projectGameType } from './projects';
import { currentPointer, readSnapshotBundle } from './publishedRuntime';
import type { RuntimeBundle } from './runtimeBundle';
import { loadSymbolsDoc } from './symbolsStorage';
import type { MockProtocol, TestServerGameEntry } from './testServerManifest';
import { clientKeyOf } from './projectLookup';

/**
 * The two facts the contract needs from a project's SYMBOLS rather than its config: is the
 * stacked-picture mode on, and does a symbol have resting (`static`) art. Read from the symbols doc
 * for a live contract and from the snapshot's baked symbols for a published one, so each answers
 * for the art its own client renders.
 */
interface SymbolFacts {
	stacked: boolean;
	hasStaticArt: (symbol: string) => boolean;
}

const NO_SYMBOL_FACTS: SymbolFacts = { stacked: false, hasStaticArt: () => false };

/**
 * From the live symbols doc. `stacked` uses the SAME master toggle the symbol bake reads
 * (`stackedPictures.enabled` + ≥1 authored symbol), so it matches {@link bundleSymbolFacts} for a
 * snapshot of the same doc. Best-effort: an unreadable doc ⇒ no stacked deal, no multipliers.
 */
async function liveSymbolFacts(clientKey: string, projectKey: string): Promise<SymbolFacts> {
	try {
		const doc = await loadSymbolsDoc(clientKey, projectKey);
		return {
			stacked:
				doc.stackedPictures?.enabled === true && (doc.stackedPictures.symbols?.length ?? 0) > 0,
			hasStaticArt: (symbol) => Boolean(doc.symbols?.[symbol]?.static),
		};
	} catch {
		return NO_SYMBOL_FACTS;
	}
}

/** From a snapshot's baked symbols: `stacked` is only baked when the toggle is on and non-empty,
 *  and `map` is the doc's `symbols` passed through verbatim. */
function bundleSymbolFacts(symbols: RuntimeBundle['symbols'] | undefined): SymbolFacts {
	return {
		stacked: Boolean(symbols?.stacked),
		hasStaticArt: (symbol) => Boolean(symbols?.map?.[symbol]?.static),
	};
}

/** Flatten a symbol's `[{ '5': 20 }, { '3': 5 }]` paytable rows to an `{ occurs: multiplier }` map. */
function paytableToOccursMap(rows: PaytableRow[]): Record<string, number> {
	const map: Record<string, number> = {};
	for (const row of rows) {
		for (const [occurs, mult] of Object.entries(row)) {
			if (typeof mult === 'number' && Number.isFinite(mult)) map[occurs] = mult;
		}
	}
	return map;
}

/**
 * The project's IN-PLAY wild, in the shape the mock wants (`{ paytable: occurs→multiplier }`), or
 * `undefined`. Keyed off the SAME in-play gate as the paytable, roll and `/symbols`: a symbol counts
 * only once it's ON THE STRIPS (`symbolsInPlay`) — a wild that merely sits in the dictionary with a
 * paytable but is never dealt stays wild-less, which is why an authored-but-unused `W` doesn't pay.
 * The lines facade maps the mock's `WILD` to the game symbol `W`, so the in-play wild is expected to
 * be `W`.
 *
 * A SCATTER that is also wild (a Book-of book) is not this wild: its `paytable` is its scatter pay,
 * and it substitutes as `SCAT` (`projectScatterWild`). Taking it here made the mock deal a separate
 * `WILD` — mapped to `W`, which a book project has no art for — priced at the book's scatter row.
 *
 * Nor is an expanding or growing wild that travels under its OWN name (`ownNamed`, e.g. `CL`): its
 * row rides `wildPaytables` (`projectWildRewrite`). Taking it here dealt a stray `W` priced at it.
 */
function projectWild(
	doc: GameConfigDoc,
	ownNamed: ReadonlySet<string>,
): { paytable: Record<string, number> } | undefined {
	const inPlay = new Set(symbolsInPlay(doc));
	const entry = Object.entries(doc.symbols).find(
		([name, sym]) =>
			inPlay.has(name) &&
			!ownNamed.has(name) &&
			sym.special_properties?.includes('wild') &&
			!isScatterSymbol(sym) &&
			sym.paytable?.length,
	);
	const paytable = entry?.[1].paytable;
	return paytable ? { paytable: paytableToOccursMap(paytable) } : undefined;
}

/**
 * The project's in-play MULTIPLIER symbol, by name, or `undefined`.
 *
 * Gated on `symbolsInPlay` for the same reason `projectWild` is: a symbol that merely sits in
 * the dictionary but appears on no strip can never be dealt.
 */
function projectMultiplierSymbol(doc: GameConfigDoc): string | undefined {
	const inPlay = new Set(symbolsInPlay(doc));
	return Object.entries(doc.symbols).find(
		([name, sym]) => inPlay.has(name) && sym.special_properties?.includes('multiplier'),
	)?.[0];
}

/**
 * Should the mock deal multiplier cells at this project?
 *
 * Two conditions, and the second one is the one that cost a live game. The config DECLARING a
 * multiplier symbol is not enough: the symbol also has to be RENDERABLE, i.e. bound to art in
 * the Symbols tool. `test5` declared `M` on its strips with no art behind it, so the moment a
 * `MULT` cell landed the board threw "Cannot read properties of undefined (reading 'static')"
 * and the player lost the reels.
 *
 * The engine no longer crashes on that (a symbol with no art renders nothing now), but dealing
 * an invisible symbol is still wrong — a blank cell that pays is worse than no cell at all. So
 * the mock is told to deal them only when the project can actually show one.
 *
 * `static` specifically, because that is the state a resting board renders and the exact one
 * that threw. Best-effort: an unreadable symbols doc ⇒ `false` ⇒ no multipliers, never a crash.
 */
function projectMultiplier(doc: GameConfigDoc, symbols: SymbolFacts): boolean {
	const name = projectMultiplierSymbol(doc);
	return name ? symbols.hasStaticArt(name) : false;
}

/**
 * The project's IN-PLAY line-symbol pool in the mock's SERVER vocabulary (`PIC*`/`SCAT`), or
 * `undefined` only when it is EMPTY (a misconfig). Keyed off the SAME `symbolsInPlay` gate as the
 * paytable/roll/wild. It is stated even when it equals the default set — the mock recognises that
 * case itself (`sameAsDefaultPool`) and keeps the weighted deal, so the answer no longer depends on
 * a mapping-table size that changes when the table grows.
 *
 * The space mismatch is the reason this lives HERE: `symbolsInPlay` answers in CLIENT symbol names
 * (`H1`, `L1`, `S`, …) but the mock deals SERVER names (`PIC1`, `PIC5`, `SCAT`, …). We translate with
 * the protocol's own mapping (`linesMapping`, or `bookMapping` for the book mock) — keep each server
 * symbol whose mapped client name is in play — so the mock consumes a plain server-space array with
 * ZERO mapping knowledge (no table duplicated into the `.mjs`). `SCAT` rides along only when its
 * client symbol (`S`) is in play. `WILD` is intentionally excluded: the existing `wild` field already
 * governs whether the mock deals a wild.
 * An empty pool (misconfig) ⇒ `undefined` ⇒ the mock keeps its full default (never deals a blank board).
 * The BOOK contract states the pool only when it leaves a symbol out, so a book project dealing all
 * ten keeps the contract it had.
 */
/**
 * The lines mock's vocabulary as THIS project reads it: the shared `linesMapping`, with the
 * project's own names laid over it when it names its server's symbols by pay (`serverSymbolNames`),
 * so the mock deals, prices and triggers the same server symbols the game maps them to.
 */
function projectLinesMapping(doc: GameConfigDoc): GameMapping {
	return doc.serverSymbolNames
		? withServerSymbolNames(linesMapping, doc.serverSymbolNames)
		: linesMapping;
}

function projectLineSymbols(
	doc: GameConfigDoc,
	mapping: GameMapping = projectLinesMapping(doc),
): string[] | undefined {
	const inPlay = new Set(symbolsInPlay(doc));
	// `WILD` and `MULT` are excluded because neither is a LINE symbol: each has its own switch
	// (`wild`, `multiplier`) deciding whether the mock deals it at all. This pool is built from
	// the MAPPING TABLE's keys, so any entry added there for a special symbol lands in the deal
	// pool unless it is named here — which is exactly how `MULT` started being dealt as an
	// ordinary board symbol, valueless, on every reveal.
	const NON_LINE_SERVER_SYMBOLS = new Set(['WILD', 'MULT']);
	const serverPool = Object.keys(mapping.symbols).filter(
		(server) => !NON_LINE_SERVER_SYMBOLS.has(server),
	);
	const allowed = serverPool.filter((server) => inPlay.has(mapSymbol(mapping, server)));
	// STATED ALWAYS, not only when it is a strict subset. The old shortcut ("everything is in play ⇒
	// omit ⇒ the mock keeps its full default") read as a parity nicety and was actually load-bearing
	// in the wrong direction: it compared against the MAPPING's size, and the mapping now reaches
	// three symbols (`PIC8`/`PIC9`/`PIC10` → `H5`/`L3`/`L4`) that the mock's default pool does not
	// contain. A project with all ten line symbols in play would therefore have sent nothing and been
	// dealt the captured seven — losing exactly the symbols this mapping was extended to reach. The
	// mock now recognises a pool equal to its own default and keeps the weighted deal for it
	// (`sameAsDefaultPool`), so stating the pool is free and the answer is no longer inferred from a
	// table size that can change.
	if (!allowed.length) return undefined;
	return allowed;
}

/**
 * The project's per-symbol paytable in the mock's SERVER vocabulary, as `{ PIC1: { 8: 3, … } }`.
 *
 * Sent for EVERY win model, so the mock prices what `/config` authored instead of its captured Hot
 * Fruits values. `scatter` is simply where it matters most: that model prices by HOW MANY of a symbol
 * are on the board (8, 9, 10, 13+ …), while the mock's own table is keyed by payline RUN LENGTHS
 * (3/4/5), so clamping a count of 12 into a 5-run row would make every scatter win pay the same
 * number. Cluster reads its rows as thresholds for the same reason.
 *
 * `WILD` and `SCAT` are both excluded — each is paid by its own pass in the mock (the `wild` field
 * and `evaluateScatters`), and giving the scatter a LINE price row made a scatter run pay twice.
 *
 * In-play gate + client→server translation, same as `projectLineSymbols`. `mapping` is the
 * protocol's vocabulary: `bookMapping` for the book mock (`PIC1`…`PIC4`, `ACE`…`TEN`), the lines
 * facade's table for everything else.
 */
function projectSymbolPaytable(
	doc: GameConfigDoc,
	mapping: GameMapping,
): Record<string, Record<string, number>> | undefined {
	const inPlay = new Set(symbolsInPlay(doc));
	const out: Record<string, Record<string, number>> = {};
	for (const server of Object.keys(mapping.symbols)) {
		// NEITHER SPECIAL GETS A LINE PRICE ROW. `WILD` was already excluded because the `wild` field
		// governs it. `SCAT` has to be excluded for the same reason and was not: the mock pays scatters
		// through its own `evaluateScatters` pass (from `projectScatterPaytable` when one is authored),
		// and a scatter's own `paytable` is its SCATTER pay, so once this table started feeding the
		// LINE evaluator a scatter run would have paid TWICE — once as
		// the feature trigger and again as an ordinary left-to-right line win, because
		// `evaluatePaylines` reads its base symbol off the board and `payRowOf` now found a row for it.
		// Harmless while only the `scatter` model received this table (that model never runs the payline
		// evaluator); a real double-pay the moment every model does.
		if (server === 'WILD' || server === 'SCAT') continue;
		const client = mapSymbol(mapping, server);
		if (!inPlay.has(client)) continue;
		const rows = doc.symbols[client]?.paytable;
		if (!rows?.length) continue;
		out[server] = paytableToOccursMap(rows);
	}
	return Object.keys(out).length ? out : undefined;
}

/**
 * The overlay inputs with each imported reels mode's strips and pays in the SERVER's vocabulary — a
 * book host's symbols are `H1`… in its config and `PIC1`… on the wire, and the book mock deals and
 * pays wire names. A name the mapping lacks (a symbol only the imported mode has) passes through, as
 * the facade passes it back — unless it IS a wire name (`PIC1`, `SCAT`…), which the facade would read
 * as the host's symbol: such a mode is left out, so the mock deals it as a stub, and said once.
 */
function inServerNames(
	inputs: PotsOverlayMockInputs | undefined,
	mapping: GameMapping,
	projectKey: string,
): PotsOverlayMockInputs | undefined {
	if (!inputs?.modes) return inputs;
	const toServer = new Map(
		Object.entries(mapping.symbols).map(([server, client]) => [client, server]),
	);
	const server = (name: string) => toServer.get(name) ?? name;
	const clashes = (mode: { strips: string[][] }) =>
		mode.strips.flat().filter((name) => !toServer.has(name) && name in mapping.symbols);
	const modes = Object.fromEntries(
		Object.entries(inputs.modes).flatMap(([id, mode]) => {
			const clash = clashes(mode);
			if (clash.length) {
				warnOnce(
					`${projectKey}:${id}`,
					`[mock-contract] ${projectKey}: the imported mode "${id}" deals ${[...new Set(clash)].join(', ')}, which the wire reads as the host's own symbols; the mock deals it as a stub. Rename them in /config.`,
				);
				return [];
			}
			return [
				[
					id,
					{
						...mode,
						strips: mode.strips.map((strip) => strip.map(server)),
						paytable: Object.fromEntries(
							Object.entries(mode.paytable).map(([name, pays]) => [server(name), pays]),
						),
					},
				],
			];
		}),
	);
	const { modes: _modes, ...rest } = inputs;
	if (Object.keys(modes).length) return { ...rest, modes };
	// A mode that was all that composed the overlay (nothing drops, no respin mode): nothing is left.
	return rest.pots.length || rest.drops.table.length || rest.holdAndWin ? rest : undefined;
}

const warned = new Set<string>();
const warnOnce = (key: string, message: string) => {
	if (warned.has(key)) return;
	warned.add(key);
	console.warn(message);
};

/** Projects already told they author more than one base mode, so a contract re-read every few
 *  seconds says it once per process. */
const warnedManyBases = new Set<string>();

/**
 * The project's bet modes for the lines mock's `betOptions` table, BASE FIRST, or `undefined` when it
 * authors nothing beyond the base bet.
 *
 * Only a game that SELLS something needs a table. The partner's line games (Hot Fruits) declare none
 * and read `bet [lines, betPerLine]`; their games with an ante or a buy (Stargate: 20 lines,
 * `betOptions: [20, 25, 2000]`) declare one and read `bet [option, M]`. Without it the lines mock
 * could not sell the feature at all: a buy went out as a line bet, was charged the base stake and
 * dealt a base spin, while the card advertised the authored price.
 *
 * Ordered by the MATH (`betModes` key order), not by `resolveBetModes`' presentation order: the
 * index is the wire's option number, and reordering cards in `/config` must not renumber it.
 * Exactly one base, or nothing: a second one is an ante nobody marked, and whichever sorted first
 * would silently become the price every other option is a multiple of.
 */
function projectBetModes(
	doc: GameConfigDoc,
	projectKey: string,
): NonNullable<TestServerGameEntry['grid']>['betModes'] {
	const keyOrder = Object.keys(doc.betModes);
	const modes = resolveBetModes(doc)
		.filter((mode) => Number.isFinite(mode.costMultiplier) && mode.costMultiplier > 0)
		.sort((a, b) => keyOrder.indexOf(a.mode) - keyOrder.indexOf(b.mode));
	const bases = modes.filter((mode) => mode.kind === 'base');
	const extras = modes.filter((mode) => mode.kind !== 'base');
	if (bases.length > 1 && extras.length && !warnedManyBases.has(projectKey)) {
		warnedManyBases.add(projectKey);
		console.warn(
			`[mock-contract] '${projectKey}' has ${bases.length} base bet modes ` +
				`(${bases.map((mode) => mode.mode).join(', ')}), so its mock sells none of its extras. ` +
				`Mark the ante's kind in /config.`,
		);
	}
	if (bases.length !== 1 || !extras.length) return undefined;
	const base = bases[0];
	return [base, ...extras].map((mode) => ({
		mode: mode.mode,
		cost: mode.costMultiplier,
		kind: mode.kind,
	}));
}

/**
 * The scatter pays the project AUTHORED — its in-play scatter symbol's own `paytable`, count →
 * × total stake — or `undefined`, which leaves the mock on its placeholder table, undeclared, exactly
 * as before scatter pays had an authored home. The same symbol `shownPaytable` puts on the info page.
 */
function projectScatterPaytable(doc: GameConfigDoc): Record<string, number> | undefined {
	const name = inPlayScatterSymbol(doc.symbols, symbolsInPlay(doc));
	const rows = name ? doc.symbols[name].paytable : undefined;
	return rows?.length ? paytableToOccursMap(rows) : undefined;
}

type Grid = NonNullable<TestServerGameEntry['grid']>;

/** Is the in-play scatter also wild — a Book-of book, which the lines mock substitutes as `SCAT`? */
function projectScatterWild(doc: GameConfigDoc): boolean {
	const name = inPlayScatterSymbol(doc.symbols, symbolsInPlay(doc));
	return Boolean(name && doc.symbols[name].special_properties?.includes('wild'));
}

/**
 * The expanding special (`resolveExpandingSymbol`) in SERVER names, for the lines mock to draw,
 * expand and pay — or `undefined` when the project has none. A candidate the mock has no name for is
 * left out and said once: the mock could never deal it, so it could never expand.
 */
function projectExpandingSymbol(doc: GameConfigDoc, projectKey: string): Grid['expandingSymbol'] {
	const resolved = resolveExpandingSymbol(doc);
	if (!resolved) return undefined;
	const toServer = new Map(
		Object.entries(projectLinesMapping(doc).symbols).map(([server, client]) => [client, server]),
	);
	const unnamed = resolved.candidates.filter((c) => !toServer.has(c.symbol)).map((c) => c.symbol);
	if (unnamed.length) {
		warnOnce(
			`${projectKey}:expandingSymbol:${unnamed.join(',')}`,
			`[mock-contract] '${projectKey}' may draw ${unnamed.join(', ')} as its expanding symbol, ` +
				`which the test server's mock has no name for — it is never drawn there.`,
		);
	}
	const candidates = resolved.candidates.flatMap((c) => {
		const symbol = toServer.get(c.symbol);
		return symbol ? [{ symbol, weight: c.weight, minReels: c.minReels }] : [];
	});
	return candidates.length ? { candidates } : undefined;
}

/** The wilds a rewrite sends under their own name — every one but `WILD` (the project's `W`). */
function ownNamedWilds(rewrite: Pick<Grid, 'expandingWilds' | 'growingWild'>): Set<string> {
	return new Set(
		[
			...(rewrite.expandingWilds?.symbols.map((w) => w.symbol) ?? []),
			...(rewrite.growingWild ? [rewrite.growingWild.symbol] : []),
		].filter((name) => name !== 'WILD'),
	);
}

/**
 * The project's expanding and growing wilds for the lines mock, in SERVER names: the in-play `W` is
 * the mock's `WILD`; any other wild keeps its own name, which the facade passes through unmapped. A
 * name the lines vocabulary already gives another meaning cannot travel, so it is left out (warned).
 * Each own-named wild with an authored paytable carries it in `wildPaytables`: a run of wilds it
 * leads pays that row. `W`'s row is the `wild` field's (`projectWild`).
 */
function projectWildRewrite(
	doc: GameConfigDoc,
	projectKey: string,
): Pick<Grid, 'expandingWilds' | 'growingWild' | 'wildPaytables'> {
	const mapping = projectLinesMapping(doc);
	const toServer = new Map(
		Object.entries(mapping.symbols).map(([server, client]) => [client, server]),
	);
	const serverName = (client: string): string | undefined => {
		const name = toServer.get(client) ?? client;
		if (name === client && client in mapping.symbols) {
			warnOnce(
				`${projectKey}:wildRewrite:${client}`,
				`[mock-contract] '${projectKey}' names a wild ${client}, which the test server's mock already uses for another symbol — it is never dealt there.`,
			);
			return undefined;
		}
		return name;
	};
	const expanding = resolveExpandingWilds(doc);
	const symbols = (expanding?.symbols ?? []).flatMap(({ symbol, reels }) => {
		const name = serverName(symbol);
		return name ? [{ symbol: name, reels }] : [];
	});
	const growing = resolveGrowingWild(doc);
	const growName = growing && serverName(growing.symbol);
	const rewrite = {
		...(symbols.length ? { expandingWilds: { symbols } } : {}),
		...(growing && growName ? { growingWild: { ...growing, symbol: growName } } : {}),
	};
	// An own-named wild's server name IS its project name, so its row is read straight off the doc.
	const wildPaytables = Object.fromEntries(
		[...ownNamedWilds(rewrite)].flatMap((name) => {
			const rows = doc.symbols[name]?.paytable;
			const row = rows?.length ? paytableToOccursMap(rows) : {};
			return Object.keys(row).length ? [[name, row]] : [];
		}),
	);
	return { ...rewrite, ...(Object.keys(wildPaytables).length ? { wildPaytables } : {}) };
}

type FreeSpinsFields = Pick<
	Grid,
	'freeSpins' | 'freeSpinsTrigger' | 'freeSpinsAwards' | 'freeSpinsTriggerStrips'
>;

/**
 * The project's free-spins rule for the lines-family mock: `freeSpins: false` when it has none;
 * otherwise a `freeSpinsTrigger` when its trigger departs from 3+ of the scatter and a
 * `freeSpinsAwards` when its awards depart from 10 / +5 / never random, and, for a trigger below 3,
 * the trigger's places on the strips (`freeSpinsTriggerStrips`). Nothing at all for a
 * project that departs from neither, and each field only on its own departure, so an un-authored
 * project's grid is byte-identical.
 */
function projectFreeSpins(doc: GameConfigDoc, projectKey: string): FreeSpinsFields {
	const freeSpins = resolveFreeSpins(doc);
	if (!freeSpins.enabled) return { freeSpins: false };
	const trigger = projectFreeSpinsTrigger(doc, freeSpins, projectKey);
	// The RESOLVED tables, so a project that authored only one of them still sends the mock both.
	const awards = freeSpinsAwardsAreDefault(doc)
		? undefined
		: {
				awards: freeSpins.awards,
				retrigger: freeSpins.retriggerAwards,
				random: freeSpins.randomAwards,
			};
	// Only below a count of 3, which no config could author before the strips were measured.
	const strips = trigger ? freeSpinsTriggerStrips(doc) : undefined;
	return {
		...(trigger ? { freeSpinsTrigger: trigger } : {}),
		...(awards ? { freeSpinsAwards: awards } : {}),
		...(strips ? { freeSpinsTriggerStrips: strips } : {}),
	};
}

/**
 * The free-spins rule for the BOOK mock — the lines rule in its own terms. A Book-of game always
 * triggers on its book (`docs/design/book-feature.md`, decision 9), so only the COUNT travels, as
 * `SCAT`; an authored trigger symbol is ignored and said once. The award tables travel when they
 * depart from the Book-of defaults (10, +10 on a retrigger), the deal the book mock has always made
 * untold — so a Book-of project that authored nothing sends nothing and is dealt byte-identically.
 */
function projectBookFreeSpins(doc: GameConfigDoc, projectKey: string): FreeSpinsFields {
	const freeSpins = resolveFreeSpins(doc, BOOK_FREE_SPINS_DEFAULTS);
	if (!freeSpins.enabled) return { freeSpins: false };
	const authored = doc.freeSpins?.triggerSymbol;
	if (authored && authored !== inPlayScatterSymbol(doc.symbols, symbolsInPlay(doc))) {
		warnOnce(
			`${projectKey}:bookTrigger:${authored}`,
			`[mock-contract] '${projectKey}' is a Book-of game, which always triggers free spins on its ` +
				`book — the trigger symbol ${authored} is ignored. Clear it in /config.`,
		);
	}
	const count = freeSpins.triggerCount;
	const awards = freeSpinsAwardsAreDefault(doc, BOOK_FREE_SPINS_DEFAULTS)
		? undefined
		: {
				awards: freeSpins.awards,
				retrigger: freeSpins.retriggerAwards,
				random: freeSpins.randomAwards,
			};
	return {
		...(count !== DEFAULT_FREE_SPINS_TRIGGER_COUNT
			? { freeSpinsTrigger: { symbol: 'SCAT', count } }
			: {}),
		...(awards ? { freeSpinsAwards: awards } : {}),
	};
}

/**
 * The trigger in SERVER vocabulary, or `undefined` when it is the default 3+ scatter.
 *
 * The trigger symbol is translated through the SAME `projectLinesMapping` the in-play pool and the
 * paytable use. A symbol with no server name is NOT replaced by `SCAT`: the field is omitted and
 * the project is told once — the mock then keeps its own 3+ SCAT rule, which is exactly what this
 * warning names. (Such a symbol is never dealt by the mock either: `projectLineSymbols` cannot
 * carry it.)
 */
function projectFreeSpinsTrigger(
	doc: GameConfigDoc,
	freeSpins: ResolvedFreeSpins,
	projectKey: string,
): Grid['freeSpinsTrigger'] {
	if (!freeSpins.triggerSymbol || freeSpinsTriggerIsDefault(doc)) return undefined;
	const client = freeSpins.triggerSymbol;
	const mapping = projectLinesMapping(doc);
	const server = Object.keys(mapping.symbols).find((name) => mapSymbol(mapping, name) === client);
	if (!server) {
		warnOnce(
			`${projectKey}:freeSpinsTrigger:${client}`,
			`[mock-contract] '${projectKey}' triggers free spins on ${client}, which the test server's ` +
				`mock has no name for — so it keeps its own rule (3 or more scatters). Choose another ` +
				`trigger symbol in /config.`,
		);
		return undefined;
	}
	return { symbol: server, count: freeSpins.triggerCount };
}

/**
 * The project's OWN cascade answer, or `undefined` when it never stated one.
 *
 * Deliberately reads the stored field rather than `resolveCascade`: the resolved value would be a
 * boolean for EVERY project, and the test server treats a boolean as authoritative — which would
 * pin every unauthored game and break the `CASCADE_GAMES` escape hatch on lines games.
 */
function projectCascade(doc: GameConfigDoc | null): boolean | undefined {
	return typeof doc?.cascade === 'boolean' ? doc.cascade : undefined;
}

/**
 * Resolve a project's board grid from its authored Game Config, in the shape the test-server mock
 * wants (`{ reels, rows, paylines: rows[][], wild?, … }`). Mirrors the test-server's own `linesGrid`
 * derivation so the mock deals the SAME dimensions the client draws, plus the in-play wild so `W`
 * can pay. Best-effort: no authored doc / odd config ⇒ `undefined` ⇒ the mock keeps its shared
 * default. `numRows` is the per-reel array, so `rows` is its max (a stepped board is a rectangle
 * tall enough to hold it).
 */
function projectGrid(
	protocol: MockProtocol,
	doc: GameConfigDoc | null,
	symbolFacts: SymbolFacts,
	projectKey: string,
	gameType: string | undefined,
): TestServerGameEntry['grid'] {
	// EVERY protocol that runs on the lines mock needs its grid — that mock's board dimensions are the
	// grid. `ways` was excluded here on the reasoning that it "needs nothing beyond the board", which
	// is backwards: the board IS what it needs, and without it a ways project silently fell back to
	// the shared `apps/lines` 5×3 no matter what it authored (the live `test3` drew 8×4 against a 5×3
	// deal). `cluster`/`scatter` additionally carry their `minCluster`/`adjacency`/`minCount` shape.
	//
	// `book` is the one real exception: it runs `createBookMock`, which owns its own board and
	// paylines, and reads only `symbolPaytable`, `symbols`, `potsOverlay` and the free-spins rule
	// (`projectBookFreeSpins`) — so that is all it gets beyond the shape the test server's `validGrid`
	// requires. Without the table the book mock paid and
	// DECLARED its captured table whatever `/config` authored, so the info page and the payouts could
	// disagree; without the pool it dealt, and could expand, a symbol `/config` marks unused.
	try {
		if (!doc) return undefined;
		const reels = Math.max(1, Math.round(Number(doc.numReels)));
		const rowsList = Array.isArray(doc.numRows) && doc.numRows.length ? doc.numRows : [3];
		const rows = Math.max(1, Math.round(Math.max(...rowsList)));
		// Per-column heights, padded to `reels` the way the config's own resolver does. Sent ONLY when
		// the columns actually differ, so a rectangular project's manifest entry is byte-identical to
		// before — the same discipline the config doc uses for every optional block.
		const perReel = Array.from({ length: reels }, (_unused, i) =>
			Math.max(1, Math.round(Number(rowsList[i] ?? rowsList[rowsList.length - 1]))),
		);
		const rowsPerReel = perReel.some((r) => r !== perReel[0]) ? perReel : undefined;
		const paylines = Object.values(doc.paylines ?? {});
		// A `cluster`, `scatter` or `ways` game legitimately has NO paylines, so the payline requirement
		// applies only where paylines are what pays. Requiring them everywhere is what would have made
		// such a project fall back to the shared lines grid and pay line wins. The mock generates a
		// full-coverage set from the dimensions for its own reveal shape; the evaluator ignores it.
		if (!Number.isFinite(reels)) return undefined;
		// A match-3 board deals from its own inputs in the project's OWN names (`match3MockInputs`):
		// none of the slot fields apply, and it has no lines. No inputs ⇒ no grid, and the match-3 mock
		// stands up on its built-in game.
		if (protocol === 'match3') {
			const match3 = match3MockInputs(doc);
			return match3 ? { reels, rows, paylines: [], match3 } : undefined;
		}
		if (protocol === 'book') {
			// Neither an authored table, a narrower pool, an overlay nor a free-spins departure ⇒ no grid
			// ⇒ the contract is exactly what it was before any existed; the pool is stated only when it
			// leaves a symbol out, and the overlay and free spins go LAST, so a project using none of
			// them is byte-identical.
			const symbolPaytable = projectSymbolPaytable(doc, bookMapping);
			const pool = projectLineSymbols(doc, bookMapping);
			const symbols =
				pool && Object.keys(bookMapping.symbols).some((name) => !pool.includes(name))
					? pool
					: undefined;
			// The book mock sells only its own buy, so a buy route alone composes no overlay.
			const potsOverlay = inServerNames(
				potsOverlayMockInputs(doc, { sellsBetModes: false }),
				bookMapping,
				projectKey,
			);
			// Last, after the overlay, so a project that departs from none of the free-spins defaults
			// keeps its grid byte-identical.
			const freeSpins = projectBookFreeSpins(doc, projectKey);
			const departs = Object.keys(freeSpins).length > 0;
			const winBoost = resolveWinBoost(doc);
			if (!symbolPaytable && !symbols && !potsOverlay && !departs && winBoost === 1) {
				return undefined;
			}
			return {
				reels,
				rows,
				paylines,
				...(symbolPaytable ? { symbolPaytable } : {}),
				...(symbols ? { symbols } : {}),
				...(potsOverlay ? { potsOverlay } : {}),
				...freeSpins,
				...(winBoost > 1 ? { winBoost } : {}),
			};
		}
		if (protocol === 'lines' && !paylines.length) return undefined;
		// A `holdAndWin`-KIND project — a lines game whose coin overlay deals its coins on the base
		// reels — runs on the Hold and Win engine, which deals from the block and the project's OWN
		// symbol names: none of the lines mock's server-vocabulary fields below apply. Its base game
		// pays lines, so it takes the board, the lines and the bet table. No block ⇒ no inputs, and the
		// test server deals the base game as lines. The base engine is the stored kind's (bonus-games
		// Phase 7a), so every other kind keeps exactly the contract it had. A coin overlay that drops
		// over it rides last, in the project's own names, and starts this engine's own respin modes.
		if (protocol === 'lines' && gameType === 'holdAndWin') {
			const holdAndWin = holdAndWinMockInputs(doc);
			const betModes = projectBetModes(doc, projectKey);
			const potsOverlay = holdAndWin && potsOverlayOf(doc) ? potsOverlayMockInputs(doc) : undefined;
			return {
				reels,
				rows,
				...(rowsPerReel ? { rowsPerReel } : {}),
				paylines,
				...(betModes ? { betModes } : {}),
				...(holdAndWin ? { holdAndWin } : {}),
				...(potsOverlay ? { potsOverlay } : {}),
			};
		}
		const wildRewrite = projectWildRewrite(doc, projectKey);
		const wild = projectWild(doc, ownNamedWilds(wildRewrite));
		// `stacked`: does this project have the stacked-picture reel mode ON? Gated on the SAME master
		// toggle the symbol bake reads (`stackedPictures.enabled` + ≥1 authored symbol) so the mock deals
		// tall-symbol runs — incl. guaranteed edge cutoffs — only for a project that actually stacks
		// pictures. Best-effort: a missing/empty symbols doc ⇒ no flag ⇒ the normal weighted deal.
		const stacked = symbolFacts.stacked;
		// `symbols`: the in-play line-symbol pool in the mock's SERVER vocabulary (PIC*/SCAT), so a
		// symbol the project marks UNUSED (off the strips) truly never lands against our own mock — and a
		// symbol it DOES use reaches the deal even when only the extended names can carry it.
		const symbols = projectLineSymbols(doc);
		// The cluster shape the mock evaluates against, straight from the project's declared win
		// model — so the mock pays the geometry `/config` says it pays, not a hardcoded guess.
		const model = resolveWinModel(doc);
		// Scatter is the only model that collects multipliers today, so the flag rides only for it —
		// a lines game declaring a multiplier symbol should not start dealing them.
		const multiplier = model.type === 'scatter' && projectMultiplier(doc, symbolFacts);
		const cluster =
			model.type === 'cluster'
				? { minCluster: model.minCluster, adjacency: model.adjacency }
				: undefined;
		// Scatter pays by COUNT anywhere, so the mock needs its threshold on top of the shared table.
		const scatter = model.type === 'scatter' ? { minCount: model.minCount } : undefined;
		// The project's own paytable, for EVERY win model. It used to ride with `scatter` alone, on
		// the reasoning that only a count-priced game needed values the mock's run-length table could
		// not stand in for. True as far as it went, but it left every lines/ways/cluster game paying
		// the mock's captured Hot Fruits numbers whatever `/config` authored — and it left the three
		// newly-mapped symbols (`H5`/`L3`/`L4` → `PIC8`/`PIC9`/`PIC10`) with no price row at all,
		// since the mock's own table has none for them. Same gap, one fix: the mock prices what the
		// project authored, and falls back to its own table per-symbol for anything unpriced.
		const symbolPaytable = projectSymbolPaytable(doc, projectLinesMapping(doc));
		const scatterPaytable = projectScatterPaytable(doc);
		const betModes = projectBetModes(doc, projectKey);
		// Last, so a project with free spins on three scatters keeps its grid byte-identical.
		const freeSpins = projectFreeSpins(doc, projectKey);
		// The Book-of parts, after everything else for the same reason. A lines game only: the mock
		// has no expanded-reel rule for another model, and `/config` refuses the block on one.
		const paysLines = model.type === 'lines';
		const expandingSymbol = paysLines ? projectExpandingSymbol(doc, projectKey) : undefined;
		const scatterWild = paysLines && projectScatterWild(doc);
		// The pots overlay composes over the lines mock as over the book mock (book-feature Phase 4),
		// its imported modes' names in the lines vocabulary. Last, so a project without it is unchanged.
		const potsOverlay = inServerNames(
			potsOverlayMockInputs(doc),
			projectLinesMapping(doc),
			projectKey,
		);
		// The Testing "Win chance", last and only when on, so every other contract is unchanged.
		const winBoost = resolveWinBoost(doc);
		return {
			reels,
			rows,
			...(rowsPerReel ? { rowsPerReel } : {}),
			paylines,
			...(wild ? { wild } : {}),
			...(stacked ? { stacked: true } : {}),
			...(symbols ? { symbols } : {}),
			...(multiplier ? { multiplier: true } : {}),
			...(cluster ?? {}),
			...(scatter ?? {}),
			...(symbolPaytable ? { symbolPaytable } : {}),
			...(scatterPaytable ? { scatterPaytable } : {}),
			...(betModes ? { betModes } : {}),
			...freeSpins,
			...(expandingSymbol ? { expandingSymbol } : {}),
			...(scatterWild ? { scatterWild: true } : {}),
			...wildRewrite,
			...(potsOverlay ? { potsOverlay } : {}),
			...(winBoost > 1 ? { winBoost } : {}),
		};
	} catch {
		return undefined;
	}
}

/**
 * Everything the test server's mock RGS needs to deal THIS project's game, as the manifest entry
 * carries it. `grid`/`cascade` are omitted — not defaulted — when the project never stated them, so
 * "un-authored" keeps meaning "the mock's own shared default decides", exactly as it did when this
 * was only ever computed at publish.
 */
export interface MockContract {
	protocol: MockProtocol;
	cascade?: boolean;
	grid?: TestServerGameEntry['grid'];
}

/**
 * Which client a contract is for. `published`: a player boot, which reads the project's published
 * snapshot. `live`: an authoring boot (`ie_authoring=1`) — and a standalone build, whose config was
 * baked from live data — which read the current authoring data.
 */
export type MockContractSource = 'published' | 'live';

/**
 * A resolved contract plus what it was actually read from, mirroring `/api/editor/runtime`'s
 * `X-IE-Runtime-Source`: `snapshot` (with its id), `live`, or `live-fallback` — a `published` ask for
 * a game with no readable snapshot, answered from live data exactly as that game's players are.
 */
export interface ResolvedMockContract extends MockContract {
	source: 'snapshot' | 'live' | 'live-fallback';
	snapshot?: string;
}

function deriveMockContract(
	protocol: MockProtocol,
	doc: GameConfigDoc | null,
	symbolFacts: SymbolFacts,
	projectKey: string,
	gameType: string | undefined,
): MockContract {
	// A rules-decided game has no RGS (§2.3): its entry serves the runtime only, and the test server's
	// `freePlay` mock refuses every request, whatever the project's kind would deal.
	if (resolveOutcome(doc) === 'rules') return { protocol: 'freePlay' };
	const grid = projectGrid(protocol, doc, symbolFacts, projectKey, gameType);
	const cascade = projectCascade(doc);
	return {
		protocol,
		...(grid ? { grid } : {}),
		...(cascade === undefined ? {} : { cascade }),
	};
}

/** `doc` with the snapshot's Testing block, which the normalizer drops (`withTesting`). */
const withTestingOf = (doc: GameConfigDoc | undefined, raw: unknown): GameConfigDoc | null =>
	doc ? withTesting(doc, raw) : null;

/**
 * The contract of one assembled runtime bundle — the config and symbols its client boots. Publish
 * calls this on the bundle it is about to freeze, so the manifest's fallback copy describes the
 * snapshot players are switched to, not whatever the live data says a moment later. `gameType` is
 * the project's stored kind: a `holdAndWin` one is dealt on the Hold and Win engine (`projectGrid`).
 */
export function mockContractOfBundle(
	protocol: MockProtocol,
	bundle: Pick<RuntimeBundle, 'config' | 'symbols'>,
	projectKey: string,
	gameType?: string,
): MockContract {
	// Normalized like the live read (`loadGameConfigDoc`) and the client (`getActiveGameConfig`): a
	// snapshot keeps the stored shape of its day, and a later migration in `normalize.ts` must reach
	// the mock the same way it reaches the game drawing it.
	return deriveMockContract(
		protocol,
		bundle.config ? withTestingOf(normalizeGameConfigDoc(bundle.config), bundle.config) : null,
		bundleSymbolFacts(bundle.symbols),
		projectKey,
		gameType,
	);
}

async function liveMockContract(
	protocol: MockProtocol,
	clientKey: string,
	projectKey: string,
	gameType: string,
): Promise<MockContract> {
	const doc = await loadGameConfigDoc(clientKey, projectKey).catch(() => null);
	const symbolFacts = doc ? await liveSymbolFacts(clientKey, projectKey) : NO_SYMBOL_FACTS;
	return deriveMockContract(protocol, doc, symbolFacts, projectKey, gameType);
}

/**
 * Resolve a project's mock contract for `source`. The ONE derivation — `/api/game-config/mock` serves
 * what this returns and `publishGame` snapshots the same derivation of the bundle it freezes, so the
 * fallback copy cannot describe a different game from the on-demand answer.
 *
 * `published` reads the snapshot through the SAME pointer + bundle caches the player boot uses
 * (`currentPointer` / `readSnapshotBundle`), so a republish or rollback reaches the mock on the same
 * clock it reaches players. An R2 failure throws rather than falling back to live: dealing the
 * unpublished board to players is the defect this exists to prevent, and the test server keeps its
 * current mock on an error.
 */
export async function resolveMockContract(
	projectKey: string,
	source: MockContractSource,
): Promise<ResolvedMockContract> {
	const clientKey = await clientKeyOf(projectKey);
	const gameType = await projectGameType(projectKey);
	const protocol = protocolFor(gameType);
	if (source === 'published') {
		const pointer = await currentPointer(clientKey, projectKey);
		const bundle = pointer
			? await readSnapshotBundle(clientKey, projectKey, pointer.current)
			: null;
		if (pointer && bundle) {
			return {
				...mockContractOfBundle(protocol, bundle, projectKey, gameType),
				source: 'snapshot',
				snapshot: pointer.current,
			};
		}
	}
	return {
		...(await liveMockContract(protocol, clientKey, projectKey, gameType)),
		source: source === 'live' ? 'live' : 'live-fallback',
	};
}
