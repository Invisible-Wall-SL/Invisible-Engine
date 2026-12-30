/**
 * Invisible Flow v2 — the `textMessage` node's shared helpers (schema §6.3).
 *
 * A Text Message node CARRIES its own player-facing text (unlike a `showContainer`, which points at
 * a scene). That text is both the authored default AND the localization key — so it must be
 * harvestable by Invisible Localization exactly the way `collectWinTextTemplates`
 * (`engine-layout/winText.ts`) flattens win copy. This module is the one home for that collector +
 * the node's coded defaults, imported by BOTH the launcher (the flow editor's node factory + the
 * localization harvest) and the game (the render layer), so the two can't drift.
 */

import type { FlowDoc, Graph, RespinMessageGate, TextMessageNode } from './types';

/** The coded defaults a newly-dropped Text Message node starts with — the editable "default text". */
export const TEXT_MESSAGE_DEFAULTS = {
	text: 'Message',
	/** Default to the game's shared info-bar message channel — a new message looks + sits like every
	 *  other in-game message out of the box (switch to `'anchor'` for a positioned overlay). */
	placement: 'infoBar' as const,
	/** Normalized 0..1 screen anchor, used only when `placement:'anchor'` (centre, lower third). */
	place: { x: 0.5, y: 0.85 },
	visibleWhile: 'none' as const,
} satisfies Partial<TextMessageNode>;

/** The Hold and Win choices of a message's "Visible while", in the order a bonus plays them. */
export const RESPIN_MESSAGE_GATES: readonly { value: RespinMessageGate; label: string }[] = [
	{ value: 'holdAndWin', label: 'Hold and Win (the whole bonus)' },
	{ value: 'respinsAwarded', label: 'Bonus starts (respins awarded)' },
	{ value: 'respinsReset', label: 'Respins reset' },
	{ value: 'respinsAdded', label: 'Extra respins added' },
	{ value: 'lastRespin', label: 'Last respin' },
	{ value: 'coinsCollected', label: 'Coins collected' },
	{ value: 'enhancementHit', label: 'Boost or Multiply hit' },
	{ value: 'jackpotWon', label: 'Jackpot won' },
	{ value: 'holdAndWinTotal', label: 'Bonus total (at the end)' },
];

export const isRespinMessageGate = (gate: string | undefined): gate is RespinMessageGate =>
	RESPIN_MESSAGE_GATES.some((entry) => entry.value === gate);

/**
 * The live values a message can print, each written `{name}` among its words. `needs` is the
 * vocabulary value a project must have for it to mean anything (a Hold and Win one reads nothing in
 * a game without respins). A name the flow's `$engine` values share means the same thing here; money
 * prints in the player's currency.
 */
export const TEXT_MESSAGE_VALUES = [
	{ name: 'respinsLeft', label: 'Respins left', needs: 'respinsLeft' },
	{
		name: 'respinTotal',
		label: 'Respins in total (what the counter resets to)',
		needs: 'respinsLeft',
	},
	{ name: 'respinsPlayed', label: 'Respins played', needs: 'respinsLeft' },
	{ name: 'featureWorth', label: 'Bonus win so far (money)', needs: 'respinsLeft' },
	{ name: 'respinsAdded', label: 'Extra respins just added', needs: 'respinsLeft' },
	{ name: 'collected', label: 'Coins just collected (money)', needs: 'respinsLeft' },
	{ name: 'enhancementHit', label: 'What Boost or Multiply just hit with', needs: 'respinsLeft' },
	{ name: 'jackpot', label: 'Jackpot just won (its name)', needs: 'respinsLeft' },
	{ name: 'jackpotAmount', label: 'Jackpot just won (money)', needs: 'respinsLeft' },
	{ name: 'freeSpinsRemaining', label: 'Free spins left', needs: 'freeSpinsRemaining' },
	{ name: 'freeSpinsTotal', label: 'Free spins in total', needs: 'freeSpinsRemaining' },
	{ name: 'win', label: 'Win (money)', needs: 'win' },
	{ name: 'bet', label: 'Bet (money)', needs: 'bet' },
	{ name: 'balance', label: 'Balance (money)', needs: 'balance' },
] as const;

export type TextMessageValue = (typeof TEXT_MESSAGE_VALUES)[number]['name'];

/** The `{names}` a message's text writes, once each. */
export const textMessageTokens = (text: string): string[] => [
	...new Set([...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1])),
];

/** Every `textMessage` node in a graph, recursing into group bodies (a message may sit in a group). */
const textMessageNodes = (graph: Graph): TextMessageNode[] => {
	const out: TextMessageNode[] = [];
	for (const node of graph.nodes) {
		if (node.kind === 'textMessage') out.push(node);
		else if (node.kind === 'group') out.push(...textMessageNodes(node.body));
	}
	return out;
};

/**
 * Every authored message string in a FlowDoc, flattened for Invisible Localization's harvest. Emits
 * the EXACT untrimmed string as both key and source (matching `harvestSceneText` /
 * `collectWinTextTemplates`: the runtime resolver looks a string up by the raw literal, so a trimmed
 * key would never match). Blank messages are skipped (nothing to translate); identical strings
 * dedupe to one entry. `label` is the human hint shown in the localization tool's section.
 */
export function collectTextMessages(
	doc: FlowDoc | undefined,
): { key: string; source: string; label: string }[] {
	if (!doc) return [];
	const out: { key: string; source: string; label: string }[] = [];
	const seen = new Set<string>();
	// Every section: the global graph and each game mode's (`FlowDoc.modes`).
	const graphs = [doc.graph, ...Object.values(doc.modes ?? {}).map((scope) => scope.graph)];
	for (const node of graphs.flatMap(textMessageNodes)) {
		const source = node.text;
		if (!source || !source.trim() || seen.has(source)) continue;
		seen.add(source);
		out.push({ key: source, source, label: `Message — ${node.id}` });
	}
	return out;
}
