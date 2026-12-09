/**
 * A Flow cue fired in the frame a screen timeline takes its screen:
 *   pnpm --filter launcher-api check:flow-cue-redelivery
 *
 * A `parallel` node firing an author-named cue and playing a SCREEN timeline started the rig's clip,
 * and the takeover (`driveScreen`: a remount, or a restart in place) reset it a frame later, so the
 * animation never showed. `cueRedelivery.ts` delivers such a cue again, once the takeover took
 * effect, to that screen's subscriptions made since the fire. Driven here against the real open bus
 * (`registerComponentSignals.ts`), with the frame and the settle stepped by hand:
 *  1. cue, then play, in one frame ⇒ delivered again, once, to the remounted screen only;
 *  2. play, then cue, before the remount ⇒ delivered again; after the remount ⇒ not;
 *  3. a restart in place (the same instances subscribe again) ⇒ delivered again;
 *  4. a cue in an earlier frame ⇒ not delivered again;
 *  5. a cue only another screen hears ⇒ not delivered again, and that screen is never re-fired;
 *  6. no screen drive ⇒ nothing; a subscription the takeover kept ⇒ not delivered again;
 *  7. the scope travels with the fire;
 *  8. the game and engine wiring this gate cannot mount, source-scanned.
 */
import { readFileSync } from 'node:fs';
import type { EventScope } from 'utils-event-emitter';

const B = await import('../../../packages/engine-layout/src/lib/registerComponentSignals.ts');
const { createCueRedelivery } = await import('../../lines/src/game/cueRedelivery.ts');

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
const source = (path: string): string =>
	readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8');

/** A world of mounted screens on the real bus, with a hand-stepped frame and settle. */
function world() {
	B.clearComponentSignals();
	const log: string[] = [];
	let frameRuns: (() => void)[] = [];
	let settleRuns: (() => void)[] = [];
	let mounts = 0;
	const unsubs = new Map<string, (() => void)[]>();
	/** Mount (or remount) screen `sceneId`: one instance listening for each cue. */
	const mount = (sceneId: string, cues: string[]): void => {
		for (const off of unsubs.get(sceneId) ?? []) off();
		const generation = ++mounts;
		unsubs.set(
			sceneId,
			cues.map((cue) =>
				B.getComponentSignal(cue).subscribe((scope?: EventScope) => {
					log.push(`${sceneId}#${generation} ${cue}${scope ? ` @${String(scope)}` : ''}`);
				}, sceneId),
			),
		);
	};
	const redelivery = createCueRedelivery({
		listeners: B.componentSignalListeners,
		deliver: (listener, scope) => listener(scope),
		nextFrame: (run) => frameRuns.push(run),
		settled: (run) => settleRuns.push(run),
	});
	const fire = (cue: string, scope?: EventScope): void =>
		redelivery.fire(cue, scope, () => B.emitComponentSignal(cue, scope));
	const frame = (): void => {
		const runs = frameRuns;
		frameRuns = [];
		for (const run of runs) run();
	};
	const settle = (): void => {
		const runs = settleRuns;
		settleRuns = [];
		for (const run of runs) run();
	};
	return { log, mount, fire, takeover: redelivery.takeover, frame, settle };
}

