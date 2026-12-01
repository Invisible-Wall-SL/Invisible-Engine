/**
 * The info pages' text reaches `/localization` — `harvestGameInfoText` over the REAL
 * `resolveGameInfo` (`docs/design/game-info-pages.md` §5), and its place in the project harvest.
 *
 *   pnpm --filter launcher-api check:game-info-harvest   (run by the root `pnpm check:game-info`)
 *
 * Pins: one "Game info" section, origin `gameConfig`; every page title, generated heading and body
 * is a row, the operator-gated ones too (the harvest reads the most permissive context); the
 * author's rewordings, custom blocks and custom pages are rows; a figure printed beside a heading
 * is not; and the section is wired into `harvestProjectSections` before the coded chrome.
 */

import { readFileSync } from 'node:fs';
import {
	LEGACY_INFO_COPY,
	bookOfThermopylaePreset,
	normalizeGameConfigDoc,
	withGameInfo,
	type GameConfigDoc,
} from 'game-config';
import {
	GAME_INFO_SECTION_ID,
	harvestGameInfoText,
} from '../src/lib/server/localizationHarvest.ts';

let failures = 0;
const check = (name: string, ok: boolean, extra: unknown = ''): void => {
	if (!ok) failures += 1;
	console.log(
		`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || extra === '' ? '' : ` — ${JSON.stringify(extra)}`}`,
	);
};

const book = (info?: unknown): GameConfigDoc => {
	const raw = { ...bookOfThermopylaePreset(), ...(info ? { info } : {}) };
	const doc = normalizeGameConfigDoc(raw);
	if (!doc) throw new Error('preset does not normalize');
	return withGameInfo(doc, raw);
};

const doc = book({
	sections: {
		rules: {
			blocks: { wild: { body: 'The Wild stands in for every paying symbol.' } },
			custom: [{ id: 'custom-1', heading: 'ABOUT', body: 'A game by Invisible Wall.' }],
		},
		'custom-story': {
			custom: [{ id: 'custom-a', heading: 'LEGEND', body: 'Long ago, three hundred stood.' }],
		},
	},
	customSections: [{ id: 'custom-story', title: 'STORY' }],
});

const sections = harvestGameInfoText(doc);
const [section] = sections;
const keys = new Set(section?.items.map((i) => i.key));
check(
	'one "Game info" section, origin gameConfig',
	sections.length === 1 &&
		section.sceneId === GAME_INFO_SECTION_ID &&
		section.sceneName === 'Game info' &&
		section.origin === 'gameConfig',
	sections.map((s) => [s.sceneId, s.sceneName, s.origin]),
);
check(
	'page titles, the custom page included',
	['PAYTABLE', 'PAYLINES', 'GAME RULES', 'STORY'].every((k) => keys.has(k)),
);
check(
	'custom blocks and the rewording are rows',
	[
		'ABOUT',
		'A game by Invisible Wall.',
		'LEGEND',
		'Long ago, three hundred stood.',
		'The Wild stands in for every paying symbol.',
	].every((k) => keys.has(k)),
);
check(
	'the reworded generated body is replaced, not doubled',
	!keys.has(LEGACY_INFO_COPY.wild.body),
);
check(
	'generated sentences with their figures inlined',
	[
		'3 or more SCATTER award 10 free spins.',
		'During Free Spins, 3 or more SCATTER award 10 more free spins.',
		'BONUS costs 100× the bet and starts the feature straight away.',
	].every((k) => keys.has(k)),
);
check(
	'operator-gated blocks are rows (most permissive context)',
	[
		LEGACY_INFO_COPY.rtp.body,
		LEGACY_INFO_COPY.buyRtp.heading,
		LEGACY_INFO_COPY.creditValue.body,
	].every((k) => keys.has(k)),
);
check('a figure beside a heading is not a row', !keys.has('10,000×') && !keys.has('96.00%'));
check('keys are the source text', section?.items.every((i) => i.key === i.source) === true);
check('each string once', section?.items.length === keys.size);
check('no doc ⇒ nothing', harvestGameInfoText(null).length === 0);

const wiring = readFileSync(
	new URL('../src/lib/server/localizationSections.ts', import.meta.url),
	'utf8',
);
const at = (needle: string) => wiring.indexOf(needle);
check(
	'wired into the project harvest, before the coded chrome',
	at('...harvestGameInfoText(gameConfig.doc)') > 0 &&
		at('...harvestGameInfoText(gameConfig.doc)') < at('...harvestUiText()'),
);

console.log(failures ? `\n${failures} FAILED` : '\nall game-info harvest checks passed');
process.exit(failures ? 1 : 0);
