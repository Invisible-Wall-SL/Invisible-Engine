/**
 * Finding a component in the editor's lists:
 *   pnpm --filter launcher-api check:component-finder
 *
 *  1. `findComponents`: the search takes every word, in the name or the id, ignoring case, accents
 *     and separators; the category and source filters; A to Z by name (numbers in order) against
 *     the library order; the input list is left as it was;
 *  2. the built-in library itself: A to Z really is in order, and a search finds what the owner
 *     looks for;
 *  3. every component list in the editor goes through the one find bar (source-scanned).
 *
 * What it cannot prove: the bar in a browser.
 */
import { readFileSync } from 'node:fs';
import type { ComponentDef } from 'engine-layout';

const F = await import('../src/routes/(app)/editor/componentList.client.ts');
const L = await import('../../../packages/engine-layout/src/lib/index.ts');

let failures = 0;
let passes = 0;
function eq(name: string, actual: unknown, expected: unknown): void {
	const a = JSON.stringify(actual);
	const e = JSON.stringify(expected);
	if (a === e) {
		passes++;
		return;
	}
	failures++;
	console.error(`✗ ${name}\n    expected ${e}\n    got      ${a}`);
}
const read = (path: string): string =>
	readFileSync(new URL(`../src/routes/(app)/editor/${path}`, import.meta.url), 'utf8');

const def = (
	id: string,
	name: string,
	category: ComponentDef['category'] = 'ui',
	scope: ComponentDef['scope'] = 'shared',
): ComponentDef =>
	({
		id,
		name,
		version: 1,
		scope,
		category,
		root: { id: `${id}-root`, kind: 'container' },
	}) as ComponentDef;

const lib = [
	def('hudReadout', 'HUD Readout'),
	def('button', 'Button'),
	def('freeSpinCounter', 'Free-Spin Counter'),
	def('fsIntro', 'Free-spin intro', 'overlay'),
	def('wheel10', 'Wheel 10'),
	def('wheel2', 'Wheel 2'),
	def('cafe', 'Café sign', 'scenery', 'project'),
	def('myButton', 'button (mine)', 'ui', 'project'),
];
const names = (find: Partial<Parameters<typeof F.findComponents>[1]>): string[] =>
	F.findComponents(lib, { ...F.FIND_ALL, sort: 'library', ...find }).map((d) => d.name);
const before = lib.map((d) => d.id).join();

eq(
	'no find, library order: the list as given',
	names({}),
	lib.map((d) => d.name),
);
eq('A to Z, case-blind, numbers in order', names({ sort: 'name' }), [
	'Button',
	'button (mine)',
	'Café sign',
	'Free-Spin Counter',
	'Free-spin intro',
	'HUD Readout',
	'Wheel 2',
	'Wheel 10',
]);
eq('sorting leaves the input list alone', lib.map((d) => d.id).join(), before);
eq('a word, any case', names({ query: 'WHEEL' }), ['Wheel 10', 'Wheel 2']);
eq('every word must match, in any order', names({ query: 'counter free' }), ['Free-Spin Counter']);
eq('separators do not matter', names({ query: 'freespin' }), [
	'Free-Spin Counter',
	'Free-spin intro',
]);
eq('…either way', names({ query: 'free spin' }), ['Free-Spin Counter', 'Free-spin intro']);
eq('accents do not matter', names({ query: 'cafe' }), ['Café sign']);
eq('the id is searched too', names({ query: 'fsintro' }), ['Free-spin intro']);
eq('no match is an empty list', names({ query: 'zzz' }), []);
eq('a blank search keeps everything', names({ query: '   ' }).length, lib.length);
eq('by category', names({ category: 'overlay' }), ['Free-spin intro']);
eq('by source', names({ scope: 'project' }), ['Café sign', 'button (mine)']);
eq('filters and search together', names({ query: 'button', scope: 'project', category: 'ui' }), [
	'button (mine)',
]);
eq(
	'isFinding: the sort alone is not a find',
	[
		F.isFinding({ ...F.FIND_ALL, sort: 'name' }),
		F.isFinding({ ...F.FIND_ALL, sort: 'name', query: ' ' }),
		F.isFinding({ ...F.FIND_ALL, sort: 'library', query: 'a' }),
		F.isFinding({ ...F.FIND_ALL, sort: 'library', category: 'ui' }),
		F.isFinding({ ...F.FIND_ALL, sort: 'library', scope: 'project' }),
	],
	[false, false, true, true, true],
);

{
	const builtins = L.BUILTIN_COMPONENTS as ComponentDef[];
	const sorted = F.findComponents(builtins, { ...F.FIND_ALL, sort: 'name' });
	const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
	eq('the built-in library sorts whole', sorted.length, builtins.length);
	eq(
		'…and in order',
		sorted.every((d, i) => i === 0 || collator.compare(sorted[i - 1].name, d.name) <= 0),
		true,
	);
	const wheel = F.findComponents(builtins, { ...F.FIND_ALL, sort: 'name', query: 'wheel' });
	eq(
		'"wheel" finds the wheels and only them',
		wheel.length > 1 && wheel.every((d) => /wheel/i.test(`${d.name} ${d.id}`)),
		true,
	);
	eq(
		'every built-in category has a chip',
		builtins.every((d) => F.CATEGORIES.some((c) => c.id === d.category)),
		true,
	);
}

{
	const workspace = read('ComponentWorkspace.svelte');
	const page = read('+page.svelte');
	const panel = read('EditorComponentPanel.svelte');
	const finder = read('ComponentFinder.svelte');
	const lists = (src: string): number => src.match(/<ComponentList\b/g)?.length ?? 0;
	const found = (src: string): number =>
		src.match(/<ComponentFinder[\s\S]{0,120}?<ComponentList\s+components=\{found\}/g)?.length ?? 0;
	eq(
		'every ComponentList sits in a find bar',
		[lists(workspace), lists(page), lists(panel)],
		[found(workspace), found(page), found(panel)],
	);
	eq('…and there are lists to find in', [lists(workspace), lists(page), lists(panel)], [2, 1, 1]);
	eq(
		'the Components side palette too',
		/<ComponentFinder components=\{placeable\}>[\s\S]{0,160}<EditorElementsPalette \{onElementDragStart\} components=\{found\}/.test(
			workspace,
		),
		true,
	);
	eq(
		'the bar finds through findComponents and the shared sort',
		finder.includes('findComponents(') && finder.includes('componentSort.value'),
		true,
	);
}

if (failures) {
	console.error(`\n${failures} failed, ${passes} passed`);
	process.exit(1);
}
console.log(`✓ component finder: ${passes} checks`);
