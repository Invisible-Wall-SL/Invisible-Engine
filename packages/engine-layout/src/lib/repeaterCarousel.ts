/**
 * A `carousel` repeater (`RepeaterLayout.direction`), pure and Pixi-free: one item in the middle,
 * the others to its sides, dragged, flicked or tapped into the middle. The list places the items
 * side by side and nothing more. How an item looks away from the middle is its component's: each
 * is fed {@link CAROUSEL_ITEM_PARAMS}, which its value bindings read to turn, shrink or fade it.
 */

/**
 * What a carousel feeds each item, by param key: `fromCentre`, the items between it and the middle
 * (−1 the next one on the left, 0 the middle one, 1 the next on the right), and `offCentre`, how
 * far it has left the middle, 0 … 1.
 */
export const CAROUSEL_ITEM_PARAMS = ['fromCentre', 'offCentre'] as const;

export const carouselItemValues = (
	index: number,
	position: number,
): Record<(typeof CAROUSEL_ITEM_PARAMS)[number], number> => ({
	fromCentre: index - position,
	offCentre: Math.min(1, Math.abs(index - position)),
});

/** How much of a drag past either end is followed. */
const RUBBER = 0.4;
const STIFFNESS = 130;
const DAMPING = 21;
/** How long a flick coasts, in seconds of its speed, and the most items it can pass. */
const COAST_SECONDS = 0.22;
const COAST_ITEMS = 1.2;
/** A hold longer than this before the release is not a flick. */
const FLICK_SECONDS = 0.12;

const clamp = (value: number, max: number): number =>
	Math.min(Math.max(0, value), Math.max(0, max));

export class CarouselMotion {
	/** The item in the middle, as a fraction while it moves. */
	position = 0;
	private target = 0;
	private velocity = 0;
	/** How many items the list holds. */
	count = 0;
	private held: { position: number; speed: number; sinceMove: number } | undefined;

	get moving(): boolean {
		return !!this.held || this.position !== this.target;
	}

	/** The item a tap would find in the middle: where the list is going. */
	get centred(): number {
		return this.target;
	}

	/** The list now holds `count` items. */
	resize(count: number): void {
		this.count = count;
		this.target = clamp(this.target, this.last);
		if (!this.held) this.position = clamp(this.position, this.last);
	}

	private get last(): number {
		return Math.max(0, this.count - 1);
	}

	/** There at once. */
	jumpTo(index: number): void {
		this.goTo(index);
		this.position = this.target;
		this.velocity = 0;
	}

	goTo(index: number): void {
		this.target = clamp(Math.round(index), this.last);
	}

	grab(): void {
		this.velocity = 0;
		this.held = { position: this.position, speed: 0, sinceMove: 0 };
	}

	/** The pointer is `items` to the right of where it grabbed the list. */
	drag(items: number): void {
		if (!this.held) return;
		const free = this.held.position - items;
		const inside = clamp(free, this.last);
		const next = inside + (free - inside) * RUBBER;
		const seconds = Math.max(this.held.sinceMove, 1 / 240);
		this.held.speed += ((next - this.position) / seconds - this.held.speed) * 0.5;
		this.held.sinceMove = 0;
		this.position = next;
	}

	release(): void {
		if (!this.held) return;
		const { speed, sinceMove } = this.held;
		this.held = undefined;
		const coast = sinceMove < FLICK_SECONDS ? speed * COAST_SECONDS : 0;
		this.goTo(this.position + Math.min(COAST_ITEMS, Math.max(-COAST_ITEMS, coast)));
	}

	step(seconds: number): void {
		if (this.held) {
			this.held.sinceMove += seconds;
			return;
		}
		const dt = Math.min(seconds, 1 / 30);
		this.velocity += ((this.target - this.position) * STIFFNESS - this.velocity * DAMPING) * dt;
		this.position += this.velocity * dt;
		if (Math.abs(this.target - this.position) < 5e-4 && Math.abs(this.velocity) < 5e-3) {
			this.position = this.target;
			this.velocity = 0;
		}
	}
}
