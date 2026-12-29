/**
 * Offline fixture for the PACK block: a pack-opening game's authored shelf and look
 * (`src/packGame.ts`, `docs/design/pack-template.md` §2). Run:
 *   pnpm --filter launcher-api exec tsx ../../packages/game-config/pack.fixture.ts
 *
 * SEVEN claims:
 *
 *  1. NOTHING AUTHORED IS PACK LAB AS IT SHIPS TODAY. The defaults are the theme and the demo tiers
 *     `apps/pack-rip` carried in code before this block existed, so the page that reads them draws
 *     and deals exactly what it did.
 *  2. THE DEFAULTS STAY LIVE. A value equal to its default is not stored, so a project that only
 *     looked at the tool gets the next default.
 *  3. THE READER DROPS, IT NEVER FAILS. An unreadable tier, colour or word goes; the rest of the
 *     block resolves.
 *  4. THE SHELF AND THE LADDER ARE WHOLE LISTS. An authored list replaces the default one; it is
 *     never merged by id, or a removed tier would come back.
 *  5. THE VALIDATOR REFUSES WHAT THE READER WOULD HIDE: a tier with no price, two tiers at one
 *     price (a won pack is of a strictly higher tier), demo rewards that do not line up with the
 *     demo chances.
 *  6. THE BLOCK LIVES ONLY IN A PACK GAME'S CONFIG. A `family: 'pack'` doc needs no symbol board,
 *     is decided by the game server, and shows only its own `/config` section; any other family
 *     drops a `pack` block it is handed.
 *  7. THE OPENING IS A PRESET AND WHAT WAS CHANGED. No `reveal` is today's opening, value for value;
 *     a value equal to its preset is not stored; a rarity changes only its own cards; the validator
 *     refuses what the reader would drop or clamp.
 */

import { resolveFamily, resolveOutcome } from './src/family.ts';
import { configSectionsOf } from './src/familySections.ts';
import { normalizeGameConfigDoc } from './src/normalize.ts';
import { validateGameConfigDoc } from './src/validate.ts';
import {
	PACK_DEFAULTS,
	PACK_PRESETS,
	packCardBeats,
	packDraft,
	normalizePack,
	resolvePack,
	validatePack,
	type PackBlock,
} from './src/packGame.ts';

let failures = 0;
const check = (label: string, actual: unknown, expected: unknown): void => {
	const a = JSON.stringify(actual);
	const e = JSON.stringify(expected);
	if (a === e) {
		console.log(`  ok  ${label}`);
		return;
	}
	failures += 1;
	console.log(`FAIL  ${label}\n        expected ${e}\n        actual   ${a}`);
};

const errors = (raw: unknown) =>
	validatePack(raw)
		.filter((i) => i.severity === 'error')
		.map((i) => i.path);

console.log('\n1. nothing authored is Pack Lab as it ships today');
// With no card list, the demo deals a blank card for each rarity.
const blank = PACK_DEFAULTS.rarities.map((_rarity, i) => ({
	id: `card${i + 1}`,
	name: `Card ${i + 1}`,
}));
check('no block', resolvePack(undefined), { ...PACK_DEFAULTS, cards: blank });
check('an empty block', resolvePack({}), { ...PACK_DEFAULTS, cards: blank });
check(
	'the shelf',
	resolvePack(undefined).tiers.map((t) => `${t.id}:${t.price}`),
	['core:5', 'rare:10', 'epic:20', 'mythic:50', 'apex:100'],
);
check(
	'the ladder',
	resolvePack(undefined).rarities.map((r) => `${r.id}:${r.foil}`),
	['common:none', 'uncommon:glitter', 'rare:metal', 'epic:holo', 'legendary:holo'],
);
check('the defaults validate', validatePack(PACK_DEFAULTS), []);
check(
	'resolving never hands out the defaults themselves',
	resolvePack(undefined).tiers[0] === PACK_DEFAULTS.tiers[0],
	false,
);

console.log('\n2. the defaults stay live');
check('a block equal to the defaults', normalizePack(structuredClone(PACK_DEFAULTS)), undefined);
check('junk', normalizePack('pack'), undefined);
check(
	'only the departures are stored',
	normalizePack({
		title: ' Vault ',
		currency: 'eur',
		colors: { background: '#050508', panel: '#FFF' },
		words: { rip: 'Rip pack', openNext: 'Next' },
	}),
	{ title: 'Vault', colors: { panel: '#ffffff' }, words: { openNext: 'Next' } },
);

