/**
 * How this game writes money. `right` until the game publishes its Game Config's choice at boot
 * (`apps/lines` `publishCurrencyPosition`); read by `utils-shared/amount.ts`.
 */
export const stateMoney = $state<{ currencyPosition: 'right' | 'left' | 'hidden' }>({
	currencyPosition: 'right',
});
