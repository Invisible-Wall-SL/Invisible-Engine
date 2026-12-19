/**
 * No paid round starts while an info page is open (`docs/design/game-info-pages.md` §7.2), exercised
 * through the REAL game actor over the real `bet` / `autoBet` machines, the real spin press
 * (`utils-shared/spinStop`), hold-to-spin (`utils-shared/spinHold`), the autoplay arming
 * (`armAutoSpins`), the buy commit (`components-ui-html` `commitSelectedBetMode`) and the game's
 * intent lock (`apps/lines` `infoRoundLock.ts`) — not a model of any of them. A paid round is counted
 * where it is paid for: the stubbed `rgs-requests` records each bet request.
 *
 *  - Page open: the spin press, a raw `bet`, a hold, an autoplay start, a buy and the ante start 0.
 *  - A running autoplay ENDS when a page opens: its round finishes, no further one starts, and it
 *    does not resume on close.
 *  - A round already paid for plays on: its free spins continue, a STOP still slams; a spin parked
 *    on SPIN stays parked until the page closes.
 *  - Page closed: one spin press starts exactly one round.
 *
 * The emitter bridge below is `apps/lines` `EnableGameActor`'s (`bet` → `BET`, `autoBet` →
 * `AUTO_BET`). The loader is the one in `newGameGate.fixture.mjs` (why `.mjs`: see there).
 *
 *   node --experimental-strip-types packages/utils-xstate/infoRoundLock.fixture.mjs
 *   pnpm check:info-round-lock          (chained into `pnpm check:game-info`)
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
			return { balance: { amount: 5000000 }, round: { state: [{ type: 'reveal' }], payoutMultiplier: 0 } };
		};
		export const requestEndRound = async () => ({ balance: { amount: 5000000 } });
	`),
	'error-tracking': stub(
		'export const captureRgsFailure = () => {}; export const captureError = () => {};',
	),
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

globalThis.__betRequests = [];

const here = new URL('./', import.meta.url);
const load = (path) => import(new URL(path, here).href);
const shared = await load('../state-shared/index.ts');
const { createPrimaryMachines } = await load('src/createPrimaryMachines.ts');
const { createIntermediateMachines } = await load('src/createIntermediateMachines.ts');
const { createGameActor } = await load('src/createGameActor.ts');
const { getSpinButtonKey, runSpinOrSlamStop } = await load('../utils-shared/spinStop.ts');
const { startSpinHold, endSpinHold } = await load('../utils-shared/spinHold.ts');
const { roundSkip } = await load('../utils-shared/skipToken.ts');
const { stateBonus, commitSelectedBetMode } = await load(
	'../components-ui-html/src/stateBonus.svelte.ts',
);
const { infoLocksIntent, tapReleasesParkedRespin } = await load(
	'../../apps/lines/src/game/infoRoundLock.ts',
);

const {
	stateBet,
	stateBetDerived,
	stateMeta,
	stateModal,
	stateUi,
	armAutoSpins,
	armSpinHold,
	closeModal,
	hasSpinHold,
	isInfoOpen,
	openInfoModal,
	releaseSpinHold,
	setAutoSpinsOption,
} = shared;

const mode = (key, type, costMultiplier, extra = {}) => ({
	mode: key,
	costMultiplier,
	type,
	parent: '',
	children: '',
	...extra,
});
/** A switch ante and a buy beside the base stake. */
const GAME = {
	BASE: mode('BASE', 'default', 1),
	POWERUP: mode('POWERUP', 'activate', 5, { toggle: true }),
	GOLDSTRIKE: mode('GOLDSTRIKE', 'buy', 100),
};

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

/** What a round plays once it is paid for; each check sets its own. */
let onPlay = async () => {};
const primaryMachines = createPrimaryMachines({
	onResumeGameActive: (bet) => bet,
	onResumeGameInactive: () => {},
	// The round token is re-armed per bet, as every app's `playBet` does.
	onNewGameStart: async () => roundSkip.reset(),
	onNewGameError: () => {},
	onPlayGame: async () => onPlay(),
	checkIsBonusGame: () => false,
});
const gameActor = createGameActor(createIntermediateMachines(primaryMachines));
gameActor.start();
gameActor.send({ type: 'RENDERED' });

const isIdle = () => gameActor.getSnapshot().matches('idle');
const untilIdle = async () => {
	for (let i = 0; i < 500; i++) {
		if (isIdle()) return;
		await tick();
	}
	throw new Error(
		`the game never came back to idle (${JSON.stringify(gameActor.getSnapshot().value)})`,
	);
};
/** Long enough for a round that was going to start to have placed its bet. */
const settle = async () => {
	for (let i = 0; i < 10; i++) await tick();
};

let stops = 0;
/** `EnableGameActor`'s emitter bridge. */
const broadcast = (event) => {
	if (event.type === 'bet') gameActor.send({ type: 'BET' });
	if (event.type === 'autoBet') gameActor.send({ type: 'AUTO_BET' });
	if (event.type === 'stopButtonClick') stops += 1;
};
/** The spin press — the button, Space and a flow's `spin` all run this body. */
const pressSpin = () => runSpinOrSlamStop({ isIdle: isIdle(), broadcast });
const rounds = () => globalThis.__betRequests.length;

