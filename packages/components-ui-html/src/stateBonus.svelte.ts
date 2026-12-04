import { INFINITY_MARK, isInfoOpen, stateBetDerived, stateMeta, stateUi } from 'state-shared';

export const stateBonus = $state({
	selectedBetModeKey: 'BASE',
});

export const stateBonusDerived = {
	selectedBetModeData: () => stateMeta.betModeMeta[stateBonus.selectedBetModeKey],
};

/**
 * Commit the picked buy-bonus bet mode — the ONE body behind the confirm dialog and a flow's
 * `commitBuyBonus`: arm the mode, then a `buy` mode fires its bet while an `activate` mode raises
 * the auto-spin limits to infinity. Armed and fired in one synchronous step, so the mode is the
 * stake before `BET` reads it. The press sound and the modal close stay with the caller.
 *
 * False — nothing armed, no bet — while an info page is open (`isInfoOpen`): no round is bought
 * under it, and no stake is left armed for the next spin.
 */
export const commitSelectedBetMode = (broadcast: (event: { type: 'bet' }) => void): boolean => {
	if (isInfoOpen()) return false;
	stateBetDerived.armBetMode(stateBonus.selectedBetModeKey);

	const data = stateBonusDerived.selectedBetModeData();
	if (data.type === 'buy') broadcast({ type: 'bet' });
	if (data.type === 'activate') {
		stateUi.autoSpinsLossLimitText = INFINITY_MARK;
		stateUi.autoSpinsSingleWinLimitText = INFINITY_MARK;
	}
	return true;
};
