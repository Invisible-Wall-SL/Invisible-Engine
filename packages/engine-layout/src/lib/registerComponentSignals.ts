/**
 * Engine signal-feed registry (§8.5, narrowed to rig-only) — the signal sibling
 * of the value-feed (`registerComponentValues`) and the action-feed
 * (`registerComponentActions`). Where a value source pushes the latest NUMBER/STRING
 * and an action source carries `onpress` + live flags, a signal source is an EVENT
 * notifier: it fires when something happens in the game (a book event arrives, a
 * win lands, the round ends) with no payload. The engine `<ComponentInstance>`
 * subscribes it and, on each fire, swaps the animation a rig `cue` named for that
 * signal plays.
 *
 * Sibling discipline: the game wires book-event → signal ONCE at boot
 * (`registerComponentSignals({ win: source })`), keyed by SIGNAL NAME, not by
 * component — so one rig cue named `'win'` binds to the game's win signal across
 * every instance. The EDITOR only declares signal NAMES (a `ComponentDef.signals`
 * entry + a `RigCue.signal`); it never references the game's wiring.
 *
 * Module-scoped (private to whichever bundled copy of this package the game pulls
 * in — pnpm gives each game its own copy, so no cross-game leakage). Svelte-free:
 * a signal source is just a minimal `subscribe(run)` event contract, so this module
 * is re-exported from the bare `engine-layout` (type-only) entry. A signal nothing
 * ever fires ⇒ the rig falls back to `defaultAnimation` (parity).
 *
 * TWO buses live here. The `registry` is the closed, game-wired half described above.
 * The `open` bus below is the author-named half: a name the game never registered is
 * still subscribable, and the flow runtime fires every `fireCue` name into it — so a
 * cue signal an author types in the Scene Editor reaches the rig with no coded entry.
 *
 * SCOPE (Phase 12a, `docs/design/hold-and-win.md` §8): a fire may name the instance of a
 * repeated part it concerns — the pot, the jackpot tier, the letter's reel — and passes that
 * scope to `run`. The bus only carries it; each listener decides (`scopeMatches` in
 * `utils-event-emitter`), so a component placed on the red pot hears only the red pot's fires.
 */
import type { EventScope } from 'utils-event-emitter';

/**
 * Minimal event-notifier contract a signal source must satisfy — kept to bare
 * `subscribe` so this module stays Svelte-free. Unlike {@link ValueSource}, a
 * signal source need NOT fire synchronously on subscribe: it's an EVENT, not state,
 * so `run` is invoked each time the signal fires (the game maps a book event → this)
 * and there is no "current value" to seed at first paint.
 */
export interface SignalSource {
	/** Subscribe to the signal. `run` is invoked each time the signal fires (the
	 * game maps a book event → this), with the fire's scope when it has one. Returns an
	 * unsubscribe fn. Unlike a value source it need NOT fire synchronously on subscribe —
	 * it's an event, not state. `sceneId` names the screen the subscriber is mounted in; only the
	 * open bus records it ({@link componentSignalListeners}). */
	subscribe(run: (scope?: EventScope) => void, sceneId?: string): () => void;
}

/** One open-bus subscription: call it to deliver a fire to that subscriber alone. */
export type ComponentSignalListener = (scope?: EventScope) => void;

type SignalRun = ComponentSignalListener;

const registry = new Map<string, SignalSource>();

/**
 * The OPEN bus — subscribers for a signal name the game never registered, keyed by name.
 * Where the `registry` above is wired ONCE at boot (a fixed set of engine signals mapped from
 * book events), this is the author-named half: any name a scene's rig `cue` mentions gets a
 * live channel, and {@link emitComponentSignal} fires it. The game's flow runtime emits every
 * `fireCue` name here, so an author can invent `characterSpin` in the Scene Editor, fire it from
 * a Flow `fireCue` node, and have the rig react — WITHOUT a coded `registerComponentSignals`
 * entry per animation trigger.
 *
 * A registered name always WINS (see {@link getComponentSignal}), so the two names that are both
 * a vocab cue and a catalog signal (`specialBookReveal` / `specialBookHide`) resolve exactly as
 * before through their emitter subscription and cannot double-fire.
 */