console.log('\n3. the reader drops, it never fails');
const messy = normalizePack({
	currency: 'euros',
	colors: { text: 'white', sparkle: '#fff' },
	words: { rip: 7, nonsense: 'x' },
	cardBack: '  art/back.png ',
	tiers: [
		{ id: 'one', name: 'One', price: 3, color: '#abc' },
		{ id: 'one', name: 'Again', price: 4, color: '#abc' },
		{ id: 'Bad Id', name: 'Bad', price: 5, color: '#abc' },
		{ id: 'free', name: 'Free', price: 0, color: '#abc' },
		{ id: 'two', price: 9, color: 'teal', rewards: [9, 1, 3], tagline: ' Hi ' },
		'three',
	],
	rarities: [{ id: 'plain' }, { id: 'shiny', label: 'Shiny', foil: 'chrome', glow: 4 }],
	later: true,
});
check('what survives', messy, {
	cardBack: 'art/back.png',
	tiers: [
		{ id: 'one', name: 'One', price: 3, color: '#aabbcc' },
		{ id: 'two', name: 'two', price: 9, color: '#9aa4c0', tagline: 'Hi', rewards: [1, 3, 9] },
	],
	rarities: [
		{ id: 'plain', label: 'plain', color: '#c9ced8', foil: 'none', glow: 0 },
		{ id: 'shiny', label: 'Shiny', color: '#c9ced8', foil: 'none', glow: 1 },
	],
});
check('normalizing twice changes nothing', normalizePack(messy), messy);

console.log('\n4. the shelf and the ladder are whole lists');
const two: PackBlock = {
	tiers: [
		{ id: 'bronze', name: 'Bronze', price: 2, color: '#aa7744' },
		{ id: 'core', name: 'Core', price: 5, color: '#69d7cc', rewards: [1, 5, 15, 20, 50, 100] },
	],
};
check(
	'an authored shelf replaces the default one',
	resolvePack(two).tiers.map((t) => t.id),
	['bronze', 'core'],
);
check(
	'a tier with no demo rewards climbs from its price',
	resolvePack(two).tiers[0].rewards,
	[1, 2, 5, 10, 20, 50],
);
check(
	'…and an authored ladder is kept',
	resolvePack(two).tiers[1].rewards,
	[1, 5, 15, 20, 50, 100],
);
check(
	'a cheap tier still climbs, one reward per demo chance',
	resolvePack({ tiers: [{ id: 'penny', name: 'Penny', price: 1, color: '#ffffff' }] }).tiers[0]
		.rewards,
	[1, 2, 3, 5, 10, 25],
);
check(
	'demo rewards follow the number of demo chances',
	resolvePack({ ...two, demoWeights: [70, 25, 5] }).tiers.map((t) => t.rewards.length),
	[3, 3],
);

console.log('\n5. the validator refuses what the reader would hide');
check('nothing to check', validatePack(undefined), []);
check('not an object', errors([]), ['pack']);
check(
	'tiers',
	errors({
		tiers: [
			{ id: 'a', name: 'A', price: 5, color: '#fff' },
			{ id: 'a', name: '', price: 5, color: 'red' },
			{ id: 'B', name: 'B', color: '#fff', rewards: [1, 2] },
		],
	}),
	[
		'pack.tiers.1.name',
		'pack.tiers.1.color',
		'pack.tiers.2.id',
		'pack.tiers.2.price',
		'pack.tiers.2.rewards',
		'pack.tiers',
		'pack.tiers',
	],
);
check('an empty shelf', errors({ tiers: [] }), ['pack.tiers']);
check(
	'rarities',
	errors({ rarities: [{ id: 'x', label: 'X', color: '#fff', foil: 'chrome', glow: 2 }] }),
	['pack.rarities.0.foil', 'pack.rarities.0.glow'],
);
check('currency and locale', errors({ currency: 'EURO', locale: 'not a locale' }), [
	'pack.currency',
	'pack.locale',
]);
check(
	'an out-of-order shelf is a warning, not a refusal',
	validatePack({
		tiers: [
			{ id: 'b', name: 'B', price: 9, color: '#fff' },
			{ id: 'a', name: 'A', price: 5, color: '#fff' },
		],
	}).map((i) => i.severity),
	['warning'],
);

console.log("\n6. the block lives only in a pack game's config");
const game = normalizeGameConfigDoc({ family: 'pack', outcome: 'rules', pack: two });
check('a pack doc needs no symbol board', game !== undefined, true);
check('…it is a pack game', game && resolveFamily(game), 'pack');
check(
	'…decided by the game server, whatever it was handed',
	game && [game.outcome, resolveOutcome(game)],
	[undefined, 'rgs'],
);
check('…and keeps its block', game?.pack, normalizePack(two));
check('…and shows its own section and the currency', game && [...configSectionsOf(game)], [
	'pack',
	'currency',
]);
check('…and validates', game && validateGameConfigDoc(game), []);
check(
	'a pack game with nothing authored stores no block',
	normalizeGameConfigDoc({ family: 'pack', pack: structuredClone(PACK_DEFAULTS) }),
	normalizeGameConfigDoc({ family: 'pack' }),
);
check(
	'another family drops the block',
	normalizeGameConfigDoc({ family: 'card', outcome: 'rules', pack: two })?.pack,
	undefined,
);
check('an edited draft stores what it was', normalizePack(packDraft(two)), normalizePack(two));
check('…and an untouched one stores nothing', normalizePack(packDraft(undefined)), undefined);

