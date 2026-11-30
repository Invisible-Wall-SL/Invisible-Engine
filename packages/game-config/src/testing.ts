import type { GameConfigDoc, GameTesting } from './types';

/**
 * The "Win chance" steps `/config`'s Testing section offers. 1 is off. The Invisible Test Server's
 * mocks honour any integer up to {@link MAX_WIN_BOOST}; the steps are just the useful ones.
 */
export const WIN_BOOST_STEPS = [1, 2, 3, 5, 10] as const;

/** The highest win boost a doc stores (the mocks' `MAX_WIN_BOOST` matches it). */
export const MAX_WIN_BOOST = 10;

/** A stored win boost: an integer 1..{@link MAX_WIN_BOOST}, rounded and clamped; anything that is
 *  not a finite number is 1 (off). */
export const normalizeWinBoost = (raw: unknown): number =>
	typeof raw === 'number' && Number.isFinite(raw)
		? Math.min(MAX_WIN_BOOST, Math.max(1, Math.round(raw)))
		: 1;

/** The `testing` block as stored: present only when something in it is on, so a doc that never
 *  opened the Testing section stays byte-identical. */
export function normalizeTesting(raw: unknown): GameTesting | undefined {
	if (!raw || typeof raw !== 'object') return undefined;
	const winBoost = normalizeWinBoost((raw as GameTesting).winBoost);
	return winBoost > 1 ? { winBoost } : undefined;
}

/** `doc` with the `testing` block of `raw` put back. The normalizer (in every runtime) does not
 *  know the block, so the launcher carries it past it, as it does the 3D blocks. */
export const withTesting = <T extends GameConfigDoc>(doc: T, raw: unknown): T => {
	const testing = normalizeTesting(
		raw && typeof raw === 'object' ? (raw as { testing?: unknown }).testing : undefined,
	);
	return testing ? { ...doc, testing } : doc;
};

/** The project's win boost, 1 when it set none. Read only by the mock contract, never by the game. */
export const resolveWinBoost = (doc: Pick<GameConfigDoc, 'testing'> | null | undefined): number =>
	normalizeWinBoost(doc?.testing?.winBoost);
