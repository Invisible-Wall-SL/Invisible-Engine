import { isObject, num } from './normalizeParts';
import type { GameConfigIssue } from './validate';

/**
 * How a pack's opening PLAYS (`docs/design/pack-template.md` §6): the `reveal` of a pack game's
 * `pack` block. It is an ordered, closed list of beats the game's stage knows how to draw, each
 * with a few values; there is no script in it. An author starts from a preset and stores only what
 * they changed, so a better preset reaches every game that never touched that value.
 *
 * Distances are in card heights and places are named anchors, so one reveal fits a phone and a
 * desktop.
 */

export const PACK_EASINGS = ['linear', 'in', 'out', 'inOut', 'backOut'] as const;
export type PackEasing = (typeof PACK_EASINGS)[number];

/** Where a card comes from or goes to: the open pack, the pile of cards already seen, or off a side. */
export const PACK_ANCHORS = [
	'pack',
	'stack',
	'offLeft',
	'offRight',
	'offTop',
	'offBottom',
] as const;
export type PackAnchor = (typeof PACK_ANCHORS)[number];

/** Which cards of a pack the player sees first. */
export const PACK_ORDERS = ['asDealt', 'bestLast'] as const;

type NumberField = { kind: 'number'; min: number; max: number };
type ChoiceField = { kind: 'choice'; options: readonly string[] };
type FlagField = { kind: 'flag' };
export type PackRevealField = NumberField | ChoiceField | FlagField;

const n = (min: number, max: number): NumberField => ({ kind: 'number', min, max });
const c = (options: readonly string[]): ChoiceField => ({ kind: 'choice', options });
const flag: FlagField = { kind: 'flag' };
const seconds = n(0.05, 5);

/** Every beat, in the order it plays, and what each of its values may be. */
export const PACK_REVEAL_FIELDS = {
	/** The wrapper: how the player opens it and how hard it bursts. */
	open: {
		by: c(['slice', 'tap', 'auto']),
		seconds,
		shake: n(0, 2),
		flash: n(0, 1),
		sparks: n(0, 200),
	},
	/** The open pack climbs the rarity ladder up to the card about to come out. */
	ladder: { on: flag, seconds, shake: n(0, 2), flash: n(0, 1) },
	/** The card arrives: `rise` lifts it out of the pack, `flyIn` throws it in from `from`. */
	cardIn: {
		by: c(['rise', 'flyIn']),
		from: c(PACK_ANCHORS),
		seconds,
		easing: c(PACK_EASINGS),
		arc: n(-2, 2),
		spin: n(-3, 3),
	},
	/** The card turns face up: by a tap, by itself after `delay`, or it `arrives` face up. */
	flip: { by: c(['tap', 'auto', 'arrives']), delay: n(0, 5), seconds },
	/** How long a card that is face up stays before the next one. A tap always moves on. */
	hold: { by: c(['tap', 'auto']), seconds: n(0, 10) },
	/** The card leaves. Not played for a pack of one card, which stays for the result. */
	cardOut: { to: c(PACK_ANCHORS), seconds, easing: c(PACK_EASINGS), arc: n(-2, 2), spin: n(-3, 3) },
	/** Every card of the pack comes back together. Not played for a pack of one card. */
	summary: {
		layout: c(['grid', 'row', 'fan']),
		from: c(PACK_ANCHORS),
		seconds,
		stagger: n(0, 1),
		easing: c(PACK_EASINGS),
		arc: n(-2, 2),
		spin: n(-3, 3),
	},
} as const satisfies Record<string, Record<string, PackRevealField>>;

type FieldValue<F> = F extends { kind: 'number' }
	? number
	: F extends { kind: 'flag' }
		? boolean
		: F extends { options: readonly (infer O)[] }
			? O
			: never;

export type PackBeat = keyof typeof PACK_REVEAL_FIELDS;

/** The choices are narrowed here because `c()` widens them to `string`. */
type Narrow = {
	open: { by: 'slice' | 'tap' | 'auto' };
	ladder: object;
	cardIn: { by: 'rise' | 'flyIn'; from: PackAnchor; easing: PackEasing };
	flip: { by: 'tap' | 'auto' | 'arrives' };
	hold: { by: 'tap' | 'auto' };
	cardOut: { to: PackAnchor; easing: PackEasing };
	summary: { layout: 'grid' | 'row' | 'fan'; from: PackAnchor; easing: PackEasing };
};

