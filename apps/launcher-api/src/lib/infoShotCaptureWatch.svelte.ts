import {
	infoShotCaptureRefusal,
	infoShotCaptureStatusFrom,
	infoShotWatchStep,
	type InfoShotCaptureStatus,
} from './infoShotCapture';

/**
 * A page's reading of one project's feature-picture capture (`docs/design/game-info-pages.md`
 * §8.2, §8.3): the status its route answers, read once when asked and then again every few
 * seconds only while a job is active. `/config`'s button and Game Maker's line both hold one, so
 * neither has a timer of its own. The job runs on the server and outlives the page; `stop()` ends
 * the reading when the component goes.
 */
export class InfoShotCaptureWatch {
	/** The status as last read; null before the first reading. */
	status = $state<InfoShotCaptureStatus | null>(null);
	/** Why no status has been read yet, when a read failed; `''` otherwise. */
	unread = $state('');

	#route: () => string;
	#landed: (status: InfoShotCaptureStatus) => void;
	#timer: ReturnType<typeof setTimeout> | undefined;
	#gone = false;

	/** `route` is read at every reading; `landed` is called when a job seen running has ended. */
	constructor(route: () => string, landed: (status: InfoShotCaptureStatus) => void = () => {}) {
		this.#route = route;
		this.#landed = landed;
	}

	read = async (): Promise<void> => {
		let next: InfoShotCaptureStatus | null = null;
		let why = 'The capture status did not reach this page.';
		try {
			const res = await fetch(this.#route());
			const body: unknown = await res.json().catch(() => null);
			if (res.ok) next = infoShotCaptureStatusFrom(body);
			if (!next) why = infoShotCaptureRefusal(res.status, body);
		} catch {
			// `why` already says it.
		}
		if (this.#gone) return;
		const { landed, again } = infoShotWatchStep(this.status, next);
		if (next) {
			this.status = next;
			this.unread = '';
			if (landed) this.#landed(next);
		} else if (!this.status) {
			this.unread = why;
		}
		clearTimeout(this.#timer);
		if (again !== null) this.#timer = setTimeout(() => void this.read(), again);
	};

	stop(): void {
		this.#gone = true;
		clearTimeout(this.#timer);
	}
}
