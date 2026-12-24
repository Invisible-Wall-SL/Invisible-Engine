/**
 * Invisible Flow v2 — `onTapToStart` SIGNAL + music-start harness (the "Option B" fix).
 *
 *   pnpm --filter flow-spike run v2taptostart
 *
 * Proves, HEADLESSLY, the two halves of making the Game Signals `onTapToStart` pin live:
 *
 *   1. WIRING — a `gameSignals` node whose `tapToStart` exec-out wires into `fireCue soundMusic`
 *      with a `name: 'bgm_main'` literal (exactly what `apps/lines` `flowV2Doc.ts` authors). Firing
 *      `runFlowEvent(doc, ctx, 'tapToStart', {})` MUST broadcast `soundMusic { name: 'bgm_main' }`,
 *      and `flowOwnsSignal(doc, 'tapToStart')` MUST be true (so the app treats the flow as OWNING it).
 *
 *   2. ONCE-GUARD — the REAL `apps/lines` flow holder (`flowV2InterpreterHolder`, whose only imports
 *      are `import type`, so it runs standalone). With a v2 handle set, the FIRST tap-to-continue TAP
 *      (`fireTapToStartOnce`) dispatches `tapToStart` exactly once; a SECOND tap does NOT re-fire it; a
 *      screen COMPLETE is decoupled (does not itself fire it); and a fresh `setFlowV2` re-arms the one-shot.
 *
 *   3. OWN SCREEN — a tap completes the screen it is placed on. A loading screen the flow never hid
 *      stays up ABOVE a held splash; a tap on the splash releases the splash's hold, where the
 *      top-down scan alone re-ran `complete:loading` and left the splash waiting for a second tap.
 *
 * A recording env logs every broadcast in order. Uses the REAL `book-of` vocabulary. Prints PASS/FAIL
 * per assertion + a final `V2 TAP-TO-START HARNESS: PASSED`.
 */

import {
	awaitCompleteContainerIds,
	buildChoreo,
	createContainerMountModel,
	enumLit,
	flowOwnsSignal,
	makeChoreoUid,
	runFlowEvent,
	BOOK_OF_VOCAB,
	type ContainerMountModel,
	type DataEdge,
	type ExecEdge,
	type FlowDoc,
	type FlowV2Env,
	type FunctionLibraryDoc,
	type MountedContainer,
	type Node,
	type RunContext,
} from 'engine-flow-v2';

import {
	dispatchFlowV2Complete,
	fireTapToStartOnce,
	setFlowV2,
} from '../../apps/lines/src/game/flowV2InterpreterHolder';

const LIBRARY: FunctionLibraryDoc = { version: 2, functions: [] };

// ---------------------------------------------------------------------------
// The FlowDoc — mirrors `flowV2Doc.ts`: one `gameSignals` node, its `tapToStart` exec-out wired into
// `fireCue soundMusic({ name: 'bgm_main' })`. A `loading` container so the holder's complete path
// (a held container → `mount.complete`) has something to release.
// ---------------------------------------------------------------------------

const nodes: Node[] = [];
const exec: ExecEdge[] = [];
const data: DataEdge[] = [];
const uid = makeChoreoUid();

const signalsId = 'game_signals';
nodes.push({ id: signalsId, kind: 'gameSignals', pos: { x: 0, y: 0 } });
const music = buildChoreo(
	[{ k: 'cue', ref: 'soundMusic', inputs: { name: enumLit('MusicName', 'bgm_main') } }],
	uid,
);
nodes.push(...music.nodes);
exec.push(...music.exec);
data.push(...music.data);
if (music.entry)
	exec.push({
		from: { node: signalsId, pin: 'tapToStart' },
		to: { node: music.entry, pin: 'exec' },
	});

const DOC: FlowDoc = {
	version: 2,
	templateId: 'bookOf',
	graph: { nodes, exec, data },
	containers: [{ id: 'loading', sceneId: 'loading', z: 100 }],
};

