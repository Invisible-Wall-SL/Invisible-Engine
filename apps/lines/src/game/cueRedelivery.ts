import type { EventScope } from 'utils-event-emitter';

/** One open-bus subscription to a cue, and the screen it was made in (none: outside any). */
export interface CueListener<L> {
	listener: L;
	sceneId: string | undefined;
}

export interface CueRedeliveryDeps<L> {
	/** The cue's open-bus subscriptions right now (`componentSignalListeners`). */
	listeners: (cue: string) => readonly CueListener<L>[];
	/** Hand one fire to one subscription. */
	deliver: (listener: L, scope: EventScope | undefined) => void;
	/** Run once the next presentation frame comes. */
	nextFrame: (run: () => void) => void;
	/** Run once the pending screen updates — a remount, a restart in place — have taken effect. */
	settled: (run: () => void) => void;
}

export interface CueRedelivery {
	/** Fire an author-named cue: `emit` puts it on the open bus. */
	fire: (cue: string, scope: EventScope | undefined, emit: () => void) => void;
	/** A screen timeline took screen `sceneId` (a new drive), which resets what is on it. */
	takeover: (sceneId: string) => void;
}

interface Fire<L> {
	cue: string;
	scope: EventScope | undefined;
	heard: Set<L>;
	scenes: Set<string>;
}

/**
 * A cue fired in the frame a screen timeline takes its screen reaches the screen's instances, and
 * then the takeover remounts the screen or restarts it in place, which resets the animation the cue
 * just started. Once that takeover has taken effect, the cue is delivered again to the screen's
 * subscriptions made since it fired — the remounted or restarted ones — and to no other: a
 * subscription that heard it kept its animation, and another screen was not reset.
 */
export function createCueRedelivery<L>(deps: CueRedeliveryDeps<L>): CueRedelivery {
	let fires: Fire<L>[] = [];
	/** The screens taken this frame. */
	const taken = new Set<string>();
	/** The taken screens a fire this frame reached, waiting for their takeover to take effect. */
	const pending = new Set<string>();
	let frameAsked = false;
	let settleAsked = false;

	const endFrameLater = (): void => {
		if (frameAsked) return;
		frameAsked = true;
		deps.nextFrame(() => {
			frameAsked = false;
			fires = [];
			taken.clear();
		});
	};
	const settle = (): void => {
		settleAsked = false;
		for (const sceneId of pending) {
			for (const fire of fires) {
				if (!fire.scenes.has(sceneId)) continue;
				for (const { listener, sceneId: on } of deps.listeners(fire.cue)) {
					if (on !== sceneId || fire.heard.has(listener)) continue;
					fire.heard.add(listener);
					deps.deliver(listener, fire.scope);
				}
			}
		}
		pending.clear();
	};
	const settleLater = (sceneId: string): void => {
		pending.add(sceneId);
		if (settleAsked) return;
		settleAsked = true;
		deps.settled(settle);
	};

	return {
		fire: (cue, scope, emit) => {
			const heard = deps.listeners(cue);
			emit();
			const scenes = new Set<string>();
			for (const { sceneId } of heard) if (sceneId) scenes.add(sceneId);
			if (!scenes.size) return;
			fires.push({ cue, scope, heard: new Set(heard.map((h) => h.listener)), scenes });
			endFrameLater();
			for (const sceneId of scenes) if (taken.has(sceneId)) settleLater(sceneId);
		},
		takeover: (sceneId) => {
			taken.add(sceneId);
			endFrameLater();
			if (fires.some((fire) => fire.scenes.has(sceneId))) settleLater(sceneId);
		},
	};
}
