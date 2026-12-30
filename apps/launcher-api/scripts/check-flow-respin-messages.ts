/**
 * Guard A FLOW TEXT MESSAGE ON THE HOLD AND WIN MOMENTS, offline.
 *
 * Run: `pnpm --filter launcher-api run check:flow-respin-messages`
 *
 * WHY. A Text Message can be visible in a Hold and Win moment and write live values
 * ("Respins {respinsLeft} of {respinTotal}"). Each part breaks silently: a moment nothing raises is a
 * message that never shows, and a value nothing fills is a `{name}` a player reads.
 *
 *  1. **The validator** warns of an unknown value and of a moment the game kind does not have.
 *  2. **The game** answers every moment and value the editor offers, keeps a mode's message to that
 *     mode, and gives the info bar to the most specific one.
 *  3. **The beats** raise their moment, with the values it prints.
 *  4. **The inspector** offers both lists from the package, not from copies.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
	RESPIN_MESSAGE_GATES,
	TEXT_MESSAGE_VALUES,
	isRespinMessageGate,
	textMessageTokens,
	validateFlowDoc,
	templateVocabulary,
	type FlowDoc,
} from 'engine-flow-v2';
import { fillTextTokens } from 'engine-layout';

import { compileSlice, stripSliceTypes } from '../../../scripts/lib/compile-slice.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (rel: string): string => readFileSync(join(ROOT, rel), 'utf8');

let fails = 0;
const eq = (name: string, actual: unknown, expected: unknown): void => {
	if (JSON.stringify(actual) === JSON.stringify(expected)) return;
	fails++;
	console.error(`FAIL: ${name} (got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)})`);
};
/** A module's body with its imports dropped and its exports made local. */
const moduleBody = (rel: string): string =>
	stripSliceTypes(rel, read(rel).replace(/^import [\s\S]*?;\n/gm, '')).replace(
		/^export const/gm,
		'const',
	);

// --- 1. the validator ---
const issuesOf = (templateId: string, text: string, visibleWhile: string): string[] => {
	const doc = {
		version: 2,
		id: 't',
		templateId,
		containers: [],
		graph: {
			nodes: [{ id: 'm', kind: 'textMessage', pos: { x: 0, y: 0 }, text, visibleWhile }],
			exec: [],
			data: [],
		},
	} as unknown as FlowDoc;
	return validateFlowDoc(doc, templateVocabulary(templateId), {
		version: 2,
		functions: [],
	})
		.filter((issue) => issue.code.startsWith('text-message-'))
		.map((issue) => `${issue.severity}:${issue.code}`);
};
const COUNT = 'Respins {respinsLeft} of {respinTotal}';
eq('tokens', textMessageTokens(COUNT), ['respinsLeft', 'respinTotal']);
eq('a Hold and Win message is clean', issuesOf('holdAndWin', COUNT, 'holdAndWin'), []);
eq('an unknown value warns', issuesOf('holdAndWin', 'You have {oops}', 'idle'), [
	'warning:text-message-value',
]);
eq('a moment the kind lacks warns', issuesOf('ways', 'Hi', 'lastRespin'), [
	'warning:text-message-gate',
]);
eq('a value the kind lacks warns', issuesOf('ways', 'Left {respinsLeft}', 'idle'), [
	'warning:text-message-value',
]);

// --- 2. the moments and the messages, as the game runs them ---
const timers: { run: () => void; ms: number }[] = [];
let speed = 1;
const moments = compileSlice({
	what: 'respinMoments.svelte.ts',
	names: ['$state', 'stateBetDerived', 'setTimeout', 'clearTimeout'],
	body: `${moduleBody('apps/lines/src/game/respinMoments.svelte.ts')}
return { stateRespinMoments, raiseRespinMoment, announceRespinTotal, clearRespinMoments };`,
})(
	(value: unknown) => value,
	{ timeScale: () => speed },
	(run: () => void, ms: number) => timers.push({ run, ms }),
	() => (timers.length = 0),
);

const feature = { active: false, left: 0, start: 0, played: 0 };
const counter = { show: false, left: 0, start: 0, note: null as 'award' | 'reset' | null };
let idle = true;
let activeMode: string | undefined;
const money = (units: number) => `$${(units / 100).toFixed(2)}`;
const stubs = {
	isRespinMessageGate,
	freeSpinsRemaining: () => 4,
	freeSpinsTotal: () => 10,
	fillTextTokens,
	stateBet: { winBookEventAmount: 700, balanceAmount: 50 },
	stateBetDerived: { betCost: () => 1 },
	bookEventAmountToCurrencyString: money,
	numberToCurrencyString: (amount: number) => `$${amount.toFixed(2)}`,
	activeRespinMode: () => (activeMode ? { mode: activeMode } : undefined),
	respinModeById: (mode?: string) => (mode === 'hw' || mode === 'hw2' ? { mode } : undefined),
	jackpotNameText: (tier: string) => tier.toUpperCase(),
	stateRespinMoments: moments.stateRespinMoments,
	stateGame: { gameType: 'basegame' },
	featureWorth: () => 3100,
	stateHoldAndWin: feature,
	isFreeGameType: (type: string) => type === 'freegame',
	stateRespinBoard: { counter },
	stateXstateDerived: { isIdle: () => idle, isPlaying: () => !idle },
};
const { messageGateOn, messageGateRank, isRespinBeatGate, messageText } = compileSlice({
	what: 'flowMessages.ts',
	names: Object.keys(stubs),
	body: `${moduleBody('apps/lines/src/game/flowMessages.ts')}
return { messageGateOn, messageGateRank, isRespinBeatGate, messageText };`,
})(...Object.values(stubs));
const gatesOn = (mode?: string): string[] =>
	RESPIN_MESSAGE_GATES.map((gate) => gate.value).filter((gate) => messageGateOn(gate, mode));

