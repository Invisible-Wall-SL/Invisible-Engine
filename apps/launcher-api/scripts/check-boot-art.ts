/**
 * check:boot-art — the Scene Editor's loading art check (`src/lib/editor/bootArtCheck.ts`): what it
 * tells the artist about the sheets a Loading Bar's pictures sit on.
 *
 *   pnpm --filter launcher-api check:boot-art
 *
 *  1. The engine's built-in bar art is fine and is never asked to change.
 *  2. A small WebP sheet passes.
 *  3. A sheet too large, too heavy or not WebP says so, and names the art it carries along.
 *  4. Pictures on several sheets are told to share one.
 *  5. A picture no sheet packs is reported, not passed.
 */
import {
	BOOT_ART_MAX_BYTES,
	bootArtReport,
	bootArtSheetKey,
	type BootArtSheetData,
} from '../src/lib/editor/bootArtCheck';

let passes = 0;
let fails = 0;
const check = (label: string, ok: boolean): void => {
	if (ok) passes++;
	else {
		fails++;
		console.error(`FAIL ${label}`);
	}
};

const SMALL = 'acme/game/atlases/atlas_manifest_loading.json';
const BIG = 'acme/game/atlases/atlas_manifest_ui.json';
const names = (...list: string[]) => list.map((name) => ({ name }));
const SHEETS: Record<string, BootArtSheetData> = {
	'builtin:progressBar': {
		pageKey: '/builtin/sheets/progressBar/progressBar.webp',
		pageWidth: 1483,
		pageHeight: 89,
		pageBytes: 30_000,
		regions: names('progressBar.png', 'progressBarBackground.png', 'progressBarFrame.png'),
	},
	[SMALL]: {
		pageKey: 'acme/game/atlases/loading.webp',
		pageWidth: 512,
		pageHeight: 256,
		pageBytes: 40_000,
		regions: names('track', 'fill', 'frame'),
	},
	[BIG]: {
		pageKey: 'acme/game/atlases/ui.png',
		pageWidth: 4096,
		pageHeight: 2048,
		pageBytes: BOOT_ART_MAX_BYTES * 20,
		regions: names('0008_UI_MessageBar', 'a', 'b', 'c'),
	},
};
const sheetOf = (key: string) => SHEETS[key];
const bar = (track: string, fill: string, frame: string) => [
	{ label: 'empty bar', ref: track },
	{ label: 'fill', ref: fill },
	{ label: 'frame', ref: frame },
];

// 1
{
	const report = bootArtReport(
		bar('progressBarBackground.png', 'progressBar.png', 'progressBarFrame.png'),
		sheetOf,
	);
	check(
		'built-in art resolves to its sheet',
		bootArtSheetKey('progressBar.png') === 'builtin:progressBar',
	);
	check('built-in art passes', report.ok && report.sheets.length === 1 && report.sheets[0].builtin);
}
// 2
{
	const report = bootArtReport(
		bar(`${SMALL}::track`, `${SMALL}::fill`, `${SMALL}::frame`),
		sheetOf,
	);
	check('a small WebP sheet passes', report.ok);
	check('… named without its manifest prefix', report.sheets[0].name === 'loading');
	check('… with nothing else on it', report.sheets[0].others === 0);
}
// 3
{
	const one = `${BIG}::0008_UI_MessageBar`;
	const report = bootArtReport(bar(one, one, one), sheetOf);
	const problems = report.sheets[0].problems.join(' ');
	check('a big sheet fails', !report.ok && report.sheets.length === 1);
	check('… for its size in pixels', problems.includes('4096 × 2048 px'));
	check('… for its download size', problems.includes('2.9 MB'));
	check('… for not being WebP', problems.includes('PNG'));
	check('… and names the 3 other pictures it carries', problems.includes('3 other pictures'));
}
// 4
{
	const report = bootArtReport(
		bar(`${SMALL}::track`, 'progressBar.png', `${SMALL}::frame`),
		sheetOf,
	);
	check('two sheets are told to share one', !report.ok && report.problems[0].includes('2 sheets'));
}
// 5
{
	const report = bootArtReport(bar(`${SMALL}::gone`, `${SMALL}::fill`, 'mystery'), sheetOf);
	check('a missing picture is reported', !report.ok && report.problems.length === 2);
}

if (fails > 0) {
	console.error(`boot art: ${fails} failed, ${passes} passed`);
	process.exit(1);
}
console.log(`boot art: all ${passes} checks passed`);
