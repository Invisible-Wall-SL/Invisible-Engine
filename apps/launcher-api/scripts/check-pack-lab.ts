/**
 * check:pack-lab — Invisible Pack Lab (`/packs`, `docs/design/pack-template.md` PK3): the page's
 * pure helpers, run on Game Maker's real pack config (`pack.json`).
 *
 *   pnpm --filter launcher-api check:pack-lab
 *
 *  1. EVERY BEAT, FIELD AND CHOICE HAS A NAME on the page, so a value added to the schema cannot
 *     show up as a blank control.
 *  2. THE EDITS STAY SPARSE AND SAVE AS THEY ARE: each edit leaves the doc exactly as a save would
 *     store it, a value put back to its preset leaves nothing behind, and a reset removes a beat.
 *  3. THE TIMELINE is the opening's beats end to end: no gap, no overlap, every card once, its
 *     lengths the authored ones, and a lone card with no flight out and no summary.
 *  4. THE REGISTRY: the tool, its stage, its roles and its guide (rule 9).
 */
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
	PACK_CARD_BEATS,
	PACK_COLOR_KEYS,
	PACK_ORDERS,
	PACK_PRESET_IDS,
	PACK_REVEAL_FIELDS,
	PACK_WORD_KEYS,
	normalizeGameConfigDoc,
	packCardBeats,
	packDraft,
	resolvePack,
	validateGameConfigDoc,
	type GameConfigDoc,
	type PackBeat,
} from 'game-config';
import { raritySteps } from 'engine-pack/src/mockBackend';
import { openingTimeline } from 'engine-pack/src/timeline';
import {
	addPackRarity,
	movePackRarity,
	rarityIdProblem,
	removePackRarity,
	renamePackRarity,
	resetRevealBeat,
	setPackColor,
	setPackTier,
	setPackWord,
	setRevealOrder,
	setRevealPreset,
	setRevealValue,
} from '../src/routes/(app)/config/packDoc.ts';
import {
	BEAT_COLORS,
	BEAT_HELP,
	BEAT_LABELS,
	COLOR_LABELS,
	FIELD_LABELS,
	OPTION_LABELS,
	WORD_LABELS,
} from '../src/routes/(app)/packs/beats.ts';
import { ROLE_TOOLS, TOOLS, TOOL_STAGES, toolDocPath } from '../src/lib/roles.ts';

let passes = 0;
let fails = 0;
const check = (name: string, ok: boolean, detail = ''): void => {
	if (ok) passes++;
	else {
		fails++;
		console.error(`  FAIL  ${name}${detail ? ` — ${detail}` : ''}`);
	}
};
const canon = (v: unknown): string =>
	JSON.stringify(v, (_k, value: unknown) =>
		value && typeof value === 'object' && !Array.isArray(value)
			? Object.fromEntries(
					Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)),
				)
			: value,
	);
const same = (name: string, actual: unknown, expected: unknown): void =>
	check(name, canon(actual) === canon(expected), `${canon(actual)} ≠ ${canon(expected)}`);

const here = (rel: string) => fileURLToPath(new URL(rel, import.meta.url));
const sample = normalizeGameConfigDoc(
	JSON.parse(readFileSync(here('../src/lib/data/gameConfig/pack.json'), 'utf8')),
) as GameConfigDoc;
const fresh = (): GameConfigDoc => JSON.parse(JSON.stringify(sample)) as GameConfigDoc;
const BEATS = Object.keys(PACK_REVEAL_FIELDS) as PackBeat[];

