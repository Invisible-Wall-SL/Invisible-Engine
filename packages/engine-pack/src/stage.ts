import type { Picture } from './art';
import type { FoilLook } from './theme';
import type { ResolvedPackReveal } from 'game-config/src/packGame';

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

/** One card of an opening: its face, and an id of the stage's rarities (unknown ⇒ the lowest). */
export type StageCard = { id: string; face: Picture; rarity: string };

export type RipRequest = {
	/** The pack as it is opened. With `unmask`, the pack on stage turns into this one first. */
	pack: StagePack;
	unmask?: boolean;
	cardBack: Picture;
	/** At least one, in the order they are shown. */
	cards: StageCard[];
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
	| 'flyIn'
	| 'flipping'
	| 'shown'
	| 'cardOut'
	| 'done';

export type StageEvent =
	| { type: 'phase'; phase: StagePhase }
	| { type: 'shelf'; index: number }
	| { type: 'unmasked'; id: string }
	| { type: 'cut'; progress: number }
	| { type: 'sliced' }
	| { type: 'teased'; step: number; rarity: string }
	/** A card is face up. */
	| { type: 'revealed'; id: string }
	/** Card `index` has joined the others in the view of the whole pull. */
	| { type: 'gathered'; index: number }
	| { type: 'bonus'; id: string };

export type StageOptions = {
	/** Lowest to highest: the tease climbs it up to the card's rarity. */
	rarities: { id: string; color: string; foil: FoilLook; glow: number }[];
	/** How an opening plays. */
	reveal: ResolvedPackReveal;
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
	/** How an opening plays; a change takes effect from the next beat. */
	reveal: ResolvedPackReveal;
	/** The clock stands still: only {@link step} moves the stage (a timeline being scrubbed). */
	paused: boolean;
	step(seconds: number): void;
	/** At once to the carousel, with nothing left over from an opening. */
	reset(): void;
	/** The rarity ladder, lowest to highest; for the cards of the next opening. */
	setRarities(rarities: StageOptions['rarities']): void;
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
	/** Open the pack on stage. Resolves once a lone card is face up, or every card has been shown. */
	play(request: RipRequest): Promise<void>;
	/** The outcome did not arrive: put the pack back. */
	cancel(): void;
	/** Slice (armed), flip (ready) or go on to the next card, for a key or a button. */
	advance(): void;
	/** Jump to the face-up card, or past the cards to where `showResult` gathers them. */
	skip(): void;
	/** The cards settle together in `card` and the won packs come out to `bonus:<id>`. */
	showResult(bonus: StagePack[]): void;
	/** A won pack shows which pack it is. */
	unmaskBonus(id: string, pack: StagePack): void;
	resize(width: number, height: number): void;
	destroy(): void;
}