// A splash held for a tap under a loading screen that is never hidden: `complete:loading` shows the
// splash with a hold, then hides it. Loading sits above the splash, as a screen pinned on top does.
const SPLASH_DOC: FlowDoc = {
	version: 2,
	templateId: 'bookOf',
	graph: {
		nodes: [
			{ id: 'ev_loaded', kind: 'event', pos: { x: 0, y: 0 }, ref: 'complete:loading' },
			{
				id: 'show_splash',
				kind: 'showContainer',
				pos: { x: 200, y: 0 },
				ref: 'splash',
				awaitComplete: true,
			},
			{ id: 'hide_splash', kind: 'hideContainer', pos: { x: 400, y: 0 }, ref: 'splash' },
		],
		exec: [
			{ from: { node: 'ev_loaded', pin: 'exec' }, to: { node: 'show_splash', pin: 'exec' } },
			{ from: { node: 'show_splash', pin: 'exec' }, to: { node: 'hide_splash', pin: 'exec' } },
		],
		data: [],
	},
	containers: [
		{ id: 'splash', sceneId: 'splashScene', z: 50 },
		{ id: 'loading', sceneId: 'loading', z: 100 },
	],
};

// ---------------------------------------------------------------------------
// A recording env + a real mount model. The env logs every broadcast so we can assert the
// music start; the mount model gives the holder a real container to complete.
// ---------------------------------------------------------------------------

const makeRuntime = (doc: FlowDoc = DOC) => {
	const log: string[] = [];
	const mount = createContainerMountModel(doc.containers, () => {}, awaitCompleteContainerIds(doc));
	const env: FlowV2Env = {
		async effect() {},
		async broadcast(cue, payload) {
			const extra = Object.keys(payload).length ? ` ${JSON.stringify(payload)}` : '';
			log.push(`broadcast ${cue}${extra}`);
		},
		async waitForTimeout() {},
		timeScale: () => 1,
		showContainer(id, z) {
			mount.show(id);
			void z;
		},
		hideContainer(id) {
			mount.hide(id);
		},
		engineRead: () => undefined,
		awaitContainerComplete: (id) => mount.awaitComplete(id),
	};
	const ctx: RunContext = { vocab: BOOK_OF_VOCAB, library: LIBRARY, env };
	let dispatches = 0;
	// The MINIMAL `LinesFlowV2`-shaped handle the holder drives — `ownsEvent`/`dispatch`/`mount`/
	// `ordered` are the surface `dispatchFlowV2Complete` + `dispatchFlowV2Event` touch; the rest are
	// stubs (not exercised by this harness).
	const handle = {
		ownsEvent: (eventType: string) =>
			flowOwnsSignal(doc, eventType) ||
			doc.graph.nodes.some((n) => n.kind === 'event' && n.ref === eventType),
		dispatch: (eventName: string, payload: Record<string, unknown>) => {
			dispatches += 1;
			return runFlowEvent(doc, ctx, eventName, payload);
		},
		mount,
		resolveScene: () => undefined,
		ordered: (): MountedContainer[] => mount.ordered(),
		ownsContainerEvent: () => false,
		dispatchContainerEvent: () => Promise.resolve(),
	};
	return { log, mount, handle, dispatchCount: () => dispatches };
};

const flush = () => new Promise((r) => setTimeout(r, 0));

// ---------------------------------------------------------------------------
// Assertions.
// ---------------------------------------------------------------------------