// ── 1. The names ─────────────────────────────────────────────────────────────────────────────────
for (const beat of BEATS) {
	check(
		`1. ${beat} has a label, a colour and a help text`,
		Boolean(BEAT_LABELS[beat] && BEAT_COLORS[beat] && BEAT_HELP[beat]),
	);
	for (const [name, field] of Object.entries(PACK_REVEAL_FIELDS[beat])) {
		check(`1. ${beat}.${name} has a label`, Boolean(FIELD_LABELS[name]));
		if (field.kind === 'choice')
			for (const option of field.options)
				check(`1. ${beat}.${name}: ${option} has a label`, Boolean(OPTION_LABELS[option]));
	}
}
for (const order of PACK_ORDERS) check(`1. order ${order}`, Boolean(OPTION_LABELS[order]));
for (const key of PACK_COLOR_KEYS) check(`1. colour ${key}`, Boolean(COLOR_LABELS[key]));
for (const key of PACK_WORD_KEYS) check(`1. word ${key}`, Boolean(WORD_LABELS[key]));

// ── 2. The edits ─────────────────────────────────────────────────────────────────────────────────
const edited = (name: string, edit: (doc: GameConfigDoc) => void): GameConfigDoc => {
	const doc = fresh();
	edit(doc);
	same(`2. ${name}: as a save stores it`, normalizeGameConfigDoc(doc), doc);
	same(
		`2. ${name}: no new error`,
		validateGameConfigDoc(doc).filter((i) => i.severity === 'error'),
		validateGameConfigDoc(sample).filter((i) => i.severity === 'error'),
	);
	return doc;
};
const rarity = resolvePack(sample.pack).rarities[2].id;
for (const preset of PACK_PRESET_IDS) {
	const base = edited(`preset ${preset}`, (doc) => setRevealPreset(doc, preset));
	const from = resolvePack(base.pack).reveal;
	check(`2. preset ${preset}: chosen`, from.preset === preset);
	for (const beat of BEATS)
		for (const [name, field] of Object.entries(PACK_REVEAL_FIELDS[beat])) {
			const was = (from[beat] as Record<string, unknown>)[name];
			const next =
				field.kind === 'flag'
					? !was
					: field.kind === 'choice'
						? field.options.find((o) => o !== was)!
						: was === field.max
							? field.min
							: field.max;
			const perCard = PACK_CARD_BEATS.some((b) => b === beat);
			for (const only of perCard ? [undefined, rarity] : [undefined]) {
				const label = `${preset} ${beat}.${name}${only ? ` for ${only}` : ''}`;
				const doc = edited(label, (d) => {
					setRevealPreset(d, preset);
					setRevealValue(d, beat, name, next, only);
				});
				const { reveal } = resolvePack(doc.pack);
				const read = only
					? packCardBeats(reveal, only)[beat as (typeof PACK_CARD_BEATS)[number]]
					: reveal[beat];
				same(`2. ${label}: takes`, (read as Record<string, unknown>)[name], next);
				resetRevealBeat(doc, beat, only);
				same(
					`2. ${label}: the reset takes it back`,
					resolvePack(doc.pack).reveal[beat],
					from[beat],
				);
				if (!only) {
					const back = fresh();
					setRevealPreset(back, preset);
					setRevealValue(back, beat, name, next);
					setRevealValue(back, beat, name, was as string | number | boolean);
					same(
						`2. ${label}: put back leaves nothing`,
						packDraft(back.pack).reveal,
						packDraft(base.pack).reveal,
					);
				}
			}
		}
}
edited('order', (doc) => setRevealOrder(doc, PACK_ORDERS.at(-1)!));
edited('a colour', (doc) => setPackColor(doc, PACK_COLOR_KEYS[0], '#123456'));
edited('a word', (doc) => setPackWord(doc, PACK_WORD_KEYS[0], 'Ouvrir'));
const cards = edited('cards in a pack', (doc) => setPackTier(doc, 0, 'cards', '4'));
check('2. cards in a pack: takes', resolvePack(cards.pack).tiers[0].cards === 4);

