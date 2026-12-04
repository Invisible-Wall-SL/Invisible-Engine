/**
 * "While an info page is open the spin button should not be clickable" (owner, 2026-12-04,
 * `docs/design/game-info-pages.md` §7.2): every input that STARTS or ARMS a round stands down while
 * the PAYTABLE / INFO modal is open — the spin button (coded `ButtonBet`, the parametric `spin`
 * action, the Space hotkey, Hold-Space, a flow `spin`), auto spin, buy bonus and the ante switch —
 * and the bet −/+, menu, sound and fullscreen stay live. A STOP mid-round, and stopping a running
 * auto spin, are not round starts and stay as they were.
 *
 * The rule is ONE read, `state-shared` `isInfoOpen()`, at the shared decision points: the spin key
 * (`getSpinButtonKey`, which the button, the parametric action's `disabled`, both Space hotkeys and
 * `EnableSpaceHold` all read), the press body (`runSpinOrSlamStop`, which the flow `spin` and an
 * intent call), and the auto spin / buy / ante buttons and bodies. Svelte runes cannot run in Node,
 * so the key rule is modelled beside its source and the wiring is pinned on the source text.
 *
 * A root script, not an `engine-game` fixture: it reads source through Node, and that package has
 * no Node types for svelte-check to read it with.
 *
 *   pnpm check:info-round-lock        (chained into `pnpm check:game-info`)
 */
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lfReaderFrom } from './lib/read-lf.mjs';

const read = lfReaderFrom(join(dirname(fileURLToPath(import.meta.url)), '..'));
const modal = read('packages/state-shared/src/stateModal.svelte.ts');
const spinStop = read('packages/utils-shared/spinStop.ts');
const autoSpin = read('packages/components-ui-pixi/src/components/ButtonAutoSpin.svelte');
const buyBonus = read('packages/components-ui-pixi/src/components/ButtonBuyBonus.svelte');
const game = read('apps/lines/src/components/Game.svelte');

type Key = 'spin_default' | 'spin_disabled' | 'stop_default' | 'stop_disabled';
/** `getSpinButtonKey`'s info rule over the key it would otherwise give. */
const withInfo = (key: Key, infoOpen: boolean): Key =>
	key === 'spin_default' && infoOpen ? 'spin_disabled' : key;

let passed = 0;
const check = (name: string, run: () => void): void => {
	run();
	passed += 1;
	console.log(`PASS  ${name}`);
};

check('isInfoOpen is the PAYTABLE or the INFO modal, and nothing else', () => {
	assert.match(
		modal,
		/export const isInfoOpen = \(\): boolean =>\s*stateModal\.modal\?\.name === 'payTable' \|\| stateModal\.modal\?\.name === 'gameRules';/,
	);
});

check(
	'the spin key: an idle SPIN (or a held free spin) greys while open; a STOP is untouched',
	() => {
		assert.equal(withInfo('spin_default', true), 'spin_disabled');
		assert.equal(withInfo('spin_default', false), 'spin_default');
		assert.equal(withInfo('stop_default', true), 'stop_default');
		assert.equal(withInfo('stop_disabled', true), 'stop_disabled');
		assert.match(
			spinStop,
			/return key === 'spin_default' && isInfoOpen\(\) \? 'spin_disabled' : key;/,
		);
	},
);

check('the press body: an idle or held press is inert while open (flow spin, intents)', () => {
	const body = spinStop.slice(spinStop.indexOf('export const runSpinOrSlamStop'));
	const lock = body.indexOf('if (isInfoOpen() && (isIdle || hasSpinHold())) return;');
	assert.ok(lock > 0, 'runSpinOrSlamStop guards on isInfoOpen');
	assert.ok(lock < body.indexOf('releaseSpinHold()'), 'before a hold is released');
	assert.ok(lock < body.indexOf("broadcast({ type: 'bet' })"), 'before a bet is sent');
});

check('the Space hotkey and the parametric spin read the shared key', () => {
	assert.match(game, /disabled: boolSource\(\(\) => isSpinButtonDisabled\(getSpinKey\(\)\)\)/);
	assert.match(
		game,
		/const spinHotkeyDisabled = \$derived\(isSpinButtonDisabled\(getSpinKey\(\)\)/,
	);
});

check('auto spin: starting one is locked while open; stopping a running one is not', () => {
	const rule = 'if (isInfoOpen() && !stateBetDerived.hasAutoBetCounter()) return true;';
	assert.ok(autoSpin.includes(rule), 'coded ButtonAutoSpin');
	assert.ok(game.includes(rule), 'the parametric autoSpin action');
});

check('buy bonus and the ante switch are locked while open', () => {
	assert.match(
		buyBonus,
		/const disabled = \$derived\(!stateXstateDerived\.isIdle\(\) \|\| isInfoOpen\(\)\);/,
	);
	const actions = game.slice(game.indexOf('buyBonus: {'), game.indexOf('autoSpin: {'));
	assert.equal(actions.match(/isInfoOpen\(\),/g)?.length, 2, 'buyBonus + ante disabled');
	assert.match(
		game,
		/const ROUND_ARMING_INTENTS: ReadonlySet<string> = new Set\(\['buyBonus', 'ante'\]\);/,
	);
	assert.match(game, /if \(isInfoOpen\(\) && ROUND_ARMING_INTENTS\.has\(intent\)\) return;/);
});

check('bet −/+ stay live: their disabled rules do not read isInfoOpen', () => {
	for (const name of ['increase', 'decrease']) {
		const start = game.indexOf(`\t\t${name}: {`);
		const block = game.slice(start, game.indexOf('\t\t},', start));
		assert.ok(start > 0 && !block.includes('isInfoOpen'), name);
	}
});

console.log(`\ninfo round lock: ${passed} checks passed`);