eq('nothing is on outside the bonus', gatesOn(), []);
idle = false;
activeMode = 'hw';
Object.assign(feature, { active: true, left: 3, start: 3 });
eq('the start, before the board is up', gatesOn(), ['holdAndWin', 'respinsAwarded']);
eq('…reads the new count', messageText(COUNT), 'Respins 3 of 3');
Object.assign(counter, { show: true, left: 2, start: 3 });
eq('mid bonus', gatesOn(), ['holdAndWin']);
eq('the count follows the counter', messageText(COUNT), 'Respins 2 of 3');
counter.left = 1;
eq('the last respin', gatesOn(), ['holdAndWin', 'lastRespin']);
eq('a mode’s own message is on in its mode', gatesOn('hw'), ['holdAndWin', 'lastRespin']);
eq('…and off in another’s', gatesOn('hw2'), []);
counter.left = 2;

for (const [beat, values, text, want] of [
	['respinsReset', {}, 'Reset', 'Reset'],
	['respinsAdded', { respinsAdded: 2 }, '+{respinsAdded}', '+2'],
	['coinsCollected', { collected: 500 }, 'Got {collected}!', 'Got $5.00!'],
	['enhancementHit', { enhancementHit: 'x5' }, 'Hit {enhancementHit}', 'Hit x5'],
	[
		'jackpotWon',
		{ jackpot: 'grand', jackpotAmount: 100000 },
		'{jackpot} {jackpotAmount}',
		'GRAND $1000.00',
	],
] as const) {
	moments.raiseRespinMoment(beat, values);
	eq(`${beat} is on`, gatesOn(), ['holdAndWin', beat]);
	eq(`${beat} says its values`, messageText(text), want);
	eq(`${beat} is a passing beat`, isRespinBeatGate(beat), true);
	eq(`${beat} stays long enough to read`, timers.at(-1)?.ms, 1500);
	timers.at(-1)?.run();
	eq(`${beat} passes`, gatesOn(), ['holdAndWin']);
}
speed = 2;
moments.raiseRespinMoment('respinsReset', {}, 4000);
eq('turbo shortens it', timers.at(-1)?.ms, 2000);
moments.raiseRespinMoment('jackpotWon');
eq(
	'one beat replaces another',
	[timers.length, moments.stateRespinMoments.beat],
	[1, 'jackpotWon'],
);
timers.at(-1)?.run();

moments.announceRespinTotal('hw');
Object.assign(feature, { active: false });
counter.show = false;
activeMode = undefined;
eq('the total outlives its mode', gatesOn('hw'), ['holdAndWinTotal']);
eq('…as that mode’s only', gatesOn('hw2'), []);
idle = true;
eq('…until the round is over', gatesOn(), []);
moments.clearRespinMoments();
eq('a new round forgets', moments.stateRespinMoments.total, null);

eq(
	'the bar goes to the most specific moment',
	['always', 'holdAndWin', 'lastRespin', 'jackpotWon'].map((gate) => messageGateRank(gate)),
	[0, 1, 2, 3],
);
eq(
	'the game fills every value the editor offers',
	TEXT_MESSAGE_VALUES.filter(({ name }) => messageText(`{${name}}`) === `{${name}}`),
	[],
);
eq('an unknown value shows as written', messageText('a {oops} b'), 'a {oops} b');

// --- 3. the beats raise them ---
const beats = read('apps/lines/src/game/holdAndWinPresentation.ts');
const bodyOf = (name: string): string => {
	const start = beats.indexOf(`export const ${name} = `);
	const end = beats.indexOf('\n};\n', start);
	return start < 0 || end < 0 ? '' : beats.slice(start, end);
};
for (const [beat, call] of [
	['presentHoldAndWinTrigger', 'clearRespinMoments()'],
	['presentEnhancementHit', "raiseRespinMoment('enhancementHit', { enhancementHit: caption })"],
	['presentRespinsAdded', "raiseRespinMoment('respinsAdded', { respinsAdded: event.added })"],
	['presentCoinCollect', "raiseRespinMoment('coinsCollected'"],
	['presentInstantCollect', "raiseRespinMoment('coinsCollected'"],
	['presentJackpotWin', "raiseRespinMoment('jackpotWon'"],
	['presentRespinUpdate', "raiseRespinMoment('respinsReset')"],
	['presentHoldAndWinEnd', 'announceRespinTotal(event.mode)'],
] as const)
	eq(`${beat} calls ${call}`, bodyOf(beat).includes(call), true);

// --- 4. the inspector ---
const inspector = read('apps/launcher-api/src/routes/(app)/flow-v2/NodeInspector.svelte');
for (const list of ['RESPIN_MESSAGE_GATES', 'TEXT_MESSAGE_VALUES'])
	eq(`the inspector offers ${list}`, inspector.split(list).length > 2, true);

if (fails > 0) {
	console.error(`\ncheck-flow-respin-messages: ${fails} failed`);
	process.exit(1);
}
console.log('check-flow-respin-messages: all checks passed');
