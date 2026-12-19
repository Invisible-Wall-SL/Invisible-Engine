/**
 * A failed end of round must reach the player (stability audit R2). The end round is what credits
 * the win — the `collect`, on the partner's protocol — so one that fails leaves a win shown and not
 * paid, on a round the server may still hold open. It used to be logged and nothing else: the win
 * counted up, the balance stayed where it was and the next round was placed regardless.
 *
 *  - the error modal is up, carrying what the server (or the transport) said, and the failure is
 *    reported once as `endRound` — whether the request came back as an error or threw;
 *  - the balance is left alone: no figure is applied that the server did not confirm;
 *  - autoplay stops and hold-to-spin is released — no round is placed behind the message;
 *  - the machine still completes, so the game actor is back at `idle` (the controls return, or the
 *    transport's reload overlay is what the player is looking at);
 *  - it holds wherever the end round is sent: before a single-round win is presented, after a
 *    feature round, after an interactive round, and for a round resumed at boot.
 *
 * Two things are pinned as NOT failures: a round that ends cleanly, and an answer that simply
 * carries no balance (the facade returns one when the server's answer has none) — reported as
 * before, never put in front of the player.
 *
 * Driven through the real `bet` / `autoBet` / `resumeBet` machines and game actor over the real
 * `createPrimaryMachines`. The loader is the one in `newGameGate.fixture.mjs` (why `.mjs`: see
 * there).
 *
 *   node --experimental-strip-types packages/utils-xstate/collectFailure.fixture.mjs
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
			return globalThis.__endRound();
		};
	`),
	'error-tracking': stub(`
		export const captureRgsFailure = (area, error) => globalThis.__captured.push({ area, error });
		export const captureError = () => {};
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
const LINE_WIN = { state: [{ type: 'reveal' }], payoutMultiplier: 5 };
const FEATURE_WIN = { state: [{ type: 'reveal' }, { type: 'reveal' }], payoutMultiplier: 20 };

/** The balance the bet answers with (the stake debited, the win not yet credited), in HUD units. */
const INTERIM = 5;
const COLLECTED = { balance: { amount: 7000000 } };
/** The facade's shape for a `collect` the server refused. */
const REFUSED = {
	status: { statusCode: 'ERR_110', statusMessage: 'busy' },
	error: 'busy',
	message: 'busy (code 110)',
};
const GAVE_UP = new Error('the server did not take the end of the round');

globalThis.__betRequests = [];
globalThis.__endRounds = 0;
globalThis.__captured = [];
globalThis.__round = () => NO_WIN;
globalThis.__endRound = () => COLLECTED;

const here = new URL('./', import.meta.url);
const { createActor } = await import('xstate');
const shared = await import(new URL('../state-shared/index.ts', here).href);
const { createPrimaryMachines } = await import(new URL('src/createPrimaryMachines.ts', here).href);
const { createIntermediateMachines } = await import(
	new URL('src/createIntermediateMachines.ts', here).href
);
const { createGameActor } = await import(new URL('src/createGameActor.ts', here).href);

const { stateBet, stateModal } = shared;

let interactive = false;
let playedRounds = 0;
/** What the player's screen showed when the round's presentation started. */
let modalAtPlay = null;
const primaryMachines = createPrimaryMachines({
	onResumeGameActive: (bet) => bet,
	onResumeGameInactive: () => {},
	onNewGameStart: async () => {},
	onNewGameError: () => {},
	onPlayGame: async () => {
		playedRounds += 1;
		modalAtPlay = stateModal.modal;
		// One macrotask, as a real presentation always takes.
		await new Promise((resolve) => setTimeout(resolve, 0));
	},
	checkIsBonusGame: (bet) => bet.state.length > 1,
	checkIsInteractiveRound: () => interactive,
	onInteractiveRound: async () => {},
});
const intermediate = createIntermediateMachines(primaryMachines);

const run = (machine) => {
	const actor = createActor(machine);
	const done = new Promise((resolve, reject) =>
		actor.subscribe({ complete: resolve, error: reject }),
	);
	actor.start();
	return done;
};

const refusing = () => REFUSED;
const givingUp = () => {
	throw GAVE_UP;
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
	globalThis.__betRequests = [];
	globalThis.__endRounds = 0;
	globalThis.__captured = [];
	globalThis.__round = () => NO_WIN;
	globalThis.__endRound = () => COLLECTED;
	interactive = false;
	playedRounds = 0;
	modalAtPlay = null;
};

