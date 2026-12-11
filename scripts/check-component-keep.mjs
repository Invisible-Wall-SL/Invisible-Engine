// Offline gate: a screen timeline's play never resets the component instances on its screen.
//
//   pnpm check:component-keep
//
// THE BUG (Getting Hot, 2026-12-11): a component's state machine played Pop In while the bonus's
// Boost was on, and Pop Out when it went off. In the Component Editor it did; in game the Pop Out
// never showed. The bonus's end plays a timeline on the base game, and a screen that timeline cannot
// drive in place is remounted on each play (every node reads its driver once, at mount), so the
// component started over on its entry state with its inputs at their defaults, AFTER Boost had gone
// off: nothing changed for its machine to see. A screen driven in place restarted its instances on
// each play too, on purpose, to match the remount pixel for pixel.
//
// THE RULE NOW: a play hands the screen its driver and nothing more.
// - Remounted (`<KeepComponents>` around the play-keyed block, `componentKeep.ts`): each instance
//   adopts the state of the instance it replaces, by its path and its turn among copies at that path.
//   Hidden and shown again, or unmounted inside one play (an `{#if}`), it starts fresh, as before.
// - In place (`<LayoutScene restart>`): instances restart only on the first show of a screen mounted
//   ahead (`setComponentWake`), and the def's own nodes, rigs and effects take that key, not the play's.
//
// HOW: the REAL `KeepComponents.svelte` and `componentKeep.ts`, compiled by Svelte's compiler and
// mounted through its client runtime on a DOM shim (`check-screen-timeline-mounts.mjs` does the same),
// around a `{#key}` the way `<FlowV2Mount>` and `Game.svelte` key a screen on its play. A probe
// component stands in for `<ComponentInstance>`: it takes its slot as the real one does and holds a
// count the harness bumps as "state". Then the wiring of the real files is pinned from their source.

import { readFileSync, realpathSync } from 'node:fs';
import { createRequire, register } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { Element } from './lib/svelte-dom-shim.mjs';

const repoFile = (path) => new URL(`../${path}`, import.meta.url).href;
const ROOT = repoFile('');
const KEEP = repoFile('packages/engine-layout/src/lib/componentKeep.ts');
const KEEP_COMPONENTS = repoFile('packages/engine-layout/src/lib/KeepComponents.svelte');
const moduleUrl = (source) => `data:text/javascript,${encodeURIComponent(source)}`;
const harness = 'globalThis.__componentKeepHarness';

const { compile, compileModule } = createRequire(import.meta.url)('svelte/compiler');
const compiled = (source, filename) =>
	moduleUrl(compile(source, { filename, generate: 'client' }).js.code);

// `<ComponentInstance>`'s use of the keep: take the slot at init, start from what it hands over,
// hold the live state while mounted, let the slot go on destroy.
const probe = compiled(
	`<script>
		import { onDestroy } from 'svelte';
		import { enterComponentKeep } from '${KEEP}';
		const props = $props();
		const slot = enterComponentKeep(props.id);
		const entry = { id: props.id, count: slot?.taken?.count ?? 0, adopted: slot?.taken !== undefined };
		${harness}.live.add(entry);
		slot?.hold(() => ({ count: entry.count }));
		onDestroy(() => {
			${harness}.live.delete(entry);
			slot?.leave();
		});
	</script>
	{@render props.children?.()}`,
	'probe.svelte',
);

// A screen as `<FlowV2Mount>` mounts one it cannot drive in place: keyed on the play, inside the keep.
// Two copies of one node (a repeater's), one shown by an `{#if}`, and one nested inside another.
const screen = compiled(
	`<script>
		import KeepComponents from '${KEEP_COMPONENTS}';
		import Probe from ${JSON.stringify(probe)};
		const props = $props();
	</script>
	<KeepComponents play={() => props.state.play}>
		{#key props.state.play}
			<Probe id="dial" />
			<Probe id="dial" />
			{#if props.state.extra}
				<Probe id="extra" />
			{/if}
			<Probe id="outer">
				<Probe id="inner" />
			</Probe>
		{/key}
	</KeepComponents>`,
	'screen.svelte',
);

