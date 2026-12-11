import type { Picture } from './art';
import type { FoilLook } from './theme';

/** A pack as the stage draws it: its wrapper art and the colour of its light. */
export type StagePack = { id: string; art: Picture; color: string };

/** A rectangle of the page, in CSS px from the stage's top-left corner. */
export type StageRect = { x: number; y: number; width: number; height: number };

/**
 * The names the stage reads: `shelf` (the carousel), `hero` (the pack being opened, then its card),
 * `card` (the card among its rewards) and `bonus:<pack id>` (one won pack each).
 */
export type StageSlot = 'shelf' | 'hero' | 'card' | `bonus:${string}`;

/** Where the pack being opened comes from. */
export type StageSource =
	| { kind: 'shelf'; index: number }
	| { kind: 'bonus'; id: string }
	| { kind: 'fresh'; pack: StagePack };

export type RipRequest = {
	/** The pack as it is opened. With `unmask`, the pack on stage turns into this one first. */
	pack: StagePack;
	unmask?: boolean;
	cardBack: Picture;
	face: Picture;
	/** An id of the stage's rarities; an unknown one is the lowest. */
	rarity: string;
};

export type StagePhase =
	| 'idle'
	| 'enter'
	| 'unmask'
	| 'armed'
	| 'cutting'
	| 'tearing'
	| 'rising'
	| 'settle'
	| 'tease'
	| 'ready'
	| 'flipping'
	| 'shown';

export type StageEvent =
	| { type: 'phase'; phase: StagePhase }
	| { type: 'shelf'; index: number }
	| { type: 'unmasked'; id: string }
	| { type: 'cut'; progress: number }
	| { type: 'sliced' }
	| { type: 'teased'; step: number; rarity: string }
	| { type: 'revealed' }
	| { type: 'bonus'; id: string };

export type StageOptions = {
	/** Lowest to highest: the tease climbs it up to the card's rarity. */
	rarities: { id: string; color: string; foil: FoilLook; glow: number }[];
	background?: string;
	onEvent?: (event: StageEvent) => void;
	quality?: 'auto' | 'high' | 'low';
};

/** What the page asks of the drawing: one canvas behind it that holds every pack and card. */
export interface PackStage {
	/** Every beat is divided by this. */
	speed: number;
	/** Slices and flips by itself. */
	auto: boolean;
	/** Fit an object of the stage into a rectangle of the page. */
	setSlot(name: StageSlot, rect: StageRect): void;
	/** The tier packs of the carousel, in order, and the one in the middle. */
	setShelf(packs: StagePack[], index?: number): void;
	/** Back to the carousel. */
	showShelf(): void;
	shelfGo(index: number): void;
	shelfGrab(): void;
	/** Drag the carousel by `dx` CSS px. */
	shelfDrag(dx: number): void;
	/** Let go, moving at `velocity` CSS px per second: it coasts to the pack it would stop on. */
	shelfRelease(velocity: number): void;
	/** The pack of the carousel under a point of the page, if any. */
	shelfPick(clientX: number, clientY: number): number | undefined;
	/** Bring a pack to the middle before its outcome is known; `play` carries on from there. */
	prepare(source: StageSource): void;
	/** Open the pack on stage. Resolves once the card is face up. */
	play(request: RipRequest): Promise<void>;
	/** The outcome did not arrive: put the pack back. */
	cancel(): void;
	/** Slice (armed) or flip (ready), for a key or a button. */
	advance(): void;
	/** Jump to the face-up card. */
	skip(): void;
	/** The card among its rewards: it settles in `card` and the won packs come out to `bonus:<id>`. */
	showResult(bonus: StagePack[]): void;
	/** A won pack shows which pack it is. */
	unmaskBonus(id: string, pack: StagePack): void;
	resize(width: number, height: number): void;
	destroy(): void;
}