export type PackBeats = {
	[B in PackBeat]: Omit<
		{
			-readonly [K in keyof (typeof PACK_REVEAL_FIELDS)[B]]: FieldValue<
				(typeof PACK_REVEAL_FIELDS)[B][K]
			>;
		},
		keyof Narrow[B]
	> &
		Narrow[B];
};

/** The beats that play once per card, so a rarity may change them. */
export const PACK_CARD_BEATS = ['ladder', 'cardIn', 'flip', 'hold', 'cardOut'] as const;
export type PackCardBeat = (typeof PACK_CARD_BEATS)[number];

type BeatOverrides<B extends PackBeat = PackBeat> = { [K in B]?: Partial<PackBeats[K]> };

export type PackPresetId = 'sliceAndRise' | 'revealEach';

export type PackReveal = BeatOverrides & {
	/** Unset ⇒ {@link PACK_DEFAULT_PRESET}. */
	preset?: PackPresetId;
	order?: (typeof PACK_ORDERS)[number];
	/** What plays differently for a card of one rarity, by the rarity's id. */
	rarities?: Record<string, BeatOverrides<PackCardBeat>>;
};

export type ResolvedPackReveal = PackBeats & {
	preset: PackPresetId;
	order: (typeof PACK_ORDERS)[number];
	rarities: Record<string, BeatOverrides<PackCardBeat>>;
};

type Preset = Omit<ResolvedPackReveal, 'preset' | 'rarities'> & {
	label: string;
	/** What the best rarities play differently: the top of the ladder first, whatever it is called. */
	best: readonly BeatOverrides<PackCardBeat>[];
};

export const PACK_PRESETS: Readonly<Record<PackPresetId, Preset>> = Object.freeze<
	Record<PackPresetId, Preset>
>({
	sliceAndRise: {
		label: 'Slice and rise',
		order: 'asDealt',
		open: { by: 'slice', seconds: 0.6, shake: 0.8, flash: 1, sparks: 80 },
		ladder: { on: true, seconds: 0.55, shake: 0.35, flash: 0.5 },
		cardIn: { by: 'rise', from: 'pack', seconds: 1.15, easing: 'inOut', arc: 0, spin: 0 },
		flip: { by: 'tap', delay: 0.3, seconds: 0.7 },
		hold: { by: 'tap', seconds: 1 },
		cardOut: { to: 'offLeft', seconds: 0.4, easing: 'in', arc: 0.1, spin: 0 },
		summary: {
			layout: 'grid',
			from: 'offBottom',
			seconds: 0.6,
			stagger: 0.08,
			easing: 'out',
			arc: 0,
			spin: 0,
		},
		best: [],
	},
	revealEach: {
		label: 'Reveal each, then all',
		order: 'bestLast',
		open: { by: 'slice', seconds: 0.6, shake: 1, flash: 1, sparks: 120 },
		ladder: { on: true, seconds: 0.26, shake: 0.35, flash: 0.35 },
		cardIn: { by: 'flyIn', from: 'pack', seconds: 0.7, easing: 'backOut', arc: 0.12, spin: 1 },
		flip: { by: 'auto', delay: 0.12, seconds: 0.5 },
		hold: { by: 'auto', seconds: 0.85 },
		cardOut: { to: 'offLeft', seconds: 0.42, easing: 'in', arc: 0.25, spin: -0.5 },
		summary: {
			layout: 'grid',
			from: 'offBottom',
			seconds: 0.75,
			stagger: 0.11,
			easing: 'backOut',
			arc: 0.3,
			spin: 1,
		},
		best: [
			{ ladder: { seconds: 0.45, shake: 0.6 }, hold: { seconds: 2.2 } },
			{ ladder: { seconds: 0.36 }, hold: { seconds: 1.4 } },
		],
	},
});

export const PACK_PRESET_IDS = Object.keys(PACK_PRESETS) as PackPresetId[];
export const PACK_DEFAULT_PRESET: PackPresetId = 'sliceAndRise';