{
	const w = world();
	w.mount('bonus', ['Light_Bonus']);
	w.mount('base', ['Light_Bonus']);
	w.fire('Light_Bonus');
	w.takeover('bonus');
	w.mount('bonus', ['Light_Bonus']);
	w.settle();
	w.settle();
	w.frame();
	eq(
		'1. cue then play in one frame: the remounted screen hears it again, once; the other screen once',
		w.log,
		['bonus#1 Light_Bonus', 'base#2 Light_Bonus', 'bonus#3 Light_Bonus'],
	);
}
{
	const w = world();
	w.mount('bonus', ['Light_Bonus']);
	w.takeover('bonus');
	w.fire('Light_Bonus');
	w.mount('bonus', ['Light_Bonus']);
	w.settle();
	eq('2. play then cue, before the remount: delivered again', w.log, [
		'bonus#1 Light_Bonus',
		'bonus#2 Light_Bonus',
	]);
}
{
	const w = world();
	w.mount('bonus', ['Light_Bonus']);
	w.takeover('bonus');
	w.mount('bonus', ['Light_Bonus']);
	w.fire('Light_Bonus');
	w.settle();
	eq('2. play then cue, after the remount: heard once, not again', w.log, ['bonus#2 Light_Bonus']);
}
{
	const w = world();
	w.mount('bonus', ['Light_Bonus', 'Other']);
	w.fire('Light_Bonus');
	w.takeover('bonus');
	w.mount('bonus', ['Light_Bonus', 'Other']);
	w.settle();
	eq('3. a restart in place subscribes again and hears it again', w.log, [
		'bonus#1 Light_Bonus',
		'bonus#2 Light_Bonus',
	]);
}
{
	const w = world();
	w.mount('bonus', ['Light_Bonus']);
	w.fire('Light_Bonus');
	w.frame();
	w.takeover('bonus');
	w.mount('bonus', ['Light_Bonus']);
	w.settle();
	eq('4. a cue in an earlier frame is not delivered again', w.log, ['bonus#1 Light_Bonus']);
}
{
	const w = world();
	w.mount('base', ['Light_Bonus']);
	w.mount('bonus', ['Other']);
	w.fire('Light_Bonus');
	w.takeover('bonus');
	w.mount('bonus', ['Light_Bonus']);
	w.settle();
	eq('5. a cue only another screen heard is not delivered to the taken screen', w.log, [
		'base#1 Light_Bonus',
	]);
}
{
	const w = world();
	w.mount('base', ['Light_Bonus']);
	w.mount('bonus', ['Light_Bonus']);
	w.fire('Light_Bonus');
	w.takeover('bonus');
	w.mount('bonus', ['Light_Bonus']);
	w.settle();
	eq('5. the screen that was not taken is never fired again', w.log, [
		'base#1 Light_Bonus',
		'bonus#2 Light_Bonus',
		'bonus#3 Light_Bonus',
	]);
}
{
	const w = world();
	w.mount('bonus', ['Light_Bonus']);
	w.fire('Light_Bonus');
	w.mount('bonus', ['Light_Bonus']);
	w.settle();
	w.frame();
	eq('6. no screen drive: nothing is delivered again', w.log, ['bonus#1 Light_Bonus']);
}
{
	const w = world();
	w.mount('bonus', ['Light_Bonus']);
	w.fire('Light_Bonus');
	w.takeover('bonus');
	w.settle();
	eq('6. a subscription the takeover kept is not delivered again', w.log, ['bonus#1 Light_Bonus']);
}
{
	const w = world();
	B.getComponentSignal('Light_Bonus').subscribe(() => w.log.push('outside Light_Bonus'));
	w.fire('Light_Bonus');
	w.takeover('bonus');
	w.mount('bonus', ['Light_Bonus']);
	w.settle();
	eq('6. a cue no screen heard keeps nothing', w.log, ['outside Light_Bonus']);
}
{
	const w = world();
	w.mount('bonus', ['Light_Bonus']);
	w.fire('Light_Bonus', 'red');
	w.takeover('bonus');
	w.mount('bonus', ['Light_Bonus']);
	w.settle();
	eq('7. the scope travels with the fire', w.log, [
		'bonus#1 Light_Bonus @red',
		'bonus#2 Light_Bonus @red',
	]);
}

{
	const runtime = source('apps/lines/src/game/flowV2Runtime.svelte.ts');
	eq(
		'8. the runtime keeps author-named cues only, and takes a screen only when its mount draws it',
		[
			runtime.includes(
				'if (isRegisteredComponentSignal(cue) || cue === ENTER_SIGNAL || !screenTimelinesShip())\n\t\t\t\temitComponentSignal(cue, scope);\n\t\t\telse cueRedelivery.fire(cue, scope, () => emitComponentSignal(cue, scope));',
			),
			runtime.includes(
				'if (untrack(() => screenDrives.onStage(sceneId))) cueRedelivery.takeover(sceneId);',
			),
			runtime.includes('settled: (run) => void tick().then(run),'),
		],
		[true, true, true],
	);
	const tagged = (path: string): number =>
		source(`packages/engine-layout/src/lib/${path}`).split('}, hostSceneId),').length - 1;
	eq(
		'8. every open-bus subscriber on a screen tags it',
		[
			tagged('ComponentInstance.svelte'),
			tagged('LayoutNodeView.svelte'),
			tagged('ElementFxPlayer.svelte'),
		],
		[3, 1, 1],
	);
}

console.log(`flow cue redelivery: ${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
