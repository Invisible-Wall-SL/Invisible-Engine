/**
 * When a Dial Roll stops: the outcome read ahead for a respin, and the reel that stops it.
 *   node --experimental-strip-types --import ./scripts/ts-loader.mjs apps/lines/src/game/dialRollStop.fixture.ts
 */
import { createReelLandings, landingReel, respinDialOutcomes } from './dialRollStop.ts';

/** Throws unless `got` reads as `want`. */
const same = (label: string, got: unknown, want: unknown): void => {
	if (JSON.stringify(got) !== JSON.stringify(want))
		throw new Error(`${label}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
	console.log(`  ok  ${label}`);
};

const first = { type: 'respinReveal' };
const second = { type: 'respinReveal' };
const third = { type: 'respinReveal' };
const book = [
	{ type: 'holdAndWinTrigger' },
	first,
	{ type: 'coinsLand' },
	{ type: 'enhancementHit', kind: 'boost', by: 3 },
	{ type: 'enhancementMiss', kind: 'multiply' },
	{ type: 'respinUpdate' },
	second,
	{ type: 'enhancementHit', kind: 'multiply', by: 4 },
	{ type: 'enhancementHit', kind: 'multiply', by: 2 },
	third,
	{ type: 'holdAndWinEnd' },
];
same('a hit and a miss', respinDialOutcomes(first, book), {
	boost: { hit: true, by: 3 },
	multiply: { hit: false },
});
same('only this respin, and its first hit', respinDialOutcomes(second, book), {
	multiply: { hit: true, by: 4 },
});
same('a respin that deals the dials nothing', respinDialOutcomes(third, book), {});
same(
	'a reveal the book does not hold, told apart by identity',
	respinDialOutcomes({ type: 'respinReveal' }, book),
	{},
);

const all = [0, 1, 2, 3, 4];
same('the first reel', landingReel(all, 1), 0);
same('the third reel', landingReel(all, 3), 2);
same('past the last reel: the last one', landingReel(all, 9), 4);
same('a full reel: the nearest before it that spins', landingReel([0, 1, 4], 3), 1);
same('nothing spins before it: the first after', landingReel([3, 4], 2), 3);
same('nothing spins', landingReel([], 2), undefined);

const reelsLand = async () => {
	const landings = createReelLandings();
	landings.start([0, 0, 2]);
	let landed = '';
	const fullReel = landings.landed(2).then(() => (landed += 'b'));
	const last = landings.landed(3).then(() => (landed += 'c'));
	landings.cellLanded(0);
	await new Promise((resolve) => setTimeout(resolve));
	same('a reel lands with its last cell', landed, '');
	landings.cellLanded(0);
	await fullReel;
	same('reel 2 is full, so reel 1 stops it, while reel 3 still rolls', landed, 'b');
	landings.cellLanded(2);
	await last;
	same('the last reel', landed, 'bc');
};

void reelsLand().then(() => console.log('dial roll stop: OK'));