const space = Symbol('space');
const reset = async () => {
	endSpinHold(space);
	releaseSpinHold();
	stateBet.autoSpinsCounter = 0;
	stateModal.modal = null;
	await untilIdle();
	stateMeta.betModeMeta = GAME;
	Object.assign(stateBet, {
		balanceAmount: 100_000,
		betAmount: 1,
		autoSpinsCounter: 0,
		activeBetModeKey: 'BASE',
		stakeBeforeBuy: null,
		pendingRoundIsBuy: false,
		isSpaceHold: false,
	});
	stateBetDerived.updateIsTurbo(false, { persistent: true });
	stateBonus.selectedBetModeKey = 'BASE';
	setAutoSpinsOption('10');
	globalThis.__betRequests = [];
	stops = 0;
	onPlay = async () => {};
};

let passed = 0;
const check = async (label, body) => {
	await reset();
	await body();
	passed += 1;
	console.log(`  ok  ${label}`);
};

console.log('an open info page starts no paid round');

await check('closed: one spin press starts exactly one round', async () => {
	assert.equal(isInfoOpen(), false);
	assert.equal(getSpinButtonKey({ isIdle: true }), 'spin_default');
	pressSpin();
	await untilIdle();
	assert.equal(rounds(), 1);
});

for (const page of ['payTable', 'gameRules']) {
	await check(
		`${page} open: the spin press starts none, and the button reads disabled`,
		async () => {
			openInfoModal(page);
			assert.equal(isInfoOpen(), true);
			assert.equal(getSpinButtonKey({ isIdle: true }), 'spin_disabled');
			pressSpin();
			await settle();
			assert.equal(rounds(), 0);
			assert.equal(isIdle(), true);
		},
	);
}

await check('open: a `bet` nothing guarded is refused where rounds start', async () => {
	openInfoModal('gameRules');
	broadcast({ type: 'bet' });
	await settle();
	assert.equal(rounds(), 0);
	assert.equal(isIdle(), true, 'the game actor took no BET');
});

await check(
	'open: hold-to-spin does not start — no hold, turbo and the counter untouched',
	async () => {
		openInfoModal('gameRules');
		assert.equal(startSpinHold(space), false);
		assert.equal(stateBet.isSpaceHold, false);
		assert.equal(stateBet.isTurbo, false, 'turbo is not forced on by a hold that never started');
		pressSpin();
		await settle();
		assert.equal(rounds(), 0);
	},
);

await check('open: autoplay does not start — nothing armed, no `autoBet` taken', async () => {
	openInfoModal('payTable');
	assert.equal(armAutoSpins(), false);
	assert.equal(stateBet.autoSpinsCounter, 0, 'no run is left armed');
	// A caller that armed the counter itself and broadcast anyway.
	stateBet.autoSpinsCounter = 5;
	broadcast({ type: 'autoBet' });
	await settle();
	assert.equal(rounds(), 0);
	assert.equal(isIdle(), true, 'the game actor took no AUTO_BET');
});

await check('open: a buy is not committed — no stake armed, no round bought', async () => {
	stateBonus.selectedBetModeKey = 'GOLDSTRIKE';
	openInfoModal('gameRules');
	assert.equal(commitSelectedBetMode(broadcast), false);
	assert.equal(stateBet.activeBetModeKey, 'BASE', 'the buy is not left armed for the next spin');
	await settle();
	assert.equal(rounds(), 0);
	closeModal();
	assert.equal(commitSelectedBetMode(broadcast), true);
	await untilIdle();
	assert.deepEqual(
		globalThis.__betRequests,
		['GOLDSTRIKE'],
		'closed: the same commit buys one round',
	);
});

await check(
	'open: the ante, the buy menu and the autoplay menu are locked; the rest is live',
	async () => {
		assert.equal(
			['ante', 'buyBonus', 'autoSpin'].some(infoLocksIntent),
			false,
			'closed: none locked',
		);
		openInfoModal('payTable');
		for (const intent of ['ante', 'buyBonus', 'autoSpin']) {
			assert.equal(infoLocksIntent(intent), true, intent);
		}
		for (const intent of ['increase', 'decrease', 'menu', 'menuClose', 'soundToggle', 'turbo']) {
			assert.equal(infoLocksIntent(intent), false, intent);
		}
	},
);

await check('closed again: one spin press starts exactly one round', async () => {
	openInfoModal('gameRules');
	pressSpin();
	await settle();
	assert.equal(rounds(), 0);
	closeModal();
	pressSpin();
	await untilIdle();
	assert.equal(rounds(), 1);
});

console.log('a running autoplay ends when a page opens');