let failed = false;
const assert = (label: string, ok: boolean, detail?: string) => {
	if (ok) console.log(`  PASS  ${label}`);
	else {
		failed = true;
		console.error(`  FAIL  ${label}${detail ? ` — ${detail}` : ''}`);
	}
};
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const main = async () => {
	console.log('Invisible Flow v2 — onTapToStart signal + music-start harness\n');

	// --- 1. wiring: the flow OWNS tapToStart, and firing it starts bgm_main ---
	console.log('1. tapToStart is an owned signal; firing it broadcasts soundMusic(bgm_main):');
	{
		assert('flowOwnsSignal(tapToStart) is true', flowOwnsSignal(DOC, 'tapToStart'));
		assert('flowOwnsSignal(load) is false (this flow does not drive screens)', !flowOwnsSignal(DOC, 'load')); // prettier-ignore
		const { log, handle } = makeRuntime();
		await handle.dispatch('tapToStart', {});
		assert(
			'tapToStart → broadcast soundMusic {"name":"bgm_main"}',
			eq(log, ['broadcast soundMusic {"name":"bgm_main"}']),
			log.join(' | '),
		);
	}

	// --- 2. once-guard: first TAP fires tapToStart once; second does not; complete is decoupled ---
	console.log('\n2. the holder fires tapToStart EXACTLY ONCE per session on the first tap:');
	{
		const { log, mount, handle, dispatchCount } = makeRuntime();
		setFlowV2(handle as never);
		mount.show('loading');

		// The FIRST genuine tap-to-continue tap fires tapToStart once (→ starts bgm_main). Fired from the
		// TAP, so it does NOT depend on the loading screen being a held container.
		fireTapToStartOnce();
		await flush();
		assert('1st tap → exactly one tapToStart dispatch', dispatchCount() === 1, `${dispatchCount()}`); // prettier-ignore
		assert(
			'1st tap → one soundMusic(bgm_main) broadcast',
			eq(log, ['broadcast soundMusic {"name":"bgm_main"}']),
			log.join(' | '),
		);

		// A SECOND tap (e.g. a free-spin intro gate) must NOT re-fire tapToStart.
		fireTapToStartOnce();
		await flush();
		assert('2nd tap → still exactly one tapToStart dispatch', dispatchCount() === 1, `${dispatchCount()}`); // prettier-ignore
		assert(
			'2nd tap → no additional broadcast',
			eq(log, ['broadcast soundMusic {"name":"bgm_main"}']),
			log.join(' | '),
		);

		// DECOUPLING: a held-container COMPLETE returns true (releases the hold) but does NOT itself
		// fire tapToStart — the tap already did (and `completeOnLoaded`, a non-tap, must never fire it).
		void (mount as ContainerMountModel).awaitComplete('loading');
		const completed = await dispatchFlowV2Complete();
		await flush();
		assert('complete returns true (held container released)', completed === true);
		assert('complete does NOT re-fire tapToStart', dispatchCount() === 1, `${dispatchCount()}`); // prettier-ignore

		// A fresh session (re-`setFlowV2`) re-arms the one-shot.
		const next = makeRuntime();
		setFlowV2(next.handle as never);
		next.mount.show('loading');
		fireTapToStartOnce();
		await flush();
		assert('new session re-arms → tapToStart fires again', next.dispatchCount() === 1, `${next.dispatchCount()}`); // prettier-ignore
	}

	// --- 3. a tap completes the screen it is placed on, not a screen left up above it ---
	console.log('\n3. a tap on a held splash releases it with loading still up above:');
	{
		const { mount, handle, dispatchCount } = makeRuntime(SPLASH_DOC);
		setFlowV2(handle as never);
		mount.show('loading');
		// The loading bar's `completeOnLoaded`, placed on the loading screen.
		void dispatchFlowV2Complete('loading');
		await flush();
		assert('loaded → splash shown and held', eq(mount.heldContainers(), ['splash']));
		assert('loading is still up, above the splash', mount.ordered().at(-1)?.id === 'loading');

		const completed = await dispatchFlowV2Complete('splashScene');
		await flush();
		assert('tap on the splash returns true', completed === true);
		assert('one tap hides the splash', !mount.isShown('splash'));
		assert('the tap does not re-run complete:loading', dispatchCount() === 1, `${dispatchCount()}`); // prettier-ignore

		// With no screen named, the scan is top-down as before: loading takes it.
		const other = makeRuntime(SPLASH_DOC);
		setFlowV2(other.handle as never);
		other.mount.show('loading');
		void dispatchFlowV2Complete();
		await flush();
		void dispatchFlowV2Complete();
		await flush();
		assert('unscoped complete goes to the topmost screen', other.dispatchCount() === 2, `${other.dispatchCount()}`); // prettier-ignore
	}

	// --- 4. parity: no v2 flow set ⇒ tap + complete are no-ops (nothing dispatched, complete false) ---
	console.log('\n4. with no v2 flow set, tap + complete are parity-safe no-ops:');
	{
		setFlowV2(undefined);
		fireTapToStartOnce(); // guarded on `flowV2` — a no-op, must not throw or dispatch.
		const owned = await dispatchFlowV2Complete();
		assert('dispatchFlowV2Complete() returns false when no flow is set', owned === false);
	}

	console.log(
		`\n${failed ? 'V2 TAP-TO-START HARNESS: FAILED' : 'V2 TAP-TO-START HARNESS: PASSED'}`,
	);
	process.exit(failed ? 1 : 0);
};

void main();
