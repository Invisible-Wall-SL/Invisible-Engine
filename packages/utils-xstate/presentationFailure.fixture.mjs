/**
 * A presentation step that throws must not stop the game (stability audit R1). The round is already
 * decided and paid for on the server when it plays, so a handler, flow effect or component
 * subscriber that throws mid-round is shown and reported, and the round then ENDS as any other:
 *
 *  - the machine completes — it does not error, so the game actor is back at `idle` and takes the
 *    next `BET` (before: the actor stopped, the controls stayed dead until a reload);
 *  - a feature round's end round is still sent (before: `endGame` never ran, so the win was not
 *    collected until a reload);
 *  - the error modal is up and the failure reaches error tracking, tagged `presentation`;
 *  - autoplay stops and hold-to-spin is released — no round is placed behind the message;
 *  - a bought round still hands back the stake it replaced.
 *
 * Driven through the REAL game actor over the real `bet` / `autoBet` / `resumeBet` machines and the
 * real `createPrimaryMachines`. The machines' own `onError` transitions are pinned separately with
 * a raw throwing actor, so they hold for a caller that does not go through `createPrimaryMachines`.
 * Parity is pinned too: a round that plays cleanly shows no modal and reports nothing.
 *
 * The loader is the one in `newGameGate.fixture.mjs` (why `.mjs`: see there).
 *
 *   node --experimental-strip-types packages/utils-xstate/presentationFailure.fixture.mjs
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
const FEATURE_WIN = { state: [{ type: 'reveal' }, { type: 'reveal' }], payoutMultiplier: 20 };

globalThis.__betRequests = [];
globalThis.__endRounds = 0;
globalThis.__captured = [];
globalThis.__round = () => NO_WIN;

const here = new URL('./', import.meta.url);
const { createActor, fromPromise } = await import('xstate');
const shared = await import(new URL('../state-shared/index.ts', here).href);
const { createPrimaryMachines } = await import(new URL('src/createPrimaryMachines.ts', here).href);
const { createIntermediateMachines } = await import(
	new URL('src/createIntermediateMachines.ts', here).href
);
const { createIntermediateMachineBet } = await import(
	new URL('src/createIntermediateMachineBet.ts', here).href
);
const { createIntermediateMachineResumeBet } = await import(
	new URL('src/createIntermediateMachineResumeBet.ts', here).href
);
const { createIntermediateMachineAutoBet } = await import(
	new URL('src/createIntermediateMachineAutoBet.ts', here).href
);
const { createGameActor } = await import(new URL('src/createGameActor.ts', here).href);

const { stateBet, stateModal } = shared;

const BOOM = new Error('a handler threw');

/** What the round's presentation does: nothing, or throw. Set per case. */
let onPlay = () => {};
let onInteractive = () => {};
let interactive = false;
let playedRounds = 0;
const primaryMachines = createPrimaryMachines({
	onResumeGameActive: (bet) => bet,
	onResumeGameInactive: () => {},
	onNewGameStart: async () => {},
	onNewGameError: () => {},
	onPlayGame: async () => {
		playedRounds += 1;
		// One macrotask, as a real presentation always takes: hold-to-spin can be let go meanwhile.
		await new Promise((resolve) => setTimeout(resolve, 0));
		onPlay();
	},
	checkIsBonusGame: (bet) => bet.state.length > 1,
	checkIsInteractiveRound: () => interactive,
	onInteractiveRound: async () => onInteractive(),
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

const throwing = () => {
	throw BOOM;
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
	onPlay = () => {};
	onInteractive = () => {};
	interactive = false;
	playedRounds = 0;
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

const assertShownAndReported = () => {
	assert.equal(stateModal.modal?.name, 'error', 'the error modal is up');
	assert.equal(stateModal.modal.error, BOOM, 'and it carries what was thrown');
	assert.equal(globalThis.__captured.length, 1, 'reported once');
	assert.equal(globalThis.__captured[0].error, BOOM);
	assert.equal(globalThis.__captured[0].context.tags.area, 'presentation');
};

console.log('a presentation step that throws — the bet machine');

await check('parity: a round that plays cleanly shows no modal and reports nothing', async () => {
	globalThis.__round = () => FEATURE_WIN;
	await run(intermediate.bet);
	assert.equal(playedRounds, 1);
	assert.equal(globalThis.__endRounds, 1, 'the feature round is collected');
	assert.equal(stateModal.modal, null);
	assert.equal(globalThis.__captured.length, 0);
	assert.equal(stateBet.balanceAmount, 7, 'and the balance is the one the end round returned');
});

await check('the machine completes, the failure is shown and reported', async () => {
	onPlay = throwing;
	await run(intermediate.bet);
	assert.equal(playedRounds, 1);
	assertShownAndReported();
});

await check("a feature round's end round is still sent, and its balance applied", async () => {
	globalThis.__round = () => FEATURE_WIN;
	onPlay = throwing;
	await run(intermediate.bet);
	assert.equal(globalThis.__endRounds, 1, 'the win is collected');
	assert.equal(stateBet.balanceAmount, 7);
	assertShownAndReported();
});

await check('hold-to-spin is released: no round is chained behind the message', async () => {
	stateBet.isSpaceHold = true;
	onPlay = throwing;
	await run(intermediate.bet);
	assert.equal(globalThis.__betRequests.length, 1, 'one round, not a chain');
	assert.equal(stateBet.isSpaceHold, false);
});

await check('a bought round still hands back the stake it replaced', async () => {
	stateBet.pendingRoundIsBuy = false;
	onPlay = () => {
		// As `handleRequestBet` leaves it for a buy; set here so no bet-mode table is needed.
		stateBet.pendingRoundIsBuy = true;
		throw BOOM;
	};
	await run(intermediate.bet);
	assert.equal(stateBet.pendingRoundIsBuy, false, 'the one-shot buy was consumed at round end');
});

await check('an interactive round that throws ends the same way', async () => {
	interactive = true;
	onInteractive = throwing;
	await run(intermediate.bet);
	assert.equal(globalThis.__endRounds, 1, 'the open round is closed on the server');
	assertShownAndReported();
});

await check(
	'an interactive round whose presentation throws is not collected while open',
	async () => {
		interactive = true;
		onPlay = throwing;
		let endTheRound = () => {};
		onInteractive = () => new Promise((resolve) => (endTheRound = resolve));
		const done = run(intermediate.bet);
		await new Promise((resolve) => setTimeout(resolve, 20));
		assertShownAndReported();
		assert.equal(globalThis.__endRounds, 0, 'no collect while the player still has moves');
		endTheRound();
		await done;
		assert.equal(globalThis.__endRounds, 1, 'collected once the round has ended');
	},
);

console.log('a presentation step that throws — autoplay and resume');

await check('autoplay ends after the failed round', async () => {
	stateBet.autoSpinsCounter = 5;
	onPlay = throwing;
	await run(intermediate.autoBet);
	assert.equal(globalThis.__betRequests.length, 1, 'no further round is placed');
	assert.equal(stateBet.autoSpinsCounter, 0);
	assertShownAndReported();
});

await check('a resumed round that throws is still ended', async () => {
	stateBet.betToResume = { ...FEATURE_WIN, active: true };
	onPlay = throwing;
	await run(intermediate.resumeBet);
	assert.equal(playedRounds, 1);
	assert.equal(globalThis.__endRounds, 1, 'the resumed feature round is collected');
	assertShownAndReported();
});

console.log('a presentation step that throws — the game actor');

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

await check('the actor is back at idle and plays the next BET', async () => {
	const actor = createGameActor(intermediate);
	actor.start();
	actor.send({ type: 'RENDERED' });

	onPlay = throwing;
	actor.send({ type: 'BET' });
	assert.equal(actor.getSnapshot().value, 'bet');
	await idleAgain(actor);
	assert.equal(actor.getSnapshot().status, 'active', 'the actor did not stop');
	assertShownAndReported();

	onPlay = () => {};
	stateModal.modal = null;
	actor.send({ type: 'BET' });
	assert.equal(actor.getSnapshot().value, 'bet', 'the next press starts a round');
	await idleAgain(actor);
	assert.equal(globalThis.__betRequests.length, 2);
	assert.equal(playedRounds, 2);
	assert.equal(stateModal.modal, null);
	actor.stop();
});

console.log("the machines' own onError (a raw actor that rejects)");

const resolved = (output) => fromPromise(async () => output);
const rejected = fromPromise(async () => {
	throw BOOM;
});
const counted = (counter) =>
	fromPromise(async () => {
		counter.runs += 1;
	});

await check('bet: a rejecting playGame still reaches endGame, then completes', async () => {
	const ended = { runs: 0 };
	await run(
		createIntermediateMachineBet({
			newGame: resolved({ bet: NO_WIN }),
			playGame: rejected,
			endGame: counted(ended),
		}),
	);
	assert.equal(ended.runs, 1);
});

await check('bet: a rejecting endGame completes', async () => {
	await run(
		createIntermediateMachineBet({
			newGame: resolved({ bet: NO_WIN }),
			playGame: resolved(),
			endGame: rejected,
		}),
	);
});

await check('resumeBet: a rejecting playGame still reaches endGame, then completes', async () => {
	const ended = { runs: 0 };
	await run(
		createIntermediateMachineResumeBet({
			resumeGame: resolved({ bet: NO_WIN, rawBet: NO_WIN }),
			playGame: rejected,
			endGame: counted(ended),
		}),
	);
	assert.equal(ended.runs, 1);
});

await check('resumeBet: a rejecting endGame completes', async () => {
	await run(
		createIntermediateMachineResumeBet({
			resumeGame: resolved({ bet: NO_WIN, rawBet: NO_WIN }),
			playGame: resolved(),
			endGame: rejected,
		}),
	);
});

await check('autoBet: a bet that rejects ends the run', async () => {
	stateBet.autoSpinsCounter = 3;
	await run(createIntermediateMachineAutoBet({ bet: rejected }));
});

await check('the game actor returns to idle from a round machine that rejects', async () => {
	for (const [event, state] of [
		['BET', 'bet'],
		['AUTO_BET', 'autoBet'],
		['RESUME_BET', 'resumeBet'],
	]) {
		const actor = createGameActor({ bet: rejected, autoBet: rejected, resumeBet: rejected });
		actor.start();
		actor.send({ type: 'RENDERED' });
		actor.send({ type: event });
		assert.equal(actor.getSnapshot().value, state);
		await idleAgain(actor);
		assert.equal(actor.getSnapshot().status, 'active', `${event}: the actor did not stop`);
		actor.stop();
	}
});

console.log(`presentation failure: ${passed} passed`);