let passed = 0;
const check = async (label, body) => {
	reset();
	// The failure path logs what it caught; the cases below provoke it on purpose.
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

const assertShownAndReported = (failure) => {
	assert.equal(stateModal.modal?.name, 'error', 'the error modal is up');
	assert.equal(stateModal.modal.error, failure, 'and it carries what came back');
	assert.deepEqual(globalThis.__captured, [{ area: 'endRound', error: failure }], 'reported once');
};

console.log('a failed end of round — the bet machine');

await check('parity: a round that ends cleanly shows no modal and reports nothing', async () => {
	globalThis.__round = () => FEATURE_WIN;
	await run(intermediate.bet);
	assert.equal(globalThis.__endRounds, 1);
	assert.equal(stateModal.modal, null);
	assert.equal(globalThis.__captured.length, 0);
	assert.equal(stateBet.balanceAmount, 7, 'the balance is the one the end round returned');
});

await check('a refused end round after a feature is shown and reported', async () => {
	globalThis.__round = () => FEATURE_WIN;
	globalThis.__endRound = refusing;
	await run(intermediate.bet);
	assert.equal(playedRounds, 1);
	assert.equal(globalThis.__endRounds, 1, 'asked once, not retried');
	assertShownAndReported(REFUSED);
	assert.equal(stateBet.balanceAmount, INTERIM, 'no balance the server did not confirm');
});

await check('an end round the transport gave up on is shown and reported', async () => {
	globalThis.__round = () => FEATURE_WIN;
	globalThis.__endRound = givingUp;
	await run(intermediate.bet);
	assertShownAndReported(GAVE_UP);
	assert.equal(stateBet.balanceAmount, INTERIM);
});

await check('a single-round win: shown before the round plays, and it still plays', async () => {
	globalThis.__round = () => LINE_WIN;
	globalThis.__endRound = refusing;
	await run(intermediate.bet);
	assert.equal(playedRounds, 1, 'the round the player paid for is presented');
	assert.equal(modalAtPlay?.name, 'error', 'the message was already up when it started');
	assertShownAndReported(REFUSED);
	assert.equal(stateBet.balanceAmount, INTERIM, 'the win is not credited on screen');
});

await check('an interactive round whose end round fails is shown too', async () => {
	interactive = true;
	globalThis.__endRound = refusing;
	await run(intermediate.bet);
	assert.equal(globalThis.__endRounds, 1);
	assertShownAndReported(REFUSED);
});

await check('hold-to-spin is released: no round is chained behind the message', async () => {
	stateBet.isSpaceHold = true;
	globalThis.__round = () => FEATURE_WIN;
	globalThis.__endRound = refusing;
	await run(intermediate.bet);
	assert.equal(globalThis.__betRequests.length, 1, 'one round, not a chain');
	assert.equal(stateBet.isSpaceHold, false);
});

await check('an answer with no balance is not a failure: reported, never shown', async () => {
	stateBet.isSpaceHold = true;
	globalThis.__round = () => {
		// The player lets go during the second round.
		if (globalThis.__betRequests.length > 1) stateBet.isSpaceHold = false;
		return FEATURE_WIN;
	};
	globalThis.__endRound = () => ({ status: { statusCode: 'SUCCESS' }, balance: undefined });
	await run(intermediate.bet);
	assert.equal(stateModal.modal, null);
	assert.equal(globalThis.__betRequests.length, 2, 'hold-to-spin went on to the next round');
	assert.equal(globalThis.__captured.length, 2, 'each one reported');
	assert.equal(globalThis.__captured[0].area, 'endRound');
	assert.equal(stateBet.balanceAmount, INTERIM, 'nothing to apply');
});

console.log('a failed end of round — autoplay and resume');

await check('autoplay ends after the failed round', async () => {
	stateBet.autoSpinsCounter = 5;
	globalThis.__round = () => FEATURE_WIN;
	globalThis.__endRound = refusing;
	await run(intermediate.autoBet);
	assert.equal(globalThis.__betRequests.length, 1, 'no further round is placed');
	assert.equal(stateBet.autoSpinsCounter, 0);
	assertShownAndReported(REFUSED);
});

await check('autoplay ends when a single-round win cannot be collected', async () => {
	stateBet.autoSpinsCounter = 5;
	globalThis.__round = () => LINE_WIN;
	globalThis.__endRound = givingUp;
	await run(intermediate.autoBet);
	assert.equal(globalThis.__betRequests.length, 1);
	assert.equal(stateBet.autoSpinsCounter, 0);
	assertShownAndReported(GAVE_UP);
});

await check('a resumed round whose end round fails is shown', async () => {
	stateBet.betToResume = { ...FEATURE_WIN, active: true };
	globalThis.__endRound = refusing;
	await run(intermediate.resumeBet);
	assert.equal(playedRounds, 1);
	assertShownAndReported(REFUSED);
});

console.log('a failed end of round — the game actor');

const idleAgain = (actor) =>
	new Promise((resolve, reject) => {
		const subscription = actor.subscribe({
			next: (snapshot) => {
				if (snapshot.value !== 'idle') return;
				subscription.unsubscribe();
				resolve();
			},
			error: reject,
		});
	});

await check('the actor is back at idle and takes the next BET', async () => {
	const actor = createGameActor(intermediate);
	actor.start();
	actor.send({ type: 'RENDERED' });

	globalThis.__round = () => FEATURE_WIN;
	globalThis.__endRound = refusing;
	actor.send({ type: 'BET' });
	assert.equal(actor.getSnapshot().value, 'bet');
	await idleAgain(actor);
	assert.equal(actor.getSnapshot().status, 'active', 'the actor did not stop');
	assertShownAndReported(REFUSED);

	globalThis.__endRound = () => COLLECTED;
	stateModal.modal = null;
	actor.send({ type: 'BET' });
	assert.equal(actor.getSnapshot().value, 'bet', 'the next press starts a round');
	await idleAgain(actor);
	assert.equal(globalThis.__betRequests.length, 2);
	assert.equal(stateModal.modal, null);
	assert.equal(stateBet.balanceAmount, 7);
	actor.stop();
});

console.log(`collect failure: ${passed} passed`);
