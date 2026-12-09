import type { ComponentParam } from './types';

/**
 * THE WHEEL'S SKIN (Hold and Win Phase 12c, design `hold-and-win.md` §8) — the art params that
 * replace the coded pre-feature wheel's drawing, and the one reading of them the game's coded part
 * (`apps/lines` `HoldAndWinWheelArt`) uses.
 *
 * The face turns with the spin; the rim and the pointer stay put. The prize labels and the landed
 * outline keep their coded drawing, each behind its own switch: they come from the Game Config's
 * prizes and the server's segment, which no authored art can know. Unset, the wheel draws exactly
 * the coded wheel (parity).
 */
export const WHEEL_SKIN_PARAMS: ComponentParam[] = [
	{
		key: 'faceImage',
		kind: 'image',
		group: 'Wheel art',
		label: 'face, turning (replaces the coded segments)',
	},
	{ key: 'rimImage', kind: 'image', group: 'Wheel art', label: 'rim, fixed over the face' },
	{
		key: 'pointerImage',
		kind: 'image',
		group: 'Wheel art',
		label: 'pointer, tip down at the top (its own size)',
	},
	{
		key: 'artSize',
		kind: 'number',
		group: 'Wheel art',
		label: 'face and rim size (blank = the wheel)',
	},
	{ key: 'showLabels', kind: 'boolean', default: true, group: 'Labels', label: 'prize labels' },
	{ key: 'labelFontFamily', kind: 'string', group: 'Labels', label: 'font' },
	{ key: 'labelFill', kind: 'color', group: 'Labels', label: 'colour' },
	{ key: 'labelScale', kind: 'number', group: 'Labels', label: 'size × (blank = 1)' },
	{
		key: 'showLanded',
		kind: 'boolean',
		default: true,
		group: 'Labels',
		label: 'outline the landed segment',
	},
];

export interface WheelSkin {
	face?: string;
	rim?: string;
	pointer?: string;
	/** The face and rim box; absent ⇒ the wheel's diameter. */
	artSize?: number;
	showLabels: boolean;
	labelFontFamily?: string;
	labelFill?: number;
	labelScale: number;
	showLanded: boolean;
	/** The coded pointer, when no pointer art replaces it: off where the author draws their own. */
	showPointer: boolean;
}

/**
 * Read the skin off an instance's resolved params. A cleared field (`''`) reads as unset, so it falls
 * back like an absent param instead of suppressing the coded drawing while drawing nothing.
 */
export function readWheelSkin(param: (key: string) => unknown): WheelSkin {
	const str = (key: string): string | undefined => {
		const value = param(key);
		return typeof value === 'string' && value !== '' ? value : undefined;
	};
	const positive = (key: string): number | undefined => {
		const value = param(key);
		return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined;
	};
	const fill = param('labelFill');
	return {
		face: str('faceImage'),
		rim: str('rimImage'),
		pointer: str('pointerImage'),
		artSize: positive('artSize'),
		showLabels: param('showLabels') !== false,
		labelFontFamily: str('labelFontFamily'),
		labelFill: typeof fill === 'number' && Number.isFinite(fill) ? fill : undefined,
		labelScale: positive('labelScale') ?? 1,
		showLanded: param('showLanded') !== false,
		showPointer: param('showPointer') !== false,
	};
}

/** The jackpots a Wheel Segment has its own look for, in look order (4 to 7). */
const WHEEL_JACKPOT_LOOKS = ['MINI', 'MINOR', 'MAJOR', 'GRAND'];

/**
 * Which of a Wheel Segment's nine looks the prize on segment `index` (0-based) shows, what
 * `wheel.prize.<n>.look` reads: 0 / 1 a prize on the 1st, 3rd, … / 2nd, 4th, … segment, 2 / 3 a
 * coin boost on the same, 4 to 7 the MINI, MINOR, MAJOR and GRAND jackpots, 8 any other jackpot —
 * the coded wheel's colours, one look each.
 */
export function wheelPrizeLook(prize: { type: string; jackpot?: string }, index: number): number {
	if (prize.type === 'jackpot') {
		const at = WHEEL_JACKPOT_LOOKS.indexOf(prize.jackpot ?? '');
		return at < 0 ? 8 : 4 + at;
	}
	return (prize.type === 'coinBoost' ? 2 : 0) + (index % 2);
}
