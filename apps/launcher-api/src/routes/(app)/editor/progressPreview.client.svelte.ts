/**
 * The Scene Editor's PROGRESS PREVIEW: how full a progress part (the Loading Bar — a skin with
 * `progress` in `boundComponentCatalog`) draws on the stage, so its fill art and percentage can be
 * tested without booting the game. Editor view state only, never written to the doc; one value for
 * the whole editor, because the game has one boot progress.
 *
 * `share` is `$state` for the scrubber in Properties. The canvas must NOT track it (its redraw
 * effects call `draw()` synchronously, so a tracked value would re-run them on every scrub step —
 * the `clipClockMs` precedent in `EditorCanvas`): it reads `progressPreviewNow()` and repaints from
 * `onProgressPreview`.
 */
const REST_SHARE = 0.6;
const PLAY_MS = 2500;

let share = $state(REST_SHARE);
let playing = $state(false);
let now = REST_SHARE;
let raf = 0;
let listeners: (() => void)[] = [];

function set(next: number): void {
	now = Math.min(1, Math.max(0, next));
	share = now;
	for (const listener of listeners) listener();
}

export const progressPreview = {
	get share(): number {
		return share;
	},
	get playing(): boolean {
		return playing;
	},
};

/** The share to draw at, untracked. */
export function progressPreviewNow(): number {
	return now;
}

export function onProgressPreview(listener: () => void): () => void {
	listeners = [...listeners, listener];
	return () => {
		listeners = listeners.filter((l) => l !== listener);
	};
}

function stop(): void {
	cancelAnimationFrame(raf);
	raf = 0;
	playing = false;
}

export function setProgressPreview(next: number): void {
	stop();
	set(next);
}

/** Fill from empty to full once, as a load does, then rest full. Pressing it again stops. */
export function toggleProgressPreviewPlay(): void {
	if (playing) return stop();
	playing = true;
	let started = 0;
	const tick = (at: number): void => {
		started ||= at;
		const t = (at - started) / PLAY_MS;
		set(t);
		if (t >= 1) return stop();
		raf = requestAnimationFrame(tick);
	};
	raf = requestAnimationFrame(tick);
}