await check('autoplay runs its rounds while no page is open', async () => {
	setAutoSpinsOption('10');
	assert.equal(armAutoSpins(), true);
	stateBet.autoSpinsCounter = 3;
	broadcast({ type: 'autoBet' });
	await untilIdle();
	assert.equal(rounds(), 3);
});

await check(
	'opened mid-round: that round finishes, no further one starts, none on close',
	async () => {
		let finished = 0;
		onPlay = async () => {
			if (rounds() === 2) openInfoModal('gameRules');
			await tick();
			finished += 1;
		};
		stateBet.autoSpinsCounter = 5;
		broadcast({ type: 'autoBet' });
		await untilIdle();
		assert.equal(rounds(), 2, 'the round rolling when the page opened was the last');
		assert.equal(finished, 2, 'and it played to its end');
		assert.equal(stateBet.autoSpinsCounter, 0, 'the run is over, not paused');
		closeModal();
		await settle();
		assert.equal(rounds(), 2, 'it does not resume when the page closes');
		assert.equal(isIdle(), true);
		pressSpin();
		await untilIdle();
		assert.equal(rounds(), 3, 'the player spins again themselves');
	},
);

await check('opened and closed inside one round: the run is still over', async () => {
	onPlay = async () => {
		if (rounds() === 1) {
			openInfoModal('payTable');
			await tick();
			closeModal();
		}
	};
	stateBet.autoSpinsCounter = 5;
	broadcast({ type: 'autoBet' });
	await untilIdle();
	assert.equal(rounds(), 1);
	assert.equal(stateBet.autoSpinsCounter, 0);
});

await check('a page opened by writing the modal directly: the machine ends the run', async () => {
	onPlay = async () => {
		if (rounds() === 1) stateModal.modal = { name: 'payTable' };
	};
	stateBet.autoSpinsCounter = 5;
	broadcast({ type: 'autoBet' });
	await untilIdle();
	assert.equal(rounds(), 1);
	assert.equal(stateBet.autoSpinsCounter, 0);
	assert.equal(stateModal.modal?.name, 'payTable', 'no limit / funds message replaced the page');
});

console.log('hold-to-spin chains no round under a page');

await check('held with no page: the next round follows', async () => {
	assert.equal(startSpinHold(space), true);
	onPlay = async () => {
		if (rounds() === 3) endSpinHold(space);
	};
	pressSpin();
	await untilIdle();
	assert.equal(rounds(), 3);
});

await check('a page opened during a held round: the chain ends with that round', async () => {
	assert.equal(startSpinHold(space), true);
	let stillHeld = false;
	onPlay = async () => {
		if (rounds() === 2) openInfoModal('gameRules');
		// A chain that got past the page is cut here, so a regression fails below instead of spinning on.
		if (rounds() > 2) endSpinHold(space);
		else stillHeld = stateBet.isSpaceHold;
	};
	pressSpin();
	await untilIdle();
	assert.equal(rounds(), 2);
	assert.equal(stillHeld, true, 'the key was still down — it simply started nothing');
});

console.log('a round already paid for plays on');

await check('its free spins continue under the page, and a STOP still slams', async () => {
	let freeSpins = 0;
	onPlay = async () => {
		for (let spin = 0; spin < 4; spin++) {
			if (spin === 1) {
				openInfoModal('payTable');
				assert.equal(getSpinButtonKey({ isIdle: false }), 'stop_default');
				pressSpin();
			}
			await tick();
			freeSpins += 1;
		}
	};
	pressSpin();
	await untilIdle();
	assert.equal(freeSpins, 4, 'every free spin of the round played');
	assert.equal(stops, 1, 'the press under the page was a slam');
	assert.equal(rounds(), 1, 'and it bought nothing');
	assert.equal(isInfoOpen(), true);
});

await check('a spin parked on SPIN stays parked under the page, and goes on after it', async () => {
	let resumed = false;
	onPlay = () =>
		new Promise((resolve) =>
			armSpinHold(() => {
				resumed = true;
				resolve();
			}),
		);
	pressSpin();
	await settle();
	assert.equal(hasSpinHold(), true);
	assert.equal(tapReleasesParkedRespin(true), true, 'no page: a tap anywhere releases it');
	openInfoModal('gameRules');
	assert.equal(getSpinButtonKey({ isIdle: false }), 'spin_disabled');
	assert.equal(tapReleasesParkedRespin(true), false, 'the tap-anywhere release stands down');
	pressSpin();
	await settle();
	assert.equal(resumed, false, 'the press under the page released nothing');
	assert.equal(hasSpinHold(), true);
	closeModal();
	pressSpin();
	await untilIdle();
	assert.equal(resumed, true);
	assert.equal(rounds(), 1, 'the release bought nothing');
});

await check('a menu that is not an info page locks nothing', async () => {
	stateModal.modal = { name: 'settings' };
	assert.equal(isInfoOpen(), false);
	assert.equal(stateUi.spinHoldActive, false);
	pressSpin();
	await untilIdle();
	assert.equal(rounds(), 1);
});

gameActor.stop();
console.log(`info round lock: ${passed} passed`);
