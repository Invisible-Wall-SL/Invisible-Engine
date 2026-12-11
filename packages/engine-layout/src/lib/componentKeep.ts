import { getContext, setContext } from 'svelte';

/**
 * COMPONENT STATE ACROSS A SCREEN TIMELINE'S REMOUNT. A screen a timeline drives is remounted on
 * each play when it cannot be driven in place (`screenSlots.ts`: its timelines key more than a move,
 * or it is the base game's reel split): every node reads its driver once, at mount. A remount is how
 * the new play's driver reaches the nodes, not a new appearance of the screen, so the component
 * instances on it carry on where they were — a state machine mid-way (a Pop Out the bonus's end just
 * started), its inputs, its signal bus, its playing timelines — instead of starting over on their
 * entry states and missing the change the play coincided with.
 *
 * The keep belongs to the mount AROUND the play-keyed block, so it outlives each remount and goes
 * with the screen: a screen hidden and shown again starts fresh, as before. An instance takes a slot
 * by its path (the instance node ids from the screen down) and its turn among instances sharing that
 * path (a repeater's copies), both stable from one mount of a scene to the next.
 *
 * The block creates the new play's branch before it destroys the old one (Svelte's `BranchManager`),
 * so the new instance adopts its predecessor while the predecessor is still live. Were the order
 * the other way, the predecessor leaves its state behind for the rest of the flush. Either way an
 * instance destroyed while its play is still current (an `{#if}` inside the screen) leaves nothing:
 * a node shown again within one play starts fresh, as it always has.
 */
export class ComponentKeep<T> {
	private readonly live = new Map<string, { generation: unknown; state: () => T }>();
	private readonly left = new Map<string, T>();
	private turns = new Map<string, number>();
	private generation: unknown;
	private readonly play: () => unknown;

	/** `play`: the key the block remounts on, read at each mount and each unmount. */
	constructor(play: () => unknown) {
		this.play = play;
	}

	/**
	 * Take the slot for an instance at `path`. `taken` is the state its predecessor of an earlier
	 * play had, if any; `hold` registers the new instance's own state while it is mounted, and
	 * `leave` lets the slot go when it unmounts.
	 */
	enter(path: string): {
		taken: T | undefined;
		hold(state: () => T): void;
		leave(): void;
	} {
		const generation = this.play();
		if (generation !== this.generation) {
			this.generation = generation;
			this.turns = new Map();
		}
		const turn = this.turns.get(path) ?? 0;
		this.turns.set(path, turn + 1);
		const id = `${path}#${turn}`;
		const before = this.live.get(id);
		let taken: T | undefined;
		if (before && before.generation !== generation) taken = before.state();
		else {
			taken = this.left.get(id);
			this.left.delete(id);
		}
		let own: { generation: unknown; state: () => T } | undefined;
		return {
			taken,
			hold: (state) => {
				own = { generation, state };
				this.live.set(id, own);
			},
			leave: () => {
				if (!own || this.live.get(id) !== own) return;
				this.live.delete(id);
				if (this.play() === own.generation) return;
				const state = own.state();
				this.left.set(id, state);
				queueMicrotask(() => {
					if (this.left.get(id) === state) this.left.delete(id);
				});
			},
		};
	}
}

const KEY = Symbol('engine-layout:componentKeep');

interface KeepScope {
	keep: ComponentKeep<unknown>;
	path: string;
}

/** Give the screen mounted below (and remounted on each play of `play`) one keep. */
export function setComponentKeep(play: () => unknown): void {
	setContext<KeepScope>(KEY, { keep: new ComponentKeep(play), path: '' });
}

/**
 * This instance's slot in the nearest keep, and the scope its own nested instances take theirs in.
 * No keep above (a screen never remounted on a play, the tools) ⇒ `undefined`.
 */
export function enterComponentKeep<T>(nodeId: string):
	| {
			taken: T | undefined;
			hold(state: () => T): void;
			leave(): void;
	  }
	| undefined {
	const scope = getContext<KeepScope | undefined>(KEY);
	if (!scope) return undefined;
	const path = `${scope.path}/${nodeId}`;
	setContext<KeepScope>(KEY, { keep: scope.keep, path });
	return (scope.keep as ComponentKeep<T>).enter(path);
}

const WAKE = Symbol('engine-layout:componentWake');

/**
 * What restarts the component instances on a screen: only the first show of a screen mounted ahead
 * (`wake`, which a fresh mount at that moment would have been), never a new play of a timeline
 * driving the screen in place. Set by every `<LayoutScene>`; a component outside one (a symbol's
 * rig) follows the restart key above it, as before.
 */
export function setComponentWake(wake: (() => unknown) | undefined): void {
	setContext(WAKE, { wake });
}

/** The screen's wake key, when the instance sits on a screen. */
export function getComponentWake(): { wake: (() => unknown) | undefined } | undefined {
	return getContext(WAKE);
}
