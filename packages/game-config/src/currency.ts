import type { CurrencyPosition, GameConfigDoc } from './types';

/** Every {@link CurrencyPosition}, the default first. */
export const CURRENCY_POSITIONS = ['right', 'left', 'hidden'] as const;

/** The stored form: only a departure from `right`, so an untouched config stores no key. */
export const normalizeCurrencyPosition = (
	raw: unknown,
): GameConfigDoc['currencyPosition'] | undefined =>
	raw === 'left' || raw === 'hidden' ? raw : undefined;

/** Where this game prints the currency symbol. Absent ⇒ after the amount. */
export const resolveCurrencyPosition = (
	doc: Pick<GameConfigDoc, 'currencyPosition'> | null | undefined,
): CurrencyPosition => normalizeCurrencyPosition(doc?.currencyPosition) ?? 'right';