const BEATS = Object.keys(PACK_REVEAL_FIELDS) as PackBeat[];
const fieldsOf = (beat: PackBeat) =>
	Object.entries(PACK_REVEAL_FIELDS[beat]) as [string, PackRevealField][];

/** The value as the field holds it (a number out of range is brought into it), or `undefined`. */
const readField = (field: PackRevealField, raw: unknown): string | number | boolean | undefined => {
	if (field.kind === 'flag') return typeof raw === 'boolean' ? raw : undefined;
	if (field.kind === 'choice') return field.options.find((o) => o === raw);
	const value = num(raw);
	return value === undefined ? undefined : Math.min(field.max, Math.max(field.min, value));
};

/** What `raw` changes in `beats`, compared with the values it would otherwise have. */
const departures = <B extends PackBeat>(
	raw: Record<string, unknown>,
	beats: readonly B[],
	base: (beat: B) => Record<string, unknown>,
): BeatOverrides<B> => {
	const out: Record<string, Record<string, unknown>> = {};
	for (const beat of beats) {
		const given = raw[beat];
		if (!isObject(given)) continue;
		const from = base(beat);
		for (const [key, field] of fieldsOf(beat)) {
			const value = readField(field, given[key]);
			if (value !== undefined && value !== from[key]) (out[beat] ??= {})[key] = value;
		}
	}
	return out as BeatOverrides<B>;
};

const presetOf = (raw: Record<string, unknown>): PackPresetId =>
	PACK_PRESET_IDS.find((p) => p === raw.preset) ?? PACK_DEFAULT_PRESET;

/** The preset's `best` on a ladder of these rarities, lowest first; the lowest is never one of them. */
const bestOf = (
	preset: Preset,
	ladder: readonly string[],
): Record<string, BeatOverrides<PackCardBeat>> =>
	Object.fromEntries(
		preset.best
			.slice(0, Math.max(0, ladder.length - 1))
			.map((beats, i) => [ladder[ladder.length - 1 - i], beats]),
	);

/** The authored `reveal`, less everything that equals its preset; `undefined` when nothing is left. */
export function normalizePackReveal(
	raw: unknown,
	ladder: readonly string[],
): PackReveal | undefined {
	if (!isObject(raw)) return undefined;
	const presetId = presetOf(raw);
	const preset = PACK_PRESETS[presetId];
	const out: PackReveal = departures(raw, BEATS, (beat) => preset[beat]);
	if (presetId !== PACK_DEFAULT_PRESET) out.preset = presetId;
	const order = PACK_ORDERS.find((o) => o === raw.order);
	if (order && order !== preset.order) out.order = order;
	if (isObject(raw.rarities)) {
		const best = bestOf(preset, ladder);
		const rarities: NonNullable<PackReveal['rarities']> = {};
		for (const [id, given] of Object.entries(raw.rarities)) {
			if (!isObject(given)) continue;
			const changed = departures(given, PACK_CARD_BEATS, (beat) => ({
				...preset[beat],
				...out[beat],
				...best[id]?.[beat],
			}));
			if (Object.keys(changed).length) rarities[id] = changed;
		}
		if (Object.keys(rarities).length) out.rarities = rarities;
	}
	return Object.keys(out).length ? out : undefined;
}

const overlay = <B extends PackBeat>(
	base: PackBeats[B],
	...over: (Partial<PackBeats[B]> | undefined)[]
): PackBeats[B] => Object.assign({}, base, ...over);

/** The whole reveal, its preset filled in. */
export function resolvePackReveal(
	reveal: PackReveal | null | undefined,
	ladder: readonly string[],
): ResolvedPackReveal {
	const r = normalizePackReveal(reveal, ladder) ?? {};
	const presetId = r.preset ?? PACK_DEFAULT_PRESET;
	const preset = PACK_PRESETS[presetId];
	const best = bestOf(preset, ladder);
	const rarities: ResolvedPackReveal['rarities'] = {};
	for (const id of new Set([...Object.keys(best), ...Object.keys(r.rarities ?? {})])) {
		const beats: Record<string, unknown> = {};
		for (const beat of PACK_CARD_BEATS) {
			const merged = { ...best[id]?.[beat], ...r.rarities?.[id]?.[beat] };
			if (Object.keys(merged).length) beats[beat] = merged;
		}
		rarities[id] = beats as BeatOverrides<PackCardBeat>;
	}
	return {
		preset: presetId,
		order: r.order ?? preset.order,
		open: overlay<'open'>(preset.open, r.open),
		ladder: overlay<'ladder'>(preset.ladder, r.ladder),
		cardIn: overlay<'cardIn'>(preset.cardIn, r.cardIn),
		flip: overlay<'flip'>(preset.flip, r.flip),
		hold: overlay<'hold'>(preset.hold, r.hold),
		cardOut: overlay<'cardOut'>(preset.cardOut, r.cardOut),
		summary: overlay<'summary'>(preset.summary, r.summary),
		rarities,
	};
}

