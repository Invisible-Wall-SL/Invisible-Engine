// @ts-nocheck — a Node script inside a browser package's `include: ["."]`; its tsconfig has no Node
// types or top-level await, so checking it only adds noise to the package's svelte-check.
// Verify that a COPY of a built-in component follows it (`ComponentDef.copiedFrom`):
// `mergeBuiltinCodedParams` adds the built-in's later params and node bindings to a copy that lives
// under a new id with fresh node ids, through the link's node map; a def with no link, or a link
// naming no built-in, is returned as it is; the link a ⧉ Duplicate records (`copyLinkForDuplicate`),
// and the one worked out for a copy made before links existed (`guessCopiedFrom`, `pairCopyNodes`).
//
//   node scripts/test-component-copy.mjs
//
// Same esbuild-bundle trick as test-pot-skin.mjs: bundle the real modules and assert against them.
import { rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as esbuild from 'esbuild';

const HERE = dirname(fileURLToPath(import.meta.url));

const bundled = await esbuild.build({
	stdin: {
		contents: `export {
			BUILTIN_COMPONENTS,
			HUD_READOUT_DEF,
			POT_METER_DEF,
			TEXT_BOX_DEF,
			codedTwinOf,
			copyLinkForDuplicate,
			copyLinkTo,
			copyNewParamKeys,
			followBuiltin,
			guessCopiedFrom,
			mergeBuiltinCodedParams,
			mergeCodedParams,
			pairCopyNodes,
			readoutTextLayout,
			readoutTextParamKeys,
			resolveComponentParams,
			unusedPartParamKeys,
		} from '../src/lib/index.ts';`,
		resolveDir: HERE,
		loader: 'ts',
		sourcefile: 'test-component-copy.entry.ts',
	},
	bundle: true,
	platform: 'node',
	format: 'esm',
	write: false,
	logLevel: 'silent',
});

const tmp = join(tmpdir(), `component-copy-test-${process.pid}.mjs`);
await writeFile(tmp, bundled.outputFiles[0].text, 'utf8');
let mod;
try {
	mod = await import(pathToFileURL(tmp).href);
} finally {
	await rm(tmp, { force: true });
}

let failures = 0;
const assert = (cond, msg) => {
	if (cond) {
		console.info(`  ✓ ${msg}`);
	} else {
		console.error(`  ✗ ${msg}`);
		failures += 1;
	}
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const keysOf = (def) => (def.params ?? []).map((p) => p.key);
const nodesOf = (node) => [node, ...(node.children ?? []).flatMap(nodesOf)];
const byLabel = (def, label) => nodesOf(def.root).find((n) => n.label === label);

/** What ⧉ Duplicate stores: a new id, fresh node ids, version 1, project scope. */
let seq = 0;
function duplicate(source, id) {
	const def = structuredClone(source);
	const copyIdBySourceId = new Map();
	for (const node of nodesOf(def.root)) {
		const fresh = `c_n${String(++seq).padStart(4, '0')}`;
		copyIdBySourceId.set(node.id, fresh);
		node.id = fresh;
	}
	Object.assign(def, { id, name: `${source.name} copy`, version: 1, scope: 'project' });
	return { def, copyIdBySourceId };
}

const TEXT_KEYS = [...mod.readoutTextParamKeys('caption'), ...mod.readoutTextParamKeys('value')];

console.info('A HUD Readout copy made before links existed');
// The owner's case: fresh node ids, no `copiedFrom`, and none of the 24 Caption / Value options.
const legacy = duplicate(mod.HUD_READOUT_DEF, 'c_hot_readout').def;
legacy.params = legacy.params.filter((p) => !TEXT_KEYS.includes(p.key));
assert(TEXT_KEYS.length === 24, 'the readout has 24 Caption / Value text options');
assert(
	mod.mergeBuiltinCodedParams(legacy) === legacy,
	'with no link it resolves as stored: the same reference (parity)',
);
const guess = mod.guessCopiedFrom(legacy);
assert(guess?.id === 'hudReadout', 'the HUD Readout is proposed as its original');
assert(
	same(mod.copyNewParamKeys(legacy, guess).sort(), [...TEXT_KEYS].sort()),
	'following it would add exactly the 24 caption* / value* keys',
);
const pairs = mod.pairCopyNodes(legacy, mod.HUD_READOUT_DEF);
assert(
	same(pairs, {
		[legacy.root.id]: 'hudReadout-root',
		[byLabel(legacy, 'Background').id]: 'hudReadout-bg',
		[byLabel(legacy, 'Caption').id]: 'hudReadout-caption',
		[byLabel(legacy, 'Value').id]: 'hudReadout-value',
	}),
	'its nodes pair with the built-in: the roots, then each coded part',
);
const followed = mod.followBuiltin(legacy, mod.HUD_READOUT_DEF);
assert(
	same(followed.copiedFrom, { id: 'hudReadout', nodes: pairs }),
	'following records the link and the node map',
);
assert(
	same(
		keysOf(followed).filter((k) => !keysOf(legacy).includes(k)),
		keysOf(mod.HUD_READOUT_DEF).filter((k) => TEXT_KEYS.includes(k)),
	),
	'and the copy gains exactly those 24 params, in the built-in order, after its own',
);
assert(
	same(followed.params.slice(0, legacy.params.length), legacy.params),
	"the copy's own params are untouched, in place",
);
assert(
	followed.id === 'c_hot_readout' && followed.version === 1 && followed.scope === 'project',
	'the id, version and scope stay the copy’s',
);

console.info('A linked copy at resolve time');
const stored = { ...legacy, copiedFrom: followed.copiedFrom };
const resolved = mod.mergeBuiltinCodedParams(stored);
assert(same(resolved, followed), 'a stored link resolves to the same def the editor showed');
assert(
	mod.mergeBuiltinCodedParams(resolved) === resolved,
	'a copy that lacks nothing is returned as the same reference',
);
assert(
	same(
		mod.mergeCodedParams(stored, mod.HUD_READOUT_DEF),
		mod.mergeCodedParams(
			stored,
			mod.codedTwinOf(stored, (id) => mod.BUILTIN_COMPONENTS.find((b) => b.id === id)),
		),
	),
	'the harness rule (`codedTwinOf` + `mergeCodedParams`) gives the same def',
);
// A placed instance of the copy that ticks auto-fit: the coded parts read the resolved params.
const instanceParams = mod.resolveComponentParams(resolved, { valueAutoFit: true });
const layout = mod.readoutTextLayout('value', instanceParams, { x: 0.5, y: 0 });
assert(
	layout.box?.autoFit === true && layout.box.width === instanceParams.alignWidth,
	'an instance of the copy with auto-fit on lays its value out in the box',
);
assert(
	resolved.params.find((p) => p.key === 'valueAutoFit')?.group === 'Value' &&
		resolved.params.find((p) => p.key === 'captionAutoFit')?.group === 'Caption',
	'the new params carry the Caption / Value groups the instance panel folds them under',
);

assert(
	TEXT_KEYS.every((key) => !mod.unusedPartParamKeys(resolved.root).has(key)),
	'none is hidden as unread: the copy still binds HudCaption and HudValue, so their Text section lists them',
);

console.info('What is never touched');
const authored = {
	id: 'c_mine',
	name: 'Mine',
	version: 2,
	scope: 'project',
	category: 'ui',
	root: { id: 'c_mine_root', kind: 'container', x: 0, y: 0, children: [] },
	params: [{ key: 'title', kind: 'string' }],
};
assert(mod.mergeBuiltinCodedParams(authored) === authored, 'an authored component');
assert(mod.guessCopiedFrom(authored) === undefined, 'which binds no coded part, so has no guess');
const stray = { ...legacy, copiedFrom: { id: 'noSuchBuiltin', nodes: pairs } };
assert(mod.mergeBuiltinCodedParams(stray) === stray, 'a def whose link names an unknown id');
assert(mod.guessCopiedFrom(stray) === undefined, 'and a linked def is never guessed for again');
assert(
	mod.guessCopiedFrom({ ...legacy, id: 'hudReadout' }) === undefined,
	'nor a def under a built-in’s own id',
);
for (const builtin of mod.BUILTIN_COMPONENTS) {
	if (mod.mergeBuiltinCodedParams(builtin) !== builtin) {
		assert(false, `the built-in ${builtin.id} resolves to itself`);
	}
}
assert(true, `every built-in (${mod.BUILTIN_COMPONENTS.length}) resolves to itself`);

console.info('The author wins');
const edited = structuredClone(stored);
edited.params.push({ key: 'valueAutoFit', kind: 'boolean', default: true, label: 'mine' });
const editedResolved = mod.mergeBuiltinCodedParams(edited);
assert(
	same(
		editedResolved.params.filter((p) => p.key === 'valueAutoFit'),
		[{ key: 'valueAutoFit', kind: 'boolean', default: true, label: 'mine' }],
	),
	'a param the copy declares itself is kept as the author wrote it',
);
assert(
	keysOf(editedResolved).length === keysOf(mod.HUD_READOUT_DEF).length,
	'and the other 23 are still added',
);

console.info('A Text Box copy gains a later binding through the node map');
const box = duplicate(mod.TEXT_BOX_DEF, 'c_box');
const boxLink = mod.copyLinkForDuplicate(mod.TEXT_BOX_DEF, box.copyIdBySourceId);
const boxCopy = { ...box.def, copiedFrom: boxLink };
const textNode = boxCopy.root.children[0];
assert(
	same(boxLink, {
		id: 'textBox',
		nodes: { [boxCopy.root.id]: 'textBox-root', [textNode.id]: 'textBox-text' },
	}),
	'a duplicate of a built-in links every node to the one it came from',
);
// The copy as it was before the box options existed, with the author's own align binding.
boxCopy.params = boxCopy.params.filter((p) => !['boxWidth', 'autoFit', 'align'].includes(p.key));
boxCopy.params.push({ key: 'myAlign', kind: 'string', author: true });
const olderBindings = Object.fromEntries(
	Object.entries(textNode.paramBindings).filter(([field]) => !['width', 'autoFit'].includes(field)),
);
textNode.paramBindings = { ...olderBindings, 'style.align': 'myAlign' };
const boxResolved = mod.mergeBuiltinCodedParams(boxCopy);
const boundNow = boxResolved.root.children[0].paramBindings;
assert(
	boundNow.width === 'boxWidth' && boundNow.autoFit === 'autoFit',
	'the bindings it lacks are added to the paired node',
);
assert(boundNow['style.align'] === 'myAlign', 'a binding the author set wins');
assert(
	['boxWidth', 'autoFit', 'align'].every((k) => keysOf(boxResolved).includes(k)),
	'with the params they read',
);
const unmapped = { ...boxCopy, copiedFrom: { id: 'textBox' } };
const unmappedResolved = mod.mergeBuiltinCodedParams(unmapped);
assert(
	unmappedResolved.root === unmapped.root && keysOf(unmappedResolved).includes('boxWidth'),
	'a link with no node map adds the params and no binding',
);
assert(
	same(mod.pairCopyNodes(box.def, mod.TEXT_BOX_DEF), boxLink.nodes),
	'a copy with no coded part pairs its nodes by kind and label',
);
assert(mod.guessCopiedFrom(box.def) === undefined, 'and is never guessed for: the author picks');

console.info('standsFor');
const pot = duplicate(mod.POT_METER_DEF, 'c_pot');
const potCopy = {
	...pot.def,
	copiedFrom: mod.copyLinkForDuplicate(mod.POT_METER_DEF, pot.copyIdBySourceId),
};
delete potCopy.standsFor;
assert(
	mod.POT_METER_DEF.standsFor === 'PotMeter' &&
		mod.mergeBuiltinCodedParams(potCopy).standsFor === undefined,
	'a copy gains no standsFor it does not carry',
);
const snapshot = { ...structuredClone(mod.POT_METER_DEF), scope: 'project' };
delete snapshot.standsFor;
assert(
	mod.mergeBuiltinCodedParams(snapshot).standsFor === 'PotMeter',
	'a snapshot under the built-in’s id still gets it back',
);

console.info('What a ⧉ Duplicate records');
assert(
	mod.copyLinkForDuplicate(authored, new Map([['c_mine_root', 'c_x']])) === undefined,
	'a copy of an authored component: nothing',
);
const second = duplicate(boxCopy, 'c_box_2');
const secondLink = mod.copyLinkForDuplicate(boxCopy, second.copyIdBySourceId);
assert(
	same(secondLink, {
		id: 'textBox',
		nodes: {
			[second.def.root.id]: 'textBox-root',
			[second.def.root.children[0].id]: 'textBox-text',
		},
	}),
	'a copy of a copy: the same built-in, its node map composed',
);
// A project snapshot under the built-in's id, with a node the author added.
const forked = { ...structuredClone(mod.HUD_READOUT_DEF), scope: 'project' };
forked.root.children.push({ id: 'c_added', kind: 'text', x: 0, y: 0, text: 'x' });
const forkedCopy = duplicate(forked, 'c_fork_copy');
const forkedLink = mod.copyLinkForDuplicate(forked, forkedCopy.copyIdBySourceId);
assert(
	forkedLink.id === 'hudReadout' &&
		Object.keys(forkedLink.nodes).length === 4 &&
		!(forkedCopy.copyIdBySourceId.get('c_added') in forkedLink.nodes),
	'a copy of a snapshot stored under a built-in’s id links to that built-in, the author’s node left out',
);

console.info('Guessing');
const twoOfAKind = structuredClone(legacy);
twoOfAKind.root.children.push({ ...structuredClone(byLabel(legacy, 'Value')), id: 'c_second' });
const twoPairs = mod.pairCopyNodes(twoOfAKind, mod.HUD_READOUT_DEF);
assert(
	!(byLabel(legacy, 'Value').id in twoPairs) &&
		!('c_second' in twoPairs) &&
		twoPairs[byLabel(legacy, 'Caption').id] === 'hudReadout-caption',
	'two nodes that cannot be told apart are both left unpaired; the rest still pair',
);
const tied = [
	{ ...mod.HUD_READOUT_DEF, id: 'a' },
	{ ...mod.HUD_READOUT_DEF, id: 'b' },
];
assert(mod.guessCopiedFrom(legacy, tied) === undefined, 'two equal candidates: no guess');
const foreignPart = structuredClone(legacy);
foreignPart.root.children[0].bind = { component: 'NotInAnyBuiltin' };
assert(
	mod.guessCopiedFrom(foreignPart) === undefined,
	'a def binding a part no built-in has: no guess',
);

if (failures) {
	console.error(`\ncomponent copy: ${failures} FAILED`);
	process.exit(1);
}
console.info('\ncomponent copy: all checks pass');