// The harness's reactive state, as a `.svelte.js` module declares it.
const screenState = moduleUrl(
	compileModule(`export const screenState = $state({ play: 'intro#1', extra: true });`, {
		filename: 'screen-state.svelte.js',
		generate: 'client',
	}).js.code,
);

register(
	moduleUrl(`
		import { readFile } from 'node:fs/promises';
		import { createRequire } from 'node:module';
		import { fileURLToPath } from 'node:url';

		const ROOT = ${JSON.stringify(ROOT)};

		export async function resolve(specifier, context, next) {
			const parentURL = context.parentURL?.startsWith('data:') ? ROOT : context.parentURL;
			return next(specifier, {
				...context,
				parentURL,
				conditions: [...context.conditions, 'browser'],
			});
		}

		export async function load(url, context, next) {
			if (!(url.startsWith('file:') && url.endsWith('.svelte'))) return next(url, context);
			const path = fileURLToPath(url);
			const { compile } = createRequire(path)('svelte/compiler');
			const source = await readFile(path, 'utf8');
			const { js } = compile(source, { filename: path, generate: 'client' });
			return { format: 'module', source: js.code, shortCircuit: true };
		}
	`),
	pathToFileURL('./'),
);

const svelteCopies = new Set(
	['package.json', 'packages/engine-layout/package.json'].map((pkg) =>
		realpathSync(createRequire(fileURLToPath(repoFile(pkg))).resolve('svelte/package.json')),
	),
);
if (svelteCopies.size !== 1) {
	console.log(`FAIL  one Svelte runtime — found ${[...svelteCopies].join(', ')}`);
	process.exit(1);
}

const { flushSync, mount, unmount } = await import('svelte');
const { default: Screen } = await import(screen);
const { screenState: state } = await import(screenState);

const live = new Set();
globalThis.__componentKeepHarness = { live };

