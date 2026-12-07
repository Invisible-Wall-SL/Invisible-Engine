// Which pictures a game gets: the capture slots of `scripts/info-shots/<kind>.json` that apply to
// one game (docs/design/game-info-pages.md §8.2). Pure — no file or network access — so the
// launcher (which names the slots it presigns) and the draft-player (which plays them) read ONE
// definition, and a fixture runs it without a browser.

/** The kinds that have a script. Arcade, match-3 and card have none: no automatic pictures. */
export const INFO_SHOT_KINDS = ['lines', 'bookOf', 'holdAndWin', 'cluster', 'scatter', 'ways'];

/** `grid.potsOverlay.pots.0.id` in a contract; a negative index counts from the end. */
export const contractAt = (value, path) =>
	path.split('.').reduce((v, key) => {
		if (v === undefined || v === null) return undefined;
		const i = Number(key);
		return Array.isArray(v) && Number.isInteger(i) ? v.at(i) : v[key];
	}, value);

/** The script's captures that name a rule, in play order: `{ scenario, screen, block }`. */
export const scriptCaptures = (script) =>
	script.scenarios.flatMap((sc) =>
		sc.steps
			.filter((s) => s.op === 'capture' && s.block)
			.map((s) => ({ scenario: sc.id, screen: s.screen, block: s.block })),
	);

/**
 * The block id a capture's `block` stands for among `blocks` (the ids the game's info page
 * generates): itself, or for `prefix.*` the first generated id under that prefix (Hold and Win's
 * rule is `holdAndWin.<mode id>`, a name only the config knows). `undefined` when the page has no
 * such rule. `blocks` null ⇒ nothing to check against: the pattern is returned as written.
 */
export function resolveBlock(block, blocks) {
	if (!blocks) return block;
	if (block.endsWith('.*')) {
		const prefix = block.slice(0, -1);
		return blocks.find((id) => id.startsWith(prefix));
	}
	return blocks.includes(block) ? block : undefined;
}

/**
 * The slots one game gets and what it does not, with why.
 *   script     `scripts/info-shots/<kind>.json` parsed
 *   contract   the game's mock contract (`draft.json`'s `contract`): a scenario's `requires` reads it
 *   blocks     the block ids the game's generated info page has, or null to skip that check
 *   scenarios  limit to these scenario ids (default all)
 * One shot per rule: a rule two captures could picture keeps the first. A scenario none of whose
 * captures applies is not played at all.
 */
export function infoShotSlots(script, { contract, blocks = null, scenarios } = {}) {
	const slots = [];
	const skipped = [];
	const taken = new Set();
	for (const sc of script.scenarios) {
		if (scenarios && !scenarios.includes(sc.id)) continue;
		const missing = (sc.requires ?? []).find((path) => !contractAt(contract, path));
		for (const cap of sc.steps.filter((s) => s.op === 'capture' && s.block)) {
			const base = { scenario: sc.id, screen: cap.screen };
			if (missing) {
				skipped.push({ ...base, block: cap.block, reason: `the game has no ${missing}` });
				continue;
			}
			const block = resolveBlock(cap.block, blocks);
			if (!block) {
				skipped.push({
					...base,
					block: cap.block,
					reason: 'the game has no such feature: its info page has no rule for it',
				});
			} else if (taken.has(block)) {
				skipped.push({ ...base, block, reason: 'another capture already pictures this rule' });
			} else {
				taken.add(block);
				slots.push({ ...base, block });
			}
		}
	}
	return { slots, skipped };
}
