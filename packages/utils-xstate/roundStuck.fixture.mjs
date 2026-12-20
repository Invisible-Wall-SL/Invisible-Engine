/**
 * A round whose presentation stops moving reaches the player (stability audit R7). The definition
 * of stuck and its clock are pinned in `utils-shared/roundWatchdog.fixture.mts`; this drives the
 * REAL bet machine over the real `createPrimaryMachines` and pins what the round machine does with
 * it:
 *
 *  - a step that never finishes, with nobody asked to press: the error modal is up, the failure is
 *    reported once tagged `round-stuck` with the step, autoplay and hold-to-spin are stopped, and
 *    the round is NOT ended (the step is still awaited; if it comes back the round ends as usual);
 *  - time the player owns is not counted: a press-to-continue, a between-spins hold, a celebration
 *    screen, an open modal, the menu;
 *  - parity: a round that plays cleanly shows and reports nothing, and its watch is over when it
 *    ends, as is the watch of a round whose presentation threw;
 *  - the wait for an interactive round's moves is not watched.
 *
 * The loader is the one in `newGameGate.fixture.mjs` (why `.mjs`: see there).
 *
 *   node --experimental-strip-types packages/utils-xstate/roundStuck.fixture.mjs
 */

import assert from 'node:assert/strict';
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';

const stub = (source) => 'data:text/javascript,' + encodeURIComponent(source);
const STUBS = {
	'$app/state': stub(
		'export const page = { url: new URL("https://game.test/?sessionID=s1&rgs_url=rgs.test") };',
	),
	'rgs-requests': stub(`
		export const requestBet = async (args) => {
			globalThis.__betRequests.push(args.mode);
			return { balance: { amount: 5000000 }, round: globalThis.__round() };
		};
		export const requestEndRound = async () => {
			globalThis.__endRounds += 1;
			return { balance: { amount: 7000000 } };
		};
	`),
	'error-tracking': stub(`
		export const captureRgsFailure = () => {};
		export const captureError = (error, context) => globalThis.__captured.push({ error, context });
	`),
	'state-shared': new URL('../state-shared/index.ts', import.meta.url).href,
};

register(
	'data:text/javascript,' +
		encodeURIComponent(`
			import { readFile } from 'node:fs/promises';
			import { createRequire, stripTypeScriptTypes } from 'node:module';
			import { fileURLToPath } from 'node:url';

			const STUBS = ${JSON.stringify(STUBS)};

			export async function resolve(specifier, context, next) {
				if (STUBS[specifier]) return { url: STUBS[specifier], shortCircuit: true };
				try {
					return await next(specifier, context);
				} catch (err) {
					if (!specifier.startsWith('.') && !/^[\\w-]+\\/[\\w/-]+$/.test(specifier)) throw err;
					for (const ext of ['.ts', '/index.ts']) {
						try {
							return await next(specifier + ext, context);
						} catch {}
					}
					throw err;
				}
			}

			export async function load(url, context, next) {
				if (!url.endsWith('.svelte.ts')) return next(url, context);
				const path = fileURLToPath(url);
				const { compileModule } = createRequire(path)('svelte/compiler');
				const js = stripTypeScriptTypes(await readFile(path, 'utf8'));
				const { js: out } = compileModule(js, { filename: path, generate: 'server' });
				return { format: 'module', source: out.code, shortCircuit: true };
			}
		`),
	pathToFileURL('./'),
);

const NO_WIN = { state: [{ type: 'reveal' }], payoutMultiplier: 0 };

globalThis.__betRequests = [];
globalThis.__endRounds = 0;
globalThis.__captured = [];
globalThis.__round = () => NO_WIN;

// A page whose frames this fixture draws by hand: 100 ms each, the most one frame counts for.
let frameQueue = [];
let frameTime = 0;
globalThis.requestAnimationFrame = (callback) => frameQueue.push(callback);
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const present = async (ms) => {
	for (let drawn = 0; drawn < ms; drawn += 100) {
		frameTime += 100;
		const callbacks = frameQueue;
		frameQueue = [];
		for (const callback of callbacks) callback(frameTime);
		await Promise.resolve();
	}
	await settle();
};

const here = new URL('./', import.meta.url);
const { createActor } = await import('xstate');
const shared = await import(new URL('../state-shared/index.ts', here).href);
const { ROUND_STEP_LIMIT_MS, roundBeat } = await import(
	new URL('../utils-shared/roundWatchdog.ts', here).href
);
const { createPrimaryMachines } = await import(new URL('src/createPrimaryMachines.ts', here).href);
const { createIntermediateMachines } = await import(
	new URL('src/createIntermediateMachines.ts', here).href
);

const { stateBet, stateModal, stateUi } = shared;

/** The step the round's presentation is on: resolve it to let the round go on. */
let releaseStep = () => {};
let throwInStep = false;
let interactive = false;
let releaseInteractive = () => {};
const primaryMachines = createPrimaryMachines({
	onResumeGameActive: (bet) => bet,
	onResumeGameInactive: () => {},
	onNewGameStart: async () => {},
	onNewGameError: () => {},
	onPlayGame: async () => {
		roundBeat('reveal');
		await new Promise((resolve) => (releaseStep = resolve));
		if (throwInStep) throw new Error('a handler threw');
	},
	checkIsBonusGame: (bet) => bet.state.length > 1,
	checkIsInteractiveRound: () => interactive,
	onInteractiveRound: () => new Promise((resolve) => (releaseInteractive = resolve)),
});
const intermediate = createIntermediateMachines(primaryMachines);

