/**
 * PACK REVEALS (`docs/design/pack-reveal.md`) — the seam between Flow's `packRevealOpen` /
 * `packRevealNext` / `packRevealSkip` and the placed Pack Reveal components. A component registers
 * under its `name` while it is mounted; the drawing itself (`pixi-svelte/packReveal`) is a lazy chunk
 * the component fetches on its first opening, so nothing here may import it.
 */
import { roundSkip } from 'utils-shared/skipToken';

import { getFlowV2 } from './flowV2InterpreterHolder';

/** One card as Flow hands it over (the vocabulary's `RevealCard`). */
export interface RevealCardData {
	id: string;
	name: string;
	/** A URL, or an art key of the project. */
	image: string;
	rarity: string;
	value: number;
	foilMask: string;
}

export interface PackRevealRequest {
	cards: RevealCardData[];
	auto: boolean;
	holdOnReveal: boolean;
}

export interface PackRevealHost {
	/** Resolves when the last pack has left, or the opening was replaced or unmounted. */
	open(request: PackRevealRequest): Promise<void>;
	next(): void;
	skip(): void;
	/** A slam: jump to the current card, but never past it. */
	slam(): void;
}

const hosts = new Map<string, PackRevealHost>();

// The player's stop press (`roundSkip`) cuts each opening to its current card.
roundSkip.onSkip(() => {
	for (const host of hosts.values()) host.slam();
});

/** Register a mounted Pack Reveal under its name. Returns the unregister. */
export function registerPackReveal(name: string, host: PackRevealHost): () => void {
	hosts.set(name, host);
	return () => {
		if (hosts.get(name) === host) hosts.delete(name);
	};
}

/** The Pack Reveal a Flow action names; an empty name is the only one mounted, when there is one. */
export function packRevealHost(name: unknown): PackRevealHost | undefined {
	if (typeof name === 'string' && name !== '') return hosts.get(name);
	return hosts.size === 1 ? hosts.values().next().value : undefined;
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/** Read a Flow `list(RevealCard)` defensively: anything that is not a card with a rarity is dropped. */
export function readRevealCards(value: unknown): RevealCardData[] {
	if (!Array.isArray(value)) return [];
	const cards: RevealCardData[] = [];
	for (const entry of value) {
		if (!entry || typeof entry !== 'object') continue;
		const card = entry as Record<string, unknown>;
		cards.push({
			id: text(card.id),
			name: text(card.name),
			image: text(card.image),
			rarity: text(card.rarity),
			value: typeof card.value === 'number' && Number.isFinite(card.value) ? card.value : 0,
			foilMask: text(card.foilMask),
		});
	}
	return cards;
}

export type PackRevealFlowEvent =
	'packRevealSliced' | 'packRevealTeased' | 'packRevealRevealed' | 'packRevealDone';

/** Raise one of the pack reveal's Flow events; nothing runs when the flow does not own it. */
export function raisePackReveal(
	event: PackRevealFlowEvent,
	payload: Record<string, unknown>,
): void {
	void getFlowV2()?.dispatch(event, payload);
}