const ladderOf = (doc: GameConfigDoc) => resolvePack(doc.pack).rarities.map((r) => r.id);
const LADDER = ladderOf(sample);
const top = LADDER.length - 1;
const added = edited('a sixth rarity', (doc) => {
	addPackRarity(doc);
	renamePackRarity(doc, top + 1, 'mythic');
	movePackRarity(doc, top + 1, -1);
});
same('2. a sixth rarity: named and moved', ladderOf(added), [
	...LADDER.slice(0, top),
	'mythic',
	LADDER[top],
]);
const slowTop = (doc: GameConfigDoc) => setRevealValue(doc, 'hold', 'seconds', 4, LADDER[top]);
const renamed = edited('a rarity renamed', (doc) => {
	slowTop(doc);
	renamePackRarity(doc, top, 'best');
});
check(
	'2. a rarity renamed: keeps its own beats',
	packCardBeats(resolvePack(renamed.pack).reveal, 'best').hold.seconds === 4,
);
const removed = edited('a rarity removed', (doc) => {
	slowTop(doc);
	removePackRarity(doc, top);
});
same('2. a rarity removed: its beats go too', packDraft(removed.pack).reveal.rarities, undefined);
check(
	'2. a taken or unusable id is refused',
	Boolean(rarityIdProblem(fresh(), 0, LADDER[1]) && rarityIdProblem(fresh(), 0, 'Très rare')),
);
for (const [count, steps] of [
	[1, []],
	[2, [1]],
	[5, [1, 2, 5, 20]],
] as const)
	same(`2. the demo's steps on a ladder of ${count}`, raritySteps(count), steps);
check(
	'2. the demo reaches the top of a ladder of eight',
	raritySteps(8).length === 7 && raritySteps(8).every((v, i, all) => i === 0 || v > all[i - 1]),
);

// ── 3. The timeline ──────────────────────────────────────────────────────────────────────────────
for (const preset of PACK_PRESET_IDS)
	for (const ranks of [[3], [0, 1, 4]]) {
		const doc = fresh();
		setRevealPreset(doc, preset);
		const { reveal, rarities } = resolvePack(doc.pack);
		const ids = rarities.map((r) => r.id);
		const spans = openingTimeline(reveal, ids, ranks);
		const label = `3. ${preset}, ${ranks.length} card(s)`;
		check(
			`${label}: end to end`,
			spans.every((s, i) => s.end > s.start && s.start === (spans[i - 1]?.end ?? 0)),
		);
		const several = ranks.length > 1;
		same(
			`${label}: every card is held once`,
			spans.filter((s) => s.beat === 'hold').map((s) => s.card),
			ranks.map((_unused, i) => i),
		);
		same(
			`${label}: flights out`,
			spans.filter((s) => s.beat === 'cardOut').length,
			several ? ranks.length : 0,
		);
		check(`${label}: a summary`, spans.some((s) => s.beat === 'summary') === several);
		for (const s of spans.filter((x) => x.beat === 'cardIn'))
			check(
				`${label}: card ${s.card} flies in for its own seconds`,
				Math.abs(s.end - s.start - packCardBeats(reveal, ids[ranks[s.card!]]).cardIn.seconds) <
					1e-9,
			);
	}

// ── 4. The registry ──────────────────────────────────────────────────────────────────────────────
check('4. the tool is /packs', TOOLS.packs.url === '/packs', String(TOOLS.packs.url));
check(
	'4. in one stage of the launcher',
	TOOL_STAGES.filter((stage) => stage.tools.includes('packs')).length === 1,
);
for (const [role, tools] of Object.entries(ROLE_TOOLS))
	if (tools.includes('gameConfig'))
		check(`4. ${role} holds it with Game Config`, tools.includes('packs'));
const guide = toolDocPath('packs');
check(
	`4. its guide exists (${guide})`,
	Boolean(guide) && existsSync(here(`../../../docs/tools/${guide!.split('/').pop()}.md`)),
);

console.log(`check:pack-lab — ${passes} passed, ${fails} failed`);
if (fails) process.exit(1);