console.log('\n7. the opening is a preset and what was changed');
const today = resolvePack(undefined).reveal;
check(
	'no reveal is the opening in code before it: slice, 0.55 s a step, rise, tap to flip',
	[
		today.preset,
		today.open,
		today.ladder,
		[today.cardIn.by, today.cardIn.seconds, today.cardIn.easing],
		today.flip,
	],
	[
		'sliceAndRise',
		{ by: 'slice', seconds: 0.6, shake: 0.8, flash: 1, sparks: 80 },
		{ on: true, seconds: 0.55, shake: 0.35, flash: 0.5 },
		['rise', 1.15, 'inOut'],
		{ by: 'tap', delay: 0.3, seconds: 0.7 },
	],
);
check('the default preset is not stored', normalizePack({ reveal: today }), undefined);
check(
	'a preset spelled out is stored as its name',
	normalizePack({ reveal: resolvePack({ reveal: { preset: 'revealEach' } }).reveal }),
	{ reveal: { preset: 'revealEach' } },
);
check(
	'the reader clamps a number and drops an unknown choice, value and beat',
	normalizePack({
		reveal: { hold: { seconds: 99 }, flip: { by: 'magic' }, open: { colour: 1 }, dance: {} },
	}),
	{ reveal: { hold: { seconds: 10 } } },
);
const slowEpic = resolvePack({
	reveal: {
		preset: 'revealEach',
		hold: { seconds: 0.5 },
		rarities: { epic: { flip: { by: 'tap' } } },
	},
}).reveal;
check(
	'a rarity changes only its own cards, on top of what its preset gives it',
	['common', 'epic'].map((r) => {
		const beats = packCardBeats(slowEpic, r);
		return [beats.hold.seconds, beats.flip.by];
	}),
	[
		[0.5, 'auto'],
		[PACK_PRESETS.revealEach.best[1].hold!.seconds, 'tap'],
	],
);
const holdsOf = (ids: string[]) => {
	const { reveal } = resolvePack({
		rarities: ids.map((id) => ({ ...PACK_DEFAULTS.rarities[0], id })),
		reveal: { preset: 'revealEach' },
	});
	return ids.map((id) => packCardBeats(reveal, id).hold.seconds);
};
check(
	"a preset's best rarities are the top of the ladder, whatever they are called",
	[holdsOf(['a', 'b', 'c', 'd', 'e', 'f']), holdsOf(['legendary', 'z']), holdsOf(['only'])],
	[[0.85, 0.85, 0.85, 0.85, 1.4, 2.2], [0.85, 2.2], [0.85]],
);
check(
	'the validator refuses what the reader hides',
	errors({
		reveal: {
			preset: 'nope',
			hold: { seconds: 99 },
			flip: { by: 'magic' },
			ladder: { on: 1 },
			rarities: { epic: { cardOut: { to: 'moon' } } },
		},
	}),
	[
		'pack.reveal.preset',
		'pack.reveal.hold.seconds',
		'pack.reveal.flip.by',
		'pack.reveal.ladder.on',
		'pack.reveal.rarities.epic.cardOut.to',
	],
);
check(
	'a preset validates',
	validatePack({ reveal: resolvePack({}).reveal }).filter((i) => i.severity === 'error'),
	[],
);
check(
	'a pack holds 1 to 10 cards',
	[
		errors({ tiers: [{ ...PACK_DEFAULTS.tiers[0], cards: 11 }] }),
		resolvePack(undefined).tiers.map((tier) => tier.cards),
	],
	[['pack.tiers.0.cards'], [3, 4, 5, 5, 6]],
);

check(
	"a card keeps its name, its rarity and a collector's details, and drops what is none of them",
	resolvePack({
		cards: [
			{ id: 'a', name: 'A', rarity: 'epic', year: 1993, artist: ' ', price: 9 },
			{ name: 'x' },
		],
	} as never).cards,
	[{ id: 'a', name: 'A', rarity: 'epic', year: '1993' }],
);
check(
	'two cards of one id are refused',
	errors({
		cards: [
			{ id: 'a', name: 'A' },
			{ id: 'a', name: 'B' },
		],
	}).length > 0,
	true,
);

if (failures) {
	console.error(`\n${failures} check(s) failed`);
	process.exit(1);
}
console.log('\nall pack checks passed');
