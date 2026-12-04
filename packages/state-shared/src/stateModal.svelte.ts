import { stateBet } from './stateBet.svelte';

type ModalEmpty = null;

type ModalError = {
	name: 'error';
	error: any;
};

type ModalBetMenu = {
	name: 'betAmountMenu';
};

type ModalBuyBonus = {
	name: 'buyBonus';
};

type ModalBuyBonusConfirm = {
	name: 'buyBonusConfirm';
};

type ModalAutoSpin = {
	name: 'autoSpin';
};

type ModalAutoSpinMessage = {
	name: 'autoSpinMessage';
	message: 'insufficientFunds' | 'lossLimitReached' | 'singleWinLimitReached';
};

type ModalPayTable = {
	name: 'payTable';
};

type ModalGameRules = {
	name: 'gameRules';
};

type ModalSettings = {
	name: 'settings';
};

type Modal =
	| ModalEmpty
	| ModalError
	| ModalBetMenu
	| ModalBuyBonus
	| ModalBuyBonusConfirm
	| ModalAutoSpin
	| ModalAutoSpinMessage
	| ModalPayTable
	| ModalGameRules
	| ModalSettings;

export const stateModal = $state({
	modal: null as Modal,
});

/** Open the coded bet-amount menu — the one body behind the HUD bet readout's press, the registered
 *  `betMenu` action, and the flow's `openBetMenu` command, so the three can't drift. */
export const openBetMenu = (): void => {
	stateModal.modal = { name: 'betAmountMenu' };
};

/**
 * Whether an info page is open (the PAYTABLE or INFO modal, coded or authored). While it is, NO paid
 * round starts (`docs/design/game-info-pages.md` §7.2):
 *
 *  - every input that starts or arms one stands down — spin (button, Space, a flow `spin`),
 *    hold-to-spin, starting auto spin, buy bonus and the ante switch — and the game actor refuses a
 *    `BET` / `AUTO_BET` that reaches it anyway;
 *  - a running auto spin ENDS: {@link openInfoModal} zeroes its counter, the round already rolling
 *    finishes, no further one starts, and it does not resume when the page closes (the auto-bet
 *    machine reads this too, for a writer that sets the modal directly);
 *  - a round already paid for plays on: its free spins and respins continue, a STOP still slams.
 *
 * The bet −/+, menu, sound and fullscreen stay live. ONE read, so the coded buttons, an authored
 * button, the hotkey and the machines agree.
 */
export const isInfoOpen = (): boolean =>
	stateModal.modal?.name === 'payTable' || stateModal.modal?.name === 'gameRules';

/**
 * Open an info page — the one body behind the coded PAYTABLE / INFO buttons, the registered
 * `payTable` / `gameRules` actions and a flow's intent. Opening it ends a running auto spin (see
 * {@link isInfoOpen}): the player restarts autoplay themselves.
 */
export const openInfoModal = (name: 'payTable' | 'gameRules'): void => {
	stateBet.autoSpinsCounter = 0;
	stateModal.modal = { name };
};

/** Close whatever coded modal is open. Inert when none is. */
export const closeModal = (): void => {
	stateModal.modal = null;
};