const start = async () => {
	const round = { done: false };
	const actor = createActor(intermediate.bet);
	actor.subscribe({ complete: () => (round.done = true) });
	actor.start();
	await settle();
	return round;
};

const reset = () => {
	Object.assign(stateBet, {
		balanceAmount: 100,
		betAmount: 1,
		autoSpinsCounter: 0,
		activeBetModeKey: 'BASE',
		pendingRoundIsBuy: false,
		betToResume: null,
	});
	stateBet.isSpaceHold = false;
	stateModal.modal = null;
	stateUi.continuePressCount = 0;
	stateUi.spinHoldActive = false;
	stateUi.menuOpen = false;
	Object.assign(stateUi.celebrationLock, { intro: false, outro: false, win: false });
	globalThis.__captured = [];
	frameQueue = [];
	throwInStep = false;
	interactive = false;
};

let passed = 0;
const check = async (label, body) => {
	reset();
	const error = console.error;
	console.error = () => {};
	try {
		await body();
	} finally {
		console.error = error;
	}
	passed += 1;
	console.log(`  ok  ${label}`);
};

const OVER = ROUND_STEP_LIMIT_MS + 1000;

console.log('a round whose presentation stops moving');

await check('a step that never finishes: shown, reported, nothing queued behind it', async () => {
	stateBet.autoSpinsCounter = 7;
	stateBet.isSpaceHold = true;
	const round = await start();
	await present(ROUND_STEP_LIMIT_MS - 1000);
	assert.equal(stateModal.modal, null, 'nothing before the limit');
	assert.equal(globalThis.__captured.length, 0);
	await present(2000);
	assert.equal(stateModal.modal?.name, 'error', 'the error modal is up');
	assert.match(stateModal.modal.error.message, /stopped responding.*reload/i);
	assert.equal(globalThis.__captured.length, 1, 'reported once');
	assert.equal(globalThis.__captured[0].context.tags.area, 'round-stuck');
	assert.equal(globalThis.__captured[0].context.tags.step, 'reveal');
	assert.equal(stateBet.autoSpinsCounter, 0, 'autoplay stopped');
	assert.equal(stateBet.isSpaceHold, false, 'hold-to-spin released');
	assert.equal(round.done, false, 'the round is not ended by the watchdog');
	await present(3 * OVER);
	assert.equal(globalThis.__captured.length, 1, 'still once');
	releaseStep();
	await settle();
	assert.equal(round.done, true, 'a step that comes back ends the round as usual');
});

for (const [label, hold, release] of [
	[
		'a press-to-continue',
		() => (stateUi.continuePressCount = 1),
		() => (stateUi.continuePressCount = 0),
	],
	[
		'a between-spins hold',
		() => (stateUi.spinHoldActive = true),
		() => (stateUi.spinHoldActive = false),
	],
	[
		'a celebration screen',
		() => (stateUi.celebrationLock.outro = true),
		() => (stateUi.celebrationLock.outro = false),
	],
	[
		'an open modal',
		() => (stateModal.modal = { name: 'payTable' }),
		() => (stateModal.modal = null),
	],
	['the menu', () => (stateUi.menuOpen = true), () => (stateUi.menuOpen = false)],
]) {
	await check(`${label} is the player's time, not a stuck round`, async () => {
		const round = await start();
		hold();
		await present(3 * OVER);
		assert.equal(globalThis.__captured.length, 0, 'not reported while it is up');
		release();
		await present(OVER);
		assert.equal(globalThis.__captured.length, 1, 'a step that stays open after it is');
		releaseStep();
		await settle();
		assert.equal(round.done, true);
	});
}

await check(
	'parity: a round that plays cleanly shows and reports nothing, then or later',
	async () => {
		const round = await start();
		await present(ROUND_STEP_LIMIT_MS - 1000);
		releaseStep();
		await settle();
		assert.equal(round.done, true);
		await present(3 * OVER);
		assert.equal(stateModal.modal, null);
		assert.equal(globalThis.__captured.length, 0);
	},
);

await check('a round whose presentation threw is no longer watched', async () => {
	throwInStep = true;
	const round = await start();
	releaseStep();
	await settle();
	assert.equal(round.done, true);
	assert.equal(globalThis.__captured.length, 1);
	assert.equal(globalThis.__captured[0].context.tags.area, 'presentation');
	stateModal.modal = null;
	await present(3 * OVER);
	assert.equal(globalThis.__captured.length, 1, 'no stuck report after it');
});

await check("the wait for an interactive round's moves is not watched", async () => {
	interactive = true;
	const round = await start();
	releaseStep();
	await settle();
	await present(3 * OVER);
	assert.equal(round.done, false, 'still waiting for the moves');
	assert.equal(stateModal.modal, null);
	assert.equal(globalThis.__captured.length, 0);
	releaseInteractive();
	await settle();
	assert.equal(round.done, true);
});

console.log(`\n${passed} checks passed`);