/** The beats one card plays: the reveal's, with what its rarity changes. */
export function packCardBeats(
	reveal: ResolvedPackReveal,
	rarity: string,
): Pick<PackBeats, PackCardBeat> {
	const over = reveal.rarities[rarity] ?? {};
	return {
		ladder: overlay<'ladder'>(reveal.ladder, over.ladder),
		cardIn: overlay<'cardIn'>(reveal.cardIn, over.cardIn),
		flip: overlay<'flip'>(reveal.flip, over.flip),
		hold: overlay<'hold'>(reveal.hold, over.hold),
		cardOut: overlay<'cardOut'>(reveal.cardOut, over.cardOut),
	};
}

/** What is wrong with a `reveal` as an author submitted it, before the reader drops or clamps it. */
export function validatePackReveal(
	raw: unknown,
	path: string,
	rarityIds: readonly string[],
): GameConfigIssue[] {
	if (raw === undefined || raw === null) return [];
	if (!isObject(raw))
		return [{ severity: 'error', path, message: 'The reveal must be an object.' }];
	const issues: GameConfigIssue[] = [];
	const add = (severity: GameConfigIssue['severity'], at: string, message: string) =>
		issues.push({ severity, path: `${path}.${at}`, message });
	const checkBeats = (
		given: Record<string, unknown>,
		beats: readonly PackBeat[],
		known: readonly string[],
		prefix: string,
	) => {
		for (const [key, value] of Object.entries(given)) {
			const beat = beats.find((b) => b === key);
			if (!beat) {
				if (!known.includes(key)) add('warning', `${prefix}${key}`, 'Not a beat of the opening.');
				continue;
			}
			if (!isObject(value)) {
				add('error', `${prefix}${beat}`, 'A beat must be an object.');
				continue;
			}
			const fields = new Map(fieldsOf(beat));
			for (const [name, v] of Object.entries(value)) {
				const at = `${prefix}${beat}.${name}`;
				const field = fields.get(name);
				if (!field) add('warning', at, `Not a value of the ${beat} beat.`);
				else if (field.kind === 'flag' && typeof v !== 'boolean') add('error', at, 'On or off.');
				else if (field.kind === 'choice' && !field.options.some((o) => o === v))
					add('error', at, `One of ${field.options.join(', ')}.`);
				else if (field.kind === 'number' && readField(field, v) !== v)
					add('error', at, `A number from ${field.min} to ${field.max}.`);
			}
		}
	};
	if (raw.preset !== undefined && !PACK_PRESET_IDS.some((p) => p === raw.preset))
		add('error', 'preset', `One of ${PACK_PRESET_IDS.join(', ')}.`);
	if (raw.order !== undefined && !PACK_ORDERS.some((o) => o === raw.order))
		add('error', 'order', `One of ${PACK_ORDERS.join(', ')}.`);
	checkBeats(raw, BEATS, ['preset', 'order', 'rarities'], '');
	if (raw.rarities !== undefined && !isObject(raw.rarities))
		add('error', 'rarities', 'The changes per rarity must be an object.');
	else if (isObject(raw.rarities))
		for (const [id, given] of Object.entries(raw.rarities)) {
			if (!rarityIds.includes(id))
				add('warning', `rarities.${id}`, `The ladder has no rarity "${id}".`);
			if (!isObject(given)) add('error', `rarities.${id}`, 'A rarity’s changes must be an object.');
			else checkBeats(given, PACK_CARD_BEATS, [], `rarities.${id}.`);
		}
	return issues;
}