const open = new Map<string, Set<SignalRun>>();
/** The screen each open-bus subscription was made in, when it was made inside one. */
const sceneOf = new WeakMap<SignalRun, string>();

const openSource = (key: string): SignalSource => ({
	subscribe(run, sceneId) {
		let subs = open.get(key);
		if (!subs) {
			subs = new Set();
			open.set(key, subs);
		}
		subs.add(run);
		if (sceneId) sceneOf.set(run, sceneId);
		return () => {
			const current = open.get(key);
			if (!current) return;
			current.delete(run);
			if (current.size === 0) open.delete(key);
		};
	},
});

/** Register the game's signal sources; returns the unregister (an entry replaced since stays). */
export function registerComponentSignals(sources: Record<string, SignalSource>): () => void {
	for (const [signal, source] of Object.entries(sources)) {
		registry.set(signal, source);
	}
	return () => {
		for (const [signal, source] of Object.entries(sources)) {
			if (registry.get(signal) === source) registry.delete(signal);
		}
	};
}

/**
 * Fire an OPEN-bus signal by name, scoped when the fire names one (a Flow `fireCue`'s scope
 * pin). A no-op when nothing subscribes that name — which is the common case (the game
 * broadcasts every flow cue through here, and only a handful are named by a rig cue).
 * Iterates a COPY so a subscriber that unsubscribes during the fire (a rig whose cue swaps the
 * mounted tree) can't corrupt the walk. Never touches the registry, so a game-registered signal
 * is unaffected.
 */
export function emitComponentSignal(key: string, scope?: EventScope): void {
	const subs = open.get(key);
	if (!subs) return;
	for (const run of [...subs]) run(scope);
}

/**
 * The open-bus subscriptions to `key` right now, in subscription order, each with the screen it was
 * made in. A subscription made again (a remount, a restart in place) is a new listener, which is how
 * the flow runtime tells the instances a screen timeline's takeover reset from the ones it did not
 * (`cueRedelivery.ts`).
 */
export function componentSignalListeners(
	key: string,
): { listener: ComponentSignalListener; sceneId: string | undefined }[] {
	return [...(open.get(key) ?? [])].map((listener) => ({
		listener,
		sceneId: sceneOf.get(listener),
	}));
}

/**
 * Resolve a signal name to its source. A GAME-REGISTERED source wins; anything else falls back to
 * the open bus, so an author-named cue signal is always subscribable. Always returns a source —
 * an unknown name yields a dormant open channel that simply never fires (the old `undefined`
 * meant "skip this cue", which is what made an author-named signal impossible).
 */
export function getComponentSignal(key: string): SignalSource {
	return registry.get(key) ?? openSource(key);
}

/**
 * Is `key` a GAME-REGISTERED signal (so {@link getComponentSignal} resolves it against the closed
 * registry and the open bus never drives it)? The distinction is invisible to a cue's author — the
 * two names that are BOTH a vocabulary cue and a catalog signal (`specialBookReveal` /
 * `specialBookHide`) look like any other — but it decides who reports completion: a registered
 * name's emitter subscriber returns a real completion promise, so a caller measuring the cue's
 * animation on top would stack a SECOND, longer wait onto a cue that already waits correctly.
 * Exposed for exactly that check (`flowV2Runtime`'s `cueAnimationMs`).
 */
export function isRegisteredComponentSignal(key: string): boolean {
	return registry.has(key);
}

/**
 * The one component-LIFECYCLE signal: fired by an instance itself on its visible edge and by no
 * source. It is in the catalog but NOT in the registry, so `<ComponentInstance>`'s subscribe loops
 * skip it explicitly — otherwise the open bus would hand it a subscription it never had, and an
 * author naming a scene cue `enter` could replay every mounted component's intro at once. Callers
 * that reason about who drives a cue must skip it for the same reason. (The scene-level seam in
 * `<LayoutNodeView>` does not skip it: a bare scene node has no instance lifecycle to collide with,
 * and `enter` is a catalog key, so the flow palette never offers it either way.)
 */
export const ENTER_SIGNAL = 'enter';

export function clearComponentSignals(): void {
	registry.clear();
	open.clear();
}