let failures = 0;
const check = (name, ok, extra = '') => {
	if (!ok) failures += 1;
	console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? ` — ${extra}` : ''}`);
};
const of = (id) => [...live].filter((entry) => entry.id === id);
const counts = (id) => of(id).map((entry) => entry.count);
const settle = () => new Promise((done) => setTimeout(done, 0));

// --- 1. Remounted on each play: each instance carries on ---------------------------------------
{
	const app = mount(Screen, { target: new Element(), props: { state } });
	flushSync();
	check('first mount: every instance starts fresh', [...live].every((e) => !e.adopted && e.count === 0)); // prettier-ignore
	const [first, second] = of('dial');
	first.count = 3;
	second.count = 7;
	of('extra')[0].count = 2;
	of('outer')[0].count = 4;
	of('inner')[0].count = 5;

	state.play = 'outro#2';
	flushSync();
	check('a new play: the remount kept one of each', live.size === 5, `${live.size} mounted`);
	check('a new play: each copy of a repeated node takes its own predecessor’s state', JSON.stringify(counts('dial')) === '[3,7]', JSON.stringify(counts('dial'))); // prettier-ignore
	check('a new play: a node shown by an {#if} carries on', counts('extra')[0] === 2);
	check('a new play: an instance nested in another carries on', counts('outer')[0] === 4 && counts('inner')[0] === 5); // prettier-ignore
	check(
		'a new play: every instance says it adopted',
		[...live].every((e) => e.adopted),
	);

	state.play = undefined;
	flushSync();
	check('the play ending (the drive gone) remounts and still keeps', JSON.stringify(counts('dial')) === '[3,7]'); // prettier-ignore

	// --- 2. Unmounted inside one play: fresh, as before -------------------------------------------
	state.extra = false;
	flushSync();
	await settle();
	state.extra = true;
	flushSync();
	check('hidden and shown again within one play: starts fresh', counts('extra')[0] === 0 && !of('extra')[0].adopted); // prettier-ignore

	// --- 3. Gone by the next play: nothing is handed over ------------------------------------------
	of('extra')[0].count = 9;
	state.extra = false;
	flushSync();
	await settle();
	state.play = 'intro#3';
	state.extra = true;
	flushSync();
	check('a node unmounted before the play: the next mount of it starts fresh', counts('extra')[0] === 0); // prettier-ignore

	// --- 4. The screen itself goes: shown again, everything starts fresh ---------------------------
	unmount(app);
	flushSync();
	await settle();
	check('the screen unmounted: nothing stays mounted', live.size === 0);
	const again = mount(Screen, { target: new Element(), props: { state } });
	flushSync();
	check('the screen shown again: every instance starts fresh', [...live].every((e) => !e.adopted && e.count === 0)); // prettier-ignore
	unmount(again);
	flushSync();
}

// --- 5. The keep itself, whichever order the block mounts and unmounts in -----------------------
{
	const { ComponentKeep } = await import(KEEP);
	let play = 'a';
	const keep = new ComponentKeep(() => play);
	const old = keep.enter('/dial');
	old.hold(() => ({ count: 6 }));
	play = 'b';
	old.leave();
	const next = keep.enter('/dial');
	check('keep: an old instance unmounted before its successor mounts still hands over', next.taken?.count === 6); // prettier-ignore
	next.hold(() => ({ count: 6 }));
	await settle();
	const stray = keep.enter('/dial');
	check('keep: a second copy at one path in one play takes its own turn, not the first’s state', stray.taken === undefined); // prettier-ignore
	play = 'c';
	next.leave();
	await settle();
	check('keep: left behind with no successor in that flush, the state is dropped', keep.enter('/dial').taken === undefined); // prettier-ignore
}

// --- 6. The real files are wired this way --------------------------------------------------------
{
	const source = (path) => readFileSync(fileURLToPath(repoFile(path)), 'utf8');
	const instance = source('packages/engine-layout/src/lib/ComponentInstance.svelte');
	const scene = source('packages/engine-layout/src/lib/LayoutScene.svelte');
	const flowMount = source('packages/engine-layout/src/lib/FlowV2Mount.svelte');
	const engineMount = source('apps/lines/src/components/EngineScreenMount.svelte');
	const game = source('apps/lines/src/components/Game.svelte');
	check('wiring: an instance takes its slot by its node id', instance.includes('enterComponentKeep<KeptInstance>(untrack(() => node.id))')); // prettier-ignore
	check('wiring: …only for the same def', instance.includes('const kept = keepSlot?.taken?.def === def ? keepSlot?.taken : undefined;')); // prettier-ignore
	check('wiring: …and starts from its machine, its timelines and its bus', /const timelinePlayer = kept\s*\? kept\.timelinePlayer/.test(instance) && /const stateMachineRunner = kept\s*\? kept\.stateMachineRunner/.test(instance) && instance.includes('$state<Record<string, number>>({ ...kept?.firedSignals })')); // prettier-ignore
	check('wiring: …without entering its machine a second time', instance.includes('if (stateMachineRunner && !stateMachineStarted && untrack(() => selfVisible)) startStateMachine();')); // prettier-ignore
	check('wiring: an instance on a screen restarts on its wake, not on the play', instance.includes('const restart = screenWake ? screenWake.wake : getContextRestart();') && instance.includes('if (screenWake) setContextRestart(restart);')); // prettier-ignore
	check('wiring: a screen wakes only when shown after being mounted ahead', scene.includes('const wakeOf = ownRestart ? dormantOf : undefined;')); // prettier-ignore
	const keyedIn = (text, play) =>
		new RegExp(`<KeepComponents play=\\{\\(\\) => ${play}\\}>\\s*\\{#key ${play}\\}`).test(text);
	check('wiring: <FlowV2Mount> keeps a remounted screen’s instances', keyedIn(flowMount, 'drive\\?\\.key')); // prettier-ignore
	check('wiring: <EngineScreenMount> keeps them', keyedIn(engineMount, 'drive\\?\\.key'));
	check('wiring: the base game keeps them, below and above the reels', (game.match(/<KeepComponents play=\{\(\) => basegameDrive\?\.key\}>\s*\{#key basegameDrive\?\.key\}/g) ?? []).length === 2); // prettier-ignore
}

console.log(failures ? `\n${failures} FAILED` : '\nall passed');
process.exit(failures ? 1 : 0);
